import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Package,
  RefreshCw,
  ShoppingCart,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import { orderApiUrl, paymentApiUrl } from './lib/api';

interface Product {
  id: string;
  sku: string;
  name: string;
  description: string;
  price_cents: number;
  stock: number;
  category: string;
  image_badge: string;
}

interface OrderPayment {
  id: string;
  status: string;
  failure_code: string | null;
  failure_reason: string | null;
  correlation_id: string;
}

interface Order {
  id: string;
  customer_name: string;
  customer_email: string;
  total_cents: number;
  status: string;
  created_at: string;
  payments: OrderPayment[];
}

type PaymentScenario =
  | 'success'
  | 'declined'
  | 'timeout'
  | 'unavailable'
  | 'http_500'
  | 'db_failure'
  | 'bad_config';

const SCENARIOS: Array<{ id: PaymentScenario; label: string; desc: string }> = [
  { id: 'success', label: 'Healthy (Success)', desc: 'Normal simulated payment processing' },
  { id: 'bad_config', label: 'Bad Payment Config', desc: 'Sets invalid PAYMENT_GATEWAY_MODE' },
  { id: 'timeout', label: 'Payment Timeout', desc: 'Simulates >3.5s upstream gateway hang' },
  { id: 'db_failure', label: 'DB Pool Exhausted', desc: 'Simulates payment ledger ECONNREFUSED' },
  { id: 'unavailable', label: '503 Unavailable', desc: 'Simulates payment service down' },
  { id: 'http_500', label: 'HTTP 500 Crash', desc: 'Simulates unhandled processor exception' },
  { id: 'declined', label: 'Card Declined (402)', desc: 'Simulates issuer decline (non-incident)' },
];

export default function App() {
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [cart, setCart] = useState<Array<{ product: Product; quantity: number }>>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [customerName, setCustomerName] = useState('Maya Lin');
  const [customerEmail, setCustomerEmail] = useState('maya@acme-sre.dev');

  const [scenario, setScenario] = useState<PaymentScenario>('success');
  const [health, setHealth] = useState<{ ok: boolean; status: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  async function refreshAll() {
    try {
      const [prodRes, ordRes, cfgRes, healthRes] = await Promise.all([
        fetch(orderApiUrl('/api/products')),
        fetch(orderApiUrl('/api/orders')),
        fetch(paymentApiUrl('/api/admin/config')),
        fetch(orderApiUrl('/api/health')),
      ]);
      const prodJson = (await prodRes.json()) as { products?: Product[] };
      const ordJson = (await ordRes.json()) as { orders?: Order[] };
      const cfgJson = (await cfgRes.json()) as { config?: { scenario: PaymentScenario } };
      const healthJson = (await healthRes.json()) as { ok: boolean; status: string };
      setProducts(prodJson.products ?? []);
      setOrders(ordJson.orders ?? []);
      if (cfgJson.config?.scenario) setScenario(cfgJson.config.scenario);
      setHealth(healthJson);
    } catch {
      setHealth({ ok: false, status: 'unreachable' });
    }
  }

  useEffect(() => {
    void refreshAll();
  }, []);

  function addToCart(product: Product) {
    setCart((prev) => {
      const existing = prev.find((c) => c.product.id === product.id);
      if (existing) {
        return prev.map((c) =>
          c.product.id === product.id ? { ...c, quantity: c.quantity + 1 } : c
        );
      }
      return [...prev, { product, quantity: 1 }];
    });
  }

  function removeFromCart(productId: string) {
    setCart((prev) => prev.filter((c) => c.product.id !== productId));
  }

  const cartTotalCents = cart.reduce((sum, item) => sum + item.product.price_cents * item.quantity, 0);

  async function handleCheckout(e: React.FormEvent) {
    e.preventDefault();
    if (cart.length === 0) return;
    setBusy(true);
    setToast(null);
    try {
      const orderRes = await fetch(orderApiUrl('/api/orders'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': `ord-${Date.now()}`,
        },
        body: JSON.stringify({
          customerName,
          customerEmail,
          items: cart.map((c) => ({ productId: c.product.id, quantity: c.quantity })),
        }),
      });
      const orderJson = (await orderRes.json()) as { ok: boolean; order?: Order; error?: string };
      if (!orderRes.ok || !orderJson.order) throw new Error(orderJson.error || 'Order failed');

      const payRes = await fetch(orderApiUrl(`/api/orders/${orderJson.order.id}/pay`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': `pay-${orderJson.order.id}-attempt-1`,
        },
      });
      const payJson = (await payRes.json()) as { ok: boolean; error?: string; errorCode?: string };
      if (payRes.ok && payJson.ok) {
        setCart([]);
        setToast({ type: 'ok', text: `Order ${orderJson.order.id} placed and PAID successfully.` });
      } else {
        setToast({
          type: 'err',
          text: `Order ${orderJson.order.id} payment failed (${payJson.errorCode || 'ERROR'}): ${payJson.error}`,
        });
      }
      await refreshAll();
    } catch (err) {
      setToast({ type: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function retryPayment(orderId: string) {
    setBusy(true);
    setToast(null);
    try {
      const res = await fetch(orderApiUrl(`/api/orders/${orderId}/pay`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': `pay-${orderId}-retry-${Date.now()}`,
        },
      });
      const json = (await res.json()) as { ok: boolean; error?: string; errorCode?: string };
      if (res.ok && json.ok) {
        setToast({ type: 'ok', text: `Order ${orderId} payment succeeded on retry!` });
      } else {
        setToast({ type: 'err', text: `Retry failed (${json.errorCode}): ${json.error}` });
      }
      await refreshAll();
    } finally {
      setBusy(false);
    }
  }

  async function applyScenario(next: PaymentScenario) {
    setScenario(next);
    await fetch(paymentApiUrl('/api/admin/scenario'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scenario: next }),
    });
    await refreshAll();
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Package className="h-6 w-6 text-indigo-600" />
            <div>
              <h1 className="text-base font-bold text-slate-900">DevOps Gear Store</h1>
              <p className="text-xs text-slate-500">
                Controlled E-Commerce Target for OnCallMind Incident Response
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
                health?.ok
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-rose-100 text-rose-800'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              System: {health?.status || 'checking...'}
            </span>
            <button
              onClick={refreshAll}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>
        </div>
      </header>

      {/* Controlled Chaos / Failure Scenario Bar */}
      <section className="border-b border-amber-200 bg-amber-50/80">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-900">
            <Sliders className="h-4 w-4 text-amber-700" />
            Payment Failure Simulator:
          </div>
          <div className="flex flex-wrap gap-1.5">
            {SCENARIOS.map((s) => (
              <button
                key={s.id}
                onClick={() => applyScenario(s.id)}
                title={s.desc}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                  scenario === s.id
                    ? s.id === 'success'
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-rose-600 bg-rose-600 text-white'
                    : 'border-amber-300 bg-white text-slate-700 hover:bg-amber-100'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <main className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-4 py-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          {toast && (
            <div
              className={`flex items-center gap-2 rounded-lg border px-4 py-3 text-sm ${
                toast.type === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-rose-200 bg-rose-50 text-rose-900'
              }`}
            >
              {toast.type === 'ok' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
              )}
              <span>{toast.text}</span>
            </div>
          )}

          {/* Product Grid */}
          <section>
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-500">
              Catalog
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {products.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
                >
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <span className="rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                        {p.category}
                      </span>
                      <span className="font-mono text-xs text-slate-400">{p.sku}</span>
                    </div>
                    <h3 className="text-base font-semibold text-slate-900">{p.name}</h3>
                    <p className="mt-1 text-xs text-slate-600">{p.description}</p>
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                    <span className="text-base font-bold text-slate-900">
                      ${(p.price_cents / 100).toFixed(2)}
                    </span>
                    <div className="flex gap-2">
                      <button
                        onClick={() => setSelectedProduct(p)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        Details
                      </button>
                      <button
                        onClick={() => addToCart(p)}
                        className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                      >
                        Add to Cart
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Order History & Payment Status */}
          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">
              Recent Orders &amp; Payment Status
            </h2>
            {orders.length === 0 ? (
              <p className="text-xs text-slate-500">No orders placed yet. Add an item to checkout.</p>
            ) : (
              <div className="space-y-2.5">
                {orders.map((ord) => {
                  const lastPay = ord.payments?.[0];
                  return (
                    <div
                      key={ord.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-xs"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-slate-900">{ord.id}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              ord.status === 'PAID'
                                ? 'bg-emerald-100 text-emerald-800'
                                : ord.status === 'PAYMENT_FAILED'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {ord.status}
                          </span>
                        </div>
                        <div className="mt-1 text-slate-500">
                          {ord.customer_name} · ${(ord.total_cents / 100).toFixed(2)}
                          {lastPay?.failure_code ? ` · Error: ${lastPay.failure_code}` : ''}
                        </div>
                      </div>

                      {ord.status !== 'PAID' && (
                        <button
                          onClick={() => retryPayment(ord.id)}
                          disabled={busy}
                          className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                        >
                          Retry Payment
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Cart & Checkout */}
        <aside className="lg:col-span-4">
          <div className="sticky top-6 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="mb-4 flex items-center gap-2 border-b border-slate-100 pb-3">
              <ShoppingCart className="h-5 w-5 text-indigo-600" />
              <h2 className="text-base font-semibold text-slate-900">
                Checkout ({cart.reduce((s, c) => s + c.quantity, 0)})
              </h2>
            </div>

            {cart.length === 0 ? (
              <p className="text-xs text-slate-500">Your cart is empty.</p>
            ) : (
              <div className="mb-4 space-y-2.5">
                {cart.map((item) => (
                  <div
                    key={item.product.id}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-medium text-slate-900">{item.product.name}</div>
                      <div className="text-slate-500">
                        Qty {item.quantity} × ${(item.product.price_cents / 100).toFixed(2)}
                      </div>
                    </div>
                    <button
                      onClick={() => removeFromCart(item.product.id)}
                      className="text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
                <div className="flex justify-between border-t border-slate-100 pt-2 text-sm font-bold">
                  <span>Total</span>
                  <span>${(cartTotalCents / 100).toFixed(2)}</span>
                </div>
              </div>
            )}

            <form onSubmit={handleCheckout} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Customer Name</label>
                <input
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Email</label>
                <input
                  type="email"
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={busy || cart.length === 0}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                <CreditCard className="h-4 w-4" />
                {busy ? 'Processing...' : 'Place Order & Pay (Simulated)'}
              </button>
            </form>
          </div>
        </aside>
      </main>

      {selectedProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-bold">{selectedProduct.name}</h3>
              <button onClick={() => setSelectedProduct(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <p className="text-xs text-slate-600">{selectedProduct.description}</p>
            <div className="mt-3 text-xs text-slate-500">
              SKU: {selectedProduct.sku} · Stock: {selectedProduct.stock}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => {
                  addToCart(selectedProduct);
                  setSelectedProduct(null);
                }}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white"
              >
                Add to Cart (${(selectedProduct.price_cents / 100).toFixed(2)})
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
