import { z } from 'zod';
import { createAction } from 'nango';

const InputSchema = z.object({});

const SetupStatusSchema = z.enum(['completed', 'pending']);

const PaymentProviderStatusSchema = z
    .object({
        setup_status: SetupStatusSchema.describe('completed once the provider onboarding succeeded, otherwise pending.'),
        payment_enabled: z.boolean().optional().describe('Stripe providers only: whether the account can take charges.'),
        payout_enabled: z.boolean().optional().describe('Stripe providers only: whether the account can receive payouts.')
    })
    .passthrough();

const ProviderAccountStatusSchema = z
    .object({
        bank_account_status: z.string(),
        verification: z
            .object({
                overall_status: z.string(),
                owner_verification: z.string(),
                business_verification: z.string()
            })
            .passthrough(),
        // A Laravel collection keyed by provider; it serialises as [] when the business has no provider.
        payment_providers: z.union([z.record(z.string(), PaymentProviderStatusSchema), z.array(z.unknown())])
    })
    .passthrough();

const OutputSchema = z
    .object({
        bank_account_status: SetupStatusSchema.describe('completed when at least one bank account is added for payouts, otherwise pending.'),
        verification: z
            .object({
                overall_status: SetupStatusSchema.describe('completed when both owner and business verification are completed or not required.'),
                owner_verification: z.string().describe('completed, not_required, pending, or another verification state (e.g. rejected).'),
                business_verification: z.string().describe('completed, not_required, pending, or another verification state.')
            })
            .passthrough(),
        payment_providers: z
            .record(z.string(), PaymentProviderStatusSchema)
            .describe('Setup status per connected payment provider, keyed by provider code (e.g. stripe_sg, dbs_sg). Empty when none is connected.')
    })
    .passthrough();

const action = createAction({
    description:
        'Get the onboarding status of the connected HitPay account: whether a payout bank account is added, owner and business verification status, and the setup status of each payment provider (Stripe providers also report whether charges and payouts are enabled). Use it to tell whether the business can accept payments or receive payouts yet. Read-only.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['business:read'],

    exec: async (nango): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — GET /v1/account-status
        const response = await nango.get({
            endpoint: '/v1/account-status',
            retries: 3
        });

        const status = ProviderAccountStatusSchema.parse(response.data);

        return OutputSchema.parse({
            ...status,
            payment_providers: Array.isArray(status.payment_providers) ? {} : status.payment_providers
        });
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
