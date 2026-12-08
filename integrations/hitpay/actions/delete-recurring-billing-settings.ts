import { z } from 'zod';
import { createAction } from 'nango';

const InputSchema = z.object({});

const OutputSchema = z.object({
    success: z.literal(true)
});

const action = createAction({
    description:
        'Delete the business-wide HitPay recurring billing settings, which resets them to the HitPay defaults: renewal reminder emails on, and subscriptions set to inactive after their failed charge has been retried 7 times. Succeeds even when no settings were saved. To change a single value instead, use upsert-recurring-billing-settings.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['payments:cancel'],

    exec: async (nango): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — DELETE /v1/recurring-billing-settings
        await nango.delete({
            endpoint: '/v1/recurring-billing-settings',
            retries: 3
        });

        return { success: true };
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
