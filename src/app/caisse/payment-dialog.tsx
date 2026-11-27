"use client";

import { useState } from "react";
import { euros, parseEuros, type Customer, type Payment, type PaymentMethod } from "@/lib/caisse";
import { Button, ErrorText, Modal, inputClass } from "./ui";

const CASH_SHORTCUTS = [500, 1000, 2000, 5000];

/** Encaissement : un ou plusieurs règlements, rendu monnaie calculé. */
export function PaymentDialog({
  total,
  methods,
  customer,
  onClose,
  onConfirm,
}: {
  total: number;
  methods: PaymentMethod[];
  customer: Customer | null;
  onClose: () => void;
  onConfirm: (payments: Payment[]) => Promise<string | null>;
}) {
  const [payments, setPayments] = useState<Payment[]>([]);
  const paid = payments.reduce((s, p) => s + p.amount, 0);
  const remaining = Math.max(0, total - paid);
  const [amountText, setAmountText] = useState(formatInput(total));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const cashPaid = payments
    .filter((p) => methods.find((m) => m.id === p.payment_method_id)?.gives_change)
    .reduce((s, p) => s + p.amount, 0);
  const change = paid - total;
  const changeImpossible = change > 0 && change > cashPaid;
  const complete = payments.length > 0 && paid >= total && !changeImpossible;

  function add(method: PaymentMethod, amount = parseEuros(amountText)) {
    setError(null);
    if (amount === null) return setError("Montant invalide.");
    if (amount === 0 && total > 0) return setError("Saisissez un montant.");
    if (method.is_account && !customer) {
      return setError("Sélectionnez d'abord un client pour un paiement sur compte.");
    }
    if (!method.gives_change && amount > remaining) {
      return setError(`${method.name} : le montant ne peut pas dépasser le reste à payer.`);
    }
    const next = [...payments, { payment_method_id: method.id, amount }];
    setPayments(next);
    const left = Math.max(0, total - next.reduce((s, p) => s + p.amount, 0));
    setAmountText(formatInput(left));
  }

  async function confirm() {
    setPending(true);
    setError(null);
    const err = await onConfirm(payments);
    if (err) {
      setError(err);
      setPending(false);
    }
  }

  const cash = methods.find((m) => m.gives_change);

  return (
    <Modal title="Encaissement" onClose={pending ? undefined : onClose} wide>
      <div className="grid gap-6 md:grid-cols-2">
        <div className="flex flex-col gap-4">
          <div className="rounded-xl bg-zinc-900 p-4 text-cream">
            <div className="text-sm text-zinc-400">Total à payer</div>
            <div className="text-4xl font-bold">{euros(total)}</div>
            <div className="mt-2 flex justify-between text-sm">
              <span>Reste</span>
              <span className="font-semibold">{euros(remaining)}</span>
            </div>
            {change > 0 && (
              <div className="mt-1 flex justify-between text-lg font-semibold text-emerald-400">
                <span>À rendre</span>
                <span>{euros(change)}</span>
              </div>
            )}
          </div>

          <label className="flex flex-col gap-1 text-sm font-medium text-zinc-700">
            Montant
            <input
              inputMode="decimal"
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
              onFocus={(e) => e.target.select()}
              className={`${inputClass} text-right text-2xl`}
            />
          </label>

          {cash && (
            <div className="grid grid-cols-4 gap-2">
              {CASH_SHORTCUTS.map((c) => (
                <button
                  key={c}
                  onClick={() => add(cash, c)}
                  className="rounded-lg bg-emerald-50 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  {euros(c).replace(",00", "")}
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            {methods.map((m) => (
              <button
                key={m.id}
                onClick={() => add(m)}
                disabled={pending}
                className="rounded-xl bg-indigo-50 px-3 py-4 font-semibold text-indigo-900 hover:bg-indigo-100 disabled:opacity-50"
              >
                {m.name}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <h3 className="font-semibold text-zinc-700">Règlements</h3>
          {payments.length === 0 && (
            <p className="text-sm text-zinc-500">
              Saisissez un montant puis choisissez le mode de paiement. Vous pouvez combiner plusieurs
              modes.
            </p>
          )}
          <ul className="flex flex-col gap-2">
            {payments.map((p, i) => (
              <li
                key={i}
                className="flex items-center justify-between rounded-lg bg-zinc-50 px-3 py-2"
              >
                <span>{methods.find((m) => m.id === p.payment_method_id)?.name}</span>
                <span className="flex items-center gap-3">
                  <strong>{euros(p.amount)}</strong>
                  <button
                    onClick={() => {
                      const next = payments.filter((_, j) => j !== i);
                      setPayments(next);
                      setAmountText(formatInput(Math.max(0, total - next.reduce((s, x) => s + x.amount, 0))));
                    }}
                    disabled={pending}
                    className="text-zinc-400 hover:text-red-600"
                    aria-label="Retirer ce règlement"
                  >
                    ×
                  </button>
                </span>
              </li>
            ))}
          </ul>
          {changeImpossible && (
            <ErrorText>Le rendu monnaie dépasse les espèces reçues : retirez un règlement.</ErrorText>
          )}
          <ErrorText>{error}</ErrorText>
          <div className="mt-auto flex gap-2 pt-4">
            <Button variant="secondary" onClick={onClose} disabled={pending}>
              Annuler
            </Button>
            <Button variant="success" className="flex-1 py-4 text-lg" disabled={!complete || pending} onClick={confirm}>
              {pending ? "Enregistrement…" : "Valider la vente"}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function formatInput(cents: number) {
  return (cents / 100).toFixed(2).replace(".", ",");
}
