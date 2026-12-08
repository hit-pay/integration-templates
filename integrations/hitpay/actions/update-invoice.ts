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
    invoice_id: z.string().describe('Invoice ID (UUID), from list-invoices or create-invoice. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d'),
    customer_id: z.string().optional().describe('Move the invoice to this customer ID (UUID), from list-customers.'),
    customer: CustomerInputSchema.optional().describe('Customer details: creates or updates the customer with this email and moves the invoice to it.'),
    invoice_number: z.union([z.string(), z.number()]).optional().describe('New unique invoice number, max 255 characters.'),
    invoice_date: z.string().optional().describe('Format YYYY-MM-DD. Example: 2026-12-08'),
    due_date: z.string().nullable().optional().describe('Format YYYY-MM-DD. null removes the due date.'),
    currency: z.string().optional().describe('3 letters. Cannot change once the invoice received a payment in another currency.'),
    payment_by: z.enum(['amount', 'product']).optional().describe('Switch between a fixed amount and line items. Switching to product requires products.'),
    amount: z
        .number()
        .optional()
        .describe('payment_by=amount: total in major units. When only one of amount and subtotal is given, the other gets the same value.'),
    subtotal: z.number().optional().describe('payment_by=amount: amount before stackable discounts and tax, in major units.'),
    products: z.array(ProductLineSchema).max(100).optional().describe('payment_by=product: replaces all line items. Omit to keep the current ones.'),
    stackable_discounts: z
        .array(StackableDiscountSchema)
        .optional()
        .describe('Replaces the invoice-level discounts. [] removes them; omit to keep the current ones.'),
    tax_setting: z.string().nullable().optional().describe('Tax setting ID (UUID), from list-taxes. null removes the tax.'),
    reference: z.string().max(255).nullable().optional().describe('null clears it.'),
    description: z.string().max(255).nullable().optional().describe('Invoice description (memo). null clears it.'),
    footer: z.string().nullable().optional().describe('Footer text (HTML allowed, sanitised). null clears it.'),
    location_id: z.string().nullable().optional().describe('Active business location ID (UUID), from list-locations. null clears it.'),
    payment_methods: z.array(z.string()).optional().describe('Payment method keys allowed for this invoice, e.g. ["card","paynow_online"].'),
    recipients: z
        .array(
            z.object({
                email: z.string().optional().describe('Recipient email.'),
                customer_id: z.string().optional().describe('Recipient customer ID (UUID), from list-customers; its email is used.')
            })
        )
        .optional()
        .describe('Replaces the email recipients (recipients not listed are removed). Omit to keep the current ones.'),
    send_email: z.boolean().optional().describe('Stored email preference. It does not stop the email HitPay sends on update (see description).'),
    status: z
        .enum(['draft', 'pending', 'sent', 'active', 'paused', 'canceled'])
        .optional()
        .describe(
            'New status. Omit to keep the current one. draft keeps the invoice unsent; pending/sent publish a draft (and email it). Repeating invoices: active, paused, canceled (a canceled repeating invoice can no longer be edited). Ignored for paid invoices.'
        ),
    webhook: z.string().optional().describe('Webhook URL HitPay notifies about payments of this invoice. Omit to keep the current one.'),
    custom_fields: z
        .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]))
        .nullable()
        .optional()
        .describe('Replaces the custom customer field values (see get-invoice-settings). null clears them; omit to keep them.'),
    allow_partial_payments: z.boolean().optional().describe('Turn partial payments on or off. Cannot be turned off once a partial payment was completed.'),
    partial_payments: z
        .array(
            z.object({
                id: z.string().optional().describe('Existing partial payment ID (UUID), from get-invoice, to keep a completed instalment.'),
                amount: z.number().describe('Instalment amount in major units, min 0.3.'),
                due_date: z.string().optional().describe('Instalment due date, format YYYY-MM-DD.')
            })
        )
        .optional()
        .describe('Replaces the pending instalments. Amounts (with completed ones) must add up to the new total. Omit to keep the current ones.'),
    late_fee_type: z
        .enum(['percentage_of_total', 'percentage_of_outstanding', 'fixed_amount'])
        .nullable()
        .optional()
        .describe('null removes the late fee. Cannot change once a late fee was applied.'),
    late_fee_percentage: z.number().min(0).max(1).optional().describe('Late fee rate 0-1 for the percentage types.'),
    late_fee_fixed_amount: z.number().optional().describe('Late fee in major units for fixed_amount.'),
    late_fee_grace_period: z.number().int().min(1).max(1000).optional().describe('Days after the due date before the late fee applies.'),
    type: z.enum(['invoice', 'repeating_invoice']).optional(),
    cycle: z.enum(['weekly', 'monthly', 'yearly', 'custom']).optional().describe('repeating_invoice: how often.'),
    cycle_repeat: z.number().int().min(1).max(1000).optional().describe('cycle=custom: every N cycle_frequency.'),
    cycle_frequency: z.enum(['week', 'month']).optional().describe('cycle=custom: unit of cycle_repeat.'),
    repeating_due_date: z
        .enum(['no_due_date', 'on_invoice_date', 'after_number_of_days'])
        .optional()
        .describe('repeating_invoice: due date of each issued invoice.'),
    due_date_after_number: z.number().int().min(1).max(1000).optional().describe('repeating_due_date=after_number_of_days: number of days.'),
    delivery_options: z
        .enum(['send_automatically', 'create_as_draft'])
        .optional()
        .describe('repeating_invoice: email each issued invoice, or create it as a draft.'),
    repeat_count: z
        .number()
        .int()
        .min(1)
        .max(1000)
        .nullable()
        .optional()
        .describe('repeating_invoice: number of invoices to issue. null = repeat until canceled.'),
    file_path: z.string().nullable().optional().describe('Omit to keep the current attachment. null removes it. New files cannot be uploaded here.'),
    ...IdempotencyKeyInput
});

const NumberLikeSchema = z.union([z.number(), z.string()]).nullable().optional();
const NullableStringSchema = z.string().nullable().optional();

const CurrentInvoiceSchema = z
    .object({
        id: z.string(),
        business_customer_id: NullableStringSchema,
        invoice_number: z.union([z.string(), z.number()]).nullable().optional(),
        currency: z.string(),
        invoice_date: NullableStringSchema,
        due_date: NullableStringSchema,
        reference: NullableStringSchema,
        memo: NullableStringSchema,
        footer: NullableStringSchema,
        location_id: NullableStringSchema,
        tax_settings_id: NullableStringSchema,
        type: NullableStringSchema,
        status: z
            .union([z.array(z.string()), z.string()])
            .nullable()
            .optional(),
        payment_by: NullableStringSchema,
        subtotal: NumberLikeSchema,
        products: z
            .array(
                z
                    .object({
                        product_id: NullableStringSchema,
                        variation_id: NullableStringSchema,
                        name: NullableStringSchema,
                        price: NumberLikeSchema,
                        description: NullableStringSchema,
                        quantity: NumberLikeSchema,
                        discount: NumberLikeSchema,
                        percentage_discount: NumberLikeSchema
                    })
                    .passthrough()
            )
            .nullable()
            .optional(),
        stackable_discounts: z
            .array(
                z
                    .object({
                        name: NullableStringSchema,
                        discount: NumberLikeSchema,
                        percentage_discount: NumberLikeSchema,
                        order: NumberLikeSchema
                    })
                    .passthrough()
            )
            .nullable()
            .optional(),
        allow_partial_payments: z.union([z.boolean(), z.number()]).nullable().optional(),
        partial_payments: z
            .array(z.object({ id: z.string(), amount: NumberLikeSchema, due_date: NullableStringSchema }).passthrough())
            .nullable()
            .optional(),
        payment_methods: z.array(z.unknown()).nullable().optional(),
        attached_file: NullableStringSchema,
        late_fee_type: NullableStringSchema,
        late_fee_percentage: NumberLikeSchema,
        late_fee_fixed_amount: NumberLikeSchema,
        late_fee_grace_period: NumberLikeSchema,
        applied_late_fee: z.record(z.string(), z.unknown()).nullable().optional(),
        cycle: NullableStringSchema,
        cycle_repeat: NumberLikeSchema,
        cycle_frequency: NullableStringSchema,
        repeating_due_date: NullableStringSchema,
        due_date_after_number: NumberLikeSchema,
        delivery_options: NullableStringSchema,
        repeat_count: NumberLikeSchema
    })
    .passthrough();

/** Caller's value when given (null included), otherwise the current one. */
function merge<T>(value: T | null | undefined, current: T | null | undefined): T | null | undefined {
    return value === undefined ? current : value;
}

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
        "Update a HitPay invoice. Only the fields you pass change: HitPay's PUT replaces the whole invoice (line items, discounts, tax, partial payments, late fee, reference, footer and attachment are cleared when omitted), so this action reads the invoice first and re-sends its current values for anything you omit, including the attachment. WARNING: updating an invoice that is not a draft, not fully paid and not repeating re-sends the invoice email to all its recipients, even with send_email=false; only drafts can be edited silently. Voided invoices and completed or canceled repeating invoices cannot be updated (400). The business must be verified (403). Needs the invoice ID from list-invoices or create-invoice. New file attachments are not supported (multipart uploads are not possible in actions).",
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:read', 'commerce:update'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const endpoint = `/v1/invoices/${encodeURIComponent(input.invoice_id)}`;

        // https://docs.hitpayapp.com/apis/overview — GET /v1/invoices/{invoice}
        const current = CurrentInvoiceSchema.parse((await nango.get({ endpoint, retries: 3 })).data);

        // HitPay returns status as tags (e.g. ["sent","overdue"]); the stored status is the tag that is not "overdue".
        // Omitting status on PUT would set an unpaid invoice (or a repeating one) to "sent", so the current status is re-sent.
        const statusTags = typeof current.status === 'string' ? [current.status] : (current.status ?? []);
        const type = input.type ?? current.type ?? 'invoice';
        const paymentBy = input.payment_by ?? current.payment_by ?? 'amount';
        const allowPartialPayments = input.allow_partial_payments ?? Boolean(current.allow_partial_payments);
        const lateFeeType = merge(input.late_fee_type, current.late_fee_type);

        let amounts: Record<string, unknown> = {};
        if (paymentBy === 'amount') {
            const subtotal = input.subtotal ?? input.amount ?? toAmount(current.subtotal);
            amounts = { subtotal, amount: input.amount ?? subtotal };
        }

        const products =
            paymentBy !== 'product'
                ? undefined
                : (input.products ??
                  (current.products ?? []).map((line) => {
                      const price = toAmount(line.price);
                      const discount = toAmount(line.discount);
                      const percentageDiscount = toAmount(line.percentage_discount);
                      return {
                          ...(line.product_id && { product_id: line.product_id }),
                          ...(line.variation_id && { variation_id: line.variation_id }),
                          ...(line.name != null && { name: line.name }),
                          // HitPay rejects a price below 1; a catalogue line then falls back to the catalogue price.
                          ...(price !== undefined && (!line.product_id || price >= 1) && { price }),
                          ...(line.description != null && { description: line.description }),
                          quantity: toAmount(line.quantity) ?? 1,
                          ...(discount ? { discount } : {}),
                          ...(percentageDiscount ? { percentage_discount: percentageDiscount } : {})
                      };
                  }));

        // HitPay requires both discount and percentage_discount on every stackable discount.
        const stackableDiscounts = (
            input.stackable_discounts ??
            (current.stackable_discounts ?? []).map((discount) => ({
                ...(discount.name != null && { name: discount.name }),
                discount: toAmount(discount.discount),
                percentage_discount: toAmount(discount.percentage_discount),
                order: toAmount(discount.order) ?? 1
            }))
        ).map((discount) => ({ ...discount, discount: discount.discount ?? 0, percentage_discount: discount.percentage_discount ?? 0 }));

        const partialPayments = !allowPartialPayments
            ? undefined
            : (input.partial_payments ??
              (current.partial_payments ?? []).map((payment) => ({
                  id: payment.id,
                  amount: toAmount(payment.amount),
                  ...(payment.due_date && { due_date: payment.due_date })
              })));

        const body: Record<string, unknown> = {
            ...(input.customer !== undefined ? { customer: input.customer } : { customer_id: input.customer_id ?? current.business_customer_id }),
            invoice_number: input.invoice_number ?? current.invoice_number,
            invoice_date: input.invoice_date ?? current.invoice_date,
            due_date: merge(input.due_date, current.due_date),
            currency: input.currency ?? current.currency,
            status: input.status ?? statusTags.find((tag) => tag !== 'overdue'),
            type,
            payment_by: paymentBy,
            ...amounts,
            products,
            stackable_discounts: stackableDiscounts.length > 0 ? stackableDiscounts : undefined,
            tax_setting: merge(input.tax_setting, current.tax_settings_id),
            reference: merge(input.reference, current.reference),
            description: merge(input.description, current.memo),
            footer: merge(input.footer, current.footer),
            location_id: merge(input.location_id, current.location_id),
            payment_methods: input.payment_methods ?? (current.payment_methods?.length ? current.payment_methods : undefined),
            recipients: input.recipients,
            send_email: input.send_email,
            webhook: input.webhook,
            allow_partial_payments: allowPartialPayments ? 1 : 0,
            partial_payments: partialPayments,
            // Without file_path HitPay deletes the current attachment.
            file_path: merge(input.file_path, current.attached_file),
            ...(lateFeeType && {
                late_fee_type: lateFeeType,
                late_fee_percentage: input.late_fee_percentage ?? toAmount(current.late_fee_percentage),
                late_fee_fixed_amount: input.late_fee_fixed_amount ?? toAmount(current.late_fee_fixed_amount),
                late_fee_grace_period: input.late_fee_grace_period ?? toAmount(current.late_fee_grace_period)
            }),
            // Without applied_late_fee HitPay disables a late fee already charged on the invoice.
            applied_late_fee: current.applied_late_fee,
            ...(type === 'repeating_invoice' && {
                cycle: input.cycle ?? current.cycle,
                cycle_repeat: input.cycle_repeat ?? toAmount(current.cycle_repeat),
                cycle_frequency: input.cycle_frequency ?? current.cycle_frequency,
                repeating_due_date: input.repeating_due_date ?? current.repeating_due_date,
                due_date_after_number: input.due_date_after_number ?? toAmount(current.due_date_after_number),
                delivery_options: input.delivery_options ?? current.delivery_options,
                repeat_count: merge(input.repeat_count, toAmount(current.repeat_count))
            })
        };

        // On a full replace an omitted field is cleared, and HitPay rejects null for most fields, so null and undefined are dropped.
        const data: Record<string, unknown> = {
            ...Object.fromEntries(Object.entries(body).filter(([, value]) => value != null)),
            // custom_fields is kept when omitted and cleared by null.
            ...(input.custom_fields !== undefined && { custom_fields: input.custom_fields })
        };

        // https://docs.hitpayapp.com/apis/overview — PUT /v1/invoices/{invoice}
        const response = await nango.put({
            endpoint,
            data,
            headers: idempotencyHeaders(input.idempotency_key),
            retries: 3
        });

        return toInvoice(response.data);
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
