import { z } from 'zod';
import { createAction } from 'nango';

const InputSchema = z.object({
    product_category_id: z.string().describe('Product category ID (UUID), from list-product-categories. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d')
});

const OutputSchema = z
    .object({
        id: z.string().describe('Product category ID (UUID).'),
        name: z.string(),
        handle: z.string().nullable().optional(),
        description: z.string().nullable().optional(),
        is_active: z.boolean().nullable().optional(),
        is_parent: z.boolean().optional().describe('true for top-level categories.'),
        order: z.number().nullable().optional(),
        total_products: z.number().optional(),
        children: z.array(z.unknown()).optional().describe('Sub-categories, nested up to two levels.'),
        image: z.unknown().optional(),
        emoji: z.string().nullable().optional(),
        pos_color: z.string().nullable().optional()
    })
    .passthrough();

const action = createAction({
    description:
        'Get one HitPay product category by ID (from list-product-categories): name, handle, active state, product count, image and sub-categories (two levels). It does not list the products in it: use list-products with categories=[id] for that.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — GET /v1/product-category/{product_category}
        const response = await nango.get({
            endpoint: `/v1/product-category/${encodeURIComponent(input.product_category_id)}`,
            retries: 3
        });

        return OutputSchema.parse(response.data);
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
