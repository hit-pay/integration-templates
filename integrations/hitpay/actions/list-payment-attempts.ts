import { z } from 'zod';
import { createAction } from 'nango';

import { toAmount } from '../helpers/amount.js';
import { buildQuery } from '../helpers/pagination.js';

const InputSchema = z.object({
    charge_id: z.string().describe('Charge ID (UUID), from list-charges or search-charges. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d'),
    status: z
        .enum(['succeeded', 'failed', 'pending', 'canceled', 'expired'])
        .optional()
        .describe('Only attempts with this outcome. expired = a pending attempt past its expiry.'),
    payment_method: z.string().max(32).optional().describe('Only attempts with this payment method code. Example: card')
});

const ProviderAttemptSchema = z
    .object({
        id: z.string(),
        amount: z.union([z.string(), z.number()]).nullable().optional()
    })
    .passthrough();

const ProviderResponseSchema = z.object({
    data: z.array(z.unknown())
});

const PaymentAttemptSchema = z
    .object({
        id: z.string().describe('Payment attempt ID (UUID). Use it with get-payment-attempt.'),
        charge_id: z.string().nullable().optional(),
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

const OutputSchema = z.object({
    items: z.array(PaymentAttemptSchema)
});

const action = createAction({
    description:
        'List the payment attempts of one HitPay charge, newest first: each try the customer made to pay (status succeeded, failed, pending, canceled or expired), payment method, amount in major units, card brand/last4, 3D Secure result and failure code and message. Use it to explain why a payment failed. Not paginated: returns at most the 100 latest attempts. Needs the charge ID from list-charges or search-charges.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['payments:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const params = buildQuery({
            status: input.status,
            payment_method: input.payment_method
        });

        // https://docs.hitpayapp.com/apis/overview — GET /v1/charges/{charge}/payment-attempts
        const response = await nango.get({
            endpoint: `/v1/charges/${encodeURIComponent(input.charge_id)}/payment-attempts`,
            ...(params !== undefined && { params }),
            retries: 3
        });

        const { data } = ProviderResponseSchema.parse(response.data);

        return {
            items: data.map((raw) => {
                const { amount, ...attempt } = ProviderAttemptSchema.parse(raw);
                return PaymentAttemptSchema.parse({ ...attempt, ...(amount !== undefined && { amount: toAmount(amount) ?? null }) });
            })
        };
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
