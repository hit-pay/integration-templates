import { z } from 'zod';
import { createAction } from 'nango';

import { toAmount } from '../helpers/amount.js';

const InputSchema = z.object({
    payment_request_id: z
        .string()
        .describe('Payment request ID (UUID), from list-payment-requests or create-payment-request. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d')
});

const ProviderPaymentRequestSchema = z
    .object({
        id: z.string(),
        amount: z.union([z.string(), z.number()]).nullable().optional(),
        platform_commission_amount: z.union([z.string(), z.number()]).nullable().optional()
    })
    .passthrough();

const OutputSchema = z
    .object({
        id: z.string().describe('Payment request ID (UUID).'),
        url: z.string().optional().describe('Checkout link to send to the customer.'),
        status: z.string().optional().describe('pending, completed, failed, expired or canceled.'),
        amount: z.number().optional().describe('Amount in major units. 0 when the customer enters the amount.'),
        currency: z.string().optional().describe('Lowercase currency. Example: sgd'),
        name: z.string().nullable().optional(),
        email: z.string().nullable().optional(),
        phone: z.string().nullable().optional(),
        purpose: z.string().nullable().optional(),
        reference_number: z.string().nullable().optional(),
        payment_methods: z.array(z.string()).nullable().optional(),
        redirect_url: z.string().nullable().optional(),
        webhook: z.string().nullable().optional(),
        allow_repeated_payments: z.boolean().optional(),
        send_email: z.boolean().optional(),
        send_sms: z.boolean().optional(),
        expiry_date: z.string().nullable().optional().describe('Y-m-d\\TH:i:s in the business time zone, without offset. Example: 2026-12-31T23:59:59'),
        business_location_id: z.string().nullable().optional(),
        metadata: z.record(z.string(), z.string().nullable()).optional(),
        payments: z
            .array(z.object({ id: z.string(), status: z.string().optional() }).passthrough())
            .optional()
            .describe(
                'Successful or refunded charges made through this request. id is the charge ID for get-charge and create-refund. Their amounts are formatted strings.'
            ),
        platform_commission_amount: z.number().optional().describe('Platform commission in major units, for platform payment requests.'),
        created_at: z.string().optional().describe('Y-m-d\\TH:i:s without offset. Example: 2026-12-08T10:00:00'),
        updated_at: z.string().optional()
    })
    .passthrough();

const action = createAction({
    description:
        'Get one HitPay payment request by ID: checkout url, status (pending, completed, failed, expired), amount in major units, customer details, settings, metadata and the charges paid through it (payments[].id is the charge ID). Use it to check whether a customer has paid. Needs the payment request ID from list-payment-requests or create-payment-request.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['payments:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — GET /v1/payment-requests/{payment_request}
        const response = await nango.get({
            endpoint: `/v1/payment-requests/${encodeURIComponent(input.payment_request_id)}`,
            retries: 3
        });

        const { amount, platform_commission_amount, ...paymentRequest } = ProviderPaymentRequestSchema.parse(response.data);
        const amountValue = toAmount(amount);
        const commission = toAmount(platform_commission_amount);

        return OutputSchema.parse({
            ...paymentRequest,
            ...(amountValue !== undefined && { amount: amountValue }),
            ...(commission !== undefined && { platform_commission_amount: commission })
        });
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
