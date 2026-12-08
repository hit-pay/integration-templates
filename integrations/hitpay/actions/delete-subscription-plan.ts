import { z } from 'zod';
import { createAction } from 'nango';

const InputSchema = z.object({
    subscription_plan_id: z.string().describe('Subscription plan ID (UUID), from list-subscription-plans. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d')
});

const OutputSchema = z.object({
    success: z.literal(true),
    subscription_plan_id: z.string()
});

const action = createAction({
    description:
        "Permanently delete a HitPay subscription plan (subscription_plan_id from list-subscription-plans). Its sign-up link stops working. Cannot be undone. To manage a customer's existing subscription, use the recurring-billing actions instead.",
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['payments:cancel'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — DELETE /v1/subscription-plan/{subscription_plan}
        await nango.delete({
            endpoint: `/v1/subscription-plan/${encodeURIComponent(input.subscription_plan_id)}`,
            retries: 3
        });

        return { success: true, subscription_plan_id: input.subscription_plan_id };
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
