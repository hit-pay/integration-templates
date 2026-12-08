import { z } from 'zod';
import { createAction } from 'nango';

import { centsToAmount } from '../helpers/amount.js';

const InputSchema = z.object({
    discount_id: z.string().describe('Discount ID (UUID), from list-discounts. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d')
});

const ProviderDiscountSchema = z
    .object({
        id: z.string(),
        currency: z.string().nullable().optional(),
        fixed_amount: z.number().nullable().optional(),
        minimum_cart_amount: z.number().nullable().optional()
    })
    .passthrough();

const OutputSchema = z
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

const action = createAction({
    description:
        'Get one automatic discount of the HitPay store: amount or percentage, minimum cart, what it applies to (all products, categories or products) and its schedule. Needs a discount_id from list-discounts. Amounts are returned in major units. Read-only; returns 403 when the discount belongs to another business.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — GET /v1/discounts/{discount}
        const response = await nango.get({
            endpoint: `/v1/discounts/${encodeURIComponent(input.discount_id)}`,
            retries: 3
        });

        const discount = ProviderDiscountSchema.parse(response.data);

        // HitPay sends fixed_amount and minimum_cart_amount in cents (with *_readable copies in major units).
        return OutputSchema.parse({
            ...discount,
            fixed_amount: centsToAmount(discount.fixed_amount, discount.currency),
            minimum_cart_amount: centsToAmount(discount.minimum_cart_amount, discount.currency)
        });
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
