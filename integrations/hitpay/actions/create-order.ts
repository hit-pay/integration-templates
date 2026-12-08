import { z } from 'zod';
import { createAction } from 'nango';

import { toAmount } from '../helpers/amount.js';
import { idempotencyHeaders, IdempotencyKeyInput } from '../helpers/idempotency.js';

const InputSchema = z.object({
    channel: z
        .enum(['point_of_sale', 'quick_sale', 'self_serve'])
        .optional()
        .describe('Sales channel. Default point_of_sale. quick_sale requires amount and creates a single custom-amount line item.'),
    amount: z
        .number()
        .min(0)
        .max(100000000)
        .optional()
        .describe('Required when channel is quick_sale (ignored otherwise). Amount in major units, at most 2 decimals. Example: 12.5'),
    currency: z.string().optional().describe('Three-letter currency the business supports. Example: sgd. Defaults to the business currency.'),
    remark: z.string().max(255).optional().describe('Note on the order. For quick_sale it is also the line item name.'),
    location_id: z.string().optional().describe('Business location ID (UUID), from list-locations. Defaults to the main location.'),
    customer_id: z.string().optional().describe('Customer ID (UUID), from list-customers. Copies the customer name, email, phone and address onto the order.'),
    customer_pickup: z.boolean().optional().describe('Customer picks the order up. Default false.'),
    discount_amount: z.number().min(0).max(100).optional().describe('Manual order discount in major units (max 100). Only applied when version is "1.0".'),
    discount_reason: z.string().max(255).optional().describe('Reason shown for the manual discount. Only used with version "1.0".'),
    version: z.enum(['1.0', '2.0']).optional().describe('Order version. Default 2.0.'),
    source: z
        .enum([
            'kiosk_quick_collect',
            'kiosk_point_of_sale',
            'mobile_quick_collect',
            'mobile_quick_sale',
            'mobile_point_of_sale',
            'web_quick_sale',
            'web_point_of_sale'
        ])
        .optional()
        .describe('Where the order was created from.'),
    local_payment_reference: z.string().max(255).optional().describe('Your own reference for the order.'),
    ...IdempotencyKeyInput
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

const OutputSchema = OrderSchema;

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
        'Create a HitPay order in draft status. The public API cannot add products or line items: a point_of_sale or self_serve order is created empty with amount 0, and a quick_sale order (amount required) gets one custom-amount line item named after the remark. No payment request or charge is created and no email is sent. Draft orders are hidden from list-orders unless statuses ["draft"] is passed. Returns the order with its ID for get-order, update-order and delete-order.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:create'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const { idempotency_key, ...fields } = input;

        if (fields.channel === 'quick_sale' && fields.amount === undefined) {
            throw new nango.ActionError({
                type: 'invalid_input',
                message: 'amount is required when channel is quick_sale.'
            });
        }

        const data = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));

        // https://docs.hitpayapp.com/apis/overview — POST /v1/orders
        const response = await nango.post({
            endpoint: '/v1/orders',
            data,
            headers: idempotencyHeaders(idempotency_key),
            retries: 3
        });

        return toOrder(response.data);
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
