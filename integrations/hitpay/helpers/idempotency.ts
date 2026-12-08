import { randomUUID } from 'node:crypto';
import { z } from 'zod';

// HitPay replays a POST/PUT/PATCH that repeats an Idempotency-Key within 24 hours instead of running it again.
// Every write action sends one, so its retries cannot create duplicates.

export const IdempotencyKeyInput = {
    idempotency_key: z
        .string()
        .max(255)
        .optional()
        .describe('Optional key to make the write safe to repeat: HitPay returns the first result for the same key within 24 hours. Generated when omitted.')
};

export function idempotencyHeaders(key: string | undefined): Record<string, string> {
    return { 'Idempotency-Key': key ?? randomUUID() };
}
