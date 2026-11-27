"use client";

import type { ReactNode } from "react";

/** Fenêtre modale simple, fermée par le fond ou par Échap. */
export function Modal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose?: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4 print:static print:bg-transparent print:p-0"
      onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}
      onKeyDown={(e) => e.key === "Escape" && onClose?.()}
    >
      <div
        role="dialog"
        aria-label={title}
        className={`max-h-[92vh] w-full overflow-y-auto rounded-2xl bg-white p-6 shadow-xl print:max-h-none print:shadow-none ${wide ? "max-w-2xl" : "max-w-md"}`}
      >
        <div className="mb-4 flex items-center justify-between print:hidden">
          <h2 className="text-lg font-semibold text-zinc-900">{title}</h2>
          {onClose && (
          <button
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-2xl leading-none text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
            aria-label="Fermer"
          >
            ×
          </button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-medium text-zinc-700">
      {label}
      {children}
    </label>
  );
}

export const inputClass =
  "rounded-lg border border-zinc-300 px-3 py-2.5 text-base font-normal outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200";

export function Button({
  children,
  onClick,
  variant = "primary",
  disabled,
  type = "button",
  className = "",
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "secondary" | "danger" | "success";
  disabled?: boolean;
  type?: "button" | "submit";
  className?: string;
}) {
  const styles = {
    primary: "bg-indigo-600 text-white hover:bg-indigo-700",
    secondary: "bg-zinc-100 text-zinc-800 hover:bg-zinc-200",
    danger: "bg-red-50 text-red-700 hover:bg-red-100",
    success: "bg-emerald-600 text-white hover:bg-emerald-700",
  }[variant];
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`rounded-lg px-4 py-2.5 font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${styles} ${className}`}
    >
      {children}
    </button>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{children}</p>;
}
