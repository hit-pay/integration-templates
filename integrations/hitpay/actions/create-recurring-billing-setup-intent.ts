import { z } from 'zod';
import { createAction } from 'nango';

import { toAmount } from '../helpers/amount.js';
import { idempotencyHeaders, IdempotencyKeyInput } from '../helpers/idempotency.js';

const InputSchema = z.object({
    recurring_billing_id: z
        .string()
        .describe(
            'Recurring billing ID (UUID), from list-recurring-billings or create-recurring-billing. It must have exactly one payment method and none linked yet.'
        ),
    generate_qr: z.boolean().optional().describe('Return qr_code_data. Only for QR-capable methods (e.g. zalopay).'),
    generate_direct_link: z
        .boolean()
        .optional()
        .describe('Return direct_link. Only for redirect methods (e.g. shopee_pay, grabpay_direct, touch_n_go). Use only one generate_* flag.'),
    generate_instructions: z.boolean().optional().describe('Return instructions. Only for instruction methods (giro).'),
    redirect_url: z
        .string()
        .url()
        .max(255)
        .optional()
        .describe('Where the customer returns after linking. Saved on the billing. Required for redirect methods when the billing has none.'),
    return_url: z.string().url().optional().describe('Wallet return URL for this setup only. Defaults to redirect_url.'),
    customer_phone_number: z.string().optional().describe('Customer phone, 8-20 digits, for shopee_pay. Defaults to the billing phone.'),
    phone_number_country_code: z.string().optional().describe('Calling code, digits only, for shopee_pay. Defaults to the billing value. Example: "65"'),
    gcash_phone_number: z.string().optional().describe('GCash mobile number for gcash. Example: 09171234567'),
    ...IdempotencyKeyInput
});

const ProviderRecurringBillingSchema = z
    .object({
        id: z.string(),
        price: z.union([z.number(), z.string()]).nullable().optional(),
        amount: z.union([z.number(), z.string()]).nullable().optional()
    })
    .passthrough();

const OutputSchema = z
    .object({
        id: z.string().describe('Recurring billing ID (UUID).'),
        business_recurring_plans_id: z.string().nullable().optional().describe('Subscription plan ID (UUID) it was created from, or null.'),
        customer_name: z.string().nullable().optional(),
        customer_email: z.string().nullable().optional(),
        name: z.string().nullable().optional(),
        description: z.string().nullable().optional(),
        reference: z.string().nullable().optional(),
        cycle: z.string().nullable().optional().describe('weekly, biweekly, monthly, quarterly, yearly, custom or save_card.'),
        cycle_repeat: z.number().nullable().optional().describe('For a custom cycle: charge every cycle_repeat cycle_frequency.'),
        cycle_frequency: z.string().nullable().optional().describe('For a custom cycle: day, week, month or year.'),
        currency: z.string().optional().describe('Lowercase currency. Example: sgd'),
        price: z.number().optional().describe('Amount charged each cycle, in major units. Example: 12.5'),
        amount: z.number().optional().describe('Same as price, in major units.'),
        times_to_be_charged: z.number().nullable().optional().describe('Total number of charges, or null for no end.'),
        times_charged: z.number().nullable().optional(),
        status: z.string().optional().describe('scheduled, active, retrying, paused, inactive, completed or canceled.'),
        send_email: z.boolean().nullable().optional(),
        save_card: z.number().optional().describe('1 when it only saves a payment method to charge later with charge-recurring-billing.'),
        start_date_method: z.string().nullable().optional().describe('For save-card billings: sign_up_date or no_initial_charge.'),
        redirect_url: z.string().nullable().optional(),
        payment_methods: z.array(z.string()).nullable().optional(),
        payment_provider_charge_method: z.string().nullable().optional().describe('Payment method the customer linked, null until set up.'),
        url: z.string().optional().describe('Link where the customer sets up the payment method.'),
        webhook: z.string().nullable().optional(),
        total_charge: z.number().optional().describe('Number of successful charges.'),
        expires_at: z.string().nullable().optional().describe('Next charge date, Y-m-d\\TH:i:s without offset. Example: 2026-12-08T23:59:59'),
        pause_from: z.string().nullable().optional().describe('Y-m-d\\TH:i:s without offset.'),
        pause_until: z.string().nullable().optional().describe('Y-m-d\\TH:i:s without offset.'),
        created_at: z.string().optional().describe('Y-m-d\\TH:i:s without offset. Example: 2026-12-08T10:00:00'),
        updated_at: z.string().optional(),
        qr_code_data: z
            .object({ qr_code: z.string().nullable().optional(), qr_code_expiry: z.string().nullable().optional() })
            .passthrough()
            .optional()
            .describe('Returned with generate_qr: show qr_code to the customer to link the wallet.'),
        direct_link: z
            .object({
                direct_link_url: z.string().nullable().optional(),
                direct_link_app_url: z.string().nullable().optional(),
                expiry_time: z.string().nullable().optional()
            })
            .passthrough()
            .optional()
            .describe('Returned with generate_direct_link: send the customer to direct_link_url (direct_link_app_url opens the wallet app).'),
        instructions: z.unknown().optional().describe('Returned for instruction-based methods (giro): steps the customer follows to authorise the debit.')
    })
    .passthrough();

const action = createAction({
    description:
        'Start wallet or GIRO payment-method setup for an existing HitPay recurring billing and return what the customer needs: qr_code_data (QR), direct_link (redirect URL) or instructions (giro). Use it when the billing was created without a generate_* flag, or to get a fresh link. Fails when the billing is completed, no longer valid, already has a payment method linked, or does not have exactly one payment method. Card setup is not done here: send the customer the billing url instead.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['payments:create'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const { recurring_billing_id, idempotency_key, ...body } = input;

        // https://docs.hitpayapp.com/apis/overview — POST /v1/recurring-billing/{recurring_billing}/setup-intent
        const response = await nango.post({
            endpoint: `/v1/recurring-billing/${encodeURIComponent(recurring_billing_id)}/setup-intent`,
            data: Object.fromEntries(Object.entries(body).filter(([, value]) => value !== undefined)),
            headers: idempotencyHeaders(idempotency_key),
            retries: 3
        });

        const { price, amount, ...recurringBilling } = ProviderRecurringBillingSchema.parse(response.data);
        const priceValue = toAmount(price);
        const amountValue = toAmount(amount);

        return OutputSchema.parse({
            ...recurringBilling,
            ...(priceValue !== undefined && { price: priceValue }),
            ...(amountValue !== undefined && { amount: amountValue })
        });
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
