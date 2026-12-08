import { z } from 'zod';
import { createAction } from 'nango';

import { toAmount } from '../helpers/amount.js';

const InputSchema = z.object({
    subscription_plan_id: z.string().describe('Subscription plan ID (UUID), from list-subscription-plans. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d')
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

const action = createAction({
    description:
        'Get one HitPay subscription plan by subscription_plan_id (from list-subscription-plans): name, price per cycle in major units, billing cycle, start date method, number of charges and the hosted sign-up url.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['payments:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — GET /v1/subscription-plan/{subscription_plan}
        const response = await nango.get({
            endpoint: `/v1/subscription-plan/${encodeURIComponent(input.subscription_plan_id)}`,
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
