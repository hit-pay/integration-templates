import { z } from 'zod';
import { createAction } from 'nango';

import { toAmount } from '../helpers/amount.js';
import { buildQuery, pageInfo, PageInfoSchema, PagePaginatedSchema } from '../helpers/pagination.js';

// Charge statuses accepted by HitPay's statuses[] filter.
const ChargeStatusSchema = z.enum([
    'succeeded',
    'succeeded_manually',
    'partially_refunded',
    'refunded',
    'void',
    'failed',
    'canceled',
    'pending',
    'requires_payment_method',
    'requires_customer_action'
]);

// Channels accepted by HitPay's channel filter.
const ChannelSchema = z.enum([
    'point_of_sale',
    'api_custom',
    'shopify',
    'woocommerce',
    'api_prestashop',
    'api_magento',
    'api_xero',
    'api_platform',
    'api_quickbooks',
    'api_ecwid',
    'api_opencart',
    'api_link',
    'invoice',
    'api_invoice',
    'api_rest_invoice',
    'api_mobile_invoice',
    'api_woocomm',
    'api_shopify',
    'api_wix',
    'api_store',
    'api_google_forms',
    'api_whcms',
    'api_odoo',
    'api_givewp',
    'recurring_billing',
    'api_cal'
]);

const InputSchema = z.object({
    keywords: z
        .string()
        .min(1)
        .max(100)
        .optional()
        .describe(
            'Free-text search over amount, customer name, customer email, remark and order number. A UUID matches the charge ID, the linked record ID or the payment request ID exactly. Example: "jane@example.com"'
        ),
    remark: z.string().min(1).max(255).optional().describe('Free-text search on the charge remark. Used only when keywords is not given. Example: "table 12"'),
    page: z.number().int().min(1).optional().describe('Page number, starting at 1. Use next_page from the previous response.'),
    per_page: z.number().int().min(1).max(100).optional().describe('Charges per page, 1-100. Default 20.'),
    status: z
        .enum(['succeeded', 'refunded', 'failed'])
        .optional()
        .describe(
            'Exact status. Ignored when statuses is given. Without status or statuses HitPay returns succeeded, succeeded_manually, partially_refunded, refunded and void charges.'
        ),
    statuses: z
        .array(ChargeStatusSchema)
        .max(10)
        .optional()
        .describe('Exact charge statuses to include (max 10). Example: ["succeeded", "partially_refunded"]'),
    location_ids: z.array(z.string()).max(10).optional().describe('Business location IDs (UUIDs), from list-locations. Max 10.'),
    user_ids: z.array(z.string()).max(10).optional().describe('Staff user IDs (UUIDs) who took the payment, as in a charge executor.id. Max 10.'),
    date_from: z.string().optional().describe('Paid on or after this day, Y-m-d (filters closed_at). Example: 2026-12-01'),
    date_to: z.string().optional().describe('Paid on or before this day, Y-m-d. Cannot be after today. Example: 2026-12-08'),
    amount_from: z.number().min(0).optional().describe('Minimum charge amount in major units, e.g. 12.5.'),
    amount_to: z.number().min(0).optional().describe('Maximum charge amount in major units, e.g. 100.'),
    payment_methods: z.array(z.string()).optional().describe('Payment method codes, as in a charge payment_method.name. Example: ["card", "paynow_online"]'),
    payment_request_id: z.string().optional().describe('Only charges paid through this payment request (UUID), from list-payment-requests.'),
    relatable: z
        .string()
        .optional()
        .describe(
            'Charges linked to a record, as "<type>:<uuid>" or "<type>:<uuid>,<uuid>" (max 20 IDs). Example: "invoice:9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d"'
        ),
    channel: ChannelSchema.optional().describe('Sales channel the charge came from. Example: point_of_sale, api_custom, invoice, api_store')
});

const ProviderAmount = z.union([z.string(), z.number()]).nullable().optional();

const ProviderChargeSchema = z
    .object({
        id: z.string(),
        amount: ProviderAmount,
        home_currency_amount: ProviderAmount,
        fixed_fee: ProviderAmount,
        discount_fee: ProviderAmount,
        net_amount: ProviderAmount
    })
    .passthrough();

const AMOUNT_FIELDS: ('amount' | 'home_currency_amount' | 'fixed_fee' | 'discount_fee' | 'net_amount')[] = [
    'amount',
    'home_currency_amount',
    'fixed_fee',
    'discount_fee',
    'net_amount'
];

const ChargeSchema = z
    .object({
        id: z.string().describe('Charge ID (UUID). Use it with get-charge, list-payment-attempts and create-refund (as payment_id).'),
        status: z
            .string()
            .optional()
            .describe(`One of: ${ChargeStatusSchema.options.join(', ')}.`),
        currency: z.string().optional().describe('Currency the customer paid in, lowercase. Example: sgd'),
        amount: z.number().nullable().optional().describe('Amount paid in major units. Example: 12.5'),
        home_currency: z.string().nullable().optional().describe('Business settlement currency, lowercase.'),
        home_currency_amount: z.number().nullable().optional().describe('Amount in the home currency, in major units.'),
        fixed_fee: z.number().nullable().optional().describe('Fixed fee in the home currency, in major units.'),
        discount_fee: z.number().nullable().optional().describe('Percentage fee in the home currency, in major units.'),
        net_amount: z.number().nullable().optional().describe('Amount after fees, in the home currency, in major units.'),
        payment_method: z.object({ name: z.string().nullable().optional() }).passthrough().optional(),
        customer_id: z.string().nullable().optional(),
        customer: z.object({}).passthrough().nullable().optional(),
        payment_request_id: z.string().nullable().optional(),
        order_reference_number: z.string().nullable().optional(),
        payment_reference_number: z.string().nullable().optional(),
        channel: z.string().nullable().optional(),
        remark: z.string().nullable().optional(),
        metadata: z.record(z.string(), z.unknown()).optional(),
        closed_at: z.string().nullable().optional().describe('When the charge was paid, ISO 8601 with offset. Example: 2026-12-08T10:00:00+08:00'),
        created_at: z.string().nullable().optional(),
        updated_at: z.string().nullable().optional()
    })
    .passthrough();

const OutputSchema = z.object({
    items: z.array(ChargeSchema),
    ...PageInfoSchema
});

function normalizeCharge(raw: unknown): z.infer<typeof ChargeSchema> {
    const charge = ProviderChargeSchema.parse(raw);
    const amounts = Object.fromEntries(AMOUNT_FIELDS.filter((key) => charge[key] !== undefined).map((key) => [key, toAmount(charge[key]) ?? null]));

    return ChargeSchema.parse({ ...charge, ...amounts });
}

const action = createAction({
    description:
        'Search HitPay charges (completed payments) by free text: keywords (amount, customer name, customer email, remark, order number, or an exact charge / payment request UUID) or remark. Results are ordered by paid time, newest first, with page-based pagination, and can be narrowed by status, date range, amount range, payment method, channel, location, staff or payment request. Needs keywords or remark; to list or filter without free text (including by customer, refunded or payout) use list-charges. Amounts are in major units.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['payments:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        if (input.keywords === undefined && input.remark === undefined) {
            throw new nango.ActionError({
                type: 'invalid_input',
                message: 'keywords or remark is required. Use list-charges to list charges without a search term.'
            });
        }

        const params = buildQuery({
            keywords: input.keywords,
            remark: input.remark,
            page: input.page,
            per_page: input.per_page,
            status: input.status,
            statuses: input.statuses,
            location_ids: input.location_ids,
            user_ids: input.user_ids,
            date_from: input.date_from,
            date_to: input.date_to,
            amount_from: input.amount_from,
            amount_to: input.amount_to,
            payment_methods: input.payment_methods,
            payment_request_id: input.payment_request_id,
            relatable: input.relatable,
            channel: input.channel
        });

        // https://docs.hitpayapp.com/apis/overview — GET /v1/charges (keywords or remark switches it to search)
        const response = await nango.get({
            endpoint: '/v1/charges',
            ...(params !== undefined && { params }),
            retries: 3
        });

        const page = PagePaginatedSchema.parse(response.data);

        return {
            items: page.data.map(normalizeCharge),
            ...pageInfo(page.meta)
        };
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
