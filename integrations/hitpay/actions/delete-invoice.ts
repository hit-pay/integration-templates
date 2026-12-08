import { z } from 'zod';
import { createAction } from 'nango';

const InputSchema = z.object({
    invoice_id: z.string().describe('Invoice ID (UUID), from list-invoices or create-invoice. Example: 9a7b6c5d-1e2f-4a3b-8c9d-0e1f2a3b4c5d')
});

const OutputSchema = z.object({
    success: z.literal(true),
    invoice_id: z.string().describe('ID of the deleted invoice.')
});

const action = createAction({
    description:
        'Permanently delete a HitPay invoice (draft, pending, sent or overdue, or a repeating invoice). Also deletes its partial payment requests, so the invoice_link stops working. Paid, partially paid and voided invoices cannot be deleted and HitPay returns 400. Needs the invoice ID from list-invoices or create-invoice.',
    version: '1.0.0',
    input: InputSchema,
    output: OutputSchema,
    scopes: ['commerce:delete'],

    exec: async (nango, input): Promise<z.infer<typeof OutputSchema>> => {
        // https://docs.hitpayapp.com/apis/overview — DELETE /v1/invoices/{invoice}
        await nango.delete({
            endpoint: `/v1/invoices/${encodeURIComponent(input.invoice_id)}`,
            retries: 3
        });

        return { success: true, invoice_id: input.invoice_id };
    }
});

export type NangoActionLocal = Parameters<(typeof action)['exec']>[0];
export default action;
