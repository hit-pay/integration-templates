import { z } from 'zod';
import { createAction } from 'nango';

import { buildQuery } from '../helpers/pagination.js';

const InputSchema = z.object({
    add_on_id: z.string().describe('Add-on ID (UUID), from list-add-ons. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d'),
    with_products: z.boolean().optional().describe('Include the products the add-on is linked to (id, name, image, emoji, price_display, pivot.order_weight).')
});

const OutputSchema = z
    .object({
        id: z.string().describe('Add-on ID (UUID).'),
        name: z.string(),
        option_type: z.string().optional().describe('checkbox, radio, text or select'),
        option_values: z.array(z.unknown()).nullable().optional().describe('Options as [{option_value, option_price}], option_price in major units.'),
        min_selection: z.number().nullable().optional(),
        max_selection: z.number().nullable().optional(),
        is_required: z.union([z.boolean(), z.number()]).nullable().optional().describe('Customer must choose this add-on (true/false or 1/0).'),
        products: z.array(z.unknown()).optional().describe('Linked products, only with with_products=true.'),
        created_at: z.string().nullable().optional().describe('ISO 8601 UTC. Example: 2026-12-08T02:00:00.000000Z'),
        updated_at: z.string().nullable().optional()
    })
    .passthrough();

const action = createAction({
    description:
        'Get one HitPay product add-on by ID (from list-add-ons): name, type, options with prices in major units, selection limits and, with with_products=true, the products it is linked to.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const params = buildQuery({ with_products: input.with_products });

        // https://docs.hitpayapp.com/apis/overview — GET /v1/add-ons/{add_on}
        const response = await nango.get({
            endpoint: `/v1/add-ons/${encodeURIComponent(input.add_on_id)}`,
            ...(params !== undefined && { params }),
            retries: 3
        });

        return OutputSchema.parse(response.data);
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
