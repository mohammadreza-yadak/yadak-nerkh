import { InMemoryQueryCache, THIRTY_MINUTES_MS } from "@/lib/cache";
import { buildSearchQuery, normalizePersianText } from "@/lib/persian";
import {
  NO_VALID_PRICE_MESSAGE,
  reconcileProviderReports,
  validateAndAnalyzePrices,
} from "@/lib/price-engine";
import { parseBasalamResponse } from "@/lib/providers/basalam";
import { parseDigikalaResponse } from "@/lib/providers/digikala";
import type {
  PriceSearchApiResponse,
  ProviderId,
  ProviderReport,
  RawProviderItem,
} from "@/lib/providers/types";
import { parseTorobResponse } from "@/lib/providers/torob";

type CachedPayload = Omit<PriceSearchApiResponse, "cache">;

const clientPriceCache = new InMemoryQueryCache<CachedPayload>(
  THIRTY_MINUTES_MS,
  200
);

interface BrowserProviderSpec {
  id: ProviderId;
  name: string;
  buildTargetUrl: (query: string) => string;
  parsePayload: (payload: unknown) => RawProviderItem[];
}

const BROWSER_PROVIDERS: readonly BrowserProviderSpec[] = [
  {
    id: "torob",
    name: "ترب",
    buildTargetUrl(query: string) {
      const url = new URL("https://api.torob.com/v4/base-product/search/");
      url.searchParams.set("page", "0");
      url.searchParams.set("sort", "popularity");
      url.searchParams.set("size", "24");
      url.searchParams.set("q", query);
      return url.toString();
    },
    parsePayload: parseTorobResponse,
  },
  {
    id: "digikala",
    name: "دیجی‌کالا",
    buildTargetUrl(query: string) {
      const url = new URL("https://api.digikala.com/v1/search/");
      url.searchParams.set("q", query);
      url.searchParams.set("has_selling_stock", "1");
      url.searchParams.set("page", "1");
      return url.toString();
    },
    parsePayload: parseDigikalaResponse,
  },
  {
    id: "basalam",
    name: "باسلام",
    buildTargetUrl(query: string) {
      const url = new URL(
        "https://search.basalam.com/ai-engine/api/v2.0/product/search"
      );
      url.searchParams.set("from", "0");
      url.searchParams.set("q", query);
      url.searchParams.set("dynamicFacets", "true");
      url.searchParams.set("size", "24");
      url.searchParams.set("adsImpressionDisable", "true");
      return url.toString();
    },
    parsePayload: parseBasalamResponse,
  },
];

async function fetchJsonInBrowserWithFallback(
  targetUrl: string,
  externalSignal?: AbortSignal
): Promise<unknown> {
  // مسیرهای بدون کلید API برای اجرای استاتیک روی GitHub Pages (در صورت بلاک بودن CORS مستقیم)
  const candidateEndpoints: Array<{
    url: string;
    unwrapAllOrigins?: boolean;
  }> = [
    { url: targetUrl },
    {
      url: `https://api.allorigins.win/raw?url=${encodeURIComponent(targetUrl)}`,
    },
    {
      url: `https://api.allorigins.win/get?url=${encodeURIComponent(targetUrl)}`,
      unwrapAllOrigins: true,
    },
    {
      url: `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(targetUrl)}`,
    },
  ];

  let lastError: Error = new Error("عدم دسترسی شبکه‌ای به منبع استعلام");

  for (const candidate of candidateEndpoints) {
    if (externalSignal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 7500);
    const onAbort = () => controller.abort();
    externalSignal?.addEventListener("abort", onAbort, { once: true });

    try {
      const res = await fetch(candidate.url, {
        method: "GET",
        headers: {
          Accept: "application/json, text/plain, */*",
        },
        signal: controller.signal,
      });

      if (!res.ok) {
        lastError = new Error(`پاسخ ناموفق سرور (${res.status})`);
        continue;
      }

      const rawText = await res.text();
      if (!rawText || !rawText.trim()) {
        continue;
      }

      const parsed = JSON.parse(rawText) as { contents?: string } & Record<
        string,
        unknown
      >;
      if (candidate.unwrapAllOrigins && typeof parsed?.contents === "string") {
        return JSON.parse(parsed.contents);
      }

      return parsed;
    } catch (err) {
      if (externalSignal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }
      lastError =
        err instanceof Error
          ? err
          : new Error("خطا در دریافت داده در حالت استاتیک");
    } finally {
      clearTimeout(timeoutId);
      externalSignal?.removeEventListener("abort", onAbort);
    }
  }

  throw lastError;
}

/**
 * موتور استعلام سمت مرورگر ویژه میزبانی استاتیک (GitHub Pages)
 * از همان لایه اعتبارسنجی، تبدیل ریال به تومان، حذف پرت زیر ۳۵٪ میانگین و کش ۳۰ دقیقه‌ای استفاده می‌کند.
 */
export async function executeClientSideStaticLookup(options: {
  part: string;
  car: string;
  brand: string;
  forceRefresh?: boolean;
  signal?: AbortSignal;
}): Promise<PriceSearchApiResponse> {
  const part = normalizePersianText(options.part);
  const car = normalizePersianText(options.car);
  const brand = normalizePersianText(options.brand);
  const combinedQuery = buildSearchQuery(part, car, brand);

  if (!options.forceRefresh) {
    const cached = clientPriceCache.get(combinedQuery);
    if (cached) {
      return {
        ...cached.value,
        query: { part, car, brand, combined: combinedQuery },
        cache: {
          hit: true,
          cachedAt: cached.cachedAt,
          expiresAt: cached.expiresAt,
          remainingSeconds: cached.remainingSeconds,
          ttlMinutes: 30,
        },
      };
    }
  }

  const settled = await Promise.allSettled(
    BROWSER_PROVIDERS.map(async (provider) => {
      const startedAt = Date.now();
      try {
        const targetUrl = provider.buildTargetUrl(combinedQuery);
        const payload = await fetchJsonInBrowserWithFallback(
          targetUrl,
          options.signal
        );
        const items = provider.parsePayload(payload);
        const durationMs = Date.now() - startedAt;
        const availableCount = items.filter(
          (i) =>
            i.isAvailable &&
            typeof i.rawPrice === "number" &&
            Number.isFinite(i.rawPrice) &&
            i.rawPrice > 0
        ).length;

        const report: ProviderReport =
          items.length === 0 || availableCount === 0
            ? {
                providerId: provider.id,
                providerName: provider.name,
                status: "empty",
                rawCount: items.length,
                validCount: 0,
                durationMs,
                message:
                  items.length === 0
                    ? "کالایی یافت نشد"
                    : "فقط کالای ناموجود یافت شد",
              }
            : {
                providerId: provider.id,
                providerName: provider.name,
                status: "ok",
                rawCount: items.length,
                validCount: availableCount,
                durationMs,
                message: `${availableCount} قیمت دریافت شد`,
              };

        return { items, report };
      } catch (err) {
        if (options.signal?.aborted) {
          throw err;
        }
        const durationMs = Date.now() - startedAt;
        const report: ProviderReport = {
          providerId: provider.id,
          providerName: provider.name,
          status: "error",
          rawCount: 0,
          validCount: 0,
          durationMs,
          message:
            err instanceof Error && err.message
              ? err.message
              : "عدم پاسخ‌گویی منبع",
        };
        return { items: [] as RawProviderItem[], report };
      }
    })
  );

  const rawItems: RawProviderItem[] = [];
  const initialReports: ProviderReport[] = [];

  for (const res of settled) {
    if (res.status === "fulfilled") {
      rawItems.push(...res.value.items);
      initialReports.push(res.value.report);
    }
  }

  const analysis = validateAndAnalyzePrices(rawItems);
  const finalReports = reconcileProviderReports(
    initialReports,
    analysis.validCountsByProvider
  );

  const nowIso = new Date().toISOString();
  const basePayload: CachedPayload = {
    ok: true,
    query: {
      part,
      car,
      brand,
      combined: combinedQuery,
    },
    hasValidPrices: analysis.hasValidPrices,
    message: analysis.hasValidPrices
      ? analysis.message
      : NO_VALID_PRICE_MESSAGE,
    stats: analysis.stats,
    items: analysis.items,
    filtering: analysis.filtering,
    providers: finalReports,
    fetchedAt: nowIso,
  };

  const atLeastOneResponded = finalReports.some(
    (r) => r.status === "ok" || r.status === "empty"
  );

  const cacheMeta = atLeastOneResponded
    ? (() => {
        const saved = clientPriceCache.set(
          combinedQuery,
          basePayload,
          THIRTY_MINUTES_MS
        );
        return {
          hit: false,
          cachedAt: saved.cachedAt,
          expiresAt: saved.expiresAt,
          remainingSeconds: saved.remainingSeconds,
          ttlMinutes: 30,
        };
      })()
    : {
        hit: false,
        cachedAt: nowIso,
        expiresAt: nowIso,
        remainingSeconds: 0,
        ttlMinutes: 30,
      };

  return {
    ...basePayload,
    cache: cacheMeta,
  };
}
