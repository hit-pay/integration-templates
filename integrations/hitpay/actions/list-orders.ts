import { z } from 'zod';
import { createAction } from 'nango';

import { toAmount } from '../helpers/amount.js';
import { buildQuery, pageInfo, PageInfoSchema, PagePaginatedSchema } from '../helpers/pagination.js';

const InputSchema = z.object({
    page: z.number().int().min(1).optional().describe('Page number, starting at 1. Use next_page from the previous response.'),
    per_page: z.number().int().min(1).max(100).optional().describe('Orders per page, 1-100. Default 25.'),
    statuses: z
        .array(z.enum(['completed', 'pending', 'sent', 'draft', 'expired', 'canceled']))
        .max(10)
        .optional()
        .describe(
            'Filter by status. pending = requires_business_action (paid, awaiting fulfilment), sent = requires_customer_action. When omitted HitPay returns only completed, pending, expired and canceled orders: draft and sent orders (including orders just made with create-order) are hidden unless you ask for them, e.g. ["draft"].'
        ),
    channels: z
        .array(z.enum(['point_of_sale', 'quick_sale', 'store_checkout']))
        .max(10)
        .optional()
        .describe('Filter by sales channel. store_checkout = online store orders.'),
    keywords: z
        .string()
        .max(100)
        .optional()
        .describe(
            'Search. A number matches the amount, a date (YYYY-MM-DD or YYYY-MM-DD HH:mm) matches the creation date, a UUID matches the order ID, anything else matches remark or customer name (first 3 words).'
        ),
    date_from: z.string().optional().describe('Only orders created on or after this day (business time). Format YYYY-MM-DD. Example: 2026-12-01'),
    date_to: z.string().optional().describe('Only orders created on or before this day. Format YYYY-MM-DD. Must be later than date_from.'),
    online_store: z
        .boolean()
        .optional()
        .describe('true = only online store (store_checkout) orders that have a succeeded, refunded, canceled or failed charge.'),
    version: z.enum(['1.0', '2.0']).optional().describe('Only orders of this order version.'),
    with: z
        .array(z.enum(['charges', 'customer']))
        .optional()
        .describe('Relations to include. "charges" fills charges[] on each order; otherwise charges is empty.')
});

const RawAmountSchema = z.union([z.number(), z.string()]).nullable().optional();

const ProviderOrderSchema = z
    .object({
        id: z.string(),
        amount: RawAmountSchema,
        subtotal: RawAmountSchema,
        line_items_total: RawAmountSchema,
        line_item_price: RawAmountSchema,
        line_item_tax_amount: RawAmountSchema,
        line_item_discount_amount: RawAmountSchema,
        order_discount_amount: RawAmountSchema,
        additional_discount_amount: RawAmountSchema,
        total_discount_amount: RawAmountSchema,
        total_coupon_amount: RawAmountSchema,
        shipping_amount: RawAmountSchema,
        checkout_currency_amount: RawAmountSchema
    })
    .passthrough();

const AmountSchema = z.number().optional();

const OrderSchema = z
    .object({
        id: z.string().describe('Order ID (UUID).'),
        order_display_number: z.number().optional().describe('Human-readable order number shown in the dashboard.'),
        channel: z.string().optional().describe('point_of_sale, quick_sale, self_serve, store_checkout, link_sent ...'),
        version: z.string().nullable().optional().describe('1.0 or 2.0'),
        status: z
            .string()
            .describe(
                'draft, requires_point_of_sales_action, requires_payment_method, requires_customer_action, requires_business_action, completed, expired or canceled'
            ),
        payment_status: z.string().nullable().optional().describe('paid, awaiting_payment, refunded, partially_refunded or canceled'),
        fulfilment_status: z.string().nullable().optional().describe('payment_in_progress, pending, completed or canceled'),
        currency: z.string().describe('Lowercase currency. Example: sgd'),
        amount: AmountSchema.describe('Order total in major units. Example: 12.5'),
        subtotal: AmountSchema.describe('Subtotal in major units.'),
        line_items_total: AmountSchema,
        line_item_price: AmountSchema,
        line_item_tax_amount: AmountSchema,
        line_item_discount_amount: AmountSchema,
        order_discount_amount: AmountSchema,
        additional_discount_amount: AmountSchema.describe('Manual order discount in major units.'),
        total_discount_amount: AmountSchema,
        total_coupon_amount: AmountSchema,
        shipping_amount: AmountSchema,
        checkout_currency_amount: AmountSchema,
        customer_id: z.string().nullable().optional().describe('Customer ID (UUID).'),
        customer: z
            .object({
                name: z.string().nullable().optional(),
                email: z.string().nullable().optional(),
                phone_number: z.string().nullable().optional()
            })
            .passthrough()
            .nullable()
            .optional(),
        location_id: z.string().nullable().optional().describe('Business location ID (UUID).'),
        remark: z.string().nullable().optional(),
        line_items: z.array(z.unknown()).optional(),
        charges: z.array(z.unknown()).optional(),
        created_at: z.string().optional().describe('ISO 8601 with offset. Example: 2026-12-08T10:00:00+08:00'),
        updated_at: z.string().optional(),
        closed_at: z.string().nullable().optional()
    })
    .passthrough();

const OutputSchema = z.object({
    items: z.array(OrderSchema),
    ...PageInfoSchema
});

function toOrder(raw: unknown): z.infer<typeof OrderSchema> {
    const order = ProviderOrderSchema.parse(raw);
    return OrderSchema.parse({
        ...order,
        amount: toAmount(order.amount),
        subtotal: toAmount(order.subtotal),
        line_items_total: toAmount(order.line_items_total),
        line_item_price: toAmount(order.line_item_price),
        line_item_tax_amount: toAmount(order.line_item_tax_amount),
        line_item_discount_amount: toAmount(order.line_item_discount_amount),
        order_discount_amount: toAmount(order.order_discount_amount),
        additional_discount_amount: toAmount(order.additional_discount_amount),
        total_discount_amount: toAmount(order.total_discount_amount),
        total_coupon_amount: toAmount(order.total_coupon_amount),
        shipping_amount: toAmount(order.shipping_amount),
        checkout_currency_amount: toAmount(order.checkout_currency_amount)
    });
}

const action = createAction({
    description:
        'List HitPay orders (POS, quick sale, online store), newest first, with page-based pagination. Filters: statuses, channels, keywords, creation date range, online store only, order version. By default draft and sent orders are excluded, so orders just made with create-order only appear with statuses ["draft"]; orders waiting at the POS (requires_point_of_sales_action / requires_payment_method) cannot be listed. Amounts are numbers in major units. Use get-order for one order.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const params = buildQuery({
            page: input.page,
            per_page: input.per_page,
            statuses: input.statuses,
            channels: input.channels,
            keywords: input.keywords,
            dateFrom: input.date_from,
            dateTo: input.date_to,
            online_store: input.online_store,
            version: input.version,
            with: input.with
        });

        // https://docs.hitpayapp.com/apis/overview — GET /v1/orders
        const response = await nango.get({
            endpoint: '/v1/orders',
            ...(params !== undefined && { params }),
            retries: 3
        });

        const page = PagePaginatedSchema.parse(response.data);

        return {
            items: page.data.map(toOrder),
            ...pageInfo(page.meta)
        };
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
