import { z } from 'zod';
import { createAction } from 'nango';

import { idempotencyHeaders, IdempotencyKeyInput } from '../helpers/idempotency.js';

const AddOnLinkSchema = z.object({
    business_add_on_id: z.string().describe('Existing add-on ID (UUID), from list-add-ons.'),
    order_weight: z.number().int().optional().describe('Display order on the product. Default 0.')
});

const InputSchema = z.object({
    product_id: z.string().describe('Product ID (UUID). Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d'),
    name: z.string().max(128).optional(),
    price: z.number().optional().describe('Price in major units. Example: 12.5'),
    open_amount: z.boolean().optional().describe('Let the customer enter the price (pay-what-you-want).'),
    price_before_discount: z.number().nullable().optional().describe('Strike-through price in major units, must be >= price. null clears it.'),
    headline: z.string().max(255).nullable().optional(),
    description: z.string().nullable().optional().describe('HTML description.'),
    stock_keeping_unit: z.string().max(32).nullable().optional().describe('SKU, unique per business.'),
    barcode: z.string().max(64).nullable().optional(),
    publish: z.boolean().optional().describe('true = published, false = draft.'),
    is_pinned: z.boolean().optional(),
    is_taxable: z.boolean().optional(),
    is_manageable: z.boolean().optional().describe('Track inventory for this product.'),
    quantity: z.number().int().min(0).nullable().optional().describe('Stock quantity, when inventory is tracked.'),
    quantity_alert_level: z.number().int().min(0).nullable().optional(),
    min_order_quantity: z.number().int().min(0).nullable().optional(),
    max_order_quantity: z.number().int().max(999).nullable().optional(),
    allow_back_order: z.boolean().optional(),
    category_ids: z.array(z.string()).max(5).optional().describe('Replace the product categories (max 5 IDs, from list-product-categories).'),
    channels: z.array(z.enum(['invoice', 'pos', 'online_store', 'self_serve'])).optional(),
    emoji: z.string().nullable().optional(),
    handle: z.string().optional().describe('URL handle, unique per business.'),
    product_add_ons: z
        .array(AddOnLinkSchema)
        .optional()
        .describe('Replace the add-ons linked to the product. Omit to keep the current add-ons; pass [] to remove them all.'),
    variation: z.array(z.record(z.string(), z.unknown())).optional().describe('New variations to add, each with price and values [{key, value}].'),
    existing_variation: z
        .array(z.record(z.string(), z.unknown()))
        .optional()
        .describe('Existing variations to change, each with id, values [{key, value}] and the fields to set.'),
    deleted_variation: z.array(z.record(z.string(), z.unknown())).optional().describe('Variations to delete, each with id and values.'),
    ...IdempotencyKeyInput
});

const ProviderAddOnSchema = z
    .object({
        id: z.string(),
        pivot: z.object({ business_add_on_id: z.string().optional(), order_weight: z.number().nullable().optional() }).passthrough().nullable().optional()
    })
    .passthrough();

const ProviderProductSchema = z
    .object({
        id: z.string(),
        name: z.string(),
        price: z.number().nullable().optional(),
        open_amount: z.boolean().nullable().optional(),
        barcode: z.string().nullable().optional(),
        quantity: z.number().nullable().optional(),
        quantity_alert_level: z.number().nullable().optional(),
        has_variations: z.boolean().nullable().optional(),
        product_add_ons: z.array(ProviderAddOnSchema).nullable().optional()
    })
    .passthrough();

const OutputSchema = z
    .object({
        id: z.string(),
        name: z.string(),
        currency: z.string().optional(),
        price: z.number().nullable().optional().describe('Price in major units.'),
        status: z.string().optional()
    })
    .passthrough();

const action = createAction({
    description:
        "Update a HitPay product. Only the fields you pass change: HitPay's PATCH replaces name, price, barcode, stock and add-ons, so this action reads the product first and sends its current values for anything you omit. Images cannot be changed here.",
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read', 'commerce:update'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const { product_id, product_add_ons, idempotency_key, ...changes } = input;
        const endpoint = `/v1/products/${encodeURIComponent(product_id)}`;

        // https://docs.hitpayapp.com/apis/overview — GET /v1/products/{product}
        const current = ProviderProductSchema.parse((await nango.get({ endpoint, retries: 3 })).data);

        // HitPay requires name and price on every PATCH, resets the default variation's barcode/stock
        // when they are omitted, and always unlinks add-ons before re-linking the ones sent.
        const preserved: Record<string, unknown> = {
            name: current.name,
            ...(current.open_amount ? { open_amount: true } : { price: current.price ?? 0 }),
            ...(!current.has_variations && {
                barcode: current.barcode ?? null,
                quantity: current.quantity ?? null,
                quantity_alert_level: current.quantity_alert_level ?? null
            })
        };

        const addOns =
            product_add_ons ??
            (current.product_add_ons ?? []).map((addOn) => ({
                business_add_on_id: addOn.pivot?.business_add_on_id ?? addOn.id,
                order_weight: addOn.pivot?.order_weight ?? 0
            }));

        const data: Record<string, unknown> = {
            ...preserved,
            ...Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)),
            product_add_ons: addOns.map((addOn) => ({
                pivot: { business_add_on_id: addOn.business_add_on_id, order_weight: addOn.order_weight ?? 0 }
            }))
        };

        // https://docs.hitpayapp.com/apis/overview — PATCH /v1/products/{product}
        const response = await nango.patch({
            endpoint,
            data,
            headers: idempotencyHeaders(idempotency_key),
            retries: 3
        });

        return OutputSchema.parse(response.data);
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
