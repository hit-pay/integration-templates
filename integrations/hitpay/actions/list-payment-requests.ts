import { z } from 'zod';
import { createAction } from 'nango';

import { toAmount } from '../helpers/amount.js';
import { buildQuery, pageInfo, PageInfoSchema, PagePaginatedSchema } from '../helpers/pagination.js';

const InputSchema = z.object({
    page: z.number().int().min(1).optional().describe('Page number, starting at 1. Use next_page from the previous response.'),
    per_page: z.number().int().min(1).max(100).optional().describe('Payment requests per page, 1-100. Default 10.'),
    search: z.string().max(255).optional().describe('Partial match on customer email, payment request ID or reference_number. Ignored when is_default is set.'),
    is_default: z
        .boolean()
        .optional()
        .describe("true = only the business's default (reusable) payment links; false = only non-default custom and link requests."),
    metadata: z
        .record(z.string(), z.string())
        .optional()
        .describe('Filter by one metadata key-value pair, e.g. {"order_id": "1234"}. Only the first pair is used.')
});

const ProviderPaymentRequestSchema = z
    .object({
        id: z.string(),
        amount: z.union([z.string(), z.number()]).nullable().optional(),
        platform_commission_amount: z.union([z.string(), z.number()]).nullable().optional()
    })
    .passthrough();

const PaymentRequestSchema = z
    .object({
        id: z.string().describe('Payment request ID (UUID).'),
        url: z.string().optional().describe('Checkout link to send to the customer.'),
        status: z.string().optional().describe('pending, completed, failed, expired or canceled.'),
        amount: z.number().optional().describe('Amount in major units. 0 when the customer enters the amount.'),
        currency: z.string().optional().describe('Lowercase currency. Example: sgd'),
        name: z.string().nullable().optional(),
        email: z.string().nullable().optional(),
        purpose: z.string().nullable().optional(),
        reference_number: z.string().nullable().optional(),
        allow_repeated_payments: z.boolean().optional(),
        expiry_date: z.string().nullable().optional().describe('Y-m-d\\TH:i:s in the business time zone, without offset.'),
        metadata: z.record(z.string(), z.string().nullable()).optional(),
        payments: z
            .array(z.object({ id: z.string(), status: z.string().optional() }).passthrough())
            .optional()
            .describe('Successful or refunded charges made through this request (id = charge ID).'),
        platform_commission_amount: z.number().optional(),
        created_at: z.string().optional().describe('Y-m-d\\TH:i:s without offset. Example: 2026-12-08T10:00:00'),
        updated_at: z.string().optional()
    })
    .passthrough();

const OutputSchema = z.object({
    items: z.array(PaymentRequestSchema),
    ...PageInfoSchema
});

const action = createAction({
    description:
        'List HitPay payment requests (checkout links), with search by customer email, ID or reference number, a default-link filter, a metadata filter and page-based pagination. Returns each request with its status, amount in major units, url and paid charges. Use get-payment-request for one request by ID.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['payments:read'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        const metadataFilter = Object.entries(input.metadata ?? {}).slice(0, 1);
        const params = buildQuery({
            // This endpoint reads current_page, not page.
            current_page: input.page,
            per_page: input.per_page,
            search: input.search,
            is_default: input.is_default,
            ...Object.fromEntries(metadataFilter.map(([key, value]) => [`metadata[${key}]`, value]))
        });

        // https://docs.hitpayapp.com/apis/overview — GET /v1/payment-requests
        const response = await nango.get({
            endpoint: '/v1/payment-requests',
            ...(params !== undefined && { params }),
            retries: 3
        });

        const page = PagePaginatedSchema.parse(response.data);

        return {
            items: z
                .array(ProviderPaymentRequestSchema)
                .parse(page.data)
                .map(({ amount, platform_commission_amount, ...paymentRequest }) => {
                    const amountValue = toAmount(amount);
                    const commission = toAmount(platform_commission_amount);
                    return PaymentRequestSchema.parse({
                        ...paymentRequest,
                        ...(amountValue !== undefined && { amount: amountValue }),
                        ...(commission !== undefined && { platform_commission_amount: commission })
                    });
                }),
            ...pageInfo(page.meta)
        };
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
