import { z } from 'zod';
import { createAction } from 'nango';

import { toAmount } from '../helpers/amount.js';
import { idempotencyHeaders, IdempotencyKeyInput } from '../helpers/idempotency.js';

const InputSchema = z.object({
    recurring_billing_id: z
        .string()
        .describe(
            'Recurring billing ID (UUID), from list-recurring-billings. Must be active or retrying with a payment method linked (usually a save-payment-method billing).'
        ),
    amount: z.number().describe('Amount to charge now in major units, e.g. 12.5.'),
    currency: z.string().max(3).describe('3-letter currency of the charge. Example: sgd'),
    ...IdempotencyKeyInput
});

const ProviderChargeSchema = z
    .object({
        payment_id: z.string(),
        recurring_billing_id: z.string(),
        amount: z.union([z.number(), z.string()]).nullable().optional(),
        currency: z.string().optional(),
        status: z.string().optional()
    })
    .passthrough();

const OutputSchema = z
    .object({
        payment_id: z.string().describe('Charge ID (UUID) of the new payment, for get-charge and create-refund.'),
        recurring_billing_id: z.string().describe('Recurring billing ID (UUID).'),
        amount: z.number().optional().describe('Amount charged in major units.'),
        currency: z.string().optional().describe('Lowercase currency. Example: sgd'),
        status: z.string().optional().describe('Charge status, e.g. succeeded.')
    })
    .passthrough();

const action = createAction({
    description:
        "Charge a HitPay recurring billing's saved payment method now, for any amount, outside its schedule. Use it for save-payment-method billings (create-recurring-billing with save_payment_method) or one-off extra charges on an active subscription. Creates a real charge immediately; returns payment_id, the charge ID for get-charge and create-refund. Fails if the billing is not active or retrying, has no linked payment method, is completed, or the payment is declined.",
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['payments:create'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — POST /v1/charge/recurring-billing/{recurring_billing}
        const response = await nango.post({
            endpoint: `/v1/charge/recurring-billing/${encodeURIComponent(input.recurring_billing_id)}`,
            data: { amount: input.amount, currency: input.currency },
            headers: idempotencyHeaders(input.idempotency_key),
            retries: 3
        });

        const { amount, ...charge } = ProviderChargeSchema.parse(response.data);
        const amountValue = toAmount(amount);

        return OutputSchema.parse({
            ...charge,
            ...(amountValue !== undefined && { amount: amountValue })
        });
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
