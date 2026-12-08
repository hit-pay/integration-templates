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
    country: z.string().max(255).nullable().optional().describe('Two-letter country code. Longer values are cut to 2 letters. Example: sg')
});

const InputSchema = z.object({
    customer_id: z.string().describe('Customer ID (UUID), from list-customers. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d'),
    email: z
        .string()
        .nullable()
        .optional()
        .describe('New email, unique per business, stored lowercase. null removes it (the customer must keep a phone number).'),
    phone_number: z
        .string()
        .nullable()
        .optional()
        .describe(
            'New phone number without country code, digits only. 8-20 digits, or 7-20 for country codes 673, 960 and 354. null removes it (the customer must keep an email).'
        ),
    phone_number_country_code: z
        .string()
        .regex(/^\d{1,5}$/)
        .nullable()
        .optional()
        .describe(
            'Dialling code without +. Example: "65". When phone_number is sent without it, HitPay resets it to the business country code, so pass it together with phone_number.'
        ),
    name: z.string().max(255).nullable().optional().describe('Must not contain @, =, + or -. null clears it.'),
    birth_date: z.string().nullable().optional().describe('Format YYYY-MM-DD. null clears it.'),
    gender: z.enum(['female', 'male']).nullable().optional().describe('null clears it.'),
    remark: z.string().max(65536).nullable().optional().describe('Internal note. HTML tags are rejected. null clears it.'),
    address: AddressInput.optional().describe('Only the address fields you pass change; null clears a field.'),
    ...IdempotencyKeyInput
});

const ProviderCustomerSchema = z
    .object({
        id: z.string(),
        email: z.string().nullable().optional(),
        phone_number: z.string().nullable().optional(),
        phone_number_country_code: z.union([z.string(), z.number()]).nullable().optional()
    })
    .passthrough();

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
        'Update a HitPay customer (customer_id from list-customers). Only the fields you pass change; null clears a field. HitPay needs an email or phone number on every update, so when you pass neither this action reads the customer first and resends its current email (or phone number). Fails when the new email already belongs to another customer.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['customer:update'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const { customer_id, idempotency_key, ...changes } = input;
        const endpoint = `/v1/customers/${encodeURIComponent(customer_id)}`;

        const data: Record<string, unknown> = Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined));

        if (!changes.email && !changes.phone_number) {
            // https://docs.hitpayapp.com/apis/overview — GET /v1/customers/{customer}
            const current = ProviderCustomerSchema.parse((await nango.get({ endpoint, retries: 3 })).data);

            // Prefer the email: resending the phone number without its country code would reset the code.
            if (changes.email === undefined && current.email) {
                data['email'] = current.email;
            } else if (changes.phone_number === undefined && current.phone_number) {
                data['phone_number'] = current.phone_number;
                if (changes.phone_number_country_code === undefined && current.phone_number_country_code != null) {
                    data['phone_number_country_code'] = String(current.phone_number_country_code);
                }
            } else {
                throw new nango.ActionError({
                    type: 'invalid_input',
                    message: 'A HitPay customer must keep an email or a phone number: pass email or phone_number.'
                });
            }
        }

        // https://docs.hitpayapp.com/apis/overview — PATCH /v1/customers/{customer}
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
