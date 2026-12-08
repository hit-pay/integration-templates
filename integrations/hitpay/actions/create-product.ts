import { z } from 'zod';
import { createAction } from 'nango';

import { idempotencyHeaders, IdempotencyKeyInput } from '../helpers/idempotency.js';

const ChannelSchema = z.enum(['invoice', 'pos', 'online_store', 'self_serve']);

const SupportedCurrencyPriceSchema = z.object({
    currency: z.string().length(3).describe('Store-supported currency (3 letters), not the business home currency. Each currency once. Example: usd'),
    price: z.number().min(0).describe('Price in this currency, major units (max 2 decimals). Example: 9.9'),
    price_before_discount: z.number().min(0).nullable().optional().describe('Strike-through price in this currency, major units, must be >= price.')
});

const LocationInventorySchema = z.object({
    id: z.string().describe('Business location ID (UUID), from list-locations.'),
    manage_inventory: z.boolean().optional().describe('Track stock at this location.'),
    quantity: z.number().int().min(0).max(999999).nullable().optional().describe('Stock at this location.'),
    quantity_alert_level: z.number().int().min(0).max(999999).nullable().optional().describe('Low-stock alert level at this location.')
});

const VariationSchema = z.object({
    values: z
        .array(
            z.object({
                key: z.string().describe('Option name. Example: Size'),
                value: z.string().describe('Option value. Example: L')
            })
        )
        .min(1)
        .describe('Option values that identify this variation, unique across variations. Example: [{"key":"Size","value":"L"}]'),
    price: z.number().min(0).optional().describe('Variation price in major units (max 2 decimals). Required unless open_amount is true. Example: 12.5'),
    open_amount: z.boolean().optional().describe('Let the customer enter the price for this variation.'),
    barcode: z.string().max(64).nullable().optional(),
    product_variation_weight: z.number().int().min(1).max(999999).nullable().optional().describe('Weight in grams, used for shipping.'),
    quantity: z.number().int().min(0).max(999999).nullable().optional().describe('Stock, when is_manageable is true.'),
    quantity_alert_level: z.number().int().min(0).max(999999).nullable().optional(),
    order: z.number().int().min(0).optional().describe('Display order of the variation.'),
    supported_currency_prices: z.array(SupportedCurrencyPriceSchema).optional().describe('Prices of this variation in other store-supported currencies.'),
    locations: z.array(LocationInventorySchema).min(1).max(100).optional().describe('Per-location availability and stock for this variation.')
});

const AddOnOptionValueSchema = z.object({
    option_value: z.string().describe('Option label, unique within the add-on (case-insensitive). Example: Extra shot'),
    option_price: z.number().min(0).nullable().optional().describe('Extra charge in major units (max 2 decimals). Example: 1.5')
});

const ProductAddOnSchema = z.object({
    business_add_on_id: z
        .string()
        .optional()
        .describe('Existing add-on ID (UUID), from list-add-ons. Omit to create a new add-on inline from name, option_type and option_values.'),
    order_weight: z.number().int().optional().describe('Display order on the product. Default 0.'),
    name: z.string().max(255).optional().describe('New add-on name. Required when business_add_on_id is omitted.'),
    option_type: z.enum(['checkbox', 'radio', 'text', 'select']).optional().describe('New add-on input type. Required when business_add_on_id is omitted.'),
    option_values: z.array(AddOnOptionValueSchema).min(1).optional().describe('New add-on options. Required when business_add_on_id is omitted.'),
    min_selection: z.number().int().min(0).nullable().optional().describe('Minimum options the customer must pick.'),
    max_selection: z.number().int().min(0).nullable().optional().describe('Maximum options the customer can pick, >= min_selection.'),
    is_required: z.boolean().optional().describe('Customer must choose this add-on.')
});

const DigitalContentLinkSchema = z.object({
    name: z.string().max(100).describe('Content name shown to the buyer.'),
    order: z.number().int().max(100).describe('Display order.'),
    link: z.string().max(200).describe('URL the buyer receives after paying. Example: https://example.com/download/ebook')
});

const InputSchema = z.object({
    name: z.string().max(128).describe('Product name.'),
    price: z.number().min(0).optional().describe('Price in major units (max 2 decimals). Required unless open_amount is true. Example: 12.5'),
    open_amount: z.boolean().optional().describe('Let the customer enter the price (pay-what-you-want).'),
    price_before_discount: z.number().min(0).nullable().optional().describe('Strike-through price in major units, must be >= price.'),
    supported_currency_prices: z
        .array(SupportedCurrencyPriceSchema)
        .optional()
        .describe('Prices in other store-supported currencies (products without variations).'),
    headline: z.string().max(255).nullable().optional(),
    description: z.string().nullable().optional().describe('HTML description (sanitised by HitPay).'),
    stock_keeping_unit: z.string().max(32).nullable().optional().describe('SKU, unique per business.'),
    barcode: z.string().max(64).nullable().optional().describe('Barcode of the product (when it has no variations).'),
    type: z.enum(['physical', 'digital']).optional().describe('Default physical.'),
    password_protected: z.boolean().optional().describe('Protect digital content with a password. Required when type is digital.'),
    digital_content: z
        .array(DigitalContentLinkSchema)
        .max(10)
        .optional()
        .describe('Download links delivered for a digital product. File uploads are not supported here.'),
    publish: z.boolean().optional().describe('true (default) = published, false = draft.'),
    is_pinned: z.boolean().optional(),
    is_taxable: z.boolean().optional().describe('Default true.'),
    is_manageable: z.boolean().optional().describe('Track inventory for this product. Default false.'),
    allow_back_order: z.boolean().optional().describe('Keep selling when out of stock. Required when is_manageable is true.'),
    quantity: z
        .number()
        .int()
        .min(0)
        .max(999999)
        .nullable()
        .optional()
        .describe('Stock quantity (products without variations, when is_manageable is true). Required with quantity_alert_level.'),
    quantity_alert_level: z.number().int().min(0).max(999999).nullable().optional().describe('Low-stock alert level.'),
    min_order_quantity: z.number().int().min(0).nullable().optional(),
    max_order_quantity: z.number().int().min(0).max(999).nullable().optional(),
    category_ids: z.array(z.string()).max(5).optional().describe('Product category IDs (UUIDs, max 5), from list-product-categories.'),
    channels: z.array(ChannelSchema).optional().describe('Sales channels the product is available on.'),
    location_ids: z
        .array(z.string())
        .min(1)
        .max(100)
        .optional()
        .describe(
            'Business location IDs (UUIDs, from list-locations) to make the product available at. Omit both this and locations to use all active locations.'
        ),
    locations: z.array(LocationInventorySchema).min(1).max(100).optional().describe('Per-location availability and stock (products without variations).'),
    auto_tag_new_locations: z.boolean().optional().describe('Make the product available at locations created later. Default true.'),
    product_unit: z
        .enum([
            'piece',
            'dozen',
            'kilogram',
            'gram',
            'liter',
            'milliliter',
            'meter',
            'centimeter',
            'feet',
            'set',
            'minute',
            'hour',
            'day',
            'month',
            'year',
            'service',
            'packet',
            'box',
            'case',
            'pair'
        ])
        .optional()
        .describe('Unit of measure. Required with product_unit_value.'),
    product_unit_value: z.number().min(0.01).max(99.99).optional().describe('Quantity per unit, e.g. 0.5 (kilogram). Required with product_unit.'),
    product_weight: z.number().int().min(1).max(999999).nullable().optional().describe('Weight in grams, used for shipping.'),
    delivery_method_required: z.boolean().optional().describe('Customer must choose shipping or pickup in the online store. Default true.'),
    emoji: z.string().nullable().optional().describe('A single emoji shown when the product has no image.'),
    variation: z.array(VariationSchema).max(100).optional().describe('Variations (max 100). Each needs values and a price unless open_amount.'),
    product_add_ons: z
        .array(ProductAddOnSchema)
        .optional()
        .describe('Add-ons to link: an existing one by business_add_on_id, or a new one created inline from name, option_type and option_values.'),
    currency: z.string().optional().describe('Show prices in the response in this store-supported currency. Not stored.'),
    ...IdempotencyKeyInput
});

const OutputSchema = z
    .object({
        id: z.string().describe('Product ID (UUID).'),
        business_id: z.string().optional(),
        name: z.string(),
        currency: z.string().optional().describe('Lowercase currency of price. Example: sgd'),
        price: z.number().nullable().optional().describe('Price in major units. Example: 12.5'),
        price_before_discount: z.number().nullable().optional().describe('Strike-through price in major units.'),
        status: z.string().optional().describe('published or draft'),
        type: z.string().optional().describe('physical or digital'),
        has_variations: z.boolean().optional(),
        handle: z.string().nullable().optional().describe('URL handle generated from the name.'),
        product_url: z.string().optional().describe('Public product page URL.'),
        published_at: z.string().nullable().optional().describe('ISO 8601 with offset, null for drafts.'),
        created_at: z.string().optional().describe('ISO 8601 with offset. Example: 2026-12-08T10:00:00+08:00'),
        updated_at: z.string().optional()
    })
    .passthrough();

const action = createAction({
    description:
        'Create a product in the HitPay catalogue (published by default; pass publish=false for a draft). Supports variations, prices in other store currencies, categories (IDs from list-product-categories), locations and stock (IDs from list-locations), sales channels, digital download links, and linking existing add-ons (IDs from list-add-ons) or creating new add-ons inline. Without location_ids/locations the product is available at all active locations. Product images, variation images and digital content files are not supported because multipart uploads are not possible in actions.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:create'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const { idempotency_key, product_add_ons, digital_content, ...fields } = input;

        const data: Record<string, unknown> = {
            ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)),
            ...(digital_content !== undefined && {
                digital_content: digital_content.map((item) => ({ ...item, type: 'link' }))
            }),
            ...(product_add_ons !== undefined && {
                product_add_ons: product_add_ons.map(({ business_add_on_id, order_weight, ...addOn }) => ({
                    ...(business_add_on_id === undefined && Object.fromEntries(Object.entries(addOn).filter(([, value]) => value !== undefined))),
                    pivot: {
                        ...(business_add_on_id !== undefined && { business_add_on_id }),
                        order_weight: order_weight ?? 0
                    }
                }))
            })
        };

        // https://docs.hitpayapp.com/apis/overview — POST /v1/products
        const response = await nango.post({
            endpoint: '/v1/products',
            data,
            headers: idempotencyHeaders(idempotency_key),
            retries: 3
        });

        return OutputSchema.parse(response.data);
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
