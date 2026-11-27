import type { Metadata } from "next";
import { ClosureView } from "./closure-view";

export const metadata: Metadata = { title: "Clôture – Caisse GC" };

export default function ClosurePage() {
  return <ClosureView />;
}
