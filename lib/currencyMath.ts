export type CurrencyRates = Record<string, number>;

const OPERATORS = new Set(['+', '-', '*', '/']);
const MAX_EXPR_LENGTH = 36;

export function isOperator(ch: string): boolean {
  return OPERATORS.has(ch);
}

/**
 * Safe recursive-descent arithmetic evaluator supporting +, -, *, /,
 * unary minus, and decimals with standard operator precedence.
 * Trailing operators or decimal points are stripped before evaluation
 * so live typing always produces a usable value.
 */
export function evaluateExpression(raw: string): number | null {
  const sanitized = raw.replace(/\s+/g, '').replace(/[+\-*/.]+$/, '');
  if (!sanitized) return 0;
  if (!/^[0-9+\-*/.]+$/.test(sanitized)) return null;

  let pos = 0;

  function parseExpression(): number {
    let left = parseTerm();
    while (pos < sanitized.length && (sanitized[pos] === '+' || sanitized[pos] === '-')) {
      const op = sanitized[pos++];
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parseFactor();
    while (pos < sanitized.length && (sanitized[pos] === '*' || sanitized[pos] === '/')) {
      const op = sanitized[pos++];
      const right = parseFactor();
      if (op === '/') {
        if (right === 0) return NaN;
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  }

  function parseFactor(): number {
    let sign = 1;
    while (pos < sanitized.length && (sanitized[pos] === '+' || sanitized[pos] === '-')) {
      if (sanitized[pos] === '-') sign = -sign;
      pos++;
    }

    const start = pos;
    let hasDot = false;
    while (pos < sanitized.length) {
      const ch = sanitized[pos];
      if (ch >= '0' && ch <= '9') {
        pos++;
      } else if (ch === '.' && !hasDot) {
        hasDot = true;
        pos++;
      } else {
        break;
      }
    }

    if (pos === start) return NaN;
    const num = Number(sanitized.slice(start, pos));
    return sign * num;
  }

  const result = parseExpression();
  if (pos !== sanitized.length || !Number.isFinite(result)) {
    return null;
  }
  return result;
}

export function hasBinaryOperator(expr: string): boolean {
  const sanitized = expr.replace(/[+\-*/.]+$/, '');
  return /[+\-*/]/.test(sanitized.replace(/^-/, ''));
}

export function formatNumberClean(value: number): string {
  if (!Number.isFinite(value)) return '0';
  // Round to 6 decimal places to avoid floating point artifacts like 0.30000000000000004
  const rounded = Number(value.toFixed(6));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

export function applyNumpadInput(prev: string, val: string): string {
  if (val === '.') {
    const parts = prev.split(/[+\-*/]/);
    const lastPart = parts[parts.length - 1];
    if (lastPart.includes('.')) return prev;
    if (lastPart === '') return prev + '0.';
    return prev + '.';
  }

  if (isOperator(val)) {
    if (prev === '0' || prev === '') {
      return val === '-' ? '-' : '0';
    }
    if (prev === '-') {
      return val === '-' ? '-' : '0';
    }
    if (isOperator(prev.slice(-1))) {
      return prev.slice(0, -1) + val;
    }
    if (prev.length >= MAX_EXPR_LENGTH) return prev;
    return prev + val;
  }

  // Digits or '000'
  if (!/^[0-9]+$/.test(val)) return prev;

  if (prev === '0') {
    return val === '000' || val === '0' ? '0' : val;
  }
  if (prev === '-0') {
    return val === '000' || val === '0' ? '-0' : '-' + val;
  }

  // Prevent leading zeros after an operator like "5+0" -> "5+7"
  const lastOpMatch = prev.match(/^(.*[+\-*/])(0)$/);
  if (lastOpMatch) {
    if (val === '0' || val === '000') return prev;
    return lastOpMatch[1] + val;
  }

  if (prev.length + val.length > MAX_EXPR_LENGTH) return prev;
  return prev + val;
}

export function applyBackspace(prev: string): string {
  if (prev.length <= 1) return '0';
  const next = prev.slice(0, -1);
  return next === '' || next === '-' ? '0' : next;
}

export function formatExpressionDisplay(expr: string): string {
  if (expr === '-') return '−';
  const tokens = expr.split(/([+\-*/])/);
  return tokens
    .map((token, idx) => {
      if (token === '*') return ' × ';
      if (token === '/') return ' ÷ ';
      if (token === '+') return ' + ';
      if (token === '-') return idx === 1 && tokens[0] === '' ? '−' : ' − ';
      if (!token) return '';
      const parts = token.split('.');
      const intPart = parts[0];
      if (!intPart) return parts.length > 1 ? `0.${parts[1]}` : '';
      const parsed = Number(intPart);
      if (!Number.isFinite(parsed)) return token;
      const formattedInt = parsed.toLocaleString('en-US');
      return parts.length > 1 ? `${formattedInt}.${parts[1]}` : formattedInt;
    })
    .join('');
}

export function convertAmount(
  amount: number,
  fromCurrency: string,
  toCurrency: string,
  rates: CurrencyRates | null,
): number | null {
  if (!rates || !Number.isFinite(amount)) return null;
  const fromRate = rates[fromCurrency];
  const toRate = rates[toCurrency];
  if (!fromRate || !toRate || fromRate <= 0 || toRate <= 0) return null;
  return (amount / fromRate) * toRate;
}

export function formatCurrencyValue(amount: number, currencyCode: string): string {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currencyCode,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currencyCode}`;
  }
}

export interface TipSplitResult {
  tipAmount: number;
  total: number;
  perPerson: number;
}

export function computeTipAndSplit(
  amount: number,
  tipPercent: number,
  splitCount: number,
): TipSplitResult {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const safeTip = Math.max(0, tipPercent);
  const safeSplit = Math.max(1, Math.floor(splitCount));
  const tipAmount = safeAmount * (safeTip / 100);
  const total = safeAmount + tipAmount;
  const perPerson = total / safeSplit;
  return { tipAmount, total, perPerson };
}
