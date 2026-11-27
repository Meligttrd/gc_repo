"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  currentSeller,
  customerName,
  euros,
  formatDate,
  type PaymentMethod,
  type Sale,
} from "@/lib/caisse";
import { Receipt } from "../caisse/receipt";
import { Button, ErrorText, Field, inputClass, Modal } from "../caisse/ui";
import { PageHeader } from "../nav";

type Row = {
  id: number;
  number: number;
  created_at: string;
  total: number;
  refund_of: number | null;
  closure_id: number | null;
  seller: { name: string } | null;
  customer: { first_name: string | null; last_name: string } | null;
};

/** Date du jour au format AAAA-MM-JJ, en heure locale. */
function today() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

/** Bornes UTC d'une journée locale. */
function dayRange(day: string) {
  const start = new Date(`${day}T00:00:00`);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return [start.toISOString(), end.toISOString()];
}

export function TicketsView() {
  const [day, setDay] = useState(today);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [selected, setSelected] = useState<Sale | null>(null);
  const [refunding, setRefunding] = useState<Sale | null>(null);
  const [refund, setRefund] = useState<Sale | null>(null);

  useEffect(() => {
    const db = createClient();
    Promise.all([
      db.from("settings").select("key, value"),
      db.from("payment_methods").select("id, name, code, gives_change, is_account").eq("active", true).order("position"),
    ]).then(([s, m]) => {
      if (s.data) setSettings(Object.fromEntries(s.data.map((r) => [r.key, r.value])));
      if (m.data) setMethods(m.data);
    });
  }, []);

  // Recharge la liste quand la journée change ou après un remboursement.
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((v) => v + 1);

  useEffect(() => {
    let cancelled = false;
    const [from, to] = dayRange(day);
    createClient()
      .from("sales")
      .select(
        "id, number, created_at, total, refund_of, closure_id, seller:sellers(name), customer:customers(first_name, last_name)",
      )
      .gte("created_at", from)
      .lt("created_at", to)
      .order("number", { ascending: false })
      .then(({ data, error }) => {
        if (cancelled) return;
        setError(error?.message ?? null);
        setRows(error ? [] : (data as unknown as Row[]));
      });
    return () => {
      cancelled = true;
    };
  }, [day, version]);

  function changeDay(value: string) {
    setRows(null);
    setDay(value);
  }

  async function open(id: number) {
    const { data, error } = await createClient().rpc("get_sale", { p_sale_id: id });
    if (error) setError(error.message);
    else setSelected(data as Sale);
  }

  const dayTotal = rows?.reduce((s, r) => s + r.total, 0) ?? 0;
  // Tickets annulés par un avoir de la même journée.
  const refunded = new Set(rows?.map((r) => r.refund_of).filter(Boolean));
  const salesCount = rows?.filter((r) => !r.refund_of).length ?? 0;

  return (
    <main className="flex min-h-dvh flex-col bg-zinc-100 print:bg-white">
      <PageHeader shopName={settings.shop_name} />

      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4 print:hidden">
        <div className="flex flex-wrap items-end gap-3 rounded-2xl bg-white p-4 shadow-sm">
          <Field label="Journée">
            <input type="date" value={day} onChange={(e) => changeDay(e.target.value)} className={inputClass} />
          </Field>
          <Button variant="secondary" onClick={() => changeDay(today())}>
            Aujourd&apos;hui
          </Button>
          <span className="flex-1" />
          <div className="text-right">
            <div className="text-sm text-zinc-500">
              {salesCount} vente{salesCount > 1 ? "s" : ""}
            </div>
            <div className="text-2xl font-bold text-zinc-900">{euros(dayTotal)}</div>
          </div>
        </div>

        <ErrorText>{error}</ErrorText>

        <div className="overflow-hidden rounded-2xl bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-50 text-xs uppercase text-zinc-500">
              <tr>
                <th className="px-4 py-3">N°</th>
                <th className="px-4 py-3">Heure</th>
                <th className="px-4 py-3">Vendeur</th>
                <th className="px-4 py-3">Client</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {rows === null && !error && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-zinc-500">
                    Chargement…
                  </td>
                </tr>
              )}
              {rows?.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-zinc-500">
                    Aucun ticket ce jour-là.
                  </td>
                </tr>
              )}
              {rows?.map((r) => (
                <tr
                  key={r.id}
                  onClick={() => open(r.id)}
                  className={`cursor-pointer hover:bg-indigo-50 ${r.refund_of ? "text-red-700" : "text-zinc-800"}`}
                >
                  <td className="px-4 py-3 font-medium">{r.number}</td>
                  <td className="px-4 py-3">
                    {new Date(r.created_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}
                  </td>
                  <td className="px-4 py-3">{r.seller?.name ?? ""}</td>
                  <td className="px-4 py-3">{r.customer ? customerName(r.customer) : ""}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{euros(r.total)}</td>
                  <td className="px-4 py-3 text-right">
                    {r.refund_of && <Badge color="red">Avoir</Badge>}
                    {refunded.has(r.id) && <Badge color="red">Remboursé</Badge>}
                    {r.closure_id && <Badge color="zinc">Clôturé</Badge>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {selected && (
        <Receipt
          sale={selected}
          settings={settings}
          duplicate
          onClose={() => setSelected(null)}
          actions={
            <>
              <Button variant="secondary" onClick={() => window.print()}>
                Réimprimer
              </Button>
              {!selected.refund_of && !selected.refunded_by && (
                <Button
                  variant="danger"
                  onClick={() => {
                    setRefunding(selected);
                    setSelected(null);
                  }}
                >
                  Rembourser
                </Button>
              )}
              <Button className="flex-1" onClick={() => setSelected(null)}>
                Fermer
              </Button>
            </>
          }
        />
      )}

      {refunding && (
        <RefundDialog
          sale={refunding}
          methods={methods}
          onCancel={() => setRefunding(null)}
          onDone={(r) => {
            setRefunding(null);
            setRefund(r);
            reload();
          }}
        />
      )}

      {refund && (
        <Receipt
          sale={refund}
          settings={settings}
          onClose={() => setRefund(null)}
          actions={
            <>
              <Button variant="secondary" onClick={() => window.print()}>
                Imprimer l&apos;avoir
              </Button>
              <Button className="flex-1" onClick={() => setRefund(null)}>
                Fermer
              </Button>
            </>
          }
        />
      )}
    </main>
  );
}

function Badge({ color, children }: { color: "red" | "zinc"; children: React.ReactNode }) {
  const styles = color === "red" ? "bg-red-100 text-red-700" : "bg-zinc-100 text-zinc-600";
  return <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-medium ${styles}`}>{children}</span>;
}

/** Remboursement d'un ticket : crée un avoir, le ticket d'origine n'est pas modifié. */
function RefundDialog({
  sale,
  methods,
  onCancel,
  onDone,
}: {
  sale: Sale;
  methods: PaymentMethod[];
  onCancel: () => void;
  onDone: (refund: Sale) => void;
}) {
  const [method, setMethod] = useState<number | "same">("same");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const choices = methods.filter((m) => !m.is_account || sale.customer_id);
  const same = sale.payments.map((p) => p.name).join(" + ");

  async function submit() {
    setPending(true);
    setError(null);
    const { data, error } = await createClient().rpc("refund_sale", {
      p_sale_id: sale.id,
      p_payment_method_id: method === "same" ? null : method,
      p_seller_id: currentSeller()?.id ?? null,
      p_note: reason.trim() || null,
    });
    setPending(false);
    if (error) setError(error.message);
    else onDone(data as Sale);
  }

  return (
    <Modal title={`Rembourser le ticket n° ${sale.number}`} onClose={onCancel}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-zinc-600">
          Un avoir de <strong>{euros(-sale.total)}</strong> sera créé. Le ticket d&apos;origine
          ({formatDate(sale.created_at)}) reste inchangé.
        </p>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium text-zinc-700">Rembourser par</legend>
          <MethodChoice checked={method === "same"} onChange={() => setMethod("same")}>
            Mêmes moyens que la vente <span className="text-zinc-500">({same})</span>
          </MethodChoice>
          {choices.map((m) => (
            <MethodChoice key={m.id} checked={method === m.id} onChange={() => setMethod(m.id)}>
              {m.name}
            </MethodChoice>
          ))}
        </fieldset>
        <Field label="Motif (imprimé sur l'avoir)">
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={`Annulation du ticket n°${sale.number}`}
            className={inputClass}
          />
        </Field>
        <ErrorText>{error}</ErrorText>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={onCancel}>
            Annuler
          </Button>
          <Button variant="success" className="flex-1" disabled={pending} onClick={submit}>
            {pending ? "Remboursement…" : `Rembourser ${euros(sale.total)}`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function MethodChoice({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: () => void;
  children: React.ReactNode;
}) {
  return (
    <label
      className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 ${checked ? "border-indigo-500 bg-indigo-50" : "border-zinc-200"}`}
    >
      <input type="radio" checked={checked} onChange={onChange} className="accent-indigo-600" />
      <span>{children}</span>
    </label>
  );
}
