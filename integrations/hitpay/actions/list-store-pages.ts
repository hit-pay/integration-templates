import { z } from 'zod';
import { createAction } from 'nango';

import { buildQuery, pageInfo, PageInfoSchema, PagePaginatedSchema } from '../helpers/pagination.js';

const InputSchema = z.object({
    page: z.number().int().min(1).optional().describe('Page number, starting at 1. Use next_page from the previous response.'),
    per_page: z.number().int().min(1).max(100).optional().describe('Pages per page, 1-100. Default 10.'),
    keywords: z.string().optional().describe('Search by page title. Example: "about"'),
    status: z.enum(['published', 'draft']).optional().describe('Filter by status. Omit for both.')
});

const StorePageSchema = z
    .object({
        id: z.string().describe('Store page ID (UUID).'),
        business_id: z.string().optional(),
        title: z.string().nullable().optional(),
        description: z.string().nullable().optional(),
        enabled: z.union([z.boolean(), z.number()]).nullable().optional().describe('1/true = published, 0/false = draft.'),
        page_path: z
            .string()
            .nullable()
            .optional()
            .describe('URL slug of the page. Example: about-us. To link it with update-store-links, use type page and link "/" + page_path (e.g. /about-us).'),
        page_cover_id: z.string().nullable().optional(),
        page_cover_url: z.string().nullable().optional().describe('URL of the cover image.'),
        created_at: z.string().optional().describe('ISO 8601 with offset. Example: 2026-12-08T10:00:00+08:00'),
        updated_at: z.string().optional()
    })
    .passthrough();

const OutputSchema = z.object({
    items: z.array(StorePageSchema),
    ...PageInfoSchema
});

const action = createAction({
    description:
        'List the custom pages of the HitPay online store (e.g. About, FAQ), most recently updated first, with a title search, published/draft filter and page-based pagination. Returns title, description, path and cover image, but not the page content. To link a page in the store menus, pass "/" + page_path as the link in update-store-links. Read-only.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const params = buildQuery({
            page: input.page,
            per_page: input.per_page,
            keywords: input.keywords,
            status: input.status
        });

        // https://docs.hitpayapp.com/apis/overview — GET /v1/store-pages
        const response = await nango.get({
            endpoint: '/v1/store-pages',
            ...(params !== undefined && { params }),
            retries: 3
        });

        const page = PagePaginatedSchema.parse(response.data);

        return {
            items: z.array(StorePageSchema).parse(page.data),
            ...pageInfo(page.meta)
        };
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
