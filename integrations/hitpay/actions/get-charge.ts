import { z } from 'zod';
import { createAction } from 'nango';

import { toAmount } from '../helpers/amount.js';

const InputSchema = z.object({
    charge_id: z
        .string()
        .describe('Charge ID (UUID), from list-charges, search-charges or payments[].id of get-payment-request. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d')
});

const ProviderAmount = z.union([z.string(), z.number()]).nullable().optional();

const ProviderChargeSchema = z
    .object({
        id: z.string(),
        amount: ProviderAmount,
        home_currency_amount: ProviderAmount,
        amount_without_fees: ProviderAmount,
        refunded_amount: ProviderAmount,
        fixed_fee: ProviderAmount,
        discount_fee: ProviderAmount,
        admin_fee_amount: ProviderAmount
    })
    .passthrough();

const AMOUNT_FIELDS: ('amount' | 'home_currency_amount' | 'amount_without_fees' | 'refunded_amount' | 'fixed_fee' | 'discount_fee' | 'admin_fee_amount')[] = [
    'amount',
    'home_currency_amount',
    'amount_without_fees',
    'refunded_amount',
    'fixed_fee',
    'discount_fee',
    'admin_fee_amount'
];

const OutputSchema = z
    .object({
        id: z.string().describe('Charge ID (UUID).'),
        status: z
            .string()
            .optional()
            .describe(
                'succeeded, succeeded_manually, partially_refunded, refunded, void, failed, canceled, pending, requires_payment_method or requires_customer_action.'
            ),
        currency: z.string().optional().describe('Currency the customer paid in, lowercase. Example: sgd'),
        amount: z.number().nullable().optional().describe('Amount paid in major units. Example: 12.5'),
        refunded_amount: z.number().nullable().optional().describe('Total refunded so far, in major units of currency.'),
        home_currency: z.string().nullable().optional().describe('Business settlement currency, lowercase.'),
        home_currency_amount: z.number().nullable().optional().describe('Amount in the home currency, in major units.'),
        amount_without_fees: z.number().nullable().optional().describe('Net amount after fees, in the home currency, in major units.'),
        fixed_fee: z.number().nullable().optional().describe('Fixed fee in the home currency, in major units.'),
        discount_fee: z.number().nullable().optional().describe('Percentage fee in the home currency, in major units.'),
        admin_fee_amount: z.number().nullable().optional().describe('Admin fee charged to the customer, in major units of currency.'),
        can_refund: z.boolean().optional().describe('Whether the charge can be refunded now with create-refund.'),
        refund_available: z.boolean().optional(),
        supports_partial_refund: z.boolean().optional().describe('false = only a full refund is possible.'),
        refund_blocked_message: z.string().nullable().optional().describe('Why a refund is not possible, when it is not.'),
        was_delayed: z.boolean().optional().describe('true = delayed-capture (authorise now, capture later) charge.'),
        is_captured: z.boolean().optional().describe('false = the authorised amount is not captured yet; create-refund voids it instead of refunding.'),
        payment_method: z.object({ name: z.string().nullable().optional() }).passthrough().optional(),
        customer_id: z.string().nullable().optional(),
        customer: z.object({}).passthrough().nullable().optional(),
        payment_request_id: z.string().nullable().optional(),
        order_reference_number: z.string().nullable().optional(),
        payment_reference_number: z.string().nullable().optional(),
        target_id: z.string().nullable().optional().describe('ID of the record the charge pays for (order, invoice, recurring billing ...).'),
        target_type: z.string().nullable().optional(),
        channel: z.string().nullable().optional(),
        remark: z.string().nullable().optional(),
        refunds: z
            .array(z.object({ id: z.string(), status: z.string().nullable().optional() }).passthrough())
            .optional()
            .describe('Refunds of this charge, including pending and failed ones. id works with get-refund.'),
        closed_at: z.string().nullable().optional().describe('When the charge was paid, ISO 8601 with offset. Example: 2026-12-08T10:00:00+08:00'),
        refunded_at: z.string().nullable().optional(),
        created_at: z.string().optional(),
        updated_at: z.string().optional()
    })
    .passthrough();

const action = createAction({
    description:
        'Get one HitPay charge (a completed or attempted payment) by ID with full detail: status, amounts in major units, fees and net, refunded amount, whether it can be refunded (can_refund, supports_partial_refund), payment method, customer, linked payment request and target record, refunds and fee breakdown. Use it before create-refund. Needs the charge ID from list-charges, search-charges or payments[].id of get-payment-request.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['payments:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — GET /v1/charges/{charge}
        const response = await nango.get({
            endpoint: `/v1/charges/${encodeURIComponent(input.charge_id)}`,
            retries: 3
        });

        const charge = ProviderChargeSchema.parse(response.data);
        const amounts = Object.fromEntries(AMOUNT_FIELDS.filter((key) => charge[key] !== undefined).map((key) => [key, toAmount(charge[key]) ?? null]));

        return OutputSchema.parse({ ...charge, ...amounts });
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
