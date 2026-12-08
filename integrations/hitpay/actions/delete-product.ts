import { z } from 'zod';
import { createAction } from 'nango';

const InputSchema = z.object({
    product_id: z.string().describe('Product ID (UUID), from list-products. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d')
});

const OutputSchema = z.object({
    success: z.literal(true),
    product_id: z.string()
});

const action = createAction({
    description:
        'Permanently delete a HitPay product (from list-products) with its variations, stock and category links; linked add-ons are unlinked but kept. Cannot be undone. Products imported from Shopify cannot be deleted (HitPay returns 400). To hide a product instead, use update-product with publish=false.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:delete'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — DELETE /v1/products/{product}
        await nango.delete({
            endpoint: `/v1/products/${encodeURIComponent(input.product_id)}`,
            retries: 3
        });

        return { success: true, product_id: input.product_id };
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
