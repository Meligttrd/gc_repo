import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Connexion · Caisse GC" };

export default function LoginPage() {
  return (
    <main className="flex flex-1 items-center justify-center bg-zinc-100 p-6">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-sm ring-1 ring-zinc-200">
        <h1 className="text-2xl font-semibold text-zinc-900">Caisse GC</h1>
        <p className="mt-1 text-sm text-zinc-500">Connectez-vous pour ouvrir la caisse.</p>
        <LoginForm />
      </div>
    </main>
  );
}
