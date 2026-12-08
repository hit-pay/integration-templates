import { z } from 'zod';
import { createAction } from 'nango';

import { centsToAmount } from '../helpers/amount.js';

const InputSchema = z.object({
    coupon_id: z.string().describe('Coupon ID (UUID), from list-coupons. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d')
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
        'Get one HitPay coupon by coupon_id (UUID, from list-coupons): code, fixed amount or percentage, minimum cart amount, usage left, validity window, and the products or categories it applies to. Amounts are in major units of the business currency.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — GET /v1/coupons/{coupon}
        const response = await nango.get({
            endpoint: `/v1/coupons/${encodeURIComponent(input.coupon_id)}`,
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
