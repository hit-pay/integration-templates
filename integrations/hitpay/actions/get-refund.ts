import { z } from 'zod';
import { createAction } from 'nango';

import { toAmount } from '../helpers/amount.js';

const InputSchema = z.object({
    refund_id: z.string().describe('Refund ID (UUID), from create-refund or refunds[].id of get-charge. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d')
});

const ProviderRefundSchema = z
    .object({
        id: z.string(),
        amount_refunded: z.union([z.string(), z.number()]).nullable().optional(),
        total_amount: z.union([z.string(), z.number()]).nullable().optional(),
        provider_fee: z.union([z.string(), z.number()]).nullable().optional()
    })
    .passthrough();

const OutputSchema = z
    .object({
        id: z.string().describe('Refund ID (UUID).'),
        payment_id: z.string().optional().describe('Charge ID (UUID) that was refunded, for get-charge.'),
        status: z.string().nullable().optional().describe('pending, succeeded, failed or reverted.'),
        amount_refunded: z.number().nullable().optional().describe('Amount of this refund in major units. Example: 12.5'),
        total_amount: z.number().nullable().optional().describe('Original charge amount in major units.'),
        currency: z.string().optional().describe('Lowercase currency. Example: sgd'),
        payment_method: z.string().nullable().optional(),
        provider_fee: z.number().nullable().optional().describe('Fee the payment provider kept, in major units of provider_fee_currency.'),
        provider_fee_currency: z.string().nullable().optional(),
        refunded_by: z.string().nullable().optional().describe('Name or email of the user who made the refund.'),
        refunded_at: z.string().nullable().optional().describe('ISO 8601 UTC. Example: 2026-12-08T02:00:00.000000Z'),
        created_at: z.string().nullable().optional()
    })
    .passthrough();

const action = createAction({
    description:
        'Get one HitPay refund by ID: status (pending, succeeded, failed, reverted), amount refunded and original charge amount in major units, currency, payment method, provider fee and who made it. Use it to check whether a refund has completed. Needs the refund ID from create-refund or refunds[].id of get-charge (a voided charge has no refund record; use get-charge for it).',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['payments:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — GET /v1/refunds/{refund}
        const response = await nango.get({
            endpoint: `/v1/refunds/${encodeURIComponent(input.refund_id)}`,
            retries: 3
        });

        const { amount_refunded, total_amount, provider_fee, ...refund } = ProviderRefundSchema.parse(response.data);

        return OutputSchema.parse({
            ...refund,
            ...(amount_refunded !== undefined && { amount_refunded: toAmount(amount_refunded) ?? null }),
            ...(total_amount !== undefined && { total_amount: toAmount(total_amount) ?? null }),
            ...(provider_fee !== undefined && { provider_fee: toAmount(provider_fee) ?? null })
        });
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
