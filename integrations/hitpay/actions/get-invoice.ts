import { z } from 'zod';
import { createAction } from 'nango';

import { toAmount } from '../helpers/amount.js';

const InputSchema = z.object({
    invoice_id: z.string().describe('Invoice ID (UUID), from list-invoices or create-invoice. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d')
});

const RawAmountSchema = z.union([z.number(), z.string()]).nullable().optional();

const ProviderInvoiceSchema = z
    .object({
        id: z.string(),
        currency: z.string(),
        status: z
            .union([z.array(z.string()), z.string()])
            .nullable()
            .optional(),
        amount: RawAmountSchema,
        balance_amount: RawAmountSchema,
        amount_paid: RawAmountSchema,
        amount_no_tax: RawAmountSchema,
        subtotal: RawAmountSchema,
        payment_detail_pending: RawAmountSchema,
        payment_detail_paid: RawAmountSchema
    })
    .passthrough();

const OutputSchema = z
    .object({
        id: z.string().describe('Invoice ID (UUID).'),
        invoice_number: z.union([z.string(), z.number()]).nullable().optional(),
        type: z.string().optional().describe('invoice or repeating_invoice'),
        status: z
            .array(z.string())
            .describe(
                'Status tags. One-off: draft, pending, sent, paid, partiality_paid, voided, plus overdue when past due, e.g. ["partiality_paid","overdue"]. Repeating: active, paused, canceled, completed.'
            ),
        currency: z.string().describe('Lowercase currency. Example: sgd'),
        amount: z.number().optional().describe('Total in major units, after discounts, tax and late fee.'),
        balance_amount: z.number().optional().describe('Amount still due, major units.'),
        amount_paid: z.number().optional().describe('Amount paid so far, major units.'),
        amount_no_tax: z.number().optional().describe('Total before tax, major units.'),
        subtotal: z.number().optional().describe('Subtotal before stackable discounts and tax, major units.'),
        payment_detail_pending: z.number().optional().describe('Partial payments only: amount still due, major units.'),
        payment_detail_paid: z
            .number()
            .optional()
            .describe('Partial payments only: sum of completed partial payments. HitPay truncates it to a whole number of major units.'),
        payment_by: z.string().optional().describe('amount or product'),
        business_customer_id: z.string().nullable().optional().describe('Customer ID (UUID).'),
        email: z.string().nullable().optional().describe('Customer email.'),
        reference: z.string().nullable().optional(),
        invoice_date: z.string().nullable().optional().describe('Format YYYY-MM-DD.'),
        due_date: z.string().nullable().optional().describe('Format YYYY-MM-DD.'),
        invoice_link: z.string().nullable().optional().describe('Hosted invoice URL the customer pays at.'),
        attached_file: z.string().nullable().optional().describe('Storage path of the attached file, if any.'),
        created_at: z.string().optional().describe('ISO 8601 with offset. Example: 2026-12-08T10:00:00+08:00'),
        updated_at: z.string().optional()
    })
    .passthrough();

function toInvoice(raw: unknown): z.infer<typeof OutputSchema> {
    const invoice = ProviderInvoiceSchema.parse(raw);
    return OutputSchema.parse({
        ...invoice,
        status: typeof invoice.status === 'string' ? [invoice.status] : (invoice.status ?? []),
        amount: toAmount(invoice.amount),
        balance_amount: toAmount(invoice.balance_amount),
        amount_paid: toAmount(invoice.amount_paid),
        amount_no_tax: toAmount(invoice.amount_no_tax),
        subtotal: toAmount(invoice.subtotal),
        payment_detail_pending: toAmount(invoice.payment_detail_pending),
        payment_detail_paid: toAmount(invoice.payment_detail_paid)
    });
}

const action = createAction({
    description:
        'Get one HitPay invoice by ID: status tags, amounts in major units, customer, line items (products), stackable discounts, tax, partial payments, recipients, payment requests, charges and the hosted invoice_link. Needs the invoice ID from list-invoices or create-invoice.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — GET /v1/invoices/{invoice}
        const response = await nango.get({
            endpoint: `/v1/invoices/${encodeURIComponent(input.invoice_id)}`,
            retries: 3
        });

        return toInvoice(response.data);
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
