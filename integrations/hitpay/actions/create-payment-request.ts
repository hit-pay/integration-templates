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
    currency: z.string().max(3).describe('Three-letter currency code supported by the business. Example: sgd'),
    amount: z
        .number()
        .min(0.3)
        .max(999999999.99)
        .optional()
        .describe(
            'Amount in major units, e.g. 12.5 (max 2 decimals; no decimals for JPY, IDR, KRW...). Omit to let the customer enter the amount. Required with generate_qr or generate_direct_link.'
        ),
    is_currency_editable: z.boolean().optional().describe('Let the customer pay in another currency at checkout.'),
    name: z.string().max(255).optional().describe('Customer name.'),
    email: z.string().optional().describe('Customer email, prefilled at checkout and used for the receipt.'),
    phone: z.string().max(15).optional().describe('Customer phone.'),
    purpose: z.string().max(255).optional().describe('What the payment is for, shown to the customer.'),
    reference_number: z.string().max(255).optional().describe('Your own reference, e.g. an order number. Searchable in list-payment-requests.'),
    payment_methods: z
        .array(z.string())
        .optional()
        .describe(
            'Payment method codes to offer, e.g. ["paynow_online", "card"]. Must be enabled for the business and currency. Default: all available methods.'
        ),
    redirect_url: z.string().url().max(1028).optional().describe('URL the customer is sent to after paying. Required with generate_direct_link.'),
    webhook: z.string().url().max(1028).optional().describe('URL HitPay POSTs to when the payment completes.'),
    allow_repeated_payments: z.boolean().optional().describe('Keep the link payable after the first payment (reusable link). Default false.'),
    expiry_date: z
        .string()
        .optional()
        .describe('When the link expires, in the business time zone, format "Y-m-d H:i:s". Must be in the future. Example: 2026-12-31 23:59:59'),
    expires_after: z
        .string()
        .regex(/^\s*\d+\s+(mins|hours|days)\s*$/i)
        .optional()
        .describe('Relative expiry instead of expiry_date: "<n> mins|hours|days", minimum 5 mins. Example: "30 mins"'),
    send_email: z.boolean().optional().describe('Email the customer a receipt after a successful payment. Default false.'),
    send_sms: z.boolean().optional().describe('SMS the customer after a successful payment. Default false.'),
    add_admin_fee: z.boolean().optional().describe('Add the business admin fee on top of the amount.'),
    address: AddressSchema.optional().describe('Customer address.'),
    line_items: z.array(LineItemSchema).min(1).optional().describe('Itemised breakdown. The sum of price x quantity must equal amount.'),
    generate_qr: z
        .boolean()
        .optional()
        .describe(
            'Also create the charge and return a QR code in qr_code_data (for an in-person / embedded checkout). Needs amount and exactly one payment method that supports QR. Not with generate_direct_link.'
        ),
    generate_direct_link: z
        .boolean()
        .optional()
        .describe(
            'Also create the charge and return a provider deep link in direct_link (e.g. e-wallet app). Needs amount, redirect_url and exactly one payment method that supports it. Not with generate_qr.'
        ),
    wifi_terminal_id: z
        .string()
        .max(64)
        .optional()
        .describe('Card reader terminal ID, when payment_methods is ["wifi_card_reader"]. Defaults to the business terminal.'),
    staff_id: z.string().uuid().optional().describe('User ID (UUID) of the business staff member to attribute the payment to.'),
    business_location_id: z.string().uuid().optional().describe('Active business location ID (UUID), from list-locations.'),
    channel: z.string().optional().describe('HitPay integration channel tag. Default api_custom; leave unset unless told otherwise.'),
    metadata: z
        .record(z.string().max(40), z.string().max(500))
        .optional()
        .describe('Up to 20 string key-value pairs stored on the payment request and copied to its charges. Example: {"order_id": "1234"}'),
    ...IdempotencyKeyInput
});

const ProviderPaymentRequestSchema = z
    .object({
        id: z.string(),
        amount: z.union([z.string(), z.number()]).nullable().optional(),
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
        metadata: z.record(z.string(), z.string().nullable()).optional(),
        qr_code_data: z
            .object({ qr_code: z.string().nullable().optional() })
            .passthrough()
            .optional()
            .describe('Present with generate_qr: qr_code (QR content or image data), qr_image_mime, qr_code_expiry.'),
        direct_link: z
            .object({ direct_link_url: z.string().nullable().optional(), direct_link_app_url: z.string().nullable().optional() })
            .passthrough()
            .optional()
            .describe('Present with generate_direct_link: direct_link_url, direct_link_app_url, expiry_time.'),
        business_location_id: z.string().nullable().optional(),
        platform_commission_amount: z.number().optional().describe('Platform commission in major units, for platform payment requests.'),
        created_at: z.string().optional().describe('Y-m-d\\TH:i:s without offset. Example: 2026-12-08T10:00:00'),
        updated_at: z.string().optional()
    })
    .passthrough();

const action = createAction({
    description:
        'Create a HitPay payment request: a hosted checkout link (url) to send to a customer for a one-off or reusable payment. Set currency (and amount, or omit it to let the customer choose), optional customer details, payment methods, expiry, webhook, line items and metadata. With generate_qr or generate_direct_link it also creates the charge and returns a QR code or provider deep link. HitPay does not email the link itself; send_email/send_sms only send a receipt after payment.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['payments:create'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const { idempotency_key, ...fields } = input;
        const data = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));

        // https://docs.hitpayapp.com/apis/overview — POST /v1/payment-requests
        const response = await nango.post({
            endpoint: '/v1/payment-requests',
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
