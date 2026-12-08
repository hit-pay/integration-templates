import { z } from 'zod';
import { createAction } from 'nango';

const InputSchema = z.object({
    pickup_id: z.string().describe('Pickup point ID (UUID), from list-pickups. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d')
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

const OutputSchema = z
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

const action = createAction({
    description:
        'Get one self-pickup point of the HitPay online store: address, status, linked business location, time slots and preparation time. Needs a pickup_id from list-pickups. Read-only; returns 403 when the pickup point belongs to another business.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — GET /v1/pickups/{pickup}
        const response = await nango.get({
            endpoint: `/v1/pickups/${encodeURIComponent(input.pickup_id)}`,
            retries: 3
        });

        const pickup = ProviderPickupSchema.parse(response.data);

        // HitPay sends location: 1 (an integer) when the pickup has no location; expose that as null.
        return OutputSchema.parse({ ...pickup, location: typeof pickup.location === 'object' ? pickup.location : null });
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
