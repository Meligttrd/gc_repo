// Types et utilitaires de la caisse. Montants en centimes, TVA en points de base.

export type Category = { id: number; name: string; color: string; position: number };

export type Product = {
  id: number;
  name: string;
  category_id: number | null;
  price: number;
  vat_rate: number;
  barcode: string | null;
  color: string | null;
  position: number;
};

export type Seller = { id: number; name: string };

export type PaymentMethod = {
  id: number;
  name: string;
  code: string;
  gives_change: boolean;
  is_account: boolean;
};

export type Customer = {
  id: number;
  first_name: string | null;
  last_name: string;
  email: string | null;
  phone: string | null;
};

export type VatRate = { label: string; rate: number };

export type CartLine = {
  key: string;
  product_id: number | null;
  label: string;
  unit_price: number;
  vat_rate: number;
  quantity: number;
  discount: number; // remise TTC sur la ligne, en centimes
};

export type Payment = { payment_method_id: number; amount: number };

export type Coupon = { code: string; label: string | null; amount: number };

/** Ticket renvoyé par create_sale / get_sale. */
export type Sale = {
  id: number;
  number: number;
  created_at: string;
  total: number;
  total_ht: number;
  discount: number;
  change_given: number;
  note: string | null;
  coupon_code: string | null;
  seller_name: string | null;
  customer_name: string | null;
  hash: string;
  lines: {
    id: number;
    label: string;
    quantity: number;
    unit_price: number;
    discount: number;
    vat_rate: number;
    total: number;
    total_ht: number;
  }[];
  payments: { payment_method_id: number; amount: number; name: string; code?: string }[];
  customer_id?: number | null;
  refund_of?: number | null;
  refunded_by?: { id: number; number: number } | null;
  closure_id?: number | null;
};

/** Rapport de caisse (X) renvoyé par current_report, ou figé dans une clôture Z. */
export type Report = {
  sales_count: number;
  refunds_count: number;
  first_sale: number | null;
  last_sale: number | null;
  period_start: string | null;
  period_end: string | null;
  total: number;
  total_ht: number;
  refunds_total: number;
  discounts_total: number;
  change_given: number;
  cash_expected: number;
  cash_difference?: number;
  by_vat: { vat_rate: number; ht: number; vat: number; ttc: number }[];
  by_payment: { id: number; name: string; code: string; amount: number; count: number }[];
  by_seller: { seller_id: number | null; name: string; count: number; total: number }[];
  by_category: { name: string; quantity: number; total: number }[];
};

/** Clôture Z renvoyée par close_register ou lue dans la table closures. */
export type Closure = {
  id: number;
  number: number;
  created_at: string;
  sales_count: number;
  total: number;
  total_ht: number;
  cash_counted: number | null;
  grand_total: number;
  hash: string;
  report: Report;
};

const euroFormat = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });

/** 150 → « 1,50 € » */
export function euros(cents: number) {
  return euroFormat.format(cents / 100);
}

/** « 1,5 » ou « 1.50 » → 150 ; null si la saisie est invalide. */
export function parseEuros(text: string): number | null {
  const clean = text.replace(/\s|€/g, "").replace(",", ".");
  if (clean === "" || !/^\d*(\.\d{0,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

/** 2000 → « 20 % », 550 → « 5,5 % » */
export function vatLabel(rate: number) {
  return `${(rate / 100).toLocaleString("fr-FR")} %`;
}

export function lineTotal(line: CartLine) {
  return line.quantity * line.unit_price - Math.sign(line.quantity) * line.discount;
}

export function customerName(c: Pick<Customer, "first_name" | "last_name">) {
  return [c.first_name, c.last_name].filter(Boolean).join(" ");
}

export function formatDate(iso: string, withSeconds = false) {
  return new Date(iso).toLocaleString("fr-FR", {
    dateStyle: "short",
    timeStyle: withSeconds ? "medium" : "short",
  });
}

/** Clé de stockage du vendeur choisi sur ce poste (sessionStorage). */
export const SELLER_KEY = "caisse.seller";

/** Vendeur choisi sur l'écran de caisse, s'il y en a un. */
export function currentSeller(): Seller | null {
  try {
    return JSON.parse(sessionStorage.getItem(SELLER_KEY) ?? "null");
  } catch {
    return null;
  }
}
