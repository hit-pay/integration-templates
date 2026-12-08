import { z } from 'zod';
import { createAction } from 'nango';

import { toAmount } from '../helpers/amount.js';
import { idempotencyHeaders, IdempotencyKeyInput } from '../helpers/idempotency.js';

const InputSchema = z.object({
    recurring_billing_id: z.string().describe('Recurring billing ID (UUID), from list-recurring-billings. Completed or canceled billings cannot be updated.'),
    plan_id: z
        .string()
        .optional()
        .describe(
            'Move to this subscription plan ID (UUID), from list-subscription-plans. Its name, description, cycle and (unless currency changes) amount replace the current ones.'
        ),
    name: z.string().max(128).optional().describe('Ignored when plan_id is set.'),
    description: z.string().max(65535).optional().describe('Ignored when plan_id is set.'),
    reference: z.string().max(255).optional(),
    amount: z.number().optional().describe('Amount charged each cycle in major units, e.g. 12.5. Required when currency changes.'),
    currency: z.string().max(3).optional().describe('3-letter currency. Changing it requires amount. Example: sgd'),
    cycle: z
        .enum(['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly', 'custom', 'save_card'])
        .optional()
        .describe('New billing cycle. Ignored when plan_id is set or the billing only saves a payment method.'),
    cycle_repeat: z
        .number()
        .int()
        .min(1)
        .max(1000)
        .optional()
        .describe('For cycle custom: charge every N cycle_frequency. Setting it alone switches the cycle to custom.'),
    cycle_frequency: z.enum(['day', 'week', 'month', 'year']).optional().describe('For cycle custom: unit of cycle_repeat.'),
    start_date: z
        .string()
        .optional()
        .describe('New next charge date, "Y-m-d", today or later. Also reactivates a retrying or inactive billing. Example: 2026-12-31'),
    times_to_be_charged: z.number().int().min(1).max(1000).optional().describe('Total number of charges, at least times_charged.'),
    payment_methods: z.array(z.string()).optional().describe('Recurring payment methods the customer may use, e.g. ["card"].'),
    customer_email: z
        .string()
        .optional()
        .describe('Move the billing to this customer. When the email is not yet a HitPay customer, customer_name is required too.'),
    customer_name: z.string().max(255).optional().describe("Rename the billing's customer (or the customer of customer_email)."),
    save_payment_method: z
        .boolean()
        .optional()
        .describe('true = turn into a save-payment-method billing (no schedule). A billing with cycle save_card cannot be set back to false.'),
    start_date_method: z
        .enum(['sign_up_date', 'no_initial_charge'])
        .nullable()
        .optional()
        .describe('For save-payment-method billings. Kept when omitted; null clears it.'),
    redirect_url: z.string().url().max(255).optional(),
    webhook: z.string().url().max(1028).optional(),
    send_email: z.boolean().optional().describe('Whether HitPay emails the customer about this billing.'),
    ...IdempotencyKeyInput
});

const ProviderCurrentSchema = z
    .object({
        id: z.string(),
        customer_email: z.string().nullable().optional(),
        cycle: z.string().nullable().optional(),
        cycle_repeat: z.number().nullable().optional(),
        cycle_frequency: z.string().nullable().optional(),
        start_date_method: z.string().nullable().optional()
    })
    .passthrough();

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
        'Update a HitPay recurring billing (customer subscription): amount, currency, cycle, plan, next charge date (start_date), number of charges, payment methods, customer, URLs and email setting. Only the fields you pass change; the action reads the billing first so start_date_method and custom-cycle values are kept, and fills customer_email when only customer_name is passed. Completed or canceled billings cannot be updated. Needs the recurring billing ID from list-recurring-billings. Use pause-recurring-billing, resume-recurring-billing or cancel-recurring-billing to change status.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['payments:read', 'payments:create'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const { recurring_billing_id, idempotency_key, ...changes } = input;
        const endpoint = `/v1/recurring-billing/${encodeURIComponent(recurring_billing_id)}`;

        // https://docs.hitpayapp.com/apis/overview — GET /v1/recurring-billing/{recurring_billing}
        const current = ProviderCurrentSchema.parse((await nango.get({ endpoint, retries: 3 })).data);

        // HitPay resets start_date_method to null when it is omitted, only applies cycle_repeat/cycle_frequency
        // together with cycle=custom, and requires customer_email whenever customer_name is sent.
        const wantsCustomCycle =
            changes.cycle === 'custom' || (changes.cycle === undefined && (changes.cycle_repeat !== undefined || changes.cycle_frequency !== undefined));
        const currentIsCustom = current.cycle === 'custom';

        const merged: Record<string, unknown> = {
            ...(current.start_date_method != null && { start_date_method: current.start_date_method }),
            ...Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)),
            ...(changes.customer_name !== undefined && changes.customer_email === undefined && { customer_email: current.customer_email ?? undefined }),
            ...(wantsCustomCycle && {
                cycle: 'custom',
                cycle_repeat: changes.cycle_repeat ?? (currentIsCustom ? current.cycle_repeat : undefined) ?? undefined,
                cycle_frequency: changes.cycle_frequency ?? (currentIsCustom ? current.cycle_frequency : undefined) ?? undefined
            })
        };

        // https://docs.hitpayapp.com/apis/overview — PATCH /v1/recurring-billing/{recurring_billing}
        const response = await nango.patch({
            endpoint,
            data: Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== undefined)),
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
