import { z } from 'zod';
import { createAction } from 'nango';

import { buildQuery, pageInfo, PageInfoSchema, PagePaginatedSchema } from '../helpers/pagination.js';

const InputSchema = z.object({
    page: z.number().int().min(1).optional().describe('Page number, starting at 1. Use next_page from the previous response.'),
    per_page: z.number().int().min(1).max(100).optional().describe('Tax settings per page, 1-100. Default 5.'),
    keywords: z.string().optional().describe('Search by tax name; every word must match. Example: "gst"')
});

const TaxSchema = z
    .object({
        id: z.string().describe('Tax setting ID (UUID).'),
        name: z.string().nullable().optional(),
        rate: z.number().describe('Tax rate as a fraction: 0.09 = 9%.'),
        tax_inclusive: z.number().optional().describe('1 = prices already include this tax, 0 = tax is added on top.'),
        created_at: z.string().optional().describe('ISO 8601 with offset. Example: 2026-12-08T10:00:00+08:00'),
        updated_at: z.string().optional()
    })
    .passthrough();

const OutputSchema = z.object({
    items: z.array(TaxSchema),
    ...PageInfoSchema
});

const action = createAction({
    description:
        'List the tax settings of the HitPay business (e.g. GST/VAT), newest first, with a name search and page-based pagination. Each has a rate as a fraction and whether prices include it. Use it to find a tax setting ID or to show which taxes apply. Read-only. The default page size is small (5), so pass per_page to get more at once.',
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

        // https://docs.hitpayapp.com/apis/overview — GET /v1/taxes
        const response = await nango.get({
            endpoint: '/v1/taxes',
            ...(params !== undefined && { params }),
            retries: 3
        });

        const page = PagePaginatedSchema.parse(response.data);

        return {
            items: z.array(TaxSchema).parse(page.data),
            ...pageInfo(page.meta)
        };
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
