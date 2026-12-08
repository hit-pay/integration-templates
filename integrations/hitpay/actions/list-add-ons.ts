import { z } from 'zod';
import { createAction } from 'nango';

import { buildQuery, pageInfo, PageInfoSchema, RawPagePaginatedSchema } from '../helpers/pagination.js';

const InputSchema = z.object({
    page: z.number().int().min(1).optional().describe('Page number, starting at 1. Use next_page from the previous response.'),
    per_page: z.number().int().min(1).max(100).optional().describe('Add-ons per page, 1-100. Default 20.'),
    product_id: z.string().optional().describe('Only add-ons linked to this product ID (UUID), from list-products. Items then include pivot.order_weight.'),
    exclude_product_ids: z.array(z.string()).optional().describe('Leave out add-ons linked to any of these product IDs (UUIDs).'),
    keywords: z.string().max(255).optional().describe('Search add-on names (space-separated words, any match). Example: "milk"'),
    with_products: z.boolean().optional().describe('Include products_count on each add-on.')
});

const AddOnSchema = z
    .object({
        id: z.string().describe('Add-on ID (UUID).'),
        name: z.string(),
        option_type: z.string().optional().describe('checkbox, radio, text or select'),
        option_values: z.array(z.unknown()).nullable().optional().describe('Options as [{option_value, option_price}], option_price in major units.'),
        min_selection: z.number().nullable().optional(),
        max_selection: z.number().nullable().optional(),
        is_required: z.union([z.boolean(), z.number()]).nullable().optional().describe('Customer must choose this add-on (true/false or 1/0).'),
        created_at: z.string().nullable().optional().describe('ISO 8601 UTC. Example: 2026-12-08T02:00:00.000000Z'),
        updated_at: z.string().nullable().optional()
    })
    .passthrough();

const OutputSchema = z.object({
    items: z.array(AddOnSchema),
    ...PageInfoSchema
});

const action = createAction({
    description:
        'List product add-ons (extra options such as "Extra shot +1.50") of the HitPay business, newest first, optionally only those linked to one product. Use the IDs as business_add_on_id in create-product/update-product. Page-based pagination.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const params = buildQuery({
            page: input.page,
            per_page: input.per_page,
            product_id: input.product_id,
            exclude_product_ids: input.exclude_product_ids,
            keywords: input.keywords,
            with_products: input.with_products
        });

        // https://docs.hitpayapp.com/apis/overview — GET /v1/add-ons
        const response = await nango.get({
            endpoint: '/v1/add-ons',
            ...(params !== undefined && { params }),
            retries: 3
        });

        // HitPay returns a raw Laravel paginator here: { current_page, data, last_page, total, ... }.
        const page = RawPagePaginatedSchema.parse(response.data);

        return {
            items: z.array(AddOnSchema).parse(page.data),
            ...pageInfo(page)
        };
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
