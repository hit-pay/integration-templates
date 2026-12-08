import { z } from 'zod';
import { createAction } from 'nango';

const InputSchema = z.object({
    customer_id: z.string().describe('Customer ID (UUID), from list-customers. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d')
});

const AddressSchema = z
    .object({
        street: z.string().nullable().optional(),
        street_2: z.string().nullable().optional(),
        building: z.string().nullable().optional(),
        city: z.string().nullable().optional(),
        state: z.string().nullable().optional(),
        postal_code: z.string().nullable().optional(),
        country: z.string().nullable().optional().describe('Two-letter country code, lowercase. Example: sg')
    })
    .passthrough();

const OutputSchema = z
    .object({
        id: z.string().describe('Customer ID (UUID).'),
        name: z.string().nullable().optional(),
        email: z.string().optional().describe('Lowercase email. Empty string when the customer has no email.'),
        phone_number: z.string().nullable().optional().describe('Digits only, without the country code.'),
        phone_number_country_code: z.union([z.string(), z.number()]).nullable().optional().describe('Dialling code without +. Example: 65'),
        birth_date: z.string().nullable().optional().describe('Serialized as a UTC timestamp at midnight. Example: 1990-01-31T00:00:00.000000Z'),
        gender: z.string().nullable().optional().describe('female or male'),
        remark: z.string().nullable().optional(),
        address: AddressSchema.nullable().optional(),
        address_line: z.string().nullable().optional().describe('Address formatted on one line.'),
        created_at: z.string().optional().describe('ISO 8601 with offset. Example: 2026-12-08T10:00:00+08:00'),
        updated_at: z.string().optional()
    })
    .passthrough();

const action = createAction({
    description: 'Get one HitPay customer by customer_id (UUID, from list-customers): name, email, phone number, birth date, gender, remark and address.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['customer:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — GET /v1/customers/{customer}
        const response = await nango.get({
            endpoint: `/v1/customers/${encodeURIComponent(input.customer_id)}`,
            retries: 3
        });

        return OutputSchema.parse(response.data);
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
