import { z } from 'zod';
import { createAction } from 'nango';

const InputSchema = z.object({});

const OutputSchema = z
    .object({
        id: z.string().describe('HitPay business ID (UUID). Example: 3f2b8c1e-7d4a-4e9b-a1c6-5e8f0d2b9a74'),
        name: z.string().optional(),
        display_name: z.string().optional(),
        email: z.string().optional(),
        country: z.string().optional().describe('Two-letter country code. Example: sg'),
        currency: z.string().optional().describe('Home currency, lowercase. Example: sgd'),
        payment_enabled: z.boolean().optional(),
        status: z.string().optional()
    })
    .passthrough();

const action = createAction({
    description:
        'Get the connected HitPay business: id, name, email, country, home currency and whether payments are enabled. Use it to check the connection or to read the business currency before creating products or payments.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: [],

    exec: async (nango): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — GET /v1/info (OAuth only, no scope required)
        const response = await nango.get({
            endpoint: '/v1/info',
            retries: 3
        });

        return OutputSchema.parse(response.data);
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
