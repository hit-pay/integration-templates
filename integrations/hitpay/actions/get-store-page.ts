import { z } from 'zod';
import { createAction } from 'nango';

const InputSchema = z.object({
    store_page_id: z.string().describe('Store page ID (UUID), from list-store-pages. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d')
});

const OutputSchema = z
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

const action = createAction({
    description:
        'Get one custom page of the HitPay online store: title, description, status, path and cover image. The page content (body) is not returned by the public API. Needs a store_page_id from list-store-pages. Read-only; returns 403 when the page belongs to another business.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — GET /v1/store-pages/{store_page}
        const response = await nango.get({
            endpoint: `/v1/store-pages/${encodeURIComponent(input.store_page_id)}`,
            retries: 3
        });

        return OutputSchema.parse(response.data);
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
