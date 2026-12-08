import { z } from 'zod';
import { createAction } from 'nango';

import { buildQuery } from '../helpers/pagination.js';

const InputSchema = z.object({
    product_id: z.string().describe('Product ID (UUID), from list-products. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d'),
    currency: z.string().optional().describe('Show prices in this store-supported currency (3 letters) instead of the business currency. Example: usd'),
    location_ids: z
        .array(z.string())
        .optional()
        .describe(
            'Pass exactly one business location ID (UUID, from list-locations) to get the stock quantity at that location. Otherwise quantity covers all locations.'
        )
});

const OutputSchema = z
    .object({
        id: z.string().describe('Product ID (UUID).'),
        business_id: z.string().optional(),
        name: z.string(),
        currency: z.string().optional().describe('Lowercase currency of price. Example: sgd'),
        price: z.number().nullable().optional().describe('Price in major units. Example: 12.5'),
        price_before_discount: z.number().nullable().optional().describe('Strike-through price in major units.'),
        status: z.string().optional().describe('published or draft'),
        type: z.string().optional().describe('physical or digital'),
        has_variations: z.boolean().optional(),
        quantity: z.number().nullable().optional().describe('Stock quantity when inventory is tracked.'),
        handle: z.string().nullable().optional().describe('URL handle, unique per business.'),
        product_url: z.string().optional().describe('Public product page URL.'),
        published_at: z.string().nullable().optional().describe('ISO 8601 with offset, null for drafts.'),
        created_at: z.string().optional().describe('ISO 8601 with offset. Example: 2026-12-08T10:00:00+08:00'),
        updated_at: z.string().optional()
    })
    .passthrough();

const action = createAction({
    description:
        'Get one HitPay product by ID (from list-products) with its variations, supported currency prices, categories, locations, linked add-ons, images and digital content. Prices are in major units. Use it before update-product to see the current values.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const params = buildQuery({
            currency: input.currency,
            location_ids: input.location_ids
        });

        // https://docs.hitpayapp.com/apis/overview — GET /v1/products/{product}
        const response = await nango.get({
            endpoint: `/v1/products/${encodeURIComponent(input.product_id)}`,
            ...(params !== undefined && { params }),
            retries: 3
        });

        return OutputSchema.parse(response.data);
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
