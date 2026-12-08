import { z } from 'zod';
import { createAction } from 'nango';

const InputSchema = z.object({
    tax_id: z.string().describe('Tax setting ID (UUID), from list-taxes. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d')
});

const OutputSchema = z
    .object({
        id: z.string().describe('Tax setting ID (UUID).'),
        name: z.string().nullable().optional(),
        rate: z.number().describe('Tax rate as a fraction: 0.09 = 9%.'),
        tax_inclusive: z.number().optional().describe('1 = prices already include this tax, 0 = tax is added on top.'),
        created_at: z.string().optional().describe('ISO 8601 with offset. Example: 2026-12-08T10:00:00+08:00'),
        updated_at: z.string().optional()
    })
    .passthrough();

const action = createAction({
    description:
        'Get one tax setting of the HitPay business (e.g. GST/VAT): name, rate as a fraction and whether prices include it. Needs a tax_id from list-taxes. Read-only; returns 403 when the tax setting belongs to another business.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — GET /v1/taxes/{taxsetting}
        const response = await nango.get({
            endpoint: `/v1/taxes/${encodeURIComponent(input.tax_id)}`,
            retries: 3
        });

        return OutputSchema.parse(response.data);
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
