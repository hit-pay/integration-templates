import { z } from 'zod';
import { createAction } from 'nango';

import { centsToAmount } from '../helpers/amount.js';
import { buildQuery } from '../helpers/pagination.js';

const InputSchema = z.object({
    shipping_id: z.string().describe('Shipping option ID (UUID), from list-shipping-options. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d'),
    currency: z
        .string()
        .length(3)
        .optional()
        .describe(
            'Show the rate converted to this store-supported currency (3 letters). Example: usd. Omit for the business home currency. When the rate cannot be converted, rate is absent and is_unavailable_for_selected_currency is true.'
        )
});

const ProviderShippingSchema = z
    .object({
        id: z.string(),
        currency: z.string().nullable().optional(),
        rate: z.number().nullable().optional()
    })
    .passthrough();

const OutputSchema = z
    .object({
        id: z.string().describe('Shipping option ID (UUID).'),
        name: z.string().nullable().optional(),
        description: z.string().nullable().optional(),
        calculation: z.string().nullable().optional().describe('flat, fee_per_unit or weight_based.'),
        currency: z.string().optional().describe('Lowercase currency of rate. Example: sgd'),
        rate: z
            .number()
            .optional()
            .describe(
                'Shipping fee in major units. Example: 5.5. Absent when the option has no single rate (e.g. weight_based, see weight_range_pricing) or the rate cannot be converted.'
            ),
        weight_range_pricing: z
            .array(z.unknown())
            .nullable()
            .optional()
            .describe('Weight bands for weight_based options, as sent by HitPay: each band rate is in cents.'),
        is_active: z.boolean().nullable().optional(),
        is_unavailable_for_selected_currency: z.boolean().optional(),
        countries: z
            .array(z.object({ country: z.string().nullable().optional(), states: z.unknown().optional() }).passthrough())
            .optional()
            .describe('Countries (two-letter code, or "global") and states the option ships to.'),
        fulfilment_time_min: z.number().nullable().optional().describe('Minimum delivery time in days.'),
        fulfilment_time_max: z.number().nullable().optional().describe('Maximum delivery time in days.'),
        created_at: z.string().optional().describe('ISO 8601 with offset. Example: 2026-12-08T10:00:00+08:00'),
        updated_at: z.string().optional()
    })
    .passthrough();

const action = createAction({
    description:
        'Get one shipping option of the HitPay online store: calculation (flat, fee per unit or weight based), rate in major units, destination countries and delivery time. Needs a shipping_id from list-shipping-options. Read-only; returns 403 when the option belongs to another business.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const params = buildQuery({ currency: input.currency });

        // https://docs.hitpayapp.com/apis/overview — GET /v1/shipping/{shipping}
        const response = await nango.get({
            endpoint: `/v1/shipping/${encodeURIComponent(input.shipping_id)}`,
            ...(params !== undefined && { params }),
            retries: 3
        });

        const shipping = ProviderShippingSchema.parse(response.data);

        // HitPay sends rate in cents of the displayed currency.
        return OutputSchema.parse({ ...shipping, rate: centsToAmount(shipping.rate, shipping.currency) });
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
