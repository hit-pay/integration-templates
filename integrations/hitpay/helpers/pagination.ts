import { z } from 'zod';

// HitPay list endpoints paginate in different ways. Every list action returns the same envelope:
//   { items, next_page?, next_cursor?, total?, last_page? }
// so a caller can tell from the output how to fetch the next page.

/** Laravel LengthAwarePaginator resource collection: { data, links, meta{current_page, last_page, total, per_page} } */
export const PagePaginatedSchema = z.object({
    data: z.array(z.unknown()),
    meta: z
        .object({
            current_page: z.number().optional(),
            last_page: z.number().optional(),
            per_page: z.union([z.number(), z.string()]).optional(),
            total: z.number().optional()
        })
        .passthrough()
        .optional()
});

/** Laravel CursorPaginator resource collection: { data, links, meta{next_cursor, prev_cursor, per_page} } */
export const CursorPaginatedSchema = z.object({
    data: z.array(z.unknown()),
    meta: z
        .object({
            next_cursor: z.string().nullable().optional(),
            prev_cursor: z.string().nullable().optional(),
            per_page: z.union([z.number(), z.string()]).optional()
        })
        .passthrough()
        .optional()
});

/** Raw (unwrapped) Laravel paginator: { current_page, data, last_page, total, next_page_url, ... } — used by add-ons. */
export const RawPagePaginatedSchema = z
    .object({
        data: z.array(z.unknown()),
        current_page: z.number().optional(),
        last_page: z.number().optional(),
        total: z.number().optional(),
        next_page_url: z.string().nullable().optional()
    })
    .passthrough();

export const PageInfoSchema = {
    next_page: z.number().optional().describe('Page number to pass as `page` to fetch the next page. Absent on the last page.'),
    last_page: z.number().optional().describe('Total number of pages.'),
    total: z.number().optional().describe('Total number of records across all pages.')
};

export const CursorInfoSchema = {
    next_cursor: z.string().optional().describe('Opaque cursor to pass as `cursor` to fetch the next page. Absent on the last page.')
};

export interface PageInfo {
    next_page?: number;
    last_page?: number;
    total?: number;
}

export function pageInfo(meta: { current_page?: number | undefined; last_page?: number | undefined; total?: number | undefined } | undefined): PageInfo {
    if (!meta) {
        return {};
    }
    const { current_page, last_page, total } = meta;
    return {
        ...(current_page !== undefined && last_page !== undefined && current_page < last_page && { next_page: current_page + 1 }),
        ...(last_page !== undefined && { last_page }),
        ...(total !== undefined && { total })
    };
}

export function cursorInfo(meta: { next_cursor?: string | null | undefined } | undefined): { next_cursor?: string } {
    return meta?.next_cursor ? { next_cursor: meta.next_cursor } : {};
}

/**
 * Builds a query string for `nango.get({ params })`, dropping undefined values.
 * Arrays are sent once per item under `key[]` (Laravel style). Nango's object form of `params`
 * joins arrays with commas, which Laravel reads as one value, so this returns a string instead.
 * Booleans are sent as 1/0. Returns undefined when there is nothing to send.
 */
export function buildQuery(values: Record<string, string | number | boolean | (string | number)[] | undefined>): string | undefined {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(values)) {
        if (value === undefined) {
            continue;
        }
        if (Array.isArray(value)) {
            const name = key.endsWith('[]') ? key : `${key}[]`;
            for (const item of value) {
                search.append(name, String(item));
            }
        } else if (typeof value === 'boolean') {
            search.append(key, value ? '1' : '0');
        } else {
            search.append(key, String(value));
        }
    }
    const query = search.toString();
    return query === '' ? undefined : query;
}
