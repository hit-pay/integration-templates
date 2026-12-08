import { z } from 'zod';
import { createAction } from 'nango';

import { toAmount } from '../helpers/amount.js';
import { idempotencyHeaders, IdempotencyKeyInput } from '../helpers/idempotency.js';

const InputSchema = z.object({
    order_id: z.string().describe('Order ID (UUID), from list-orders or create-order. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d'),
    customer_id: z
        .string()
        .optional()
        .describe(
            'Attach this customer (UUID, from list-customers). On draft orders the customer name, email, phone and address are copied too. A customer cannot be removed.'
        ),
    remark: z.string().max(255).nullable().optional().describe('Note on the order. null clears it.'),
    discount_amount: z
        .number()
        .min(0)
        .max(100)
        .nullable()
        .optional()
        .describe('Manual order discount in major units (max 100). Example: 5. null or 0 removes it.'),
    discount_reason: z.string().max(255).nullable().optional().describe('Reason shown for the manual discount. null clears it.'),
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
        "Update a HitPay order's customer, remark or manual discount. Only the fields you pass change: HitPay's PATCH clears remark, discount and discount reason when they are omitted, so this action reads the order first and sends the current values for anything you omit. Needs the order ID from list-orders or create-order. It cannot add, change or remove line items, change the status or remove the customer.",
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read', 'commerce:update'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const endpoint = `/v1/orders/${encodeURIComponent(input.order_id)}`;

        // https://docs.hitpayapp.com/apis/overview — GET /v1/orders/{order}
        const current = toOrder((await nango.get({ endpoint, retries: 3 })).data);

        const currentReason = z.string().nullable().optional().parse(current['order_discount_name']);
        const currentDiscount = current.additional_discount_amount;

        // HitPay sets remark, discount_amount and discount_reason from the request on every PATCH (missing = cleared).
        // discount_reason must be a string when sent, so a cleared reason is left out instead of sent as null.
        const remark = input.remark !== undefined ? input.remark : (current.remark ?? null);
        const discountAmount =
            input.discount_amount !== undefined ? input.discount_amount : currentDiscount !== undefined && currentDiscount > 0 ? currentDiscount : null;
        const discountReason = input.discount_reason !== undefined ? input.discount_reason : currentReason || null;

        const data: Record<string, unknown> = {
            remark,
            discount_amount: discountAmount,
            ...(discountReason !== null && { discount_reason: discountReason }),
            ...(input.customer_id !== undefined && { customer_id: input.customer_id })
        };

        // https://docs.hitpayapp.com/apis/overview — PATCH /v1/orders/{order}
        const response = await nango.patch({
            endpoint,
            data,
            headers: idempotencyHeaders(input.idempotency_key),
            retries: 3
        });

        return toOrder(response.data);
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
