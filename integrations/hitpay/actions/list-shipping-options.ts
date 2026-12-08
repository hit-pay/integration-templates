import { z } from 'zod';
import { createAction } from 'nango';

import { centsToAmount } from '../helpers/amount.js';
import { buildQuery } from '../helpers/pagination.js';

const InputSchema = z.object({
    currency: z
        .string()
        .length(3)
        .optional()
        .describe(
            'Show rates converted to this store-supported currency (3 letters). Example: usd. Omit for the business home currency. When a rate cannot be converted, rate is absent and is_unavailable_for_selected_currency is true.'
        )
});

const ProviderShippingSchema = z
    .object({
        id: z.string(),
        currency: z.string().nullable().optional(),
        rate: z.number().nullable().optional()
    })
    .passthrough();

const ShippingSchema = z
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

const ProviderResponseSchema = z.object({
    is_enabled: z.boolean(),
    is_can_pick_up: z.boolean(),
    shippings: z.array(z.unknown())
});

const OutputSchema = z.object({
    items: z.array(ShippingSchema),
    is_enabled: z.boolean().describe('Whether shipping is enabled for the online store.'),
    is_can_pick_up: z.boolean().describe('Whether customers can choose self pickup at checkout.')
});

const action = createAction({
    description:
        'List all shipping options of the HitPay online store (not paginated), with whether shipping and self pickup are enabled. Each option has its calculation (flat, fee per unit or weight based), rate in major units and destination countries. Use it to find a shipping option ID or to quote shipping. Read-only.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const params = buildQuery({ currency: input.currency });

        // https://docs.hitpayapp.com/apis/overview — GET /v1/shipping
        const response = await nango.get({
            endpoint: '/v1/shipping',
            ...(params !== undefined && { params }),
            retries: 3
        });

        const data = ProviderResponseSchema.parse(response.data);

        // HitPay sends rate in cents of the displayed currency.
        const items = z
            .array(ProviderShippingSchema)
            .parse(data.shippings)
            .map((shipping) => ShippingSchema.parse({ ...shipping, rate: centsToAmount(shipping.rate, shipping.currency) }));

        return {
            items,
            is_enabled: data.is_enabled,
            is_can_pick_up: data.is_can_pick_up
        };
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
