"use client";

import type { ReactNode } from "react";
import { euros, vatLabel, type Sale } from "@/lib/caisse";
import { Button, Modal } from "./ui";

/**
 * Ticket de caisse imprimable. Après une vente, affiche la monnaie à rendre ;
 * en réimpression (`duplicate`), le ticket porte la mention DUPLICATA.
 * `actions` remplace les boutons du bas (par défaut : Imprimer / Nouvelle vente).
 */
export function Receipt({
  sale,
  settings,
  onClose,
  duplicate = false,
  actions,
}: {
  sale: Sale;
  settings: Record<string, string>;
  onClose: () => void;
  duplicate?: boolean;
  actions?: ReactNode;
}) {
  const kind = sale.refund_of ? "Avoir" : "Ticket";
  const byVat = new Map<number, { ttc: number; ht: number }>();
  for (const l of sale.lines) {
    const v = byVat.get(l.vat_rate) ?? { ttc: 0, ht: 0 };
    v.ttc += l.total;
    v.ht += l.total_ht;
    byVat.set(l.vat_rate, v);
  }
  const date = new Date(sale.created_at).toLocaleString("fr-FR", {
    dateStyle: "short",
    timeStyle: "medium",
  });
  const linesDiscount = sale.lines.reduce((s, l) => s + l.discount, 0);

  return (
    <Modal title={`${kind} n° ${sale.number}`} onClose={onClose}>
      {sale.change_given > 0 && !duplicate && (
        <div className="mb-4 rounded-xl bg-emerald-600 p-4 text-center text-white print:hidden">
          <div className="text-sm">Monnaie à rendre</div>
          <div className="text-4xl font-bold">{euros(sale.change_given)}</div>
        </div>
      )}

      <div className="receipt mx-auto max-w-xs font-mono text-[13px] leading-snug text-zinc-900">
        <div className="text-center">
          <div className="text-base font-bold">{settings.shop_name}</div>
          {settings.shop_address && <div className="whitespace-pre-line">{settings.shop_address}</div>}
          {settings.shop_phone && <div>Tél. {settings.shop_phone}</div>}
          {settings.shop_siret && <div>SIRET {settings.shop_siret}</div>}
          {settings.shop_vat_number && <div>TVA {settings.shop_vat_number}</div>}
          {settings.ticket_header && <div className="mt-1 whitespace-pre-line">{settings.ticket_header}</div>}
        </div>

        <div className="my-2 border-t border-dashed border-zinc-400" />
        {duplicate && <div className="mb-1 text-center font-bold">*** DUPLICATA ***</div>}
        <div className="flex justify-between">
          <span>
            {kind} n° {sale.number}
          </span>
          <span>{date}</span>
        </div>
        {sale.seller_name && <div>Vendeur : {sale.seller_name}</div>}
        {sale.customer_name && <div>Client : {sale.customer_name}</div>}
        {sale.refunded_by && <div>Annulé par l&apos;avoir n° {sale.refunded_by.number}</div>}
        <div className="my-2 border-t border-dashed border-zinc-400" />

        {sale.lines.map((l) => (
          <div key={l.id} className="mb-1">
            <div className="flex justify-between gap-2">
              <span className="truncate">{l.label}</span>
              <span>{euros(l.quantity * l.unit_price - Math.sign(l.quantity) * l.discount)}</span>
            </div>
            {(l.quantity !== 1 || l.discount > 0) && (
              <div className="pl-2 text-zinc-600">
                {l.quantity} × {euros(l.unit_price)}
                {l.discount > 0 && ` · remise ${euros(l.discount)}`}
              </div>
            )}
          </div>
        ))}

        <div className="my-2 border-t border-dashed border-zinc-400" />
        {sale.discount > 0 && (
          <div className="flex justify-between">
            <span>Remise{sale.coupon_code ? ` (${sale.coupon_code})` : ""}</span>
            <span>-{euros(sale.discount)}</span>
          </div>
        )}
        <div className="flex justify-between text-base font-bold">
          <span>TOTAL TTC</span>
          <span>{euros(sale.total)}</span>
        </div>
        {!sale.refund_of && linesDiscount + sale.discount > 0 && (
          <div className="text-zinc-600">Économie : {euros(linesDiscount + sale.discount)}</div>
        )}

        <div className="mt-2">
          {[...byVat.entries()]
            .sort((a, b) => b[0] - a[0])
            .map(([rate, v]) => (
              <div key={rate} className="flex justify-between text-zinc-600">
                <span>TVA {vatLabel(rate)}</span>
                <span>
                  HT {euros(v.ht)} · TVA {euros(v.ttc - v.ht)}
                </span>
              </div>
            ))}
        </div>

        <div className="my-2 border-t border-dashed border-zinc-400" />
        {sale.payments.map((p, i) => (
          <div key={i} className="flex justify-between">
            <span>{p.name}</span>
            <span>{euros(p.amount)}</span>
          </div>
        ))}
        {sale.change_given > 0 && (
          <div className="flex justify-between">
            <span>Rendu</span>
            <span>{euros(sale.change_given)}</span>
          </div>
        )}
        {sale.note && <div className="mt-2 whitespace-pre-line">Note : {sale.note}</div>}

        {settings.ticket_footer && (
          <div className="mt-3 whitespace-pre-line text-center">{settings.ticket_footer}</div>
        )}
        <div className="mt-2 break-all text-center text-[10px] text-zinc-400">
          Empreinte {sale.hash.slice(0, 16)}
        </div>
      </div>

      <div className="mt-6 flex flex-wrap gap-2 print:hidden">
        {actions ?? (
          <>
            <Button variant="secondary" onClick={() => window.print()}>
              Imprimer
            </Button>
            <Button className="flex-1" onClick={onClose}>
              Nouvelle vente
            </Button>
          </>
        )}
      </div>
    </Modal>
  );
}
