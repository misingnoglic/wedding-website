import type { CurrencyRates } from './currencyMath';

export interface RatesPayload {
  base: 'USD';
  rates: CurrencyRates;
  updatedAt: number; // epoch ms
  source: 'live' | 'cache' | 'fallback';
}

export const RATES_STALE_MS = 60 * 60 * 1000; // 1 hour

/**
 * Bundled approximate fallback rates relative to USD so the converter
 * works immediately even if a guest opens it offline on their very first visit.
 */
export const FALLBACK_UPDATED_AT = Date.UTC(2026, 10, 29, 0, 0, 0);

export const FALLBACK_RATES: CurrencyRates = {
  USD: 1,
  MXN: 18.5,
  CAD: 1.38,
  EUR: 0.92,
  GBP: 0.78,
  JPY: 152,
  AUD: 1.52,
  NZD: 1.68,
  CHF: 0.88,
  CNY: 7.22,
  HKD: 7.78,
  SGD: 1.34,
  INR: 84.5,
  KRW: 1380,
  TWD: 32.2,
  THB: 34.5,
  PHP: 58.2,
  IDR: 15800,
  MYR: 4.45,
  VND: 25300,
  BRL: 5.75,
  COP: 4250,
  ARS: 1000,
  CLP: 955,
  PEN: 3.76,
  CRC: 515,
  DOP: 60.2,
  JMD: 157,
  SEK: 10.65,
  NOK: 10.95,
  DKK: 6.86,
  PLN: 4.02,
  CZK: 23.4,
  HUF: 375,
  TRY: 34.5,
  ZAR: 18.1,
  AED: 3.6725,
  SAR: 3.75,
  ILS: 3.72,
};

export const FALLBACK_PAYLOAD: RatesPayload = {
  base: 'USD',
  rates: FALLBACK_RATES,
  updatedAt: FALLBACK_UPDATED_AT,
  source: 'fallback',
};
