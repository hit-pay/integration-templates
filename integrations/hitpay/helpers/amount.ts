// HitPay returns money in three shapes depending on the endpoint:
//  - float in major units (charges, refunds, products, orders, invoices)
//  - string in major units with thousands separators, e.g. "1,000.00" (payment requests)
//  - integer cents (coupons, discounts, shipping rates, invoice.payment_detail_paid)
// Every action output exposes major units as a number. These helpers do the conversion.

// Currencies HitPay treats as zero-decimal (amounts are not multiplied by 100).
const ZERO_DECIMAL_CURRENCIES = new Set([
    'bif',
    'clp',
    'djf',
    'gnf',
    'jpy',
    'kmf',
    'krw',
    'mga',
    'pyg',
    'rwf',
    'ugx',
    'vnd',
    'vuv',
    'xaf',
    'xof',
    'xpf',
    'idr',
    'huf'
]);

export function isZeroDecimalCurrency(currency: string | null | undefined): boolean {
    return currency != null && ZERO_DECIMAL_CURRENCIES.has(currency.toLowerCase());
}

/**
 * Parses a major-unit amount that HitPay may send as a number or as a formatted string ("1,000.00").
 * Returns undefined for null, undefined, or an unparseable value.
 */
export function toAmount(value: string | number | null | undefined): number | undefined {
    if (value == null) {
        return undefined;
    }
    if (typeof value === 'number') {
        return Number.isFinite(value) ? value : undefined;
    }
    const parsed = Number(value.replace(/,/g, '').trim());
    return value.trim() !== '' && Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Converts an amount HitPay sends in the smallest currency unit (cents) to major units.
 * Zero-decimal currencies (e.g. JPY, IDR) are returned unchanged.
 */
export function centsToAmount(value: string | number | null | undefined, currency: string | null | undefined): number | undefined {
    const cents = toAmount(value);
    if (cents === undefined) {
        return undefined;
    }
    return isZeroDecimalCurrency(currency) ? cents : Math.round(cents) / 100;
}
