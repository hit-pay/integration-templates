import { z } from 'zod';
import { createAction } from 'nango';

import { toAmount } from '../helpers/amount.js';
import { buildQuery, pageInfo, PageInfoSchema, PagePaginatedSchema } from '../helpers/pagination.js';

const InputSchema = z.object({
    page: z.number().int().min(1).optional().describe('Page number, starting at 1. Use next_page from the previous response.'),
    per_page: z.number().int().min(1).max(100).optional().describe('Recurring billings per page, 1-100. Default 10.'),
    status: z
        .array(z.enum(['scheduled', 'active', 'retrying', 'paused', 'inactive', 'completed', 'canceled']))
        .optional()
        .describe(
            'Only these stored statuses. Example: ["active", "retrying"]. A scheduled billing whose start date passed without setup is shown as canceled but still matches "scheduled".'
        ),
    business_recurring_plans_id: z.string().optional().describe('Only billings created from this subscription plan ID (UUID), from list-subscription-plans.'),
    customer_email: z.string().optional().describe('Exact customer email.'),
    reference: z.string().optional().describe('Exact reference.')
});

const ProviderRecurringBillingSchema = z
    .object({
        id: z.string(),
        price: z.union([z.number(), z.string()]).nullable().optional(),
        amount: z.union([z.number(), z.string()]).nullable().optional()
    })
    .passthrough();

const RecurringBillingSchema = z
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

const OutputSchema = z.object({
    items: z.array(RecurringBillingSchema),
    ...PageInfoSchema
});

const action = createAction({
    description:
        'List HitPay recurring billings (customer subscriptions), newest first, filtered by status, subscription plan, customer email or reference, with page-based pagination. Each item has status, cycle, amount per cycle in major units, next charge date (expires_at) and times charged. Use get-recurring-billing for one billing by ID.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['payments:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const params = buildQuery({
            page: input.page,
            per_page: input.per_page,
            // HitPay reads status as a comma-separated list.
            status: input.status !== undefined && input.status.length > 0 ? input.status.join(',') : undefined,
            business_recurring_plans_id: input.business_recurring_plans_id,
            customer_email: input.customer_email,
            reference: input.reference
        });

        // https://docs.hitpayapp.com/apis/overview — GET /v1/recurring-billing
        const response = await nango.get({
            endpoint: '/v1/recurring-billing',
            ...(params !== undefined && { params }),
            retries: 3
        });

        const page = PagePaginatedSchema.parse(response.data);

        return {
            items: z
                .array(ProviderRecurringBillingSchema)
                .parse(page.data)
                .map(({ price, amount, ...recurringBilling }) => {
                    const priceValue = toAmount(price);
                    const amountValue = toAmount(amount);
                    return RecurringBillingSchema.parse({
                        ...recurringBilling,
                        ...(priceValue !== undefined && { price: priceValue }),
                        ...(amountValue !== undefined && { amount: amountValue })
                    });
                }),
            ...pageInfo(page.meta)
        };
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
