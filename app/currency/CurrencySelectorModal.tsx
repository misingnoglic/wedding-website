"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CurrencyRates } from "@/lib/currencyMath";

interface CurrencySelectorModalProps {
  isOpen: boolean;
  title: string;
  selectedCurrency: string;
  rates: CurrencyRates;
  recentCurrencies: string[];
  onSelect: (code: string) => void;
  onClose: () => void;
}

const PINNED_DEFAULTS = ["MXN", "USD"];

export function CurrencySelectorModal({
  isOpen,
  title,
  selectedCurrency,
  rates,
  recentCurrencies,
  onSelect,
  onClose,
}: CurrencySelectorModalProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const displayNames = useMemo(() => {
    try {
      return new Intl.DisplayNames(["en"], { type: "currency" });
    } catch {
      return null;
    }
  }, []);

  const getCurrencyName = useCallback(
    (code: string) => {
      if (!displayNames) return code;
      try {
        return displayNames.of(code) || code;
      } catch {
        return code;
      }
    },
    [displayNames]
  );

  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(() => inputRef.current?.focus(), 40);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose]);

  const availableCurrencies = useMemo(() => {
    const codes = new Set(Object.keys(rates));
    codes.add("USD");
    codes.add("MXN");
    return Array.from(codes).sort();
  }, [rates]);

  const quickList = useMemo(() => {
    const merged: string[] = [];
    for (const code of [...PINNED_DEFAULTS, ...recentCurrencies]) {
      if (availableCurrencies.includes(code) && !merged.includes(code)) {
        merged.push(code);
      }
    }
    return merged.slice(0, 6);
  }, [recentCurrencies, availableCurrencies]);

  const filteredCurrencies = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return availableCurrencies;
    return availableCurrencies.filter((code) => {
      const name = getCurrencyName(code).toLowerCase();
      return code.toLowerCase().includes(q) || name.includes(q);
    });
  }, [searchQuery, availableCurrencies, getCurrencyName]);

  if (!isOpen) return null;

  const handleChoose = (code: string) => {
    onSelect(code);
    setSearchQuery("");
    onClose();
  };

  const renderRow = (code: string, keyPrefix: string) => {
    const name = getCurrencyName(code);
    const isSelected = selectedCurrency === code;
    return (
      <button
        key={`${keyPrefix}-${code}`}
        type="button"
        onClick={() => handleChoose(code)}
        className={`w-full text-left px-4 py-3 flex items-center justify-between transition-colors cursor-pointer ${
          isSelected
            ? "bg-black text-white"
            : "hover:bg-zinc-100 text-black"
        }`}
      >
        <div className="min-w-0">
          <div className="font-sans text-sm tracking-wider uppercase font-semibold">
            {code}
          </div>
          {name !== code && (
            <div
              className={`font-karla text-xs truncate ${
                isSelected ? "text-zinc-300" : "text-zinc-500"
              }`}
            >
              {name}
            </div>
          )}
        </div>
        {isSelected && (
          <svg
            className="w-4 h-4 shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="20 6 9 17 4 12" />
          </svg>
        )}
      </button>
    );
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-zinc-200 shadow-xl flex flex-col max-h-[82vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-200">
          <h2 className="font-sans text-sm uppercase tracking-widest text-black">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close currency selector"
            className="p-1.5 -mr-1.5 text-zinc-500 hover:text-black rounded-full transition-colors cursor-pointer"
          >
            <svg
              className="w-5 h-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="p-3 border-b border-zinc-100">
          <input
            ref={inputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by code or name (e.g. MXN, Peso, Euro)..."
            className="w-full px-3.5 py-2.5 text-sm font-karla bg-zinc-50 border border-zinc-200 rounded-xl text-black placeholder:text-zinc-400 focus:outline-none focus:border-black"
          />
        </div>

        <div className="overflow-y-auto divide-y divide-zinc-100">
          {!searchQuery.trim() && quickList.length > 0 && (
            <div>
              <div className="px-4 py-2 bg-zinc-50 text-[11px] font-sans uppercase tracking-widest text-zinc-500">
                Quick Select
              </div>
              <div className="divide-y divide-zinc-100">
                {quickList.map((code) => renderRow(code, "quick"))}
              </div>
              <div className="px-4 py-2 bg-zinc-50 text-[11px] font-sans uppercase tracking-widest text-zinc-500 border-t border-zinc-200">
                All Currencies ({availableCurrencies.length})
              </div>
            </div>
          )}

          {filteredCurrencies.length > 0 ? (
            filteredCurrencies.map((code) => renderRow(code, "all"))
          ) : (
            <div className="px-4 py-10 text-center font-karla text-sm text-zinc-500">
              No currencies found
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
