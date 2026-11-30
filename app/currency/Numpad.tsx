"use client";

interface NumpadProps {
  onInput: (value: string) => void;
  onClear: () => void;
  onBackspace: () => void;
  onCalculate: () => void;
}

const baseKey =
  "h-14 sm:h-15 rounded-xl font-karla text-xl sm:text-2xl font-medium transition-all duration-100 select-none touch-manipulation flex items-center justify-center active:scale-[0.97] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black";

const digitKey = `${baseKey} bg-white text-black border border-zinc-200 hover:bg-zinc-50 active:bg-zinc-100 shadow-[0_1px_0_rgba(0,0,0,0.03)]`;
const opKey = `${baseKey} bg-zinc-100 text-zinc-900 border border-zinc-200/80 hover:bg-zinc-200/80 active:bg-zinc-200`;
const clearKey = `${baseKey} bg-zinc-100 text-zinc-700 border border-zinc-200/80 hover:bg-zinc-200/80 hover:text-black active:bg-zinc-200 font-sans text-base uppercase tracking-wider`;
const equalsKey = `${baseKey} col-span-2 bg-black text-white border border-black hover:bg-sage hover:border-sage active:opacity-90`;

export function Numpad({ onInput, onClear, onBackspace, onCalculate }: NumpadProps) {
  return (
    <div className="grid grid-cols-4 gap-2 sm:gap-2.5" role="group" aria-label="Calculator keypad">
      <button type="button" className={digitKey} onClick={() => onInput("7")}>
        7
      </button>
      <button type="button" className={digitKey} onClick={() => onInput("8")}>
        8
      </button>
      <button type="button" className={digitKey} onClick={() => onInput("9")}>
        9
      </button>
      <button type="button" className={opKey} onClick={() => onInput("/")} aria-label="Divide">
        ÷
      </button>

      <button type="button" className={digitKey} onClick={() => onInput("4")}>
        4
      </button>
      <button type="button" className={digitKey} onClick={() => onInput("5")}>
        5
      </button>
      <button type="button" className={digitKey} onClick={() => onInput("6")}>
        6
      </button>
      <button type="button" className={opKey} onClick={() => onInput("*")} aria-label="Multiply">
        ×
      </button>

      <button type="button" className={digitKey} onClick={() => onInput("1")}>
        1
      </button>
      <button type="button" className={digitKey} onClick={() => onInput("2")}>
        2
      </button>
      <button type="button" className={digitKey} onClick={() => onInput("3")}>
        3
      </button>
      <button type="button" className={opKey} onClick={() => onInput("-")} aria-label="Subtract">
        −
      </button>

      <button type="button" className={digitKey} onClick={() => onInput(".")} aria-label="Decimal point">
        .
      </button>
      <button type="button" className={digitKey} onClick={() => onInput("0")}>
        0
      </button>
      <button type="button" className={opKey} onClick={onBackspace} aria-label="Backspace">
        <svg
          className="w-5 h-5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z" />
          <line x1="18" y1="9" x2="12" y2="15" />
          <line x1="12" y1="9" x2="18" y2="15" />
        </svg>
      </button>
      <button type="button" className={opKey} onClick={() => onInput("+")} aria-label="Add">
        +
      </button>

      <button type="button" className={clearKey} onClick={onClear} aria-label="Clear">
        C
      </button>
      <button type="button" className={digitKey} onClick={() => onInput("000")}>
        000
      </button>
      <button type="button" className={equalsKey} onClick={onCalculate} aria-label="Equals">
        =
      </button>
    </div>
  );
}
