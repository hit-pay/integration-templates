import { z } from 'zod';
import { createAction } from 'nango';

const InputSchema = z.object({
    customer_id: z.string().describe('Customer ID (UUID), from list-customers. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d')
});

const OutputSchema = z.object({
    success: z.literal(true),
    customer_id: z.string()
});

const action = createAction({
    description:
        'Permanently delete a HitPay customer (customer_id from list-customers). This is a hard delete: the customer record cannot be restored. Use update-customer instead to change details.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['customer:delete'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — DELETE /v1/customers/{customer}
        await nango.delete({
            endpoint: `/v1/customers/${encodeURIComponent(input.customer_id)}`,
            retries: 3
        });

        return { success: true, customer_id: input.customer_id };
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
