import { z } from 'zod';
import { createAction } from 'nango';

import { centsToAmount } from '../helpers/amount.js';
import { buildQuery, pageInfo, PageInfoSchema, PagePaginatedSchema } from '../helpers/pagination.js';

const InputSchema = z.object({
    page: z.number().int().min(1).optional().describe('Page number, starting at 1. Use next_page from the previous response.'),
    per_page: z.number().int().min(1).max(100).optional().describe('Discounts per page, 1-100. Default 10.'),
    keywords: z.string().optional().describe('Search in discount name and description. Example: "christmas"'),
    pos_discount: z.boolean().optional().describe('true = only point-of-sale discounts, false = only online store discounts. Omit for both.'),
    currency: z
        .string()
        .length(3)
        .optional()
        .describe(
            'Only discounts usable in this supported currency (3 letters). Discounts without a stored currency count as the business home currency. Example: sgd'
        ),
    type: z.enum(['fixed', 'percentage']).optional().describe('fixed = discounts with a fixed amount, percentage = discounts with a percentage.')
});

const ProviderDiscountSchema = z
    .object({
        id: z.string(),
        name: z.string().nullable().optional(),
        currency: z.string().nullable().optional(),
        fixed_amount: z.number().nullable().optional(),
        minimum_cart_amount: z.number().nullable().optional()
    })
    .passthrough();

const DiscountSchema = z
    .object({
        id: z.string().describe('Discount ID (UUID).'),
        business_id: z.string().optional(),
        name: z.string().nullable().optional(),
        description: z.string().nullable().optional(),
        currency: z.string().nullable().optional().describe('Lowercase currency the amounts are in. Example: sgd'),
        fixed_amount: z.number().optional().describe('Fixed discount in major units. Example: 5.5. 0 when the discount is a percentage.'),
        minimum_cart_amount: z.number().optional().describe('Minimum cart total in major units for the discount to apply.'),
        percentage: z.number().nullable().optional().describe('Percentage as a fraction: 0.1 = 10%. 0 when the discount is a fixed amount.'),
        discount_type: z.number().optional().describe('What the discount applies to: 1 = all products, 2 = specific categories, 3 = specific products.'),
        applies_to_type_name: z.string().optional(),
        applies_to_ids: z.array(z.unknown()).optional().describe('Products ({product}) or categories ({id, name}) the discount applies to.'),
        pos_discount: z.boolean().nullable().optional().describe('true = point-of-sale discount, false = online store discount.'),
        is_promo_banner: z.boolean().nullable().optional(),
        banner_text: z.string().nullable().optional(),
        starts_at: z.string().nullable().optional().describe('ISO 8601 UTC. Example: 2026-12-08T02:00:00.000000Z'),
        ends_at: z.string().nullable().optional(),
        created_at: z.string().optional(),
        updated_at: z.string().optional()
    })
    .passthrough();

const OutputSchema = z.object({
    items: z.array(DiscountSchema),
    ...PageInfoSchema
});

const action = createAction({
    description:
        'List the automatic discounts of the HitPay store (cart-level discounts applied without a code, for POS or the online store), newest first, with filters for keywords, POS vs online, currency and fixed vs percentage, and page-based pagination. Amounts are returned in major units. Read-only; discounts cannot be created or changed with the public API. For codes customers enter at checkout, use the coupon actions.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const params = buildQuery({
            page: input.page,
            per_page: input.per_page,
            keywords: input.keywords,
            pos_discount: input.pos_discount,
            currency: input.currency,
            type: input.type
        });

        // https://docs.hitpayapp.com/apis/overview — GET /v1/discounts
        const response = await nango.get({
            endpoint: '/v1/discounts',
            ...(params !== undefined && { params }),
            retries: 3
        });

        const page = PagePaginatedSchema.parse(response.data);

        // HitPay sends fixed_amount and minimum_cart_amount in cents (with *_readable copies in major units).
        const items = z
            .array(ProviderDiscountSchema)
            .parse(page.data)
            .map((discount) =>
                DiscountSchema.parse({
                    ...discount,
                    fixed_amount: centsToAmount(discount.fixed_amount, discount.currency),
                    minimum_cart_amount: centsToAmount(discount.minimum_cart_amount, discount.currency)
                })
            );

        return {
            items,
            ...pageInfo(page.meta)
        };
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
