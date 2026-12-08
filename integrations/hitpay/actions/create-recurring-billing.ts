import { z } from 'zod';
import { createAction } from 'nango';

import { toAmount } from '../helpers/amount.js';
import { idempotencyHeaders, IdempotencyKeyInput } from '../helpers/idempotency.js';

const InputSchema = z.object({
    customer_email: z.string().describe('Customer email. A HitPay customer is created with it when none exists. Example: jane@example.com'),
    customer_name: z.string().max(255).optional().describe('Customer name, used when a new customer is created.'),
    plan_id: z
        .string()
        .optional()
        .describe(
            'Subscription plan ID (UUID), from list-subscription-plans. Supplies name, description, reference, amount, currency and cycle for any you omit.'
        ),
    name: z.string().max(128).optional().describe('Billing name shown to the customer. Required without plan_id.'),
    description: z.string().max(65535).optional(),
    reference: z.string().max(255).optional().describe('Your own reference, filterable in list-recurring-billings.'),
    amount: z
        .number()
        .optional()
        .describe(
            'Amount charged each cycle in major units, e.g. 12.5. Required without plan_id (except save-payment-method billings on account-link methods).'
        ),
    currency: z.string().max(3).optional().describe('3-letter currency. Default: the plan currency, else the business currency. Example: sgd'),
    cycle: z
        .enum(['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly', 'custom', 'save_card'])
        .optional()
        .describe('Billing cycle. Required without plan_id unless save_payment_method is true. custom needs cycle_repeat and cycle_frequency.'),
    cycle_repeat: z.number().int().min(1).max(1000).optional().describe('For cycle custom: charge every N cycle_frequency. Example: 2'),
    cycle_frequency: z.enum(['day', 'week', 'month', 'year']).optional().describe('For cycle custom: unit of cycle_repeat.'),
    start_date: z.string().optional().describe('First charge date, "Y-m-d", today or later. Required unless save_payment_method is true. Example: 2026-12-08'),
    times_to_be_charged: z.number().int().min(1).max(1000).optional().describe('Stop after this many charges. Omit to charge until canceled.'),
    payment_methods: z
        .array(z.string())
        .optional()
        .describe(
            'Recurring payment methods the customer may use, e.g. ["card"], ["giro"], ["shopee_pay"]. Default: all recurring methods enabled for the currency.'
        ),
    save_payment_method: z
        .boolean()
        .optional()
        .describe(
            'true = only save the customer payment method, with no schedule; charge it later with charge-recurring-billing. Cannot be combined with a plan_id whose cycle is not save_card.'
        ),
    start_date_method: z
        .enum(['sign_up_date', 'no_initial_charge'])
        .optional()
        .describe('For save_payment_method billings: charge on sign-up or make no initial charge.'),
    redirect_url: z.string().url().max(255).optional().describe('URL the customer returns to after setting up the payment method.'),
    webhook: z.string().url().max(1028).optional().describe('URL HitPay calls with recurring billing events.'),
    send_email: z.boolean().optional().describe('true = email the customer the setup link now (not sent when a generate_* flag is set). Default false.'),
    generate_qr: z
        .boolean()
        .optional()
        .describe('Create the wallet setup inline and return qr_code_data. Needs exactly one QR-capable payment method (e.g. zalopay).'),
    generate_direct_link: z
        .boolean()
        .optional()
        .describe(
            'Create the wallet setup inline and return direct_link. Needs exactly one redirect method (e.g. shopee_pay, grabpay_direct, touch_n_go) and redirect_url.'
        ),
    generate_instructions: z
        .boolean()
        .optional()
        .describe('Return setup instructions inline. Needs exactly one instruction method (giro). Use only one generate_* flag.'),
    customer_phone_number: z.string().optional().describe('Customer phone, 8-20 digits. Required for shopee_pay setup.'),
    customer_phone_number_country_code: z.string().optional().describe('Calling code, digits only. Required for shopee_pay setup. Example: "65"'),
    return_url: z.string().url().optional().describe('Wallet return URL for generate_direct_link / generate_qr setups. Defaults to redirect_url.'),
    gcash_phone_number: z.string().optional().describe('GCash mobile number for gcash setups. Example: 09171234567'),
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
        'Create a HitPay recurring billing (customer subscription), from a subscription plan (plan_id, from list-subscription-plans) or with its own name, amount, currency and cycle. Status starts as scheduled; the customer must set up a payment method at the returned url before charges start on start_date. Creates a HitPay customer when the email is new, and emails the setup link when send_email is true. With save_payment_method it only saves a payment method to charge later with charge-recurring-billing. The generate_qr / generate_direct_link / generate_instructions flags return wallet setup details inline instead of the url flow.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['payments:create'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const { idempotency_key, ...body } = input;

        // https://docs.hitpayapp.com/apis/overview — POST /v1/recurring-billing
        const response = await nango.post({
            endpoint: '/v1/recurring-billing',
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
