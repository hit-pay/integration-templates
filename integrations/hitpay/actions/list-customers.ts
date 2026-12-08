import { z } from 'zod';
import { createAction } from 'nango';

import { buildQuery, cursorInfo, CursorInfoSchema, CursorPaginatedSchema } from '../helpers/pagination.js';

const InputSchema = z.object({
    cursor: z.string().optional().describe('Opaque cursor from next_cursor of the previous response. Omit for the first page.'),
    per_page: z
        .union([z.literal(5), z.literal(10), z.literal(20), z.literal(25), z.literal(50), z.literal(100)])
        .optional()
        .describe('Customers per page: 5, 10, 20, 25, 50 or 100. Default 25.'),
    keywords: z
        .string()
        .max(100)
        .optional()
        .describe(
            'Comma-separated search terms, matched with OR. An email matches email (partial), a UUID matches the customer ID exactly, anything else matches name or phone number (partial). Example: "jane@example.com,98765432"'
        )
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

const CustomerSchema = z
    .object({
        id: z.string().describe('Customer ID (UUID).'),
        name: z.string().nullable().optional(),
        email: z.string().optional().describe('Lowercase email. Empty string when the customer has no email.'),
        phone_number: z.string().nullable().optional().describe('Digits only, without the country code.'),
        phone_number_country_code: z.union([z.string(), z.number()]).nullable().optional().describe('Dialling code without +. Example: 65'),
        address: AddressSchema.nullable().optional(),
        created_at: z.string().optional().describe('ISO 8601 with offset. Example: 2026-12-08T10:00:00+08:00'),
        updated_at: z.string().optional()
    })
    .passthrough();

const OutputSchema = z.object({
    items: z.array(CustomerSchema),
    ...CursorInfoSchema
});

const action = createAction({
    description:
        'List customers of the HitPay business, newest first, with cursor pagination and an optional keyword search on email, customer ID, name or phone number. Use it to find a customer_id for get-customer, update-customer or delete-customer. Pass next_cursor as cursor to get the next page.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['customer:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const params = buildQuery({
            cursor: input.cursor,
            per_page: input.per_page,
            keywords: input.keywords
        });

        // https://docs.hitpayapp.com/apis/overview — GET /v1/customers
        const response = await nango.get({
            endpoint: '/v1/customers',
            ...(params !== undefined && { params }),
            retries: 3
        });

        const page = CursorPaginatedSchema.parse(response.data);

        return {
            items: z.array(CustomerSchema).parse(page.data),
            ...cursorInfo(page.meta)
        };
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
