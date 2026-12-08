import { z } from 'zod';
import { createAction } from 'nango';

const InputSchema = z.object({
    coupon_id: z.string().describe('Coupon ID (UUID), from list-coupons. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d')
});

const OutputSchema = z.object({
    success: z.literal(true),
    coupon_id: z.string()
});

const action = createAction({
    description:
        'Delete a HitPay coupon (coupon_id from list-coupons). Customers can no longer use its code, and the code becomes free to reuse on a new coupon. HitPay soft-deletes the coupon; it cannot be restored through the API.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:delete'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — DELETE /v1/coupons/{coupon}
        await nango.delete({
            endpoint: `/v1/coupons/${encodeURIComponent(input.coupon_id)}`,
            retries: 3
        });

        return { success: true, coupon_id: input.coupon_id };
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
