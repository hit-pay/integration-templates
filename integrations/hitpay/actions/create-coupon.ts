import { z } from 'zod';
import { createAction } from 'nango';

import { centsToAmount } from '../helpers/amount.js';
import { idempotencyHeaders, IdempotencyKeyInput } from '../helpers/idempotency.js';

const InputSchema = z.object({
    name: z.string().max(64).describe('Internal coupon name. Example: "Christmas 10% off"'),
    code: z.string().max(64).describe('Code the customer enters at checkout, unique among active coupons. Example: XMAS10'),
    fixed_amount: z
        .number()
        .min(0)
        .max(999999.99)
        .optional()
        .describe('Fixed discount in major units of the business currency, at most 2 decimals. Example: 5.5. Give fixed_amount or percentage.'),
    percentage: z
        .number()
        .min(0)
        .max(1)
        .optional()
        .describe(
            'Percentage discount as a fraction 0-1 with at most 4 decimals. 0.1 = 10%. Give fixed_amount or percentage; if both are > 0 the fixed amount wins.'
        ),
    coupon_type: z
        .union([z.literal(1), z.literal(2), z.literal(3)])
        .optional()
        .describe('What the coupon applies to: 1 = all products (default), 2 = specific categories, 3 = specific products.'),
    applies_to_ids: z
        .array(z.string())
        .optional()
        .describe(
            'Required for coupon_type 2 (product category IDs, from list-product-categories) and 3 (product IDs, from list-products). Ignored for type 1.'
        ),
    minimum_cart_amount: z.number().min(0).optional().describe('Minimum cart total in major units for the coupon to apply. Default 0.'),
    coupons_left: z.number().int().min(0).optional().describe('How many times the coupon can be used. Omit for unlimited.'),
    is_promo_banner: z
        .boolean()
        .optional()
        .describe('Show this coupon in the online store promo banner. Default false. true turns off the banner of every other coupon and discount.'),
    banner_text: z.string().max(1000).optional().describe('Text of the promo banner.'),
    starts_at: z.string().optional().describe('Start of validity, ISO 8601 with offset. Example: 2026-12-01T00:00:00+08:00. Omit to start now.'),
    ends_at: z.string().optional().describe('End of validity, ISO 8601 with offset, not before starts_at. Omit for no end.'),
    ...IdempotencyKeyInput
});

const InfoSchema = z.object({ currency: z.string().nullable().optional() }).passthrough();

const ProviderCouponSchema = z
    .object({
        id: z.string(),
        fixed_amount: z.union([z.number(), z.string()]).nullable().optional(),
        minimum_cart_amount: z.union([z.number(), z.string()]).nullable().optional(),
        coupon_type: z.union([z.number(), z.string()]).nullable().optional(),
        coupons_left: z.union([z.number(), z.string()]).nullable().optional()
    })
    .passthrough();

const OutputSchema = z
    .object({
        id: z.string().describe('Coupon ID (UUID).'),
        name: z.string(),
        code: z.string().describe('Code the customer enters at checkout.'),
        currency: z.string().optional().describe('Business currency the amounts are in, lowercase. Example: sgd'),
        fixed_amount: z.number().optional().describe('Fixed discount in major units. 0 for a percentage coupon. Example: 5.5'),
        percentage: z.number().optional().describe('Percentage discount as a fraction 0-1. 0.1 = 10%. 0 for a fixed-amount coupon.'),
        minimum_cart_amount: z.number().optional().describe('Minimum cart total in major units for the coupon to apply.'),
        coupon_type: z.number().optional().describe('1 = all products, 2 = specific categories, 3 = specific products.'),
        applies_to_ids: z
            .array(z.unknown())
            .optional()
            .describe(
                'What the coupon applies to. coupon_type 3: [{ product: {id, name, ...} }]; coupon_type 2: [{ id, name }] categories; coupon_type 1: [].'
            ),
        coupons_left: z.number().nullable().optional().describe('Remaining uses. null = unlimited.'),
        is_promo_banner: z.boolean().nullable().optional(),
        banner_text: z.string().nullable().optional(),
        starts_at: z.string().nullable().optional().describe('UTC ISO 8601. Example: 2026-12-01T00:00:00.000000Z'),
        ends_at: z.string().nullable().optional(),
        created_at: z.string().nullable().optional().describe('UTC ISO 8601. Example: 2026-12-08T02:00:00.000000Z'),
        updated_at: z.string().nullable().optional()
    })
    .passthrough();

// Coupons store amounts in cents of the business currency, which the coupon itself does not carry.
function toCoupon(coupon: z.infer<typeof ProviderCouponSchema>, currency: string | null | undefined): z.infer<typeof OutputSchema> {
    return OutputSchema.parse({
        ...coupon,
        ...(currency && { currency }),
        fixed_amount: centsToAmount(coupon.fixed_amount, currency),
        minimum_cart_amount: centsToAmount(coupon.minimum_cart_amount, currency),
        coupon_type: coupon.coupon_type == null ? undefined : Number(coupon.coupon_type),
        coupons_left: coupon.coupons_left == null ? null : Number(coupon.coupons_left)
    });
}

const action = createAction({
    description:
        'Create a coupon code for the HitPay online store: a fixed amount (major units) or percentage off, for all products, specific categories or specific products, with optional minimum cart amount, usage limit and validity window. Side effect: is_promo_banner=true turns off the promo banner on every other coupon and discount. Fails when the code is already used by an active coupon.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:create'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const { idempotency_key, fixed_amount, percentage, coupon_type, applies_to_ids, ...fields } = input;

        if (!fixed_amount && !percentage) {
            throw new nango.ActionError({
                type: 'invalid_input',
                message: 'Give a fixed_amount or a percentage greater than 0.'
            });
        }

        const type = coupon_type ?? 1;

        // HitPay requires every field below and converts the major-unit amounts to cents itself.
        const data: Record<string, unknown> = {
            ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)),
            fixed_amount: fixed_amount ?? 0,
            percentage: percentage ?? 0,
            coupon_type: type,
            is_promo_banner: fields.is_promo_banner ?? false,
            minimum_cart_amount: fields.minimum_cart_amount ?? 0,
            ...(type !== 1 && { applies_to_ids: applies_to_ids ?? [] })
        };

        // https://docs.hitpayapp.com/apis/overview — POST /v1/coupons
        const response = await nango.post({
            endpoint: '/v1/coupons',
            data,
            headers: idempotencyHeaders(idempotency_key),
            retries: 3
        });
        const coupon = ProviderCouponSchema.parse(response.data);

        // https://docs.hitpayapp.com/apis/overview — GET /v1/info
        const info = InfoSchema.parse((await nango.get({ endpoint: '/v1/info', retries: 3 })).data);

        return toCoupon(coupon, info.currency);
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
