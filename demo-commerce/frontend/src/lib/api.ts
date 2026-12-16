const ORDER_API_BASE = (import.meta.env.VITE_ORDER_API_URL || '').replace(/\/$/, '');
const PAYMENT_API_BASE = (import.meta.env.VITE_PAYMENT_API_URL || '').replace(/\/$/, '');

export function orderApiUrl(path: string): string {
  return `${ORDER_API_BASE}${path}`;
}

export function paymentApiUrl(path: string): string {
  return `${PAYMENT_API_BASE}${path}`;
}
