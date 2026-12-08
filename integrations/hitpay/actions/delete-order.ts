import { z } from 'zod';
import { createAction } from 'nango';

const InputSchema = z.object({
    order_id: z.string().describe('Order ID (UUID), from list-orders or create-order. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d')
});

const OutputSchema = z.object({
    success: z.literal(true),
    order_id: z.string().describe('ID of the deleted order.')
});

const action = createAction({
    description:
        'Permanently delete a HitPay order that is still editable: status draft, requires_point_of_sales_action or requires_payment_method (e.g. one made with create-order). Paid, completed, sent, expired and canceled orders cannot be deleted and HitPay returns 400. Needs the order ID from list-orders or create-order.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:delete'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — DELETE /v1/orders/{order}
        await nango.delete({
            endpoint: `/v1/orders/${encodeURIComponent(input.order_id)}`,
            retries: 3
        });

        return { success: true, order_id: input.order_id };
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
