import { z } from 'zod';
import { createAction } from 'nango';

import { buildQuery, pageInfo, PageInfoSchema, PagePaginatedSchema } from '../helpers/pagination.js';

const InputSchema = z.object({
    page: z.number().int().min(1).optional().describe('Page number, starting at 1. Use next_page from the previous response.'),
    per_page: z.number().int().min(1).max(100).optional().describe('Products per page, 1-100. Default 10.'),
    keywords: z.string().optional().describe('Search by product name, emoji or SKU. Example: "coffee"'),
    ids: z.array(z.string()).optional().describe('Only these product IDs (UUIDs).'),
    statuses: z
        .array(z.enum(['published', 'draft']))
        .optional()
        .describe('Filter by status. Example: ["published"]'),
    categories: z.array(z.string()).optional().describe('Product category IDs (UUIDs), from list-product-categories.'),
    types: z.array(z.enum(['physical', 'digital', 'bundle'])).optional(),
    sources: z
        .array(z.enum(['shopify', 'wooCommerce']))
        .optional()
        .describe('Only products imported from these platforms.'),
    inventory: z.enum(['in_stock', 'out_of_stock']).optional(),
    location_ids: z.array(z.string()).optional().describe('Business location IDs (UUIDs), from list-locations.'),
    channels: z
        .array(z.enum(['invoice', 'pos', 'online_store', 'self_serve']))
        .optional()
        .describe('Sales channels the product is available on.'),
    stock_keeping_unit: z.string().optional().describe('Exact SKU.'),
    barcode: z.string().optional().describe('Exact barcode.'),
    price_from: z.number().optional().describe('Minimum price in major units. Example: 10.5'),
    price_to: z.number().optional().describe('Maximum price in major units.'),
    show_sold_out: z.boolean().optional(),
    currency: z.string().optional().describe('Show prices in this supported currency (3 letters). Example: usd'),
    order_by: z.enum(['id', 'name', 'price', 'order', 'created_at', 'updated_at', 'published_at', 'is_pinned']).optional().describe('Sort field. Default id.'),
    order_direction: z.enum(['asc', 'desc']).optional().describe('Sort direction. Default desc.')
});

const ProductSchema = z
    .object({
        id: z.string().describe('Product ID (UUID).'),
        name: z.string(),
        currency: z.string().optional().describe('Lowercase currency. Example: sgd'),
        price: z.number().nullable().optional().describe('Price in major units. Example: 12.5'),
        status: z.string().optional().describe('published or draft'),
        created_at: z.string().optional().describe('ISO 8601 with offset. Example: 2026-12-08T10:00:00+08:00'),
        updated_at: z.string().optional()
    })
    .passthrough();

const OutputSchema = z.object({
    items: z.array(ProductSchema),
    ...PageInfoSchema
});

const action = createAction({
    description:
        'List products in the HitPay catalogue, with filters (keywords, status, category, type, inventory, location, channel, price range) and page-based pagination. Returns product price in major units.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const params = buildQuery({
            page: input.page,
            per_page: input.per_page,
            keywords: input.keywords,
            ids: input.ids,
            statuses: input.statuses,
            categories: input.categories,
            types: input.types,
            sources: input.sources,
            inventory: input.inventory,
            location_ids: input.location_ids,
            channels: input.channels,
            stock_keeping_unit: input.stock_keeping_unit,
            barcode: input.barcode,
            price_from: input.price_from,
            price_to: input.price_to,
            show_sold_out: input.show_sold_out,
            currency: input.currency,
            ...(input.order_by !== undefined && { [`order_by[${input.order_by}]`]: input.order_direction ?? 'desc' })
        });

        // https://docs.hitpayapp.com/apis/product/get-all-products
        const response = await nango.get({
            endpoint: '/v1/products',
            ...(params !== undefined && { params }),
            retries: 3
        });

        const page = PagePaginatedSchema.parse(response.data);

        return {
            items: z.array(ProductSchema).parse(page.data),
            ...pageInfo(page.meta)
        };
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
