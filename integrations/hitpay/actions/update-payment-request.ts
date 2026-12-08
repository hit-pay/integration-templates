import { z } from 'zod';
import { createAction } from 'nango';

import { toAmount } from '../helpers/amount.js';
import { idempotencyHeaders, IdempotencyKeyInput } from '../helpers/idempotency.js';

const AddressSchema = z.object({
    line1: z.string().max(100),
    line2: z.string().max(100).nullable().optional(),
    city: z.string().max(100),
    state: z.string().max(100).optional().describe('Required for countries that have states.'),
    country: z.string().max(100).describe('Two-letter country code. Example: sg'),
    postal_code: z.string().max(15).nullable().optional().describe('Required for countries that use postal codes.')
});

const LineItemSchema = z.object({
    id: z.string().max(36).describe('Your item ID: letters, digits and dashes.'),
    name: z.string().max(100),
    description: z.string().max(1000),
    price: z.number().min(0).describe('Unit price in major units. Example: 12.5'),
    quantity: z.number().int().min(1),
    sku: z.string().describe('Letters, digits, dashes and underscores.'),
    category: z.string().max(100),
    url: z.string().url().describe('Product page URL.')
});

const InputSchema = z.object({
    payment_request_id: z
        .string()
        .describe('Payment request ID (UUID), from list-payment-requests or create-payment-request. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d'),
    currency: z.string().max(3).optional().describe('Three-letter currency code. Omit to keep the current currency. Example: sgd'),
    amount: z
        .number()
        .min(0.3)
        .max(999999999.99)
        .optional()
        .describe('New amount in major units, e.g. 12.5 (max 2 decimals; no decimals for JPY, IDR, KRW...). Omit to keep the current amount.'),
    is_currency_editable: z.boolean().optional().describe('Let the customer pay in another currency at checkout.'),
    name: z.string().max(255).nullable().optional().describe('Customer name. null clears it.'),
    email: z.string().nullable().optional().describe('Customer email. null clears it.'),
    phone: z.string().max(15).nullable().optional().describe('Customer phone. null clears it.'),
    purpose: z.string().max(255).nullable().optional().describe('What the payment is for. null clears it.'),
    reference_number: z.string().max(255).nullable().optional().describe('Your own reference. null clears it.'),
    payment_methods: z
        .array(z.string())
        .optional()
        .describe('Replace the payment method codes offered, e.g. ["paynow_online", "card"]. Must be enabled for the business and currency.'),
    redirect_url: z.string().url().max(1028).nullable().optional().describe('URL the customer is sent to after paying. null clears it.'),
    webhook: z.string().url().max(1028).nullable().optional().describe('URL HitPay POSTs to when the payment completes. null clears it.'),
    allow_repeated_payments: z.boolean().optional().describe('Keep the link payable after the first payment (reusable link).'),
    expiry_date: z
        .string()
        .nullable()
        .optional()
        .describe('New expiry in the business time zone, format "Y-m-d H:i:s", in the future. Example: 2026-12-31 23:59:59. null removes the expiry.'),
    send_email: z.boolean().optional().describe('Email the customer a receipt after a successful payment. Omit to keep the current setting.'),
    send_sms: z.boolean().optional().describe('SMS the customer after a successful payment. Omit to keep the current setting.'),
    add_admin_fee: z.boolean().optional().describe('Add the business admin fee on top of the amount.'),
    address: AddressSchema.optional().describe('Replace the customer address.'),
    line_items: z.array(LineItemSchema).min(1).optional().describe('Replace the itemised breakdown.'),
    wifi_terminal_id: z
        .string()
        .max(64)
        .optional()
        .describe(
            'Card reader terminal ID. HitPay clears it on update unless payment_methods includes wifi_card_reader, so pass both to keep a card-reader request.'
        ),
    business_location_id: z.string().uuid().nullable().optional().describe('Active business location ID (UUID), from list-locations. null removes it.'),
    channel: z.string().optional().describe('HitPay integration channel tag. Leave unset unless told otherwise.'),
    metadata: z
        .record(z.string().max(40), z.string().max(500).nullable())
        .optional()
        .describe(
            'Metadata keys to set (merged into existing metadata, max 20 keys in total). A null value deletes that key. Example: {"order_id": "1234", "old_key": null}'
        ),
    ...IdempotencyKeyInput
});

const ProviderPaymentRequestSchema = z
    .object({
        id: z.string(),
        currency: z.string().optional(),
        amount: z.union([z.string(), z.number()]).nullable().optional(),
        send_email: z.boolean().optional(),
        send_sms: z.boolean().optional(),
        platform_commission_amount: z.union([z.string(), z.number()]).nullable().optional()
    })
    .passthrough();

const OutputSchema = z
    .object({
        id: z.string().describe('Payment request ID (UUID).'),
        url: z.string().optional().describe('Checkout link to send to the customer.'),
        status: z.string().optional().describe('pending, completed, failed, expired or canceled.'),
        amount: z.number().optional().describe('Amount in major units. 0 when the customer enters the amount.'),
        currency: z.string().optional().describe('Lowercase currency. Example: sgd'),
        name: z.string().nullable().optional(),
        email: z.string().nullable().optional(),
        phone: z.string().nullable().optional(),
        purpose: z.string().nullable().optional(),
        reference_number: z.string().nullable().optional(),
        payment_methods: z.array(z.string()).nullable().optional(),
        redirect_url: z.string().nullable().optional(),
        webhook: z.string().nullable().optional(),
        allow_repeated_payments: z.boolean().optional(),
        send_email: z.boolean().optional(),
        send_sms: z.boolean().optional(),
        expiry_date: z.string().nullable().optional().describe('Y-m-d\\TH:i:s in the business time zone, without offset. Example: 2026-12-31T23:59:59'),
        business_location_id: z.string().nullable().optional(),
        metadata: z.record(z.string(), z.string().nullable()).optional(),
        platform_commission_amount: z.number().optional().describe('Platform commission in major units, for platform payment requests.'),
        created_at: z.string().optional().describe('Y-m-d\\TH:i:s without offset. Example: 2026-12-08T10:00:00'),
        updated_at: z.string().optional()
    })
    .passthrough();

const action = createAction({
    description:
        'Update a HitPay payment request that is not completed yet: amount, currency, customer details, payment methods, expiry, webhook, redirect url, line items or metadata. Only the fields you pass change: HitPay requires currency on every update and resets the receipt settings when omitted, so this action reads the request first and resends its current currency, amount, send_email and send_sms. Completed requests cannot be updated (HitPay returns 400). Needs the payment request ID from list-payment-requests.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['payments:read', 'payments:create'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const { payment_request_id, idempotency_key, ...changes } = input;
        const endpoint = `/v1/payment-requests/${encodeURIComponent(payment_request_id)}`;

        // https://docs.hitpayapp.com/apis/overview — GET /v1/payment-requests/{payment_request}
        const current = ProviderPaymentRequestSchema.parse((await nango.get({ endpoint, retries: 3 })).data);

        // HitPay requires currency even on PATCH, and resets send_email/send_sms to false when they are omitted.
        // The amount is resent so it is validated against the (possibly new) currency; 0 means "customer enters the amount".
        const currentAmount = toAmount(current.amount);
        const preserved: Record<string, unknown> = {
            ...(current.currency !== undefined && { currency: current.currency }),
            ...(currentAmount !== undefined && currentAmount >= 0.3 && { amount: currentAmount }),
            ...(current.send_email !== undefined && { send_email: current.send_email }),
            ...(current.send_sms !== undefined && { send_sms: current.send_sms })
        };

        const data: Record<string, unknown> = {
            ...preserved,
            ...Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined))
        };

        // https://docs.hitpayapp.com/apis/overview — PATCH /v1/payment-requests/{payment_request}
        const response = await nango.patch({
            endpoint,
            data,
            headers: idempotencyHeaders(idempotency_key),
            retries: 3
        });

        const { amount, platform_commission_amount, ...paymentRequest } = ProviderPaymentRequestSchema.parse(response.data);
        const amountValue = toAmount(amount);
        const commission = toAmount(platform_commission_amount);

        return OutputSchema.parse({
            ...paymentRequest,
            ...(amountValue !== undefined && { amount: amountValue }),
            ...(commission !== undefined && { platform_commission_amount: commission })
        });
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
