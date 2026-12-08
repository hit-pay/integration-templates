import { z } from 'zod';
import { createAction } from 'nango';

const InputSchema = z.object({
    location_id: z.string().describe('Location ID (UUID), from list-locations. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d')
});

const OutputSchema = z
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

const action = createAction({
    description:
        'Get one business location (outlet/branch) of the HitPay store: name, address and whether it is active. Needs a location_id from list-locations. Read-only; returns 403 when the location belongs to another business.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — GET /v1/locations/{location}
        const response = await nango.get({
            endpoint: `/v1/locations/${encodeURIComponent(input.location_id)}`,
            retries: 3
        });

        return OutputSchema.parse(response.data);
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
