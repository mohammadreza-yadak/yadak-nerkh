import { buildNormalizedCacheKey } from "./persian";

export const THIRTY_MINUTES_MS = 30 * 60 * 1000;

export interface CacheEntry<T> {
  key: string;
  value: T;
  cachedAt: number;
  expiresAt: number;
  hits: number;
}

export interface CacheLookupResult<T> {
  value: T;
  cachedAt: string;
  expiresAt: string;
  remainingSeconds: number;
  hits: number;
}

/**
 * کش ساده در حافظه (In-Memory Cache) با TTL پیش‌فرض ۳۰ دقیقه و حذف خودکار قدیمی‌ترین رکوردها
 */
export class InMemoryQueryCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private readonly defaultTtlMs: number;
  private readonly maxEntries: number;

  constructor(
    defaultTtlMs: number = THIRTY_MINUTES_MS,
    maxEntries: number = 500
  ) {
    this.defaultTtlMs = defaultTtlMs;
    this.maxEntries = maxEntries;
  }

  get(rawQuery: string, now: number = Date.now()): CacheLookupResult<T> | null {
    const key = buildNormalizedCacheKey(rawQuery);
    if (!key) return null;

    const entry = this.store.get(key);
    if (!entry) return null;

    if (now >= entry.expiresAt) {
      this.store.delete(key);
      return null;
    }

    entry.hits += 1;
    // نوسازی جایگاه کلید در Map برای رفتار LRU
    this.store.delete(key);
    this.store.set(key, entry);

    return {
      value: entry.value,
      cachedAt: new Date(entry.cachedAt).toISOString(),
      expiresAt: new Date(entry.expiresAt).toISOString(),
      remainingSeconds: Math.max(0, Math.ceil((entry.expiresAt - now) / 1000)),
      hits: entry.hits,
    };
  }

  set(
    rawQuery: string,
    value: T,
    ttlMs: number = this.defaultTtlMs,
    now: number = Date.now()
  ): CacheLookupResult<T> {
    const key = buildNormalizedCacheKey(rawQuery);
    this.pruneExpired(now);

    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }

    const entry: CacheEntry<T> = {
      key,
      value,
      cachedAt: now,
      expiresAt: now + ttlMs,
      hits: 0,
    };

    this.store.set(key, entry);

    return {
      value: entry.value,
      cachedAt: new Date(entry.cachedAt).toISOString(),
      expiresAt: new Date(entry.expiresAt).toISOString(),
      remainingSeconds: Math.max(0, Math.ceil(ttlMs / 1000)),
      hits: 0,
    };
  }

  delete(rawQuery: string): boolean {
    const key = buildNormalizedCacheKey(rawQuery);
    return this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  size(now: number = Date.now()): number {
    this.pruneExpired(now);
    return this.store.size;
  }

  private pruneExpired(now: number): void {
    for (const [key, entry] of this.store.entries()) {
      if (now >= entry.expiresAt) {
        this.store.delete(key);
      }
    }
  }
}

declare global {
  var __yadakNerkhPriceCache: InMemoryQueryCache<unknown> | undefined;
}

export function getGlobalPriceCache<T>(): InMemoryQueryCache<T> {
  if (!globalThis.__yadakNerkhPriceCache) {
    globalThis.__yadakNerkhPriceCache = new InMemoryQueryCache<unknown>(
      THIRTY_MINUTES_MS,
      500
    );
  }
  return globalThis.__yadakNerkhPriceCache as InMemoryQueryCache<T>;
}
