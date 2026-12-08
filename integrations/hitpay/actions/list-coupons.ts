import { z } from 'zod';
import { createAction } from 'nango';

import { centsToAmount } from '../helpers/amount.js';
import { buildQuery, pageInfo, PageInfoSchema, PagePaginatedSchema } from '../helpers/pagination.js';

const InputSchema = z.object({
    page: z.number().int().min(1).optional().describe('Page number, starting at 1. Use next_page from the previous response.'),
    per_page: z.number().int().min(1).max(100).optional().describe('Coupons per page, 1-100. Default 10.'),
    keywords: z.string().optional().describe('Search by coupon name (partial match). Example: "christmas"')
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

const CouponSchema = z
    .object({
        id: z.string().describe('Coupon ID (UUID).'),
        name: z.string(),
        code: z.string().describe('Code the customer enters at checkout.'),
        currency: z.string().optional().describe('Business currency the amounts are in, lowercase. Example: sgd'),
        fixed_amount: z.number().optional().describe('Fixed discount in major units. 0 for a percentage coupon. Example: 5.5'),
        percentage: z.number().optional().describe('Percentage discount as a fraction 0-1. 0.1 = 10%. 0 for a fixed-amount coupon.'),
        minimum_cart_amount: z.number().optional().describe('Minimum cart total in major units for the coupon to apply.'),
        coupon_type: z.number().optional().describe('1 = all products, 2 = specific categories, 3 = specific products.'),
        coupons_left: z.number().nullable().optional().describe('Remaining uses. null = unlimited.'),
        is_promo_banner: z.boolean().nullable().optional(),
        banner_text: z.string().nullable().optional(),
        starts_at: z.string().nullable().optional().describe('UTC ISO 8601. Example: 2026-12-01T00:00:00.000000Z'),
        ends_at: z.string().nullable().optional(),
        created_at: z.string().nullable().optional().describe('UTC ISO 8601. Example: 2026-12-08T02:00:00.000000Z'),
        updated_at: z.string().nullable().optional()
    })
    .passthrough();

function toCoupon(coupon: z.infer<typeof ProviderCouponSchema>, currency: string | null | undefined): z.infer<typeof CouponSchema> {
    return CouponSchema.parse({
        ...coupon,
        ...(currency && { currency }),
        fixed_amount: centsToAmount(coupon.fixed_amount, currency),
        minimum_cart_amount: centsToAmount(coupon.minimum_cart_amount, currency),
        coupon_type: coupon.coupon_type == null ? undefined : Number(coupon.coupon_type),
        coupons_left: coupon.coupons_left == null ? null : Number(coupon.coupons_left)
    });
}

const OutputSchema = z.object({
    items: z.array(CouponSchema),
    ...PageInfoSchema
});

const action = createAction({
    description:
        'List coupon codes of the HitPay online store, newest first, with page-based pagination and an optional search by name. Amounts are in major units of the business currency. The list does not include which products or categories a coupon applies to: use get-coupon for that.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const params = buildQuery({
            page: input.page,
            per_page: input.per_page,
            keywords: input.keywords
        });

        // https://docs.hitpayapp.com/apis/overview — GET /v1/coupons
        const response = await nango.get({
            endpoint: '/v1/coupons',
            ...(params !== undefined && { params }),
            retries: 3
        });

        const page = PagePaginatedSchema.parse(response.data);
        const coupons = z.array(ProviderCouponSchema).parse(page.data);

        // Coupons store amounts in cents of the business currency, which the coupon itself does not carry.
        // https://docs.hitpayapp.com/apis/overview — GET /v1/info
        const info = coupons.length > 0 ? InfoSchema.parse((await nango.get({ endpoint: '/v1/info', retries: 3 })).data) : undefined;

        return {
            items: coupons.map((coupon) => toCoupon(coupon, info?.currency)),
            ...pageInfo(page.meta)
        };
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
