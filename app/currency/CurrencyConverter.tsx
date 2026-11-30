"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  applyBackspace,
  applyNumpadInput,
  computeTipAndSplit,
  convertAmount,
  evaluateExpression,
  formatCurrencyValue,
  formatExpressionDisplay,
  formatNumberClean,
  hasBinaryOperator,
} from "@/lib/currencyMath";
import {
  FALLBACK_PAYLOAD,
  RATES_STALE_MS,
  type RatesPayload,
} from "@/lib/currencyFallback";
import { Numpad } from "./Numpad";
import { CurrencySelectorModal } from "./CurrencySelectorModal";

const STORAGE_RATES_KEY = "ac_currency_rates_v1";
const STORAGE_FROM_KEY = "ac_currency_from_v1";
const STORAGE_TO_KEY = "ac_currency_to_v1";
const STORAGE_RECENTS_KEY = "ac_currency_recents_v1";

const DEFAULT_FROM = "MXN";
const DEFAULT_TO = "USD";
const TIP_OPTIONS = [0, 10, 15, 20];
const CHEAT_SHEET_MXN = [20, 50, 100, 200, 500, 1000, 2000];
const CHEAT_SHEET_OTHER = [1, 5, 10, 20, 50, 100, 200];

function triggerHaptic() {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate(15);
    } catch {
      // ignore on unsupported devices
    }
  }
}

function formatRelativeTime(timestamp: number, now: number): string {
  const diffSec = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const date = new Date(timestamp);
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function subscribeOnline(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

function getIsOfflineSnapshot() {
  return typeof navigator !== "undefined" ? !navigator.onLine : false;
}

function subscribeStorage(callback: () => void) {
  window.addEventListener("storage", callback);
  return () => window.removeEventListener("storage", callback);
}

function readStorageString(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

export default function CurrencyConverter() {
  const isOffline = useSyncExternalStore(subscribeOnline, getIsOfflineSnapshot, () => false);

  const storedFrom = useSyncExternalStore(
    subscribeStorage,
    () => readStorageString(STORAGE_FROM_KEY, DEFAULT_FROM),
    () => DEFAULT_FROM
  );
  const storedTo = useSyncExternalStore(
    subscribeStorage,
    () => readStorageString(STORAGE_TO_KEY, DEFAULT_TO),
    () => DEFAULT_TO
  );
  const storedRecentsRaw = useSyncExternalStore(
    subscribeStorage,
    () => readStorageString(STORAGE_RECENTS_KEY, ""),
    () => ""
  );
  const storedRatesRaw = useSyncExternalStore(
    subscribeStorage,
    () => readStorageString(STORAGE_RATES_KEY, ""),
    () => ""
  );

  const [overrideFrom, setOverrideFrom] = useState<string | null>(null);
  const [overrideTo, setOverrideTo] = useState<string | null>(null);
  const [overrideRecents, setOverrideRecents] = useState<string[] | null>(null);
  const [liveRatesPayload, setLiveRatesPayload] = useState<RatesPayload | null>(null);

  const fromCurrency = overrideFrom ?? storedFrom;
  const toCurrency = overrideTo ?? storedTo;

  const recentCurrencies = useMemo(() => {
    if (overrideRecents) return overrideRecents;
    if (storedRecentsRaw) {
      try {
        const parsed = JSON.parse(storedRecentsRaw);
        if (Array.isArray(parsed)) return parsed as string[];
      } catch {
        // ignore
      }
    }
    return [DEFAULT_FROM, DEFAULT_TO];
  }, [overrideRecents, storedRecentsRaw]);

  const cachedRatesPayload = useMemo<RatesPayload | null>(() => {
    if (!storedRatesRaw) return null;
    try {
      const parsed = JSON.parse(storedRatesRaw) as RatesPayload;
      if (parsed && parsed.rates && typeof parsed.updatedAt === "number") {
        return parsed;
      }
    } catch {
      // ignore
    }
    return null;
  }, [storedRatesRaw]);

  const ratesPayload = liveRatesPayload ?? cachedRatesPayload ?? FALLBACK_PAYLOAD;

  const [amountStr, setAmountStr] = useState<string>("0");
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  const [selectorTarget, setSelectorTarget] = useState<"from" | "to" | null>(null);
  const [showTipPanel, setShowTipPanel] = useState<boolean>(false);
  const [tipPercent, setTipPercent] = useState<number>(15);
  const [splitCount, setSplitCount] = useState<number>(1);
  const [showCheatSheet, setShowCheatSheet] = useState<boolean>(false);

  const persistRates = useCallback((payload: RatesPayload) => {
    try {
      localStorage.setItem(STORAGE_RATES_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const fetchLatestRates = useCallback(
    async (forceRefresh = false) => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        return;
      }
      setIsRefreshing(true);
      try {
        const res = await fetch(forceRefresh ? "/api/rates?refresh=1" : "/api/rates", {
          cache: forceRefresh ? "no-store" : "default",
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as RatesPayload;
        if (data && data.rates && data.rates.USD && data.rates.MXN) {
          setLiveRatesPayload(data);
          persistRates(data);
          setNowTick(Date.now());
        }
      } catch {
        // Keep cached or fallback rates silently when network fails
      } finally {
        setIsRefreshing(false);
      }
    },
    [persistRates]
  );

  // Refresh rates in background when cached rates are missing/stale or when coming back online
  useEffect(() => {
    let cancelled = false;

    const refreshSilently = () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      fetch("/api/rates")
        .then((res) => (res.ok ? (res.json() as Promise<RatesPayload>) : null))
        .then((data) => {
          if (cancelled || !data || !data.rates?.USD || !data.rates?.MXN) return;
          setLiveRatesPayload(data);
          persistRates(data);
          setNowTick(Date.now());
        })
        .catch(() => {});
    };

    const isStale =
      !cachedRatesPayload ||
      cachedRatesPayload.source === "fallback" ||
      Date.now() - cachedRatesPayload.updatedAt >= RATES_STALE_MS;

    if (!isOffline && isStale) {
      refreshSilently();
    }

    const handleOnline = () => {
      refreshSilently();
    };

    window.addEventListener("online", handleOnline);
    const interval = setInterval(() => setNowTick(Date.now()), 60_000);

    return () => {
      cancelled = true;
      window.removeEventListener("online", handleOnline);
      clearInterval(interval);
    };
  }, [cachedRatesPayload, isOffline, persistRates]);

  const recordRecent = useCallback(
    (code: string) => {
      const next = [code, ...recentCurrencies.filter((c) => c !== code)].slice(0, 6);
      setOverrideRecents(next);
      try {
        localStorage.setItem(STORAGE_RECENTS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
    },
    [recentCurrencies]
  );

  const handleSelectCurrency = useCallback(
    (code: string) => {
      if (selectorTarget === "from") {
        setOverrideFrom(code);
        try {
          localStorage.setItem(STORAGE_FROM_KEY, code);
        } catch {}
        recordRecent(code);
      } else if (selectorTarget === "to") {
        setOverrideTo(code);
        try {
          localStorage.setItem(STORAGE_TO_KEY, code);
        } catch {}
        recordRecent(code);
      }
    },
    [selectorTarget, recordRecent]
  );

  const handleSwap = useCallback(() => {
    triggerHaptic();
    const nextFrom = toCurrency;
    const nextTo = fromCurrency;
    setOverrideFrom(nextFrom);
    setOverrideTo(nextTo);
    try {
      localStorage.setItem(STORAGE_FROM_KEY, nextFrom);
      localStorage.setItem(STORAGE_TO_KEY, nextTo);
    } catch {}
  }, [fromCurrency, toCurrency]);

  const handleInput = useCallback((val: string) => {
    triggerHaptic();
    setAmountStr((prev) => applyNumpadInput(prev, val));
  }, []);

  const handleBackspace = useCallback(() => {
    triggerHaptic();
    setAmountStr((prev) => applyBackspace(prev));
  }, []);

  const handleClear = useCallback(() => {
    triggerHaptic();
    setAmountStr("0");
  }, []);

  const handleCalculate = useCallback(() => {
    triggerHaptic();
    setAmountStr((prev) => {
      const evaluated = evaluateExpression(prev);
      if (evaluated === null) return prev;
      return formatNumberClean(evaluated);
    });
  }, []);

  // Desktop keyboard support when modal is closed
  useEffect(() => {
    if (selectorTarget !== null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if ((e.key >= "0" && e.key <= "9") || e.key === "." || ["+", "-", "*", "/"].includes(e.key)) {
        e.preventDefault();
        handleInput(e.key);
      } else if (e.key === "Enter" || e.key === "=") {
        e.preventDefault();
        handleCalculate();
      } else if (e.key === "Backspace") {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === "Escape" || e.key === "Delete") {
        e.preventDefault();
        handleClear();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectorTarget, handleInput, handleCalculate, handleBackspace, handleClear]);

  const evaluatedAmount = useMemo(() => evaluateExpression(amountStr), [amountStr]);
  const safeAmount = evaluatedAmount ?? 0;

  const convertedAmount = useMemo(
    () => convertAmount(safeAmount, fromCurrency, toCurrency, ratesPayload.rates),
    [safeAmount, fromCurrency, toCurrency, ratesPayload.rates]
  );

  const formattedExpr = useMemo(() => formatExpressionDisplay(amountStr), [amountStr]);
  const showIntermediate = useMemo(() => hasBinaryOperator(amountStr), [amountStr]);

  const formattedIntermediate = useMemo(() => {
    if (!showIntermediate || evaluatedAmount === null) return null;
    return formatCurrencyValue(evaluatedAmount, fromCurrency);
  }, [showIntermediate, evaluatedAmount, fromCurrency]);

  const formattedConverted = useMemo(() => {
    if (evaluatedAmount === null) return "—";
    if (convertedAmount === null) return "—";
    return formatCurrencyValue(convertedAmount, toCurrency);
  }, [evaluatedAmount, convertedAmount, toCurrency]);

  // Unit rate display: show 1 USD = X MXN (or 1 TO = X FROM when MXN->USD so it reads intuitively)
  const unitRateText = useMemo(() => {
    const pair = convertAmount(1, fromCurrency, toCurrency, ratesPayload.rates);
    if (pair === null) return null;
    if (pair < 0.25) {
      const inverse = convertAmount(1, toCurrency, fromCurrency, ratesPayload.rates);
      if (inverse !== null) {
        return `1 ${toCurrency} = ${inverse.toFixed(2)} ${fromCurrency}`;
      }
    }
    return `1 ${fromCurrency} = ${pair.toFixed(pair >= 100 ? 1 : 2)} ${toCurrency}`;
  }, [fromCurrency, toCurrency, ratesPayload.rates]);

  const tipFrom = useMemo(
    () => computeTipAndSplit(safeAmount, tipPercent, splitCount),
    [safeAmount, tipPercent, splitCount]
  );

  const tipTo = useMemo(
    () => computeTipAndSplit(convertedAmount ?? 0, tipPercent, splitCount),
    [convertedAmount, tipPercent, splitCount]
  );

  const cheatSheetAmounts = fromCurrency === "MXN" ? CHEAT_SHEET_MXN : CHEAT_SHEET_OTHER;

  const statusLabel = useMemo(() => {
    if (ratesPayload.source === "fallback") {
      return isOffline ? "Offline · Estimated rate" : "Estimated rate";
    }
    const rel = formatRelativeTime(ratesPayload.updatedAt, nowTick);
    return isOffline ? `Offline · Cached ${rel}` : `Updated ${rel}`;
  }, [ratesPayload, isOffline, nowTick]);

  // Scale expression font size smoothly for long inputs
  const exprSizeClass =
    formattedExpr.length > 20
      ? "text-xl sm:text-2xl"
      : formattedExpr.length > 13
        ? "text-2xl sm:text-3xl"
        : "text-3xl sm:text-4xl";

  return (
    <div className="w-full max-w-md mx-auto">
      {/* Main Converter Card */}
      <div className="bg-white border border-zinc-200 rounded-2xl shadow-sm p-4 sm:p-5 space-y-4">
        {/* Currency Selectors + Swap */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
          <div>
            <span className="block text-[11px] font-sans uppercase tracking-widest text-zinc-500 mb-1.5 ml-0.5">
              From
            </span>
            <button
              type="button"
              onClick={() => setSelectorTarget("from")}
              className="w-full flex items-center justify-between px-3.5 py-2.5 bg-zinc-50 hover:bg-zinc-100 border border-zinc-200 rounded-xl transition-colors cursor-pointer"
            >
              <span className="font-sans text-base tracking-wider uppercase font-semibold text-black">
                {fromCurrency}
              </span>
              <svg
                className="w-4 h-4 text-zinc-500"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>
          </div>

          <button
            type="button"
            onClick={handleSwap}
            aria-label="Swap currencies"
            className="h-[46px] w-[46px] rounded-full border border-zinc-200 bg-white hover:bg-black hover:text-white hover:border-black text-zinc-700 flex items-center justify-center transition-colors cursor-pointer active:scale-95"
          >
            <svg
              className="w-4 h-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M7 16V4m0 0L3 8m4-4l4 4" />
              <path d="M17 8v12m0 0l4-4m-4 4l-4-4" />
            </svg>
          </button>

          <div>
            <span className="block text-[11px] font-sans uppercase tracking-widest text-zinc-500 mb-1.5 ml-0.5">
              To
            </span>
            <button
              type="button"
              onClick={() => setSelectorTarget("to")}
              className="w-full flex items-center justify-between px-3.5 py-2.5 bg-zinc-50 hover:bg-zinc-100 border border-zinc-200 rounded-xl transition-colors cursor-pointer"
            >
              <span className="font-sans text-base tracking-wider uppercase font-semibold text-black">
                {toCurrency}
              </span>
              <svg
                className="w-4 h-4 text-zinc-500"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>
          </div>
        </div>

        {/* Display Panel */}
        <div className="bg-zinc-50 border border-zinc-200/80 rounded-xl px-4 py-3.5 space-y-1.5">
          {/* Rate & Status Row */}
          <div className="flex items-center justify-between gap-2 text-[11px] font-karla text-zinc-500 pb-1.5 border-b border-zinc-200/70">
            <span className="tabular-nums truncate">{unitRateText ?? "Loading rate..."}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              {isOffline && (
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-amber-500" aria-hidden="true" />
              )}
              <span>{statusLabel}</span>
              <button
                type="button"
                onClick={() => void fetchLatestRates(true)}
                disabled={isRefreshing || isOffline}
                aria-label="Refresh exchange rates"
                title="Refresh exchange rates"
                className="p-1 -mr-1 text-zinc-500 hover:text-black disabled:opacity-40 transition-colors cursor-pointer"
              >
                <svg
                  className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
                  <path d="M21 3v5h-5" />
                </svg>
              </button>
            </div>
          </div>

          {/* Entered Expression */}
          <div className="text-right pt-1">
            <div
              className={`font-karla ${exprSizeClass} font-normal text-zinc-700 tabular-nums tracking-tight break-all leading-tight min-h-[2.25rem]`}
            >
              {formattedExpr}
              <span className="ml-1.5 text-xs font-sans uppercase tracking-wider text-zinc-400">
                {fromCurrency}
              </span>
            </div>

            {formattedIntermediate && (
              <div className="font-karla text-sm text-zinc-500 tabular-nums mt-0.5">
                = {formattedIntermediate}
              </div>
            )}
          </div>

          {/* Converted Result */}
          <div className="text-right pt-1">
            <div className="font-karla text-3xl sm:text-4xl font-bold text-black tabular-nums tracking-tight leading-tight">
              = {formattedConverted}
            </div>
          </div>

          {/* Optional Tip & Split Summary */}
          {showTipPanel && safeAmount > 0 && (
            <div className="pt-2.5 mt-2 border-t border-zinc-200/80 grid grid-cols-2 gap-2 text-xs font-karla tabular-nums">
              <div className="text-zinc-600">
                <div className="text-[10px] font-sans uppercase tracking-wider text-zinc-400">
                  Total (+{tipPercent}% tip)
                </div>
                <div className="font-semibold text-black text-sm">
                  {formatCurrencyValue(tipTo.total, toCurrency)}
                </div>
                <div className="text-zinc-500">
                  {formatCurrencyValue(tipFrom.total, fromCurrency)}
                </div>
              </div>
              <div className="text-right text-zinc-600">
                <div className="text-[10px] font-sans uppercase tracking-wider text-zinc-400">
                  {splitCount > 1 ? `Per person (÷${splitCount})` : `Tip (${tipPercent}%)`}
                </div>
                <div className="font-semibold text-sage text-sm">
                  {formatCurrencyValue(
                    splitCount > 1 ? tipTo.perPerson : tipTo.tipAmount,
                    toCurrency
                  )}
                </div>
                <div className="text-zinc-500">
                  {formatCurrencyValue(
                    splitCount > 1 ? tipFrom.perPerson : tipFrom.tipAmount,
                    fromCurrency
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Compact Tool Toggles: Tip & Split + Cheat Sheet */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShowTipPanel((v) => !v);
              setShowCheatSheet(false);
            }}
            className={`flex-1 py-2 px-3 rounded-full text-xs font-sans uppercase tracking-wider transition-colors cursor-pointer border ${
              showTipPanel
                ? "bg-black text-white border-black"
                : "bg-zinc-50 text-zinc-700 border-zinc-200 hover:border-zinc-400 hover:text-black"
            }`}
          >
            Tip & Split{showTipPanel && tipPercent > 0 ? ` · ${tipPercent}%` : ""}
          </button>
          <button
            type="button"
            onClick={() => {
              setShowCheatSheet((v) => !v);
              setShowTipPanel(false);
            }}
            className={`flex-1 py-2 px-3 rounded-full text-xs font-sans uppercase tracking-wider transition-colors cursor-pointer border ${
              showCheatSheet
                ? "bg-black text-white border-black"
                : "bg-zinc-50 text-zinc-700 border-zinc-200 hover:border-zinc-400 hover:text-black"
            }`}
          >
            Quick Table
          </button>
        </div>

        {/* Tip & Split Controls */}
        {showTipPanel && (
          <div className="bg-zinc-50 border border-zinc-200/80 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              {TIP_OPTIONS.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setTipPercent(pct)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-karla font-semibold transition-colors cursor-pointer ${
                    tipPercent === pct
                      ? "bg-black text-white"
                      : "bg-white text-zinc-700 border border-zinc-200 hover:border-zinc-400"
                  }`}
                >
                  {pct}%
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-sans uppercase tracking-wider text-zinc-500">
                Split
              </span>
              <button
                type="button"
                onClick={() => setSplitCount((c) => Math.max(1, c - 1))}
                aria-label="Decrease split"
                className="w-7 h-7 rounded-lg bg-white border border-zinc-200 text-black hover:bg-zinc-100 flex items-center justify-center font-karla cursor-pointer"
              >
                −
              </button>
              <span className="w-5 text-center text-sm font-karla font-semibold tabular-nums">
                {splitCount}
              </span>
              <button
                type="button"
                onClick={() => setSplitCount((c) => Math.min(20, c + 1))}
                aria-label="Increase split"
                className="w-7 h-7 rounded-lg bg-white border border-zinc-200 text-black hover:bg-zinc-100 flex items-center justify-center font-karla cursor-pointer"
              >
                +
              </button>
            </div>
          </div>
        )}

        {/* Quick Reference Cheat Sheet */}
        {showCheatSheet && (
          <div className="bg-zinc-50 border border-zinc-200/80 rounded-xl p-3">
            <div className="flex items-center justify-between text-[11px] font-sans uppercase tracking-wider text-zinc-500 pb-2 mb-1.5 border-b border-zinc-200">
              <span>Tap any amount to load</span>
              <span>
                {fromCurrency} → {toCurrency}
              </span>
            </div>
            <div className="divide-y divide-zinc-200/60">
              {cheatSheetAmounts.map((amt) => {
                const conv = convertAmount(amt, fromCurrency, toCurrency, ratesPayload.rates);
                return (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => {
                      triggerHaptic();
                      setAmountStr(String(amt));
                      setShowCheatSheet(false);
                    }}
                    className="w-full py-1.5 px-1.5 flex items-center justify-between text-sm font-karla tabular-nums hover:bg-white rounded-md transition-colors cursor-pointer"
                  >
                    <span className="text-zinc-700">
                      {formatCurrencyValue(amt, fromCurrency)}
                    </span>
                    <span className="font-semibold text-black">
                      {conv !== null ? formatCurrencyValue(conv, toCurrency) : "—"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Calculator Keypad */}
        <Numpad
          onInput={handleInput}
          onClear={handleClear}
          onBackspace={handleBackspace}
          onCalculate={handleCalculate}
        />
      </div>

      {/* Cabo Travel Tip */}
      <p className="mt-4 px-2 text-center font-karla text-xs text-zinc-500 leading-relaxed">
        <strong className="text-zinc-700 font-semibold">Cabo Tip:</strong> When a card terminal or
        ATM asks to charge in USD or MXN, always choose <strong className="text-zinc-700">MXN</strong>{" "}
        — your bank&apos;s rate is usually 5–10% better.
      </p>

      {/* Currency Picker Modal */}
      <CurrencySelectorModal
        isOpen={selectorTarget !== null}
        title={selectorTarget === "from" ? "Convert From" : "Convert To"}
        selectedCurrency={selectorTarget === "from" ? fromCurrency : toCurrency}
        rates={ratesPayload.rates}
        recentCurrencies={recentCurrencies}
        onSelect={handleSelectCurrency}
        onClose={() => setSelectorTarget(null)}
      />
    </div>
  );
}
