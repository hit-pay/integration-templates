import { z } from 'zod';
import { createAction } from 'nango';

const InputSchema = z.object({});

const StoreSettingsSchema = z
    .object({
        id: z.string().describe('Store settings ID (UUID).'),
        meta_title: z.string().nullable().optional().describe('SEO title of the online store; the business name when not set.'),
        meta_description: z.string().nullable().optional(),
        shop_state: z.union([z.number(), z.boolean()]).nullable().optional().describe('1 = online store open, 0 = closed.'),
        enable_datetime: z.string().nullable().optional().describe('When a closed store opens automatically, as stored by HitPay.'),
        can_pick_up: z.union([z.boolean(), z.number()]).nullable().optional().describe('Whether customers can choose self pickup.'),
        enabled_shipping: z.boolean().nullable().optional().describe('Whether shipping is enabled.'),
        seller_notes: z.string().nullable().optional(),
        thank_message: z.string().nullable().optional().describe('Message shown after checkout.'),
        is_redirect_order_completion: z.boolean().nullable().optional(),
        url_redirect_order_completion: z.string().nullable().optional().describe('URL customers are sent to after checkout when redirect is on.'),
        tax_applies_to: z.string().nullable().optional(),
        tax_settings_id: z.string().nullable().optional().describe('Tax setting ID (UUID) applied to the store, see get-tax.'),
        tax_setting: z
            .object({ id: z.string(), name: z.string().nullable().optional(), rate: z.number().optional() })
            .passthrough()
            .nullable()
            .optional()
            .describe('The applied tax setting; rate is a fraction (0.09 = 9%).'),
        hide_sold_out_products: z.boolean().nullable().optional(),
        order_form: z.unknown().optional().describe('Checkout form fields (name, email, phone, remarks and custom fields) with include/required flags.'),
        access_protected: z.boolean().nullable().optional().describe('Whether the store needs an access code to enter.'),
        access_code_message: z.string().nullable().optional(),
        button_labels: z.unknown().optional(),
        google_analytics_id: z.string().nullable().optional(),
        pixel_id: z.string().nullable().optional().describe('Meta (Facebook) pixel ID.'),
        favicon_url: z.string().nullable().optional(),
        default_currency: z
            .object({ currency: z.string().nullable().optional(), use_location: z.boolean().optional() })
            .passthrough()
            .optional()
            .describe("Store display currency, and whether it follows the visitor's location.")
    })
    .passthrough();

const ProviderResponseSchema = z.object({
    store_settings: StoreSettingsSchema
});

const OutputSchema = StoreSettingsSchema;

const action = createAction({
    description:
        'Get the online store settings of the HitPay business: open/closed state, SEO title and description, shipping and self pickup switches, applied tax, checkout form fields, post-checkout message or redirect, access protection, analytics IDs and display currency. Read-only; the access code itself is not returned.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read'],

    exec: async (nango): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — GET /v1/store-settings
        const response = await nango.get({
            endpoint: '/v1/store-settings',
            retries: 3
        });

        return ProviderResponseSchema.parse(response.data).store_settings;
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
