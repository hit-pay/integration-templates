import { z } from 'zod';
import { createAction } from 'nango';

import { toAmount } from '../helpers/amount.js';
import { idempotencyHeaders, IdempotencyKeyInput } from '../helpers/idempotency.js';

const InputSchema = z.object({
    name: z.string().max(128).describe('Plan name shown to customers. Example: "Pro monthly"'),
    amount: z.number().min(0.5).max(9999999.99).describe('Price per billing cycle in major units, 0.5-9999999.99. Example: 12.5'),
    cycle: z
        .enum(['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly', 'custom', 'save_card'])
        .describe(
            'Billing cycle. custom needs cycle_repeat and cycle_frequency. save_card only saves the card; you then charge it with charge-recurring-billing.'
        ),
    currency: z.string().length(3).optional().describe('Supported currency, 3 letters. Defaults to the business currency. Example: sgd'),
    description: z.string().max(65535).optional(),
    reference: z.string().max(255).optional().describe('Your own identifier for the plan; list-subscription-plans can filter by it.'),
    cycle_repeat: z.number().int().min(1).max(1000).optional().describe('Required when cycle=custom: charge every N cycle_frequency units. Example: 2'),
    cycle_frequency: z.enum(['day', 'week', 'month', 'year']).optional().describe('Required when cycle=custom.'),
    times_to_be_charged: z.number().int().min(1).max(1000).optional().describe('Stop after this many charges. Omit to charge until cancelled.'),
    start_date_method: z
        .enum(['sign_up_date', 'customer_select_date', 'fixed_date', 'no_initial_charge'])
        .optional()
        .describe(
            'When the first charge happens: sign_up_date (default, on sign-up), customer_select_date (customer picks the date), fixed_date (on day fixed_date of the month), no_initial_charge (for save_card plans).'
        ),
    fixed_date: z.number().int().min(1).max(28).optional().describe('Required when start_date_method=fixed_date: day of the month, 1-28.'),
    redirect_url: z.string().optional().describe('URL the customer is sent to after signing up. Example: https://example.com/thanks'),
    ...IdempotencyKeyInput
});

const ProviderPlanSchema = z
    .object({
        id: z.string(),
        price: z.union([z.number(), z.string()]).nullable().optional(),
        amount: z.union([z.number(), z.string()]).nullable().optional()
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
        url: z.string().optional().describe('Hosted sign-up page for this plan, to share with customers.'),
        redirect_url: z.string().nullable().optional(),
        start_date_method: z.string().nullable().optional(),
        save_card: z.boolean().nullable().optional(),
        created_at: z.string().optional().describe('Y-m-d\\TH:i:s without offset. Example: 2026-12-08T10:00:00'),
        updated_at: z.string().optional()
    })
    .passthrough();

const action = createAction({
    description:
        'Create a HitPay subscription plan: a reusable recurring billing template (name, price per cycle, billing cycle) with a hosted sign-up url customers can subscribe through. Use the returned id as plan_id in create-recurring-billing to subscribe a specific customer. Creates the plan only; no customer is charged or emailed.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['payments:create'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const { idempotency_key, ...fields } = input;

        if (fields.cycle === 'custom' && (fields.cycle_repeat === undefined || fields.cycle_frequency === undefined)) {
            throw new nango.ActionError({
                type: 'invalid_input',
                message: 'cycle_repeat and cycle_frequency are required when cycle is custom.'
            });
        }

        if (fields.start_date_method === 'fixed_date' && fields.fixed_date === undefined) {
            throw new nango.ActionError({
                type: 'invalid_input',
                message: 'fixed_date (day of the month, 1-28) is required when start_date_method is fixed_date.'
            });
        }

        // https://docs.hitpayapp.com/apis/overview — POST /v1/subscription-plan
        const response = await nango.post({
            endpoint: '/v1/subscription-plan',
            data: Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)),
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
