"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  SELLER_KEY,
  customerName,
  euros,
  lineTotal,
  type CartLine,
  type Category,
  type Coupon,
  type Customer,
  type Payment,
  type PaymentMethod,
  type Product,
  type Sale,
  type Seller,
  type VatRate,
} from "@/lib/caisse";
import { SellerGate } from "./seller-gate";
import { PaymentDialog } from "./payment-dialog";
import { Receipt } from "./receipt";
import {
  CouponDialog,
  CustomerDialog,
  DiscountDialog,
  FreeItemDialog,
  LineEditor,
  NoteDialog,
} from "./dialogs";
import { Button, ErrorText } from "./ui";
import { AppNav } from "../nav";

type Data = {
  categories: Category[];
  products: Product[];
  sellers: Seller[];
  methods: PaymentMethod[];
  vatRates: VatRate[];
  settings: Record<string, string>;
};

type Dialog =
  | null
  | "seller"
  | "pay"
  | "free"
  | "discount"
  | "coupon"
  | "customer"
  | "note"
  | { edit: string };

async function loadData(): Promise<Data> {
  const db = createClient();
  const [categories, products, sellers, methods, vatRates, settings] = await Promise.all([
    db.from("categories").select("id, name, color, position").eq("active", true).order("position").order("name"),
    db
      .from("products")
      .select("id, name, category_id, price, vat_rate, barcode, color, position")
      .eq("active", true)
      .order("position")
      .order("name"),
    db.from("sellers").select("id, name").eq("active", true).order("name"),
    db
      .from("payment_methods")
      .select("id, name, code, gives_change, is_account")
      .eq("active", true)
      .order("position"),
    db.from("vat_rates").select("label, rate").order("rate", { ascending: false }),
    db.from("settings").select("key, value"),
  ]);
  const failed = [categories, products, sellers, methods, vatRates, settings].find((r) => r.error);
  if (failed?.error) throw new Error(failed.error.message);
  return {
    categories: categories.data!,
    products: products.data!,
    sellers: sellers.data!,
    methods: methods.data!,
    vatRates: vatRates.data!,
    settings: Object.fromEntries(settings.data!.map((s) => [s.key, s.value])),
  };
}

/** Vendeur choisi plus tôt dans cet onglet, s'il est toujours actif. */
function savedSeller(sellers: Seller[]): Seller | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(SELLER_KEY) ?? "null") as Seller | null;
    return sellers.find((s) => s.id === saved?.id) ?? null;
  } catch {
    return null;
  }
}

export function Register() {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [seller, setSeller] = useState<Seller | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [discountInput, setManualDiscount] = useState(0);
  const [coupon, setCoupon] = useState<Coupon | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [note, setNote] = useState("");

  const [category, setCategory] = useState<number | "all">("all");
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [lastSale, setLastSale] = useState<Sale | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    loadData()
      .then((d) => {
        setData(d);
        setSeller(savedSeller(d.sellers));
      })
      .catch((e: Error) => setLoadError(e.message));
  }, []);

  const chooseSeller = useCallback((s: Seller) => {
    setSeller(s);
    setDialog(null);
    try {
      sessionStorage.setItem(SELLER_KEY, JSON.stringify(s));
    } catch {}
  }, []);

  // Totaux
  const gross = cart.reduce((s, l) => s + lineTotal(l), 0);
  // Une remise globale ne peut pas dépasser le total (si des articles ont été retirés).
  const manualDiscount = discountInput <= Math.max(0, gross) ? discountInput : 0;
  const base = gross - manualDiscount;
  const total = base - (coupon?.amount ?? 0);
  const itemCount = cart.reduce((s, l) => s + l.quantity, 0);

  // Le montant d'un coupon dépend du total : on le recalcule quand le ticket change.
  const couponCode = coupon?.code;
  useEffect(() => {
    if (!couponCode) return;
    let cancelled = false;
    createClient()
      .rpc("check_coupon", { p_code: couponCode, p_total: base })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          setCoupon(null);
          setCouponError(`Coupon ${couponCode} retiré : ${error.message}`);
        } else {
          setCoupon((c) => (c && c.code === data.code && c.amount === data.amount ? c : { code: data.code, label: data.label, amount: data.amount }));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [couponCode, base]);

  const visibleProducts = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.products.filter(
      (p) =>
        (q
          ? p.name.toLowerCase().includes(q) || p.barcode === search.trim()
          : category === "all" || p.category_id === category),
    );
  }, [data, search, category]);

  function addLine(line: Omit<CartLine, "key">) {
    setCart((c) => {
      const same = c.findIndex(
        (l) =>
          line.product_id !== null &&
          l.product_id === line.product_id &&
          l.unit_price === line.unit_price &&
          l.discount === 0 &&
          l.quantity > 0,
      );
      if (same >= 0) {
        return c.map((l, i) => (i === same ? { ...l, quantity: l.quantity + 1 } : l));
      }
      return [...c, { ...line, key: crypto.randomUUID() }];
    });
  }

  function addProduct(p: Product) {
    addLine({ product_id: p.id, label: p.name, unit_price: p.price, vat_rate: p.vat_rate, quantity: 1, discount: 0 });
  }

  function onSearchEnter() {
    const code = search.trim();
    if (!code || !data) return;
    const byBarcode = data.products.find((p) => p.barcode === code);
    const single = visibleProducts.length === 1 ? visibleProducts[0] : null;
    const product = byBarcode ?? single;
    if (product) {
      addProduct(product);
      setSearch("");
    }
  }

  function resetSale() {
    setCart([]);
    setManualDiscount(0);
    setCoupon(null);
    setCouponError(null);
    setCustomer(null);
    setNote("");
  }

  async function pay(payments: Payment[]): Promise<string | null> {
    const { data: sale, error } = await createClient().rpc("create_sale", {
      sale: {
        lines: cart.map((l) => ({
          product_id: l.product_id,
          label: l.label,
          unit_price: l.unit_price,
          vat_rate: l.vat_rate,
          quantity: l.quantity,
          discount: l.discount,
        })),
        discount: manualDiscount,
        coupon_code: coupon?.code ?? null,
        note,
        customer_id: customer?.id ?? null,
        seller_id: seller?.id ?? null,
        payments,
      },
    });
    if (error) return error.message;
    resetSale();
    setDialog(null);
    setLastSale(sale as Sale);
    return null;
  }

  async function logout() {
    try {
      sessionStorage.removeItem(SELLER_KEY);
    } catch {}
    await createClient().auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  if (loadError) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-4 p-6">
        <ErrorText>Impossible de charger la caisse : {loadError}</ErrorText>
        <Button onClick={() => location.reload()}>Réessayer</Button>
      </main>
    );
  }
  if (!data) {
    return <main className="flex flex-1 items-center justify-center text-zinc-500">Chargement de la caisse…</main>;
  }

  const editing = dialog && typeof dialog === "object" ? cart.find((l) => l.key === dialog.edit) : undefined;

  return (
    <main className="flex h-dvh flex-col bg-zinc-100 print:h-auto print:bg-white">
      {/* En-tête */}
      <header className="flex items-center gap-3 border-b-2 border-gold bg-teal px-4 py-2 text-cream print:hidden">
        <span className="brand">{data.settings.shop_name || "Caisse GC"}</span>
        <AppNav />
        <span className="flex-1" />
        <button
          onClick={() => setDialog("seller")}
          className="rounded-lg border border-gold px-3 py-1.5 text-sm hover:bg-zinc-800"
        >
          Vendeur : <strong>{seller?.name ?? "—"}</strong>
        </button>
        <button onClick={logout} className="rounded-lg px-3 py-1.5 text-sm text-zinc-300 hover:bg-zinc-800">
          Déconnexion
        </button>
      </header>

      <div className="flex min-h-0 flex-1 print:hidden">
        {/* Articles */}
        <section className="flex min-w-0 flex-1 flex-col">
          <div className="flex gap-2 p-3">
            <input
              ref={searchRef}
              placeholder="Rechercher ou scanner un code-barres"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && onSearchEnter()}
              className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-2.5 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200"
            />
            <Button variant="secondary" className="bg-white" onClick={() => setDialog("free")}>
              + Article libre
            </Button>
          </div>

          <nav className="flex gap-2 overflow-x-auto px-3 pb-3">
            <CategoryTab active={category === "all" && !search} color="#14343b" onClick={() => { setCategory("all"); setSearch(""); }}>
              Tout
            </CategoryTab>
            {data.categories.map((c) => (
              <CategoryTab
                key={c.id}
                active={category === c.id && !search}
                color={c.color}
                onClick={() => {
                  setCategory(c.id);
                  setSearch("");
                }}
              >
                {c.name}
              </CategoryTab>
            ))}
          </nav>

          <div className="grid flex-1 auto-rows-[6.5rem] grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] content-start gap-3 overflow-y-auto px-3 pb-3">
            {visibleProducts.map((p) => {
              const color = p.color ?? data.categories.find((c) => c.id === p.category_id)?.color ?? "#4f46e5";
              return (
                <button
                  key={p.id}
                  onClick={() => addProduct(p)}
                  className="flex flex-col justify-between rounded-xl border-l-4 bg-white p-3 text-left shadow-sm transition active:scale-95 hover:shadow"
                  style={{ borderLeftColor: color }}
                >
                  <span className="line-clamp-2 font-medium leading-tight text-zinc-900">{p.name}</span>
                  <span className="text-lg font-semibold text-zinc-700">{euros(p.price)}</span>
                </button>
              );
            })}
            {visibleProducts.length === 0 && (
              <p className="col-span-full p-6 text-center text-zinc-500">
                {data.products.length === 0
                  ? "Aucun article. Ajoutez-en dans Supabase (table products) ou utilisez « Article libre »."
                  : "Aucun article ne correspond."}
              </p>
            )}
          </div>
        </section>

        {/* Ticket en cours */}
        <aside className="flex w-[22rem] shrink-0 flex-col border-l border-zinc-200 bg-white lg:w-[26rem]">
          <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
            <h2 className="font-semibold">Ticket en cours</h2>
            {cart.length > 0 && (
              <button onClick={resetSale} className="text-sm text-red-600 hover:underline">
                Tout effacer
              </button>
            )}
          </div>

          <ul className="flex-1 overflow-y-auto">
            {cart.length === 0 && (
              <li className="p-6 text-center text-sm text-zinc-500">Touchez un article pour l&apos;ajouter.</li>
            )}
            {cart.map((l) => (
              <li key={l.key} className="flex items-center gap-2 border-b border-zinc-100 px-3 py-2">
                <button onClick={() => setDialog({ edit: l.key })} className="min-w-0 flex-1 text-left">
                  <div className="truncate font-medium">{l.label}</div>
                  <div className="text-sm text-zinc-500">
                    {euros(l.unit_price)}
                    {l.discount > 0 && <span className="text-emerald-700"> · remise {euros(l.discount)}</span>}
                  </div>
                </button>
                <div className="flex items-center gap-1">
                  <QtyButton
                    label="Retirer un"
                    onClick={() =>
                      setCart((c) =>
                        l.quantity === 1
                          ? c.filter((x) => x.key !== l.key)
                          : c.map((x) => (x.key === l.key ? { ...x, quantity: x.quantity - 1 } : x)),
                      )
                    }
                  >
                    −
                  </QtyButton>
                  <span className="w-7 text-center font-semibold">{l.quantity}</span>
                  <QtyButton
                    label="Ajouter un"
                    onClick={() =>
                      setCart((c) =>
                        c.map((x) =>
                          x.key === l.key ? { ...x, quantity: x.quantity + 1 === 0 ? 1 : x.quantity + 1 } : x,
                        ),
                      )
                    }
                  >
                    +
                  </QtyButton>
                </div>
                <span className="w-20 text-right font-semibold">{euros(lineTotal(l))}</span>
              </li>
            ))}
          </ul>

          <div className="border-t border-zinc-200 p-3">
            <div className="mb-3 grid grid-cols-4 gap-2">
              <ToolButton onClick={() => setDialog("discount")} active={manualDiscount > 0} disabled={cart.length === 0}>
                Remise
              </ToolButton>
              <ToolButton onClick={() => setDialog("coupon")} active={!!coupon} disabled={cart.length === 0}>
                Coupon
              </ToolButton>
              <ToolButton onClick={() => setDialog("customer")} active={!!customer}>
                Client
              </ToolButton>
              <ToolButton onClick={() => setDialog("note")} active={!!note}>
                Note
              </ToolButton>
            </div>

            {couponError && (
              <div className="mb-2">
                <ErrorText>{couponError}</ErrorText>
              </div>
            )}

            <dl className="space-y-1 text-sm">
              {customer && (
                <Row label="Client">
                  <span className="font-medium">{customerName(customer)}</span>
                </Row>
              )}
              {(manualDiscount > 0 || coupon) && <Row label="Sous-total">{euros(gross)}</Row>}
              {manualDiscount > 0 && <Row label="Remise">-{euros(manualDiscount)}</Row>}
              {coupon && (
                <Row label={`Coupon ${coupon.code}`}>-{euros(coupon.amount)}</Row>
              )}
            </dl>
            <div className="mt-2 flex items-end justify-between">
              <span className="text-zinc-500">
                {itemCount} article{Math.abs(itemCount) > 1 ? "s" : ""}
              </span>
              <span className="text-3xl font-bold">{euros(total)}</span>
            </div>

            <Button
              variant="success"
              className="mt-3 w-full py-4 text-xl"
              disabled={cart.length === 0 || total < 0}
              onClick={() => (seller ? setDialog("pay") : setDialog("seller"))}
            >
              Encaisser {cart.length > 0 && euros(total)}
            </Button>
          </div>
        </aside>
      </div>

      {/* Fenêtres */}
      {(!seller || dialog === "seller") && !lastSale && (
        <SellerGate
          sellers={data.sellers}
          onSelect={chooseSeller}
          onCancel={seller ? () => setDialog(null) : undefined}
        />
      )}
      {seller && dialog === "pay" && (
        <PaymentDialog
          total={total}
          methods={data.methods}
          customer={customer}
          onClose={() => setDialog(null)}
          onConfirm={pay}
        />
      )}
      {dialog === "free" && (
        <FreeItemDialog
          vatRates={data.vatRates}
          onClose={() => setDialog(null)}
          onAdd={(line) => {
            addLine(line);
            setDialog(null);
          }}
        />
      )}
      {editing && (
        <LineEditor
          line={editing}
          onClose={() => setDialog(null)}
          onRemove={() => {
            setCart((c) => c.filter((x) => x.key !== editing.key));
            setDialog(null);
          }}
          onSave={(line) => {
            setCart((c) => c.map((x) => (x.key === line.key ? line : x)));
            setDialog(null);
          }}
        />
      )}
      {dialog === "discount" && (
        <DiscountDialog
          base={gross}
          current={manualDiscount}
          onClose={() => setDialog(null)}
          onSave={(d) => {
            setManualDiscount(d);
            setDialog(null);
          }}
        />
      )}
      {dialog === "coupon" && (
        <CouponDialog
          base={base}
          current={coupon}
          onClose={() => setDialog(null)}
          onSave={(c) => {
            setCoupon(c);
            setCouponError(null);
            setDialog(null);
          }}
        />
      )}
      {dialog === "customer" && (
        <CustomerDialog
          current={customer}
          onClose={() => setDialog(null)}
          onSelect={(c) => {
            setCustomer(c);
            setDialog(null);
          }}
        />
      )}
      {dialog === "note" && (
        <NoteDialog
          current={note}
          onClose={() => setDialog(null)}
          onSave={(n) => {
            setNote(n);
            setDialog(null);
          }}
        />
      )}
      {lastSale && (
        <Receipt
          sale={lastSale}
          settings={data.settings}
          onClose={() => {
            setLastSale(null);
            searchRef.current?.focus();
          }}
        />
      )}
    </main>
  );
}

function CategoryTab({
  active,
  color,
  onClick,
  children,
}: {
  active: boolean;
  color: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`shrink-0 rounded-full border-2 px-4 py-2 text-sm font-medium transition ${active ? "border-gold bg-teal text-cream shadow" : "bg-white text-zinc-700 hover:bg-zinc-50"}`}
      style={active ? undefined : { borderColor: color }}
    >
      {children}
    </button>
  );
}

function QtyButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      aria-label={label}
      onClick={onClick}
      className="flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-100 text-lg font-semibold hover:bg-zinc-200"
    >
      {children}
    </button>
  );
}

function ToolButton({
  active,
  disabled,
  onClick,
  children,
}: {
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`rounded-lg py-2 text-sm font-semibold transition disabled:opacity-40 ${active ? "bg-indigo-600 text-cream" : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"}`}
    >
      {children}
    </button>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between">
      <dt className="text-zinc-500">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
