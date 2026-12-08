import { z } from 'zod';
import { createAction } from 'nango';

const InputSchema = z.object({});

// HitPay returns { <setting key>: { value } } for the settings the business has saved, or [] when none are saved.
const ProviderSettingsSchema = z.union([z.array(z.unknown()), z.record(z.string(), z.object({ value: z.unknown() }).passthrough())]);

const LateFeeSchema = z
    .object({
        late_fee_type: z.string().nullable().optional().describe('percentage_of_total, percentage_of_outstanding or fixed_amount'),
        late_fee_percentage: z.union([z.number(), z.string()]).nullable().optional().describe('Rate between 0 and 1. Example: 0.05 = 5%'),
        late_fee_fixed_amount: z.number().nullable().optional().describe('Fixed late fee in major units of the business currency.'),
        late_fee_grace_period: z.union([z.number(), z.string()]).nullable().optional().describe('Days after the due date before the fee applies.')
    })
    .passthrough();

const OutputSchema = z
    .object({
        title: z.string().optional().describe('Default invoice title.'),
        description: z.string().optional().describe('Default invoice description.'),
        footer: z.string().optional().describe('Default invoice footer (HTML).'),
        late_fee: LateFeeSchema.optional().describe('Default late fee applied to new invoices.'),
        custom_fields: z.unknown().optional().describe('Custom customer fields shown on invoices (field definitions).')
    })
    .passthrough();

const action = createAction({
    description:
        "Get the HitPay business's default invoice settings: title, description, footer, late fee and custom customer fields. Each setting is returned unwrapped (HitPay's { value } wrapper removed); settings the business never saved are absent. Use it before create-invoice to reuse the business defaults. Read-only.",
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read'],

    exec: async (nango): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — GET /v1/invoice-settings
        const response = await nango.get({
            endpoint: '/v1/invoice-settings',
            retries: 3
        });

        const settings = ProviderSettingsSchema.parse(response.data);
        if (Array.isArray(settings)) {
            return {};
        }

        return OutputSchema.parse(Object.fromEntries(Object.entries(settings).map(([key, setting]) => [key, setting.value])));
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
