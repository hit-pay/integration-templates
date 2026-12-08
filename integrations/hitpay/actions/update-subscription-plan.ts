import { z } from 'zod';
import { createAction } from 'nango';

import { toAmount } from '../helpers/amount.js';
import { idempotencyHeaders, IdempotencyKeyInput } from '../helpers/idempotency.js';

const InputSchema = z.object({
    subscription_plan_id: z.string().describe('Subscription plan ID (UUID), from list-subscription-plans. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d'),
    name: z.string().max(128).optional(),
    amount: z.number().min(0.5).max(9999999.99).optional().describe('New price per billing cycle in major units, 0.5-9999999.99. Example: 12.5'),
    currency: z.string().length(3).optional().describe('Supported currency, 3 letters. The amount number is kept when only the currency changes. Example: sgd'),
    cycle: z
        .enum(['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly', 'custom', 'save_card'])
        .optional()
        .describe('Billing cycle. custom needs cycle_repeat and cycle_frequency (the current ones are reused if the plan is already custom).'),
    cycle_repeat: z.number().int().min(1).max(1000).optional().describe('For cycle=custom: charge every N cycle_frequency units.'),
    cycle_frequency: z.enum(['day', 'week', 'month', 'year']).optional().describe('For cycle=custom.'),
    description: z.string().max(65535).optional(),
    reference: z.string().max(255).optional().describe('Your own identifier for the plan.'),
    times_to_be_charged: z.number().int().min(1).max(1000).optional().describe('Stop after this many charges.'),
    start_date_method: z
        .enum(['sign_up_date', 'customer_select_date', 'fixed_date', 'no_initial_charge'])
        .optional()
        .describe('When the first charge happens: sign_up_date, customer_select_date, fixed_date (needs fixed_date) or no_initial_charge (save_card plans).'),
    fixed_date: z.number().int().min(1).max(28).optional().describe('Day of the month, 1-28, for start_date_method=fixed_date.'),
    redirect_url: z.string().optional().describe('URL the customer is sent to after signing up. Example: https://example.com/thanks'),
    ...IdempotencyKeyInput
});

const ProviderPlanSchema = z
    .object({
        id: z.string(),
        cycle: z.string().nullable().optional(),
        cycle_repeat: z.number().nullable().optional(),
        cycle_frequency: z.string().nullable().optional(),
        price: z.union([z.number(), z.string()]).nullable().optional(),
        amount: z.union([z.number(), z.string()]).nullable().optional(),
        start_date_method: z.string().nullable().optional(),
        fixed_date: z.union([z.number(), z.string()]).nullable().optional()
    })
    .passthrough();

const OutputSchema = z
    .object({
        id: z.string().describe('Subscription plan ID (UUID).'),
        name: z.string().optional(),
        description: z.string().nullable().optional(),
        cycle: z.string().optional(),
        cycle_repeat: z.number().nullable().optional(),
        cycle_frequency: z.string().nullable().optional(),
        currency: z.string().optional().describe('Lowercase currency. Example: sgd'),
        price: z.number().nullable().optional().describe('Price per cycle in major units. Example: 12.5'),
        amount: z.number().nullable().optional().describe('Same as price, in major units.'),
        reference: z.string().nullable().optional(),
        status: z.string().optional().describe('active or inactive.'),
        url: z.string().optional().describe('Hosted sign-up page for this plan.'),
        redirect_url: z.string().nullable().optional(),
        start_date_method: z.string().nullable().optional(),
        save_card: z.boolean().nullable().optional(),
        created_at: z.string().optional().describe('Y-m-d\\TH:i:s without offset. Example: 2026-12-08T10:00:00'),
        updated_at: z.string().optional()
    })
    .passthrough();

const action = createAction({
    description:
        'Update a HitPay subscription plan (subscription_plan_id from list-subscription-plans). Only the fields you pass change: HitPay resets the start date method to sign_up_date when it is omitted, so this action reads the plan first and keeps its current start date method and fixed date. Fields cannot be cleared (empty values are ignored). Existing subscribers are not re-charged or emailed.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['payments:read', 'payments:create'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const { subscription_plan_id, idempotency_key, ...changes } = input;
        const endpoint = `/v1/subscription-plan/${encodeURIComponent(subscription_plan_id)}`;

        // https://docs.hitpayapp.com/apis/overview — GET /v1/subscription-plan/{subscription_plan}
        const current = ProviderPlanSchema.parse((await nango.get({ endpoint, retries: 3 })).data);

        const data: Record<string, unknown> = Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined));

        // HitPay sets start_date_method to sign_up_date and clears fixed_date whenever start_date_method is not sent.
        const startDateMethod = changes.start_date_method ?? current.start_date_method ?? undefined;
        if (startDateMethod) {
            data['start_date_method'] = startDateMethod;
        }
        if (startDateMethod === 'fixed_date' && changes.fixed_date === undefined) {
            const fixedDate = current.fixed_date != null ? Number(current.fixed_date) : undefined;
            if (fixedDate === undefined || !Number.isInteger(fixedDate)) {
                throw new nango.ActionError({
                    type: 'invalid_input',
                    message: 'fixed_date (day of the month, 1-28) is required when start_date_method is fixed_date.'
                });
            }
            data['fixed_date'] = fixedDate;
        }

        // HitPay requires cycle_repeat and cycle_frequency whenever cycle=custom is sent.
        if (changes.cycle === 'custom') {
            const cycleRepeat = changes.cycle_repeat ?? (current.cycle === 'custom' ? current.cycle_repeat : undefined);
            const cycleFrequency = changes.cycle_frequency ?? (current.cycle === 'custom' ? current.cycle_frequency : undefined);
            if (cycleRepeat == null || cycleFrequency == null) {
                throw new nango.ActionError({
                    type: 'invalid_input',
                    message: 'cycle_repeat and cycle_frequency are required when changing cycle to custom.'
                });
            }
            data['cycle_repeat'] = cycleRepeat;
            data['cycle_frequency'] = cycleFrequency;
        }

        // HitPay stores the price in the smallest currency unit and only recomputes it when amount is sent,
        // so a currency change alone would turn SGD 10.00 into JPY 1000. Send the current amount with it.
        if (changes.currency !== undefined && changes.amount === undefined) {
            const currentAmount = toAmount(current.amount ?? current.price);
            if (currentAmount !== undefined) {
                data['amount'] = currentAmount;
            }
        }

        // https://docs.hitpayapp.com/apis/overview — PATCH /v1/subscription-plan/{subscription_plan}
        const response = await nango.patch({
            endpoint,
            data,
            headers: idempotencyHeaders(idempotency_key),
            retries: 3
        });

        const plan = ProviderPlanSchema.parse(response.data);

        return OutputSchema.parse({
            ...plan,
            price: toAmount(plan.price) ?? null,
            amount: toAmount(plan.amount ?? plan.price) ?? null
        });
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
