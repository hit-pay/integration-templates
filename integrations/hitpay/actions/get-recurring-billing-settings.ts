import { z } from 'zod';
import { createAction } from 'nango';

const InputSchema = z.object({});

const ProviderSettingsSchema = z
    .object({
        renewal_reminders: z.boolean(),
        status_after_retrying: z.string()
    })
    .passthrough();

const HttpErrorSchema = z
    .object({
        status: z.number().optional(),
        response: z
            .object({
                status: z.number().optional(),
                data: z.object({ message: z.string().optional() }).passthrough().optional()
            })
            .passthrough()
            .optional()
    })
    .passthrough();

const OutputSchema = z
    .object({
        configured: z.boolean().describe('false when the business never saved settings; the values below are then the HitPay defaults.'),
        renewal_reminders: z.boolean().describe('Whether customers get an email reminder before each recurring charge. Default true.'),
        status_after_retrying: z
            .string()
            .describe('Status a recurring billing gets after its failed charge has been retried 7 times: canceled or inactive. Default inactive.')
    })
    .passthrough();

/** HitPay answers 404 {"message": "Subscription setting not found."} when the business has no settings yet. */
function isSettingsNotFound(error: unknown): boolean {
    const parsed = HttpErrorSchema.safeParse(error);
    if (!parsed.success) {
        return false;
    }
    const status = parsed.data.response?.status ?? parsed.data.status;
    const message = parsed.data.response?.data?.message ?? '';
    return status === 404 && /setting not found/i.test(message);
}

const action = createAction({
    description:
        'Get the business-wide HitPay recurring billing settings: whether customers receive renewal reminder emails, and which status (canceled or inactive) a subscription gets after its failed charge has been retried 7 times. Returns configured=false with the HitPay defaults (reminders on, inactive) when none were saved. Change them with upsert-recurring-billing-settings.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['payments:read'],

    exec: async (nango): Promise<z.infer<typeof OutputSchema>> => {
        // @allowTryCatch: a 404 here means the business has no saved settings, which is a normal state, not an error.
        try {
            // https://docs.hitpayapp.com/apis/overview — GET /v1/recurring-billing-settings
            const response = await nango.get({
                endpoint: '/v1/recurring-billing-settings',
                retries: 3
            });

            return { configured: true, ...ProviderSettingsSchema.parse(response.data) };
        } catch (error: unknown) {
            if (isSettingsNotFound(error)) {
                return { configured: false, renewal_reminders: true, status_after_retrying: 'inactive' };
            }
            throw error;
        }
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
