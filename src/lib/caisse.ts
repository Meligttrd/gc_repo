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
  payments: { payment_method_id: number; amount: number; name: string }[];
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
