import { z } from 'zod';
import { createAction } from 'nango';

import { buildQuery, pageInfo, PageInfoSchema, PagePaginatedSchema } from '../helpers/pagination.js';

const InputSchema = z.object({
    page: z.number().int().min(1).optional().describe('Page number, starting at 1. Use next_page from the previous response.'),
    per_page: z.number().int().min(1).max(100).optional().describe('Pickup points per page, 1-100. Default 20.')
});

const ProviderPickupSchema = z
    .object({
        id: z.string(),
        location: z
            .union([z.object({ id: z.string() }).passthrough(), z.number()])
            .nullable()
            .optional()
    })
    .passthrough();

const PickupSchema = z
    .object({
        id: z.string().describe('Pickup point ID (UUID).'),
        name: z.string().nullable().optional(),
        address: z
            .union([z.string(), z.record(z.string(), z.unknown()), z.array(z.unknown())])
            .nullable()
            .optional()
            .describe("The linked location's full address as one string, or the pickup's own stored address."),
        status: z.string().optional().describe('active or inactive (also inactive when the linked location is inactive).'),
        slots: z.unknown().optional().describe('Pickup time slots.'),
        fulfilment_time_min: z.number().nullable().optional().describe('Minimum preparation time in days.'),
        fulfilment_time_max: z.number().nullable().optional().describe('Maximum preparation time in days.'),
        cut_off_time: z.string().nullable().optional(),
        blackout_dates: z.unknown().optional(),
        location: z
            .object({ id: z.string().describe('Location ID (UUID).'), name: z.string().optional() })
            .passthrough()
            .nullable()
            .describe('The business location this pickup point belongs to, null when none.'),
        created_at: z.string().nullable().optional().describe('ISO 8601 with offset. Example: 2026-12-08T10:00:00+08:00'),
        updated_at: z.string().nullable().optional()
    })
    .passthrough();

const OutputSchema = z.object({
    items: z.array(PickupSchema),
    ...PageInfoSchema
});

const action = createAction({
    description:
        'List the self-pickup points of the HitPay online store, newest first, with page-based pagination. Each pickup point is tied to a business location (from list-locations) and has an address, status, time slots and preparation time. Only pickup points linked to a location are returned. Read-only.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const params = buildQuery({
            page: input.page,
            per_page: input.per_page
        });

        // https://docs.hitpayapp.com/apis/overview — GET /v1/pickups
        const response = await nango.get({
            endpoint: '/v1/pickups',
            ...(params !== undefined && { params }),
            retries: 3
        });

        const page = PagePaginatedSchema.parse(response.data);

        // HitPay sends location: 1 (an integer) when the pickup has no location; expose that as null.
        const items = z
            .array(ProviderPickupSchema)
            .parse(page.data)
            .map((pickup) => PickupSchema.parse({ ...pickup, location: typeof pickup.location === 'object' ? pickup.location : null }));

        return {
            items,
            ...pageInfo(page.meta)
        };
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
