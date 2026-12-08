import { z } from 'zod';
import { createAction } from 'nango';

import { toAmount } from '../helpers/amount.js';
import { idempotencyHeaders, IdempotencyKeyInput } from '../helpers/idempotency.js';

const InputSchema = z.object({
    recurring_billing_id: z
        .string()
        .describe('Recurring billing ID (UUID), from list-recurring-billings. Must be active or retrying and not a save-card billing.'),
    from_date: z
        .string()
        .describe(
            'When the pause starts, "Y-m-d H:i:s", today or later. Status becomes paused right away only when this is today. Example: 2026-12-08 00:00:00'
        ),
    to_date: z
        .string()
        .optional()
        .describe('When the pause ends, "Y-m-d H:i:s", on or after from_date. Requires next_charge_date. Omit to pause until resume-recurring-billing.'),
    next_charge_date: z
        .string()
        .optional()
        .describe('First charge after the pause, "Y-m-d H:i:s", on or after to_date. Requires to_date. Example: 2027-01-08 00:00:00'),
    ...IdempotencyKeyInput
});

const ProviderRecurringBillingSchema = z
    .object({
        id: z.string(),
        price: z.union([z.number(), z.string()]).nullable().optional(),
        amount: z.union([z.number(), z.string()]).nullable().optional()
    })
    .passthrough();

const OutputSchema = z
    .object({
        id: z.string().describe('Recurring billing ID (UUID).'),
        business_recurring_plans_id: z.string().nullable().optional().describe('Subscription plan ID (UUID) it was created from, or null.'),
        customer_name: z.string().nullable().optional(),
        customer_email: z.string().nullable().optional(),
        name: z.string().nullable().optional(),
        description: z.string().nullable().optional(),
        reference: z.string().nullable().optional(),
        cycle: z.string().nullable().optional().describe('weekly, biweekly, monthly, quarterly, yearly, custom or save_card.'),
        cycle_repeat: z.number().nullable().optional().describe('For a custom cycle: charge every cycle_repeat cycle_frequency.'),
        cycle_frequency: z.string().nullable().optional().describe('For a custom cycle: day, week, month or year.'),
        currency: z.string().optional().describe('Lowercase currency. Example: sgd'),
        price: z.number().optional().describe('Amount charged each cycle, in major units. Example: 12.5'),
        amount: z.number().optional().describe('Same as price, in major units.'),
        times_to_be_charged: z.number().nullable().optional().describe('Total number of charges, or null for no end.'),
        times_charged: z.number().nullable().optional(),
        status: z.string().optional().describe('scheduled, active, retrying, paused, inactive, completed or canceled.'),
        send_email: z.boolean().nullable().optional(),
        save_card: z.number().optional().describe('1 when it only saves a payment method to charge later with charge-recurring-billing.'),
        start_date_method: z.string().nullable().optional().describe('For save-card billings: sign_up_date or no_initial_charge.'),
        redirect_url: z.string().nullable().optional(),
        payment_methods: z.array(z.string()).nullable().optional(),
        payment_provider_charge_method: z.string().nullable().optional().describe('Payment method the customer linked, null until set up.'),
        url: z.string().optional().describe('Link where the customer sets up the payment method.'),
        webhook: z.string().nullable().optional(),
        total_charge: z.number().optional().describe('Number of successful charges.'),
        expires_at: z.string().nullable().optional().describe('Next charge date, Y-m-d\\TH:i:s without offset. Example: 2026-12-08T23:59:59'),
        pause_from: z.string().nullable().optional().describe('Y-m-d\\TH:i:s without offset.'),
        pause_until: z.string().nullable().optional().describe('Y-m-d\\TH:i:s without offset.'),
        created_at: z.string().optional().describe('Y-m-d\\TH:i:s without offset. Example: 2026-12-08T10:00:00'),
        updated_at: z.string().optional()
    })
    .passthrough();

const action = createAction({
    description:
        'Pause a HitPay recurring billing (customer subscription) so it is not charged, from from_date until to_date or until resume-recurring-billing is called. Only active or retrying billings can be paused, and save-card billings cannot. Needs the recurring billing ID from list-recurring-billings. Returns the updated billing with pause_from and pause_until.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['payments:cancel'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const { recurring_billing_id, idempotency_key, ...body } = input;

        // https://docs.hitpayapp.com/apis/overview — POST /v1/recurring-billing/{recurring_billing}/pause
        const response = await nango.post({
            endpoint: `/v1/recurring-billing/${encodeURIComponent(recurring_billing_id)}/pause`,
            data: Object.fromEntries(Object.entries(body).filter(([, value]) => value !== undefined)),
            headers: idempotencyHeaders(idempotency_key),
            retries: 3
        });

        const { price, amount, ...recurringBilling } = ProviderRecurringBillingSchema.parse(response.data);
        const priceValue = toAmount(price);
        const amountValue = toAmount(amount);

        return OutputSchema.parse({
            ...recurringBilling,
            ...(priceValue !== undefined && { price: priceValue }),
            ...(amountValue !== undefined && { amount: amountValue })
        });
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
