import { z } from 'zod';
import { createAction } from 'nango';

import { toAmount } from '../helpers/amount.js';
import { idempotencyHeaders, IdempotencyKeyInput } from '../helpers/idempotency.js';

const CustomerInputSchema = z.object({
    email: z.string().describe('Customer email. HitPay finds the customer with this email and updates it with the fields below, or creates a new customer.'),
    name: z.string().max(255).optional(),
    phone_number: z.string().optional().describe('Digits only, 8-20 digits. Example: 91234567'),
    phone_number_country_code: z.string().optional().describe('Calling code without +. Example: 65'),
    birth_date: z.string().optional().describe('Format YYYY-MM-DD.'),
    gender: z.enum(['male', 'female']).optional(),
    remark: z.string().optional(),
    address: z
        .object({
            street: z.string().max(255).optional(),
            street_2: z.string().max(255).optional(),
            building: z.string().max(255).optional(),
            city: z.string().max(255).optional(),
            state: z.string().max(255).optional(),
            postal_code: z.string().max(16).optional(),
            country: z.string().optional().describe('Two-letter country code. Example: sg')
        })
        .optional()
});

const ProductLineSchema = z.object({
    product_id: z
        .string()
        .optional()
        .describe(
            'Catalogue product ID (UUID), from list-products. The product must be available on the invoice channel. Omit for a custom line and give name and price.'
        ),
    variation_id: z.string().optional().describe('Product variation ID (UUID), from get-product.'),
    name: z.string().max(255).optional().describe('Line name. Required without product_id; defaults to the product name.'),
    price: z
        .number()
        .min(1)
        .optional()
        .describe('Unit price in major units, at least 1. Required without product_id; defaults to the catalogue price. Example: 12.5'),
    description: z.string().max(5000).optional(),
    quantity: z.number().min(0).max(999999.99).describe('Quantity, up to 2 decimals. Example: 2'),
    discount: z.number().min(0).optional().describe('Fixed discount on this line in major units. Use either discount or percentage_discount.'),
    percentage_discount: z.number().min(0).max(1).optional().describe('Discount rate on this line, 0-1. Example: 0.1 = 10%')
});

const StackableDiscountSchema = z.object({
    name: z.string().max(100).optional(),
    discount: z.number().min(0).optional().describe('Fixed amount off in major units. Use either discount or percentage_discount.'),
    percentage_discount: z.number().min(0).max(1).optional().describe('Rate off, 0-1. Example: 0.1 = 10%'),
    order: z.number().int().min(1).max(100).describe('Order the discount is applied in, starting at 1.')
});

const InputSchema = z.object({
    customer_id: z
        .string()
        .optional()
        .describe('Existing customer ID (UUID), from list-customers. The customer must have an email. Give customer_id or customer.'),
    customer: CustomerInputSchema.optional().describe('Customer details, used when customer_id is omitted. Creates or updates the customer with this email.'),
    invoice_number: z
        .union([z.string(), z.number()])
        .optional()
        .describe('Unique invoice number, max 255 characters. Omit to let HitPay generate one (INV-XXXX-YYYYMMDD).'),
    auto_invoice_number: z.boolean().optional().describe('Let HitPay generate the invoice number. Defaults to true when invoice_number is omitted.'),
    invoice_date: z.string().describe('Invoice date, format YYYY-MM-DD. Example: 2026-12-08'),
    due_date: z.string().optional().describe('Due date, format YYYY-MM-DD.'),
    currency: z.string().describe('Currency the business can accept, 3 letters. Example: sgd'),
    payment_by: z.enum(['amount', 'product']).describe('amount = a fixed amount (give amount and subtotal); product = line items (give products).'),
    amount: z
        .number()
        .optional()
        .describe('payment_by=amount: total in major units, min 0.3. Recalculated by HitPay when stackable_discounts or tax_setting are given. Example: 100'),
    subtotal: z.number().optional().describe('payment_by=amount: amount before stackable discounts and tax, in major units. Example: 100'),
    products: z.array(ProductLineSchema).max(100).optional().describe('payment_by=product: line items, max 100.'),
    stackable_discounts: z.array(StackableDiscountSchema).optional().describe('Invoice-level discounts applied after line items, in order.'),
    tax_setting: z.string().optional().describe('Tax setting ID (UUID), from list-taxes. Tax-inclusive taxes are not supported.'),
    reference: z.string().max(255).optional().describe('Your reference, e.g. an order number.'),
    description: z.string().max(255).optional().describe('Invoice description (memo).'),
    footer: z.string().optional().describe('Footer text (HTML allowed, sanitised).'),
    location_id: z.string().optional().describe('Active business location ID (UUID), from list-locations.'),
    payment_methods: z
        .array(z.string())
        .optional()
        .describe('Payment method keys enabled for invoices in this currency, e.g. ["card","paynow_online"]. Omit to allow all enabled methods.'),
    recipients: z
        .array(
            z.object({
                email: z.string().optional().describe('Recipient email.'),
                customer_id: z.string().optional().describe('Recipient customer ID (UUID), from list-customers; its email is used.')
            })
        )
        .optional()
        .describe('Who receives the invoice email. The invoice is emailed only to recipients: without them no email is sent.'),
    send_email: z.boolean().optional().describe('Email the invoice PDF to the recipients on creation. Default true.'),
    status: z
        .enum(['draft', 'pending', 'sent'])
        .optional()
        .describe(
            'draft = save without sending. Default: sent when recipients are given, otherwise pending (HitPay marks it sent when send_email is false). Ignored for repeating invoices, which start active.'
        ),
    channel: z.enum(['api', 'dashboard', 'mobile']).optional().describe('Channel recorded on the invoice. Default api.'),
    webhook: z.string().optional().describe('Webhook URL HitPay notifies about payments of this invoice.'),
    custom_fields: z
        .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]))
        .optional()
        .describe('Values for the business custom customer fields (see get-invoice-settings), keyed by field. Checkbox fields take an array.'),
    allow_partial_payments: z.boolean().optional().describe('Split the invoice into partial payments. Requires partial_payments.'),
    partial_payments: z
        .array(
            z.object({
                amount: z.number().describe('Instalment amount in major units, min 0.3.'),
                due_date: z.string().optional().describe('Instalment due date, format YYYY-MM-DD.')
            })
        )
        .optional()
        .describe('Instalments. Their amounts must add up exactly to the invoice total (after discounts and tax).'),
    late_fee_type: z.enum(['percentage_of_total', 'percentage_of_outstanding', 'fixed_amount']).optional().describe('Charge a late fee after the due date.'),
    late_fee_percentage: z.number().min(0).max(1).optional().describe('Late fee rate 0-1 for the percentage types. Example: 0.05 = 5%'),
    late_fee_fixed_amount: z.number().optional().describe('Late fee in major units for fixed_amount.'),
    late_fee_grace_period: z
        .number()
        .int()
        .min(1)
        .max(1000)
        .optional()
        .describe('Days after the due date before the late fee applies. Required with late_fee_type.'),
    type: z
        .enum(['invoice', 'repeating_invoice'])
        .optional()
        .describe('Default invoice. repeating_invoice creates a template that issues an invoice every cycle, starting on invoice_date.'),
    cycle: z.enum(['weekly', 'monthly', 'yearly', 'custom']).optional().describe('repeating_invoice: how often. Required for repeating invoices.'),
    cycle_repeat: z.number().int().min(1).max(1000).optional().describe('cycle=custom: every N cycle_frequency.'),
    cycle_frequency: z.enum(['week', 'month']).optional().describe('cycle=custom: unit of cycle_repeat.'),
    repeating_due_date: z
        .enum(['no_due_date', 'on_invoice_date', 'after_number_of_days'])
        .optional()
        .describe('repeating_invoice: due date of each issued invoice. Required for repeating invoices.'),
    due_date_after_number: z.number().int().min(1).max(1000).optional().describe('repeating_due_date=after_number_of_days: number of days.'),
    delivery_options: z
        .enum(['send_automatically', 'create_as_draft'])
        .optional()
        .describe('repeating_invoice: email each issued invoice, or create it as a draft. Required for repeating invoices.'),
    repeat_count: z.number().int().min(1).max(1000).optional().describe('repeating_invoice: number of invoices to issue. Omit to repeat until canceled.'),
    ...IdempotencyKeyInput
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
        'Create a HitPay invoice, by fixed amount (payment_by=amount with amount and subtotal) or by line items (payment_by=product with products), optionally repeating, with discounts, tax, late fee and partial payments. Returns the invoice with its invoice_link for the customer to pay. Side effects: passing customer creates or updates that customer; when send_email is true (default), the status is not draft and recipients are given, HitPay emails the invoice PDF to the recipients; a repeating invoice whose invoice_date is today issues its first invoice at once. Use status=draft to create without sending. The business must be verified (otherwise 403). File attachments are not supported (multipart uploads are not possible in actions).',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:create'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const { idempotency_key, auto_invoice_number, allow_partial_payments, stackable_discounts, channel, ...fields } = input;

        const data: Record<string, unknown> = {
            ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)),
            channel: channel ?? 'api',
            ...((auto_invoice_number !== undefined || fields.invoice_number === undefined) && {
                auto_invoice_number: (auto_invoice_number ?? true) ? 1 : 0
            }),
            ...(allow_partial_payments !== undefined && { allow_partial_payments: allow_partial_payments ? 1 : 0 }),
            ...(stackable_discounts !== undefined && {
                // HitPay requires both discount and percentage_discount on every stackable discount.
                stackable_discounts: stackable_discounts.map((discount) => ({
                    ...(discount.name !== undefined && { name: discount.name }),
                    discount: discount.discount ?? 0,
                    percentage_discount: discount.percentage_discount ?? 0,
                    order: discount.order
                }))
            })
        };

        // https://docs.hitpayapp.com/apis/overview — POST /v1/invoices
        const response = await nango.post({
            endpoint: '/v1/invoices',
            data,
            headers: idempotencyHeaders(idempotency_key),
            retries: 3
        });

        return toInvoice(response.data);
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
