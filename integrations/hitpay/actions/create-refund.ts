import { z } from 'zod';
import { createAction } from 'nango';

import { toAmount } from '../helpers/amount.js';
import { idempotencyHeaders, IdempotencyKeyInput } from '../helpers/idempotency.js';

const InputSchema = z.object({
    payment_id: z
        .string()
        .describe(
            'Charge ID (UUID) to refund, from list-charges, search-charges or payments[].id of get-payment-request. Not the payment request ID. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d'
        ),
    amount: z
        .number()
        .optional()
        .describe(
            'Amount to refund in major units, e.g. 12.5 (0.3-99999999.99 except for cash). Omit for a full refund of the remaining balance. Must not exceed what is left to refund.'
        ),
    webhook: z.string().max(1028).optional().describe('URL HitPay calls when the refund completes. Defaults to the business refund webhook setting.'),
    send_email: z.boolean().optional().describe('true = email a refund notification to email, or to the customer email on the charge.'),
    email: z.string().optional().describe('Email address for the refund notification when send_email is true.'),
    ...IdempotencyKeyInput
});

const ProviderRefundSchema = z
    .object({
        id: z.string(),
        payment_id: z.string(),
        amount_refunded: z.union([z.string(), z.number()]).nullable().optional(),
        total_amount: z.union([z.string(), z.number()]).nullable().optional(),
        provider_fee: z.union([z.string(), z.number()]).nullable().optional()
    })
    .passthrough();

const OutputSchema = z
    .object({
        id: z.string().describe('Refund ID (UUID) for get-refund. When voided is true this is the charge ID instead.'),
        voided: z
            .boolean()
            .describe(
                'true when HitPay answered with the charge instead of a refund record: an uncaptured delayed-capture charge was voided, or (rarely) no refund record was created. get-refund cannot read it then; use get-charge to see the charge status.'
            ),
        payment_id: z.string().describe('Charge ID (UUID) that was refunded.'),
        status: z.string().nullable().optional().describe('pending, succeeded, failed or reverted.'),
        amount_refunded: z.number().nullable().optional().describe('Amount refunded in major units. Example: 12.5'),
        total_amount: z.number().nullable().optional().describe('Original charge amount in major units.'),
        currency: z.string().optional().describe('Lowercase currency. Example: sgd'),
        payment_method: z.string().nullable().optional(),
        provider_fee: z.number().nullable().optional().describe('Fee the payment provider kept, in major units of provider_fee_currency.'),
        provider_fee_currency: z.string().nullable().optional(),
        refunded_by: z.string().nullable().optional(),
        refunded_at: z.string().nullable().optional(),
        created_at: z.string().nullable().optional().describe('ISO 8601 UTC for a refund; Y-m-d\\TH:i:s without offset when voided.')
    })
    .passthrough();

const action = createAction({
    description:
        'Refund a HitPay charge, fully or partly. payment_id is the CHARGE ID (from list-charges, search-charges or payments[].id of get-payment-request), not the payment request ID. Omit amount for a full refund. Only succeeded charges can be refunded; check can_refund and supports_partial_refund with get-charge first. Moves money back to the customer and cannot be undone; optionally emails the customer (send_email) and calls a webhook. A delayed-capture charge that is not captured yet is voided instead (full amount only): the output then has voided: true and id is the charge ID.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['payments:refund'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const { idempotency_key, ...fields } = input;
        const data = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));

        // https://docs.hitpayapp.com/apis/overview — POST /v1/refunds
        const response = await nango.post({
            endpoint: '/v1/refunds',
            data,
            headers: idempotencyHeaders(idempotency_key),
            retries: 3
        });

        const { amount_refunded, total_amount, provider_fee, ...refund } = ProviderRefundSchema.parse(response.data);

        return OutputSchema.parse({
            ...refund,
            // A void (VoidCharge resource) reuses the charge ID as its id.
            voided: refund.id === refund.payment_id,
            ...(amount_refunded !== undefined && { amount_refunded: toAmount(amount_refunded) ?? null }),
            ...(total_amount !== undefined && { total_amount: toAmount(total_amount) ?? null }),
            ...(provider_fee !== undefined && { provider_fee: toAmount(provider_fee) ?? null })
        });
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
