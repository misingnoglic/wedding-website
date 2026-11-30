import { Redis } from '@upstash/redis';
import type { CurrencyRates } from './currencyMath';
import {
  FALLBACK_PAYLOAD,
  RATES_STALE_MS,
  type RatesPayload,
} from './currencyFallback';

const REDIS_KEY = 'currency:rates:v1';
const MANUAL_REFRESH_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes
const REDIS_PERSIST_SECONDS = 30 * 24 * 60 * 60; // Keep last-known-good rates 30 days as outage fallback
const FETCH_TIMEOUT_MS = 5000;

interface StoredRates {
  base: 'USD';
  rates: CurrencyRates;
  updatedAt: number;
}

// In-memory fallback for local dev when Redis is not configured
let memoryCache: StoredRates | null = null;
// Deduplicate concurrent upstream refreshes within a single server instance
let inflightRefresh: Promise<StoredRates | null> | null = null;

function getRedisClient(): Redis | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return new Redis({ url, token });
}

function validateRates(raw: unknown): CurrencyRates | null {
  if (!raw || typeof raw !== 'object') return null;
  const entries = Object.entries(raw as Record<string, unknown>);
  const cleaned: CurrencyRates = {};
  for (const [code, val] of entries) {
    if (/^[A-Z]{3}$/.test(code) && typeof val === 'number' && Number.isFinite(val) && val > 0) {
      cleaned[code] = val;
    }
  }
  if (!cleaned.USD || !cleaned.MXN) return null;
  // Normalize so USD is always exactly 1
  const usdBase = cleaned.USD;
  if (usdBase !== 1) {
    for (const code of Object.keys(cleaned)) {
      cleaned[code] = cleaned[code] / usdBase;
    }
    cleaned.USD = 1;
  }
  return cleaned;
}

async function fetchWithTimeout(url: string): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, {
      signal: controller.signal,
      cache: 'no-store',
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFromUpstream(): Promise<StoredRates | null> {
  const providers: Array<{ url: string; extract: (json: Record<string, unknown>) => unknown }> = [
    {
      url: 'https://api.fxratesapi.com/latest?base=USD',
      extract: (json) => (json.success ? json.rates : null),
    },
    {
      url: 'https://open.er-api.com/v6/latest/USD',
      extract: (json) => (json.result === 'success' ? json.rates : null),
    },
  ];

  for (const provider of providers) {
    try {
      const res = await fetchWithTimeout(provider.url);
      if (!res.ok) continue;
      const json = (await res.json()) as Record<string, unknown>;
      const rates = validateRates(provider.extract(json));
      if (rates) {
        return {
          base: 'USD',
          rates,
          updatedAt: Date.now(),
        };
      }
    } catch {
      // Try next provider
    }
  }
  return null;
}

async function readGlobalCache(redis: Redis | null): Promise<StoredRates | null> {
  if (redis) {
    try {
      const cached = await redis.get<StoredRates>(REDIS_KEY);
      if (cached && cached.rates && typeof cached.updatedAt === 'number') {
        memoryCache = cached;
        return cached;
      }
    } catch (err) {
      console.error('[currencyRates] Redis get failed:', err);
    }
  }
  return memoryCache;
}

async function writeGlobalCache(redis: Redis | null, data: StoredRates): Promise<void> {
  memoryCache = data;
  if (redis) {
    try {
      await redis.set(REDIS_KEY, data, { ex: REDIS_PERSIST_SECONDS });
    } catch (err) {
      console.error('[currencyRates] Redis set failed:', err);
    }
  }
}

/**
 * Returns globally cached exchange rates from Redis, refreshing from upstream
 * only when the global cache is missing or older than RATES_STALE_MS (1 hour)
 * (or 5 minutes when `forceRefresh` is requested).
 */
export async function getExchangeRates(options?: {
  forceRefresh?: boolean;
}): Promise<RatesPayload> {
  const redis = getRedisClient();
  const cached = await readGlobalCache(redis);
  const now = Date.now();

  if (cached) {
    const age = now - cached.updatedAt;
    const threshold = options?.forceRefresh ? MANUAL_REFRESH_COOLDOWN_MS : RATES_STALE_MS;
    if (age < threshold) {
      return { ...cached, source: 'cache' };
    }
  }

  // Global cache is missing or stale — refresh once
  if (!inflightRefresh) {
    inflightRefresh = fetchFromUpstream().finally(() => {
      inflightRefresh = null;
    });
  }

  const fresh = await inflightRefresh;
  if (fresh) {
    await writeGlobalCache(redis, fresh);
    return { ...fresh, source: 'live' };
  }

  // Upstream failed: prefer last-known-good Redis/memory cache over hardcoded fallback
  if (cached) {
    return { ...cached, source: 'cache' };
  }

  return FALLBACK_PAYLOAD;
}
