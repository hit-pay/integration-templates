import { z } from 'zod';
import { createAction } from 'nango';

import { centsToAmount } from '../helpers/amount.js';
import { idempotencyHeaders, IdempotencyKeyInput } from '../helpers/idempotency.js';

const InputSchema = z.object({
    coupon_id: z.string().describe('Coupon ID (UUID), from list-coupons. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d'),
    name: z.string().max(64).optional(),
    code: z.string().max(64).optional().describe('New checkout code, unique among active coupons.'),
    fixed_amount: z
        .number()
        .min(0)
        .max(999999.99)
        .optional()
        .describe('Fixed discount in major units, at most 2 decimals. Example: 5.5. Setting it > 0 without percentage sets percentage to 0.'),
    percentage: z
        .number()
        .min(0)
        .max(1)
        .optional()
        .describe('Percentage discount as a fraction 0-1, at most 4 decimals. 0.1 = 10%. Setting it > 0 without fixed_amount sets fixed_amount to 0.'),
    coupon_type: z
        .union([z.literal(1), z.literal(2), z.literal(3)])
        .optional()
        .describe('1 = all products, 2 = specific categories, 3 = specific products. Changing to 2 or 3 requires applies_to_ids.'),
    applies_to_ids: z
        .array(z.string())
        .optional()
        .describe(
            'Replace what the coupon applies to: product category IDs (from list-product-categories) for type 2, product IDs (from list-products) for type 3. Omit to keep the current ones.'
        ),
    minimum_cart_amount: z.number().min(0).optional().describe('Minimum cart total in major units.'),
    coupons_left: z.number().int().min(0).nullable().optional().describe('Remaining uses. null = unlimited.'),
    is_promo_banner: z
        .boolean()
        .optional()
        .describe('Show this coupon in the online store promo banner. true turns off the banner of every other coupon and discount.'),
    banner_text: z.string().max(1000).nullable().optional().describe('null clears it.'),
    starts_at: z.string().nullable().optional().describe('Start of validity, ISO 8601 with offset. Example: 2026-12-01T00:00:00+08:00. null removes it.'),
    ends_at: z.string().nullable().optional().describe('End of validity, ISO 8601 with offset, not before starts_at. null removes it.'),
    ...IdempotencyKeyInput
});

const AppliesToSchema = z
    .object({
        id: z.string().optional(),
        product: z.object({ id: z.string() }).passthrough().optional()
    })
    .passthrough();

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
        'Update a HitPay coupon (coupon_id from list-coupons). Only the fields you pass change: HitPay requires the full coupon on every update, so this action reads the coupon first and resends its current values for anything you omit. Amounts are in major units. Side effect: is_promo_banner=true turns off the promo banner on every other coupon and discount.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read', 'commerce:update'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const { coupon_id, idempotency_key, applies_to_ids, ...changes } = input;
        const endpoint = `/v1/coupons/${encodeURIComponent(coupon_id)}`;

        // https://docs.hitpayapp.com/apis/overview — GET /v1/coupons/{coupon}
        const current = ProviderCouponSchema.parse((await nango.get({ endpoint, retries: 3 })).data);

        // https://docs.hitpayapp.com/apis/overview — GET /v1/info
        const { currency } = InfoSchema.parse((await nango.get({ endpoint: '/v1/info', retries: 3 })).data);
        const existing = toCoupon(current, currency);

        const currentType = existing.coupon_type ?? 1;
        const type = changes.coupon_type ?? currentType;

        let ids = applies_to_ids;
        if (type !== 1 && ids === undefined) {
            ids =
                type === currentType
                    ? z
                          .array(AppliesToSchema)
                          .parse(existing.applies_to_ids ?? [])
                          .map((item) => (type === 3 ? item.product?.id : item.id))
                          .filter((id): id is string => id !== undefined)
                    : [];
            if (ids.length === 0) {
                throw new nango.ActionError({
                    type: 'invalid_input',
                    message: `applies_to_ids is required for coupon_type ${type}: pass category IDs for type 2 or product IDs for type 3.`
                });
            }
        }

        // A coupon is either a fixed amount or a percentage (HitPay applies the fixed amount first when both are set).
        const fixedAmount = changes.fixed_amount ?? (changes.percentage ? 0 : (existing.fixed_amount ?? 0));
        const percentage = changes.percentage ?? (changes.fixed_amount ? 0 : (existing.percentage ?? 0));

        // starts_at, ends_at, coupons_left and banner_text keep their stored value when omitted, so they are only sent when given.
        const data: Record<string, unknown> = {
            name: changes.name ?? existing.name,
            code: changes.code ?? existing.code,
            fixed_amount: fixedAmount,
            percentage,
            is_promo_banner: changes.is_promo_banner ?? existing.is_promo_banner ?? false,
            coupon_type: type,
            minimum_cart_amount: changes.minimum_cart_amount ?? existing.minimum_cart_amount ?? 0,
            ...(type !== 1 && { applies_to_ids: ids }),
            ...(changes.coupons_left !== undefined && { coupons_left: changes.coupons_left }),
            ...(changes.banner_text !== undefined && { banner_text: changes.banner_text }),
            ...(changes.starts_at !== undefined && { starts_at: changes.starts_at }),
            ...(changes.ends_at !== undefined && { ends_at: changes.ends_at })
        };

        // https://docs.hitpayapp.com/apis/overview — PUT /v1/coupons/{coupon}
        const response = await nango.put({
            endpoint,
            data,
            headers: idempotencyHeaders(idempotency_key),
            retries: 3
        });

        return toCoupon(ProviderCouponSchema.parse(response.data), currency);
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
