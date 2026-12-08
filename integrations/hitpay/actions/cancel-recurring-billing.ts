import { z } from 'zod';
import { createAction } from 'nango';

import { toAmount } from '../helpers/amount.js';

const InputSchema = z.object({
    recurring_billing_id: z
        .string()
        .describe('Recurring billing ID (UUID), from list-recurring-billings or create-recurring-billing. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d')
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
        'Cancel a HitPay recurring billing (customer subscription) for good: status becomes canceled and no further charges are made. Emails the customer a cancellation notice when the billing has send_email on. Calling it on an already canceled billing changes nothing. To stop charges temporarily use pause-recurring-billing instead. Needs the recurring billing ID from list-recurring-billings. Returns the updated billing.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['payments:cancel'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — DELETE /v1/recurring-billing/{recurring_billing}
        const response = await nango.delete({
            endpoint: `/v1/recurring-billing/${encodeURIComponent(input.recurring_billing_id)}`,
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
