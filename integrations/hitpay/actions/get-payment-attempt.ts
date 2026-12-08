import { z } from 'zod';
import { createAction } from 'nango';

import { toAmount } from '../helpers/amount.js';

const InputSchema = z.object({
    payment_attempt_id: z.string().describe('Payment attempt ID (UUID), from list-payment-attempts. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d')
});

const ProviderResponseSchema = z.object({
    data: z
        .object({
            id: z.string(),
            amount: z.union([z.string(), z.number()]).nullable().optional()
        })
        .passthrough()
});

const OutputSchema = z
    .object({
        id: z.string().describe('Payment attempt ID (UUID).'),
        charge_id: z.string().nullable().optional().describe('Charge the attempt belongs to, for get-charge.'),
        payment_request_id: z.string().nullable().optional(),
        status: z.string().optional().describe('succeeded, failed, pending, canceled or expired.'),
        payment_method: z.string().nullable().optional().describe('Payment method code. Example: card'),
        amount: z.number().nullable().optional().describe('Attempted amount in major units. Example: 12.5'),
        currency: z.string().nullable().optional().describe('Lowercase currency. Example: sgd'),
        card: z
            .object({
                brand: z.string().nullable().optional(),
                last4: z.string().nullable().optional(),
                country_code: z.string().nullable().optional(),
                funding: z.string().nullable().optional()
            })
            .passthrough()
            .nullable()
            .optional(),
        three_d_secure: z.object({}).passthrough().nullable().optional(),
        failure: z
            .object({ code: z.string(), message: z.string().optional() })
            .passthrough()
            .nullable()
            .optional()
            .describe('Why the attempt failed, when status is failed.'),
        client: z.object({ ip_country: z.string().nullable().optional() }).passthrough().optional(),
        created_at: z.string().nullable().optional().describe('ISO 8601 with offset. Example: 2026-12-08T10:00:00+08:00'),
        updated_at: z.string().nullable().optional()
    })
    .passthrough();

const action = createAction({
    description:
        'Get one payment attempt of a HitPay charge by ID: status (succeeded, failed, pending, canceled, expired), payment method, amount in major units, card brand/last4, 3D Secure result and failure code and message. Needs the payment attempt ID from list-payment-attempts.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['payments:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — GET /v1/payment-attempts/{payment_attempt}
        const response = await nango.get({
            endpoint: `/v1/payment-attempts/${encodeURIComponent(input.payment_attempt_id)}`,
            retries: 3
        });

        // HitPay wraps this resource in { data }, unlike most single resources.
        const { amount, ...attempt } = ProviderResponseSchema.parse(response.data).data;

        return OutputSchema.parse({ ...attempt, ...(amount !== undefined && { amount: toAmount(amount) ?? null }) });
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
