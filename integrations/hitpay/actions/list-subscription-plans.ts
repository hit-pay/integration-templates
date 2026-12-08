import { z } from 'zod';
import { createAction } from 'nango';

import { toAmount } from '../helpers/amount.js';
import { buildQuery, pageInfo, PageInfoSchema, PagePaginatedSchema } from '../helpers/pagination.js';

const InputSchema = z.object({
    page: z.number().int().min(1).optional().describe('Page number, starting at 1. Use next_page from the previous response.'),
    per_page: z.number().int().min(1).max(100).optional().describe('Plans per page, 1-100. Default 10.'),
    reference: z.string().optional().describe('Only plans with exactly this reference (your own identifier set on create-subscription-plan).')
});

const ProviderPlanSchema = z
    .object({
        id: z.string(),
        price: z.union([z.number(), z.string()]).nullable().optional(),
        amount: z.union([z.number(), z.string()]).nullable().optional()
    })
    .passthrough();

const SubscriptionPlanSchema = z
    .object({
        id: z.string().describe('Subscription plan ID (UUID).'),
        name: z.string().optional(),
        description: z.string().nullable().optional(),
        cycle: z.string().optional().describe('weekly, biweekly, monthly, quarterly, yearly, custom or save_card.'),
        cycle_repeat: z.number().nullable().optional().describe('For cycle=custom: charge every N cycle_frequency units.'),
        cycle_frequency: z.string().nullable().optional().describe('For cycle=custom: day, week, month or year.'),
        currency: z.string().optional().describe('Lowercase currency. Example: sgd'),
        price: z.number().nullable().optional().describe('Price per cycle in major units. Example: 12.5'),
        amount: z.number().nullable().optional().describe('Same as price, in major units.'),
        reference: z.string().nullable().optional(),
        status: z.string().optional().describe('active or inactive.'),
        url: z.string().optional().describe('Hosted sign-up page for this plan, to share with customers.'),
        redirect_url: z.string().nullable().optional(),
        start_date_method: z.string().nullable().optional().describe('sign_up_date, customer_select_date, fixed_date or no_initial_charge.'),
        save_card: z.boolean().nullable().optional(),
        created_at: z.string().optional().describe('Y-m-d\\TH:i:s without offset. Example: 2026-12-08T10:00:00'),
        updated_at: z.string().optional()
    })
    .passthrough();

const OutputSchema = z.object({
    items: z.array(SubscriptionPlanSchema),
    ...PageInfoSchema
});

const action = createAction({
    description:
        'List HitPay subscription plans (recurring billing templates: name, price per cycle, billing cycle, sign-up link), newest order first, with page-based pagination and an optional exact reference filter. Use it to find a plan_id for create-recurring-billing or the subscription_plan_id for get/update/delete-subscription-plan. Prices are in major units.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['payments:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const params = buildQuery({
            page: input.page,
            per_page: input.per_page,
            reference: input.reference
        });

        // https://docs.hitpayapp.com/apis/overview — GET /v1/subscription-plan
        const response = await nango.get({
            endpoint: '/v1/subscription-plan',
            ...(params !== undefined && { params }),
            retries: 3
        });

        const page = PagePaginatedSchema.parse(response.data);
        const plans = z.array(ProviderPlanSchema).parse(page.data);

        return {
            items: plans.map((plan) =>
                SubscriptionPlanSchema.parse({
                    ...plan,
                    price: toAmount(plan.price) ?? null,
                    amount: toAmount(plan.amount ?? plan.price) ?? null
                })
            ),
            ...pageInfo(page.meta)
        };
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
