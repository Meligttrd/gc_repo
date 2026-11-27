"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Seller } from "@/lib/caisse";
import { Button, ErrorText, Modal } from "./ui";

const WRONG_PIN = "Code vendeur incorrect.";

/** Choix du vendeur, avec code PIN s'il en a un. */
export function SellerGate({
  sellers,
  onSelect,
  onCancel,
}: {
  sellers: Seller[];
  onSelect: (seller: Seller) => void;
  onCancel?: () => void;
}) {
  const [pinFor, setPinFor] = useState<Seller | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function login(seller: Seller, code: string | null) {
    setPending(true);
    setError(null);
    const { data, error } = await createClient().rpc("seller_login", {
      p_seller_id: seller.id,
      p_pin: code,
    });
    setPending(false);
    if (error) {
      if (error.message === WRONG_PIN) {
        if (code !== null) setError(WRONG_PIN);
        setPinFor(seller);
        setPin("");
      } else {
        setError(error.message);
      }
      return;
    }
    onSelect({ id: data.id, name: data.name });
  }

  const content = pinFor ? (
    <div className="flex flex-col items-center gap-4">
      <p className="text-zinc-600">
        Code de <strong>{pinFor.name}</strong>
      </p>
      <div className="flex h-12 items-center gap-3 text-3xl tracking-widest">
        {pin.length ? "•".repeat(pin.length) : <span className="text-zinc-300">––––</span>}
      </div>
      <ErrorText>{error}</ErrorText>
      <div className="grid w-64 grid-cols-3 gap-2">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "⌫"].map((k) => (
          <button
            key={k}
            onClick={() =>
              setPin((p) => (k === "C" ? "" : k === "⌫" ? p.slice(0, -1) : (p + k).slice(0, 12)))
            }
            className="h-14 rounded-xl bg-zinc-100 text-xl font-semibold hover:bg-zinc-200"
          >
            {k}
          </button>
        ))}
      </div>
      <div className="flex w-64 gap-2">
        <Button variant="secondary" className="flex-1" onClick={() => setPinFor(null)}>
          Retour
        </Button>
        <Button className="flex-1" disabled={!pin || pending} onClick={() => login(pinFor, pin)}>
          Valider
        </Button>
      </div>
    </div>
  ) : (
    <div className="flex flex-col gap-3">
      <ErrorText>{error}</ErrorText>
      {sellers.length === 0 && (
        <p className="text-zinc-600">
          Aucun vendeur actif. Ajoutez-en un dans Supabase (table <code>sellers</code>).
        </p>
      )}
      <div className="grid grid-cols-2 gap-3">
        {sellers.map((s) => (
          <button
            key={s.id}
            disabled={pending}
            onClick={() => login(s, null)}
            className="rounded-xl bg-indigo-50 px-4 py-6 text-lg font-semibold text-indigo-900 hover:bg-indigo-100 disabled:opacity-50"
          >
            {s.name}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <Modal title="Qui encaisse ?" onClose={onCancel}>
      {content}
    </Modal>
  );
}
