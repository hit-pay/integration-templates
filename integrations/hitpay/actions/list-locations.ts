import { z } from 'zod';
import { createAction } from 'nango';

import { buildQuery, pageInfo, PageInfoSchema, PagePaginatedSchema } from '../helpers/pagination.js';

const InputSchema = z.object({
    page: z.number().int().min(1).optional().describe('Page number, starting at 1. Use next_page from the previous response.'),
    per_page: z.number().int().min(1).max(100).optional().describe('Locations per page, 1-100. Default 100.'),
    keywords: z.string().optional().describe('Search by location name (up to 3 words), or pass a location ID (UUID) for an exact match. Example: "orchard"')
});

const LocationSchema = z
    .object({
        id: z.string().describe('Location ID (UUID).'),
        name: z.string(),
        street: z.string().nullable().optional(),
        postal_code: z.string().nullable().optional(),
        city: z.string().nullable().optional(),
        state: z.string().nullable().optional(),
        country: z.string().nullable().optional().describe('Two-letter country code. Example: sg'),
        active: z.boolean().optional().describe('Inactive locations cannot take orders.'),
        business_id: z.string().optional(),
        created_at: z.string().optional().describe('ISO 8601 UTC. Example: 2026-12-08T02:00:00.000000Z'),
        updated_at: z.string().optional()
    })
    .passthrough();

const OutputSchema = z.object({
    items: z.array(LocationSchema),
    ...PageInfoSchema
});

const action = createAction({
    description:
        'List the business locations (outlets/branches) of the HitPay store, newest first, with an optional name search and page-based pagination. Use it to find a location_id for product inventory, pickups or orders. Read-only. When the connection belongs to a manager or cashier, only their assigned locations are returned.',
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

        // https://docs.hitpayapp.com/apis/overview — GET /v1/locations
        const response = await nango.get({
            endpoint: '/v1/locations',
            ...(params !== undefined && { params }),
            retries: 3
        });

        const page = PagePaginatedSchema.parse(response.data);

        return {
            items: z.array(LocationSchema).parse(page.data),
            ...pageInfo(page.meta)
        };
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
