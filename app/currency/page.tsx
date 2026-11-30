import type { Metadata } from "next";
import CurrencyConverter from "./CurrencyConverter";

export const metadata: Metadata = {
  title: "Currency Converter | Arya & Christa",
  description: "Offline-ready MXN to USD currency converter and tip calculator for Cabo San Lucas.",
};

export default function CurrencyPage() {
  return (
    <div className="w-full max-w-4xl px-4 py-6 md:py-10 mx-auto">
      <div className="text-center mb-6">
        <h1 className="text-5xl md:text-6xl font-script mb-1">Currency</h1>
        <p className="font-karla text-xs sm:text-sm uppercase tracking-widest text-zinc-500">
          Works offline · Cabo San Lucas
        </p>
      </div>
      <CurrencyConverter />
    </div>
  );
}
