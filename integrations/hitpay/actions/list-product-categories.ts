import { z } from 'zod';
import { createAction } from 'nango';

import { buildQuery, pageInfo, PageInfoSchema, PagePaginatedSchema } from '../helpers/pagination.js';

const InputSchema = z.object({
    page: z.number().int().min(1).optional().describe('Page number, starting at 1. Use next_page from the previous response.'),
    per_page: z.number().int().min(1).max(100).optional().describe('Categories per page, 1-100. Default 20.'),
    paginate: z.boolean().optional().describe('false returns every matching category in one response (no paging). Default true.'),
    parent_id: z.string().optional().describe('Only sub-categories of this parent category ID (UUID).'),
    get_children: z
        .boolean()
        .optional()
        .describe('Include sub-categories as list items. By default only top-level categories are listed (with their children nested).'),
    format: z
        .enum(['minimal', 'flat'])
        .optional()
        .describe('minimal = basic fields without children, images or products; flat = nested children flattened into the list depth-first.'),
    active: z.boolean().optional().describe('Only active (true) or inactive (false) categories.'),
    keywords: z.string().max(255).optional().describe('Search category names (space-separated words, any match). Searches sub-categories too.'),
    channels: z
        .array(z.enum(['invoice', 'pos', 'online_store', 'self_serve']))
        .optional()
        .describe('Only categories on these sales channels (categories with no channel set always match).'),
    include_products: z.boolean().optional().describe("Include each category's products (id, name, status, emoji, images). Ignored with format=minimal."),
    sort_by: z.enum(['order', 'name']).optional().describe('Sort field. Default order.'),
    sort_by_direction: z.enum(['asc', 'desc']).optional().describe('Sort direction. Default asc.')
});

const CategorySchema = z
    .object({
        id: z.string().describe('Product category ID (UUID).'),
        name: z.string(),
        handle: z.string().nullable().optional(),
        description: z.string().nullable().optional(),
        is_active: z.boolean().nullable().optional(),
        is_parent: z.boolean().optional().describe('true for top-level categories.'),
        order: z.number().nullable().optional(),
        total_products: z.number().optional(),
        children: z.array(z.unknown()).optional().describe('Sub-categories, nested up to two levels.')
    })
    .passthrough();

const OutputSchema = z.object({
    items: z.array(CategorySchema),
    ...PageInfoSchema
});

const action = createAction({
    description:
        'List product categories of the HitPay catalogue with their nested sub-categories, filtered by parent, active state, keywords or sales channel. Use the IDs as category_ids in create-product/update-product or as categories in list-products. Page-based pagination (HitPay pages the result in memory).',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const params = buildQuery({
            page: input.page,
            per_page: input.per_page,
            paginate: input.paginate,
            parent_id: input.parent_id,
            get_children: input.get_children,
            format: input.format,
            active: input.active,
            keywords: input.keywords,
            channels: input.channels,
            include_products: input.include_products,
            sort_by: input.sort_by,
            sort_by_direction: input.sort_by_direction
        });

        // https://docs.hitpayapp.com/apis/overview — GET /v1/product-category
        const response = await nango.get({
            endpoint: '/v1/product-category',
            ...(params !== undefined && { params }),
            retries: 3
        });

        // paginate=false returns a bare array instead of { data, links, meta }.
        if (Array.isArray(response.data)) {
            return { items: z.array(CategorySchema).parse(response.data) };
        }

        const page = PagePaginatedSchema.parse(response.data);

        return {
            items: z.array(CategorySchema).parse(page.data),
            ...pageInfo(page.meta)
        };
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
