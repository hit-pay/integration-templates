import { z } from 'zod';
import { createAction } from 'nango';

import { idempotencyHeaders, IdempotencyKeyInput } from '../helpers/idempotency.js';

const AddressInput = z.object({
    street: z.string().max(255).nullable().optional(),
    street_2: z.string().max(255).nullable().optional(),
    building: z.string().max(255).nullable().optional(),
    city: z.string().max(255).nullable().optional(),
    state: z.string().max(255).nullable().optional(),
    postal_code: z.string().max(16).nullable().optional(),
    country: z
        .string()
        .max(255)
        .nullable()
        .optional()
        .describe('Two-letter country code. Longer values are cut to 2 letters ("singapore" becomes sg). Example: sg')
});

const InputSchema = z.object({
    email: z.string().optional().describe('Customer email, unique per business, stored lowercase. Required when phone_number is not given.'),
    phone_number: z
        .string()
        .optional()
        .describe(
            'Phone number without country code, digits only (a leading + is removed). 8-20 digits, or 7-20 for country codes 673, 960 and 354. Required when email is not given. Example: "91234567"'
        ),
    phone_number_country_code: z
        .string()
        .regex(/^\d{1,5}$/)
        .optional()
        .describe('Dialling code without +. Defaults to the business country code when phone_number is given. Example: "65"'),
    name: z.string().max(255).optional().describe('Customer name. Must not contain @, =, + or -.'),
    birth_date: z.string().optional().describe('Date of birth, format YYYY-MM-DD. Example: 1990-01-31'),
    gender: z.enum(['female', 'male']).optional(),
    remark: z.string().max(65536).optional().describe('Internal note. HTML tags are rejected.'),
    address: AddressInput.optional().describe('Postal address. HTML tags are rejected in every field.'),
    ...IdempotencyKeyInput
});

const AddressSchema = z
    .object({
        street: z.string().nullable().optional(),
        street_2: z.string().nullable().optional(),
        building: z.string().nullable().optional(),
        city: z.string().nullable().optional(),
        state: z.string().nullable().optional(),
        postal_code: z.string().nullable().optional(),
        country: z.string().nullable().optional()
    })
    .passthrough();

const OutputSchema = z
    .object({
        id: z.string().describe('Customer ID (UUID).'),
        name: z.string().nullable().optional(),
        email: z.string().optional().describe('Lowercase email. Empty string when the customer has no email.'),
        phone_number: z.string().nullable().optional(),
        phone_number_country_code: z.union([z.string(), z.number()]).nullable().optional(),
        address: AddressSchema.nullable().optional(),
        created_at: z.string().optional().describe('ISO 8601 with offset. Example: 2026-12-08T10:00:00+08:00'),
        updated_at: z.string().optional()
    })
    .passthrough();

const action = createAction({
    description:
        'Create a customer in HitPay. Give email or phone_number (at least one); name, birth date, gender, remark and address are optional. Fails with a validation error when the email already belongs to another customer: use list-customers with keywords to find that customer instead. Creates a customer record only, no email is sent.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['customer:create'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const { idempotency_key, ...fields } = input;

        if (!fields.email && !fields.phone_number) {
            throw new nango.ActionError({
                type: 'invalid_input',
                message: 'Either email or phone_number is required to create a HitPay customer.'
            });
        }

        // https://docs.hitpayapp.com/apis/overview — POST /v1/customers
        const response = await nango.post({
            endpoint: '/v1/customers',
            data: Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)),
            headers: idempotencyHeaders(idempotency_key),
            retries: 3
        });

        return OutputSchema.parse(response.data);
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
