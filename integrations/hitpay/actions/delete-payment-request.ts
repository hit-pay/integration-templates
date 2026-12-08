import { z } from 'zod';
import { createAction } from 'nango';

const InputSchema = z.object({
    payment_request_id: z
        .string()
        .describe('Payment request ID (UUID), from list-payment-requests or create-payment-request. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d')
});

const ProviderDeleteSchema = z
    .object({
        success: z.boolean().optional(),
        error: z.string().optional()
    })
    .passthrough();

const OutputSchema = z.object({
    success: z.literal(true),
    payment_request_id: z.string()
});

const action = createAction({
    description:
        "Delete (cancel) a HitPay payment request so its checkout link can no longer be paid. If it is waiting on a card reader, the terminal payment is cancelled too. Completed requests and the business's default payment link cannot be deleted. Needs the payment request ID from list-payment-requests.",
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['payments:cancel'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — DELETE /v1/payment-requests/{payment_request}
        const response = await nango.delete({
            endpoint: `/v1/payment-requests/${encodeURIComponent(input.payment_request_id)}`,
            retries: 3
        });

        // HitPay answers 200 {success: false, error} instead of an error status for the default payment link.
        const result = ProviderDeleteSchema.safeParse(response.data);
        if (result.success && result.data.success === false) {
            throw new nango.ActionError({
                type: 'delete_failed',
                message: result.data.error ?? 'HitPay refused to delete the payment request.'
            });
        }

        return { success: true, payment_request_id: input.payment_request_id };
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
