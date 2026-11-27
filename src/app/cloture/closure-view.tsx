"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  currentSeller,
  euros,
  formatDate,
  parseEuros,
  vatLabel,
  type Closure,
  type Report,
} from "@/lib/caisse";
import { Button, ErrorText, Field, inputClass, Modal } from "../caisse/ui";
import { PageHeader } from "../nav";

type ClosureRow = Pick<Closure, "id" | "number" | "created_at" | "sales_count" | "total" | "grand_total">;

/** Ce qu'on imprime : le rapport X en cours ou une clôture Z. */
type Printable = { report: Report; closure?: Closure };

export function ClosureView() {
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [report, setReport] = useState<Report | null>(null);
  const [closures, setClosures] = useState<ClosureRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const [printing, setPrinting] = useState<Printable | null>(null);

  // Recharge le rapport et l'historique après une clôture.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const db = createClient();
    Promise.all([
      db.rpc("current_report"),
      db
        .from("closures")
        .select("id, number, created_at, sales_count, total, grand_total")
        .order("number", { ascending: false })
        .limit(60),
      db.from("settings").select("key, value"),
    ]).then(([r, c, s]) => {
      if (cancelled) return;
      const failed = [r, c, s].find((x) => x.error);
      if (failed?.error) return setError(failed.error.message);
      setError(null);
      setReport(r.data as Report);
      setClosures(c.data as ClosureRow[]);
      setSettings(Object.fromEntries(s.data!.map((x) => [x.key, x.value])));
    });
    return () => {
      cancelled = true;
    };
  }, [version]);

  async function openClosure(id: number) {
    const { data, error } = await createClient().from("closures").select("*").eq("id", id).single();
    if (error) setError(error.message);
    else setPrinting({ report: (data as Closure).report, closure: data as Closure });
  }

  const empty = report !== null && report.sales_count + report.refunds_count === 0;

  return (
    <main className="flex min-h-dvh flex-col bg-zinc-100 print:bg-white">
      <PageHeader shopName={settings.shop_name} />

      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4 print:hidden">
        <ErrorText>{error}</ErrorText>

        <section className="rounded-2xl bg-white p-5 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <div className="flex-1">
              <h1 className="text-lg font-semibold text-zinc-900">Rapport X – ventes non clôturées</h1>
              {report?.period_start && (
                <p className="text-sm text-zinc-500">
                  Du {formatDate(report.period_start)} au {formatDate(report.period_end!)} · tickets n°{" "}
                  {report.first_sale} à {report.last_sale}
                </p>
              )}
            </div>
            <Button variant="secondary" disabled={!report} onClick={() => report && setPrinting({ report })}>
              Imprimer le X
            </Button>
            <Button disabled={!report || empty} onClick={() => setClosing(true)}>
              Clôturer la caisse (Z)
            </Button>
          </div>

          {!report && !error && <p className="text-zinc-500">Chargement…</p>}
          {empty && <p className="text-zinc-500">Aucune vente depuis la dernière clôture.</p>}
          {report && !empty && <ReportDetails report={report} />}
        </section>

        <section className="overflow-hidden rounded-2xl bg-white shadow-sm">
          <h2 className="px-5 pt-5 text-lg font-semibold text-zinc-900">Clôtures Z</h2>
          <table className="mt-3 w-full text-left text-sm">
            <thead className="bg-zinc-50 text-xs uppercase text-zinc-500">
              <tr>
                <th className="px-5 py-3">Z n°</th>
                <th className="px-5 py-3">Date</th>
                <th className="px-5 py-3 text-right">Ventes</th>
                <th className="px-5 py-3 text-right">Total TTC</th>
                <th className="px-5 py-3 text-right">Cumul perpétuel</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {closures.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-5 py-6 text-center text-zinc-500">
                    Aucune clôture pour l&apos;instant.
                  </td>
                </tr>
              )}
              {closures.map((c) => (
                <tr key={c.id} onClick={() => openClosure(c.id)} className="cursor-pointer hover:bg-indigo-50">
                  <td className="px-5 py-3 font-medium">{c.number}</td>
                  <td className="px-5 py-3">{formatDate(c.created_at)}</td>
                  <td className="px-5 py-3 text-right tabular-nums">{c.sales_count}</td>
                  <td className="px-5 py-3 text-right tabular-nums">{euros(c.total)}</td>
                  <td className="px-5 py-3 text-right tabular-nums">{euros(c.grand_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      {closing && report && (
        <CloseDialog
          report={report}
          onCancel={() => setClosing(false)}
          onDone={(z) => {
            setClosing(false);
            setPrinting({ report: z.report, closure: z });
            setVersion((v) => v + 1);
          }}
        />
      )}

      {printing && (
        <ReportReceipt {...printing} settings={settings} onClose={() => setPrinting(null)} />
      )}
    </main>
  );
}

function ReportDetails({ report }: { report: Report }) {
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Total TTC" value={euros(report.total)} strong />
        <Stat label="Ventes / avoirs" value={`${report.sales_count} / ${report.refunds_count}`} />
        <Stat label="Remises accordées" value={euros(report.discounts_total)} />
        <Stat label="Espèces attendues" value={euros(report.cash_expected)} />
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <Table
          title="TVA"
          head={["Taux", "HT", "TVA", "TTC"]}
          rows={report.by_vat.map((v) => [vatLabel(v.vat_rate), euros(v.ht), euros(v.vat), euros(v.ttc)])}
        />
        <Table
          title="Moyens de paiement"
          head={["Mode", "Nb", "Montant"]}
          rows={[
            ...report.by_payment.map((p) => [p.name, String(p.count), euros(p.amount)]),
            ...(report.change_given ? [["Monnaie rendue", "", euros(-report.change_given)]] : []),
          ]}
        />
        <Table
          title="Vendeurs"
          head={["Vendeur", "Nb", "Total"]}
          rows={report.by_seller.map((s) => [s.name, String(s.count), euros(s.total)])}
        />
        <Table
          title="Catégories"
          head={["Catégorie", "Qté", "Total"]}
          rows={report.by_category.map((c) => [c.name, String(c.quantity), euros(c.total)])}
        />
      </div>
    </div>
  );
}

function Stat({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`rounded-xl p-3 ${strong ? "bg-indigo-600 text-white" : "bg-zinc-50 text-zinc-900"}`}>
      <div className={`text-xs ${strong ? "text-indigo-100" : "text-zinc-500"}`}>{label}</div>
      <div className="text-xl font-bold tabular-nums">{value}</div>
    </div>
  );
}

function Table({ title, head, rows }: { title: string; head: string[]; rows: string[][] }) {
  return (
    <div>
      <h3 className="mb-1 text-sm font-semibold text-zinc-700">{title}</h3>
      <table className="w-full text-sm">
        <thead className="text-xs uppercase text-zinc-400">
          <tr>
            {head.map((h, i) => (
              <th key={h} className={`py-1 ${i ? "text-right" : "text-left"}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100">
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((cell, j) => (
                <td key={j} className={`py-1.5 ${j ? "text-right tabular-nums" : ""}`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Clôture Z : comptage du tiroir puis confirmation. Irréversible. */
function CloseDialog({
  report,
  onCancel,
  onDone,
}: {
  report: Report;
  onCancel: () => void;
  onDone: (closure: Closure) => void;
}) {
  const [cash, setCash] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const counted = cash.trim() === "" ? null : parseEuros(cash);
  const invalid = cash.trim() !== "" && counted === null;

  async function submit() {
    setPending(true);
    setError(null);
    const { data, error } = await createClient().rpc("close_register", {
      p_cash_counted: counted,
      p_seller_id: currentSeller()?.id ?? null,
    });
    setPending(false);
    if (error) setError(error.message);
    else onDone(data as Closure);
  }

  return (
    <Modal title="Clôture de caisse (Z)" onClose={onCancel}>
      <div className="flex flex-col gap-4">
        <div className="rounded-xl bg-zinc-50 p-4">
          <div className="flex justify-between">
            <span>Total TTC</span>
            <strong>{euros(report.total)}</strong>
          </div>
          <div className="flex justify-between text-zinc-600">
            <span>Espèces attendues dans le tiroir</span>
            <span>{euros(report.cash_expected)}</span>
          </div>
        </div>
        <Field label="Espèces comptées dans le tiroir (facultatif)">
          <input
            inputMode="decimal"
            value={cash}
            onChange={(e) => setCash(e.target.value)}
            placeholder="ex. 152,30"
            className={inputClass}
          />
        </Field>
        {counted !== null && (
          <p className={`text-sm ${counted === report.cash_expected ? "text-emerald-700" : "text-amber-700"}`}>
            Écart de caisse : {euros(counted - report.cash_expected)}
          </p>
        )}
        <label className="flex items-start gap-2 text-sm text-zinc-700">
          <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} className="mt-1 accent-indigo-600" />
          Je comprends que la clôture est définitive : les {report.sales_count + report.refunds_count} tickets
          seront figés et ne pourront plus être modifiés.
        </label>
        <ErrorText>{error || (invalid ? "Montant invalide." : null)}</ErrorText>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={onCancel}>
            Annuler
          </Button>
          <Button className="flex-1" disabled={!confirm || invalid || pending} onClick={submit}>
            {pending ? "Clôture…" : "Clôturer définitivement"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/** Rapport X ou Z au format ticket 80 mm. */
function ReportReceipt({
  report,
  closure,
  settings,
  onClose,
}: Printable & { settings: Record<string, string>; onClose: () => void }) {
  const title = closure ? `Clôture Z n° ${closure.number}` : "Rapport X";
  const line = (label: string, value: string, bold = false) => (
    <div className={`flex justify-between gap-2 ${bold ? "text-base font-bold" : ""}`}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
  const rule = <div className="my-2 border-t border-dashed border-zinc-400" />;
  const difference = closure ? report.cash_difference : undefined;

  return (
    <Modal title={title} onClose={onClose}>
      <div className="receipt mx-auto max-w-xs font-mono text-[13px] leading-snug text-zinc-900">
        <div className="text-center">
          <div className="text-base font-bold">{settings.shop_name}</div>
          <div className="font-bold">{title}</div>
          <div>{formatDate(closure?.created_at ?? new Date().toISOString(), true)}</div>
          {!closure && <div>(document provisoire)</div>}
        </div>
        {rule}
        {report.period_start && line("Du", formatDate(report.period_start))}
        {report.period_end && line("Au", formatDate(report.period_end))}
        {line("Tickets", report.first_sale ? `${report.first_sale} à ${report.last_sale}` : "—")}
        {line("Ventes", String(report.sales_count))}
        {line("Avoirs", `${report.refunds_count} (${euros(report.refunds_total)})`)}
        {line("Remises", euros(report.discounts_total))}
        {rule}
        {report.by_vat.map((v) => (
          <div key={v.vat_rate}>{line(`TVA ${vatLabel(v.vat_rate)} HT ${euros(v.ht)}`, euros(v.vat))}</div>
        ))}
        {line("Total HT", euros(report.total_ht))}
        {line("TOTAL TTC", euros(report.total), true)}
        {rule}
        {report.by_payment.map((p) => (
          <div key={p.id}>{line(`${p.name} (${p.count})`, euros(p.amount))}</div>
        ))}
        {report.change_given > 0 && line("Monnaie rendue", euros(-report.change_given))}
        {line("Espèces attendues", euros(report.cash_expected))}
        {closure?.cash_counted != null && line("Espèces comptées", euros(closure.cash_counted))}
        {difference !== undefined && line("Écart", euros(difference))}
        {closure && (
          <>
            {rule}
            {line("Cumul perpétuel", euros(closure.grand_total))}
            <div className="mt-2 break-all text-center text-[10px] text-zinc-400">
              Empreinte {closure.hash.slice(0, 16)}
            </div>
          </>
        )}
      </div>
      <div className="mt-6 flex gap-2 print:hidden">
        <Button variant="secondary" onClick={() => window.print()}>
          Imprimer
        </Button>
        <Button className="flex-1" onClick={onClose}>
          Fermer
        </Button>
      </div>
    </Modal>
  );
}
