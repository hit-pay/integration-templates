import { z } from 'zod';
import { createAction } from 'nango';

import { idempotencyHeaders, IdempotencyKeyInput } from '../helpers/idempotency.js';

const InputSchema = z.object({
    renewal_reminders: z.boolean().optional().describe('Send customers an email reminder before each recurring charge.'),
    status_after_retrying: z
        .enum(['canceled', 'inactive'])
        .optional()
        .describe('Status a recurring billing gets after its failed charge has been retried 7 times.'),
    ...IdempotencyKeyInput
});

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
        renewal_reminders: z.boolean().describe('Whether customers get an email reminder before each recurring charge.'),
        status_after_retrying: z.string().describe('Status a recurring billing gets after its failed charge has been retried 7 times: canceled or inactive.')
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
        'Create or change the business-wide HitPay recurring billing settings: renewal reminder emails to customers and the status (canceled or inactive) a subscription gets after its failed charge has been retried 7 times. Pass only what you want to change; the other value is kept (or the HitPay default: reminders on, inactive). Applies to all recurring billings of the business.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['payments:read', 'payments:create'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const { idempotency_key, renewal_reminders, status_after_retrying } = input;

        if (renewal_reminders === undefined && status_after_retrying === undefined) {
            throw new nango.ActionError({
                type: 'invalid_input',
                message: 'Pass renewal_reminders, status_after_retrying or both.'
            });
        }

        // HitPay requires both fields on every write, so read the current values (or defaults) first.
        let current: z.infer<typeof ProviderSettingsSchema> = { renewal_reminders: true, status_after_retrying: 'inactive' };
        // @allowTryCatch: a 404 here means the business has no saved settings yet; the defaults are used.
        try {
            // https://docs.hitpayapp.com/apis/overview — GET /v1/recurring-billing-settings
            const response = await nango.get({
                endpoint: '/v1/recurring-billing-settings',
                retries: 3
            });
            current = ProviderSettingsSchema.parse(response.data);
        } catch (error: unknown) {
            if (!isSettingsNotFound(error)) {
                throw error;
            }
        }

        // PUT creates the settings when none exist and updates them otherwise (POST would add a second row).
        // https://docs.hitpayapp.com/apis/overview — PUT /v1/recurring-billing-settings
        const response = await nango.put({
            endpoint: '/v1/recurring-billing-settings',
            data: {
                renewal_reminders: renewal_reminders ?? current.renewal_reminders,
                status_after_retrying: status_after_retrying ?? current.status_after_retrying
            },
            headers: idempotencyHeaders(idempotency_key),
            retries: 3
        });

        return OutputSchema.parse(response.data);
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
