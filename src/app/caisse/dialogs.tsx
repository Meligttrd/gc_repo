"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  customerName,
  euros,
  parseEuros,
  type CartLine,
  type Coupon,
  type Customer,
  type VatRate,
} from "@/lib/caisse";
import { Button, ErrorText, Field, Modal, inputClass } from "./ui";

function toInput(cents: number) {
  return (cents / 100).toFixed(2).replace(".", ",");
}

/** Remise en euros ou en pourcentage, convertie en centimes sur `base`. */
function DiscountInput({
  base,
  initial,
  onChange,
}: {
  base: number;
  initial: number;
  onChange: (cents: number | null) => void;
}) {
  const [mode, setMode] = useState<"eur" | "pct">("eur");
  const [text, setText] = useState(initial ? toInput(initial) : "");

  useEffect(() => {
    if (text.trim() === "") return onChange(0);
    const v = parseEuros(text);
    if (v === null) return onChange(null);
    onChange(mode === "eur" ? v : Math.round((Math.abs(base) * v) / 10000));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, mode, base]);

  return (
    <div className="flex gap-2">
      <input
        inputMode="decimal"
        placeholder="0"
        value={text}
        onChange={(e) => setText(e.target.value)}
        className={`${inputClass} min-w-0 flex-1 text-right`}
      />
      <div className="flex overflow-hidden rounded-lg border border-zinc-300">
        {(["eur", "pct"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className={`px-3 font-semibold ${mode === m ? "bg-indigo-600 text-cream" : "bg-white text-zinc-700"}`}
          >
            {m === "eur" ? "€" : "%"}
          </button>
        ))}
      </div>
    </div>
  );
}

export function LineEditor({
  line,
  onSave,
  onRemove,
  onClose,
}: {
  line: CartLine;
  onSave: (line: CartLine) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [quantity, setQuantity] = useState(line.quantity);
  const [priceText, setPriceText] = useState(toInput(line.unit_price));
  const [discount, setDiscount] = useState<number | null>(line.discount);
  const price = parseEuros(priceText);
  const gross = price === null ? 0 : quantity * price;
  const error =
    price === null
      ? "Prix invalide."
      : discount === null
        ? "Remise invalide."
        : discount > Math.abs(gross)
          ? "La remise dépasse le montant de la ligne."
          : null;

  return (
    <Modal title={line.label} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <Field label="Quantité">
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => setQuantity((q) => (q - 1 === 0 ? -1 : q - 1))}>
              −
            </Button>
            <input
              inputMode="numeric"
              value={quantity}
              onChange={(e) => {
                const n = parseInt(e.target.value, 10);
                if (!Number.isNaN(n) && n !== 0) setQuantity(n);
              }}
              className={`${inputClass} w-20 text-center`}
            />
            <Button variant="secondary" onClick={() => setQuantity((q) => (q + 1 === 0 ? 1 : q + 1))}>
              +
            </Button>
          </div>
        </Field>
        <Field label="Prix unitaire TTC (€)">
          <input
            inputMode="decimal"
            value={priceText}
            onChange={(e) => setPriceText(e.target.value)}
            className={`${inputClass} text-right`}
          />
        </Field>
        <Field label="Remise sur la ligne">
          <DiscountInput base={gross} initial={line.discount} onChange={setDiscount} />
        </Field>
        <Button variant="secondary" onClick={() => setDiscount(Math.abs(gross))}>
          Offrir l&apos;article
        </Button>
        <p className="text-right text-lg">
          Total ligne : <strong>{euros(gross - Math.sign(gross) * (discount ?? 0))}</strong>
        </p>
        <ErrorText>{error}</ErrorText>
        <div className="flex gap-2">
          <Button variant="danger" onClick={onRemove}>
            Supprimer
          </Button>
          <Button
            className="flex-1"
            disabled={!!error}
            onClick={() => onSave({ ...line, quantity, unit_price: price!, discount: discount! })}
          >
            Enregistrer
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function FreeItemDialog({
  vatRates,
  onAdd,
  onClose,
}: {
  vatRates: VatRate[];
  onAdd: (line: Omit<CartLine, "key">) => void;
  onClose: () => void;
}) {
  const [label, setLabel] = useState("Divers");
  const [priceText, setPriceText] = useState("");
  const [vat, setVat] = useState(2000);
  const price = parseEuros(priceText);

  return (
    <Modal title="Article libre" onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (price === null || !label.trim()) return;
          onAdd({ product_id: null, label: label.trim(), unit_price: price, vat_rate: vat, quantity: 1, discount: 0 });
        }}
      >
        <Field label="Libellé">
          <input value={label} onChange={(e) => setLabel(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Prix TTC (€)">
          <input
            autoFocus
            inputMode="decimal"
            value={priceText}
            onChange={(e) => setPriceText(e.target.value)}
            className={`${inputClass} text-right text-2xl`}
          />
        </Field>
        <Field label="TVA">
          <select value={vat} onChange={(e) => setVat(Number(e.target.value))} className={inputClass}>
            {vatRates.map((v) => (
              <option key={v.rate} value={v.rate}>
                {v.label}
              </option>
            ))}
          </select>
        </Field>
        <Button type="submit" disabled={price === null || !label.trim()}>
          Ajouter au ticket
        </Button>
      </form>
    </Modal>
  );
}

export function DiscountDialog({
  base,
  current,
  onSave,
  onClose,
}: {
  base: number;
  current: number;
  onSave: (cents: number) => void;
  onClose: () => void;
}) {
  const [discount, setDiscount] = useState<number | null>(current);
  const error =
    discount === null ? "Remise invalide." : discount > base ? "La remise dépasse le total du ticket." : null;
  return (
    <Modal title="Remise sur le ticket" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-zinc-500">Total avant remise : {euros(base)}</p>
        <DiscountInput base={base} initial={current} onChange={setDiscount} />
        <ErrorText>{error}</ErrorText>
        <div className="flex gap-2">
          {current > 0 && (
            <Button variant="danger" onClick={() => onSave(0)}>
              Retirer
            </Button>
          )}
          <Button className="flex-1" disabled={!!error} onClick={() => onSave(discount!)}>
            Appliquer {discount ? `(-${euros(discount)})` : ""}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function CouponDialog({
  base,
  current,
  onSave,
  onClose,
}: {
  base: number;
  current: Coupon | null;
  onSave: (coupon: Coupon | null) => void;
  onClose: () => void;
}) {
  const [code, setCode] = useState(current?.code ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function check(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const { data, error } = await createClient().rpc("check_coupon", { p_code: code, p_total: base });
    setPending(false);
    if (error) return setError(error.message);
    onSave({ code: data.code, label: data.label, amount: data.amount });
  }

  return (
    <Modal title="Coupon de réduction" onClose={onClose}>
      <form onSubmit={check} className="flex flex-col gap-4">
        <input
          autoFocus
          placeholder="Code"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          className={`${inputClass} text-center text-xl tracking-widest`}
        />
        <ErrorText>{error}</ErrorText>
        <div className="flex gap-2">
          {current && (
            <Button variant="danger" onClick={() => onSave(null)}>
              Retirer
            </Button>
          )}
          <Button type="submit" className="flex-1" disabled={!code.trim() || pending}>
            Appliquer
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function CustomerDialog({
  current,
  onSelect,
  onClose,
}: {
  current: Customer | null;
  onSelect: (customer: Customer | null) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Customer[]>([]);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ first_name: "", last_name: "", phone: "", email: "" });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      let req = createClient()
        .from("customers")
        .select("id, first_name, last_name, email, phone")
        .order("last_name")
        .limit(20);
      const q = query.trim().replace(/[%,()]/g, "");
      if (q) {
        req = req.or(
          `last_name.ilike.%${q}%,first_name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%`,
        );
      }
      const { data, error } = await req;
      if (cancelled) return;
      if (error) setError(error.message);
      else setResults(data);
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const values = Object.fromEntries(
      Object.entries(form).map(([k, v]) => [k, v.trim() || null]),
    );
    const { data, error } = await createClient()
      .from("customers")
      .insert(values)
      .select("id, first_name, last_name, email, phone")
      .single();
    if (error) return setError(error.message);
    onSelect(data);
  }

  return (
    <Modal title="Client" onClose={onClose}>
      {creating ? (
        <form onSubmit={create} className="flex flex-col gap-3">
          <Field label="Nom *">
            <input
              required
              autoFocus
              value={form.last_name}
              onChange={(e) => setForm({ ...form, last_name: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Prénom">
            <input
              value={form.first_name}
              onChange={(e) => setForm({ ...form, first_name: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Téléphone">
            <input
              type="tel"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="E-mail">
            <input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className={inputClass}
            />
          </Field>
          <ErrorText>{error}</ErrorText>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setCreating(false)}>
              Retour
            </Button>
            <Button type="submit" className="flex-1">
              Créer et sélectionner
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col gap-3">
          <input
            autoFocus
            placeholder="Rechercher (nom, téléphone, e-mail)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={inputClass}
          />
          <ErrorText>{error}</ErrorText>
          <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
            {results.map((c) => (
              <li key={c.id}>
                <button
                  onClick={() => onSelect(c)}
                  className={`w-full rounded-lg px-3 py-2 text-left hover:bg-indigo-50 ${current?.id === c.id ? "bg-indigo-50" : ""}`}
                >
                  <div className="font-medium">{customerName(c)}</div>
                  <div className="text-sm text-zinc-500">{[c.phone, c.email].filter(Boolean).join(" · ")}</div>
                </button>
              </li>
            ))}
            {results.length === 0 && <li className="px-3 py-2 text-sm text-zinc-500">Aucun client trouvé.</li>}
          </ul>
          <div className="flex gap-2">
            {current && (
              <Button variant="danger" onClick={() => onSelect(null)}>
                Retirer
              </Button>
            )}
            <Button variant="secondary" className="flex-1" onClick={() => setCreating(true)}>
              Nouveau client
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export function NoteDialog({
  current,
  onSave,
  onClose,
}: {
  current: string;
  onSave: (note: string) => void;
  onClose: () => void;
}) {
  const [note, setNote] = useState(current);
  return (
    <Modal title="Note sur le ticket" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <textarea
          autoFocus
          rows={3}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className={inputClass}
        />
        <Button onClick={() => onSave(note.trim())}>Enregistrer</Button>
      </div>
    </Modal>
  );
}

