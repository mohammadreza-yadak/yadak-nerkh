import { InMemoryQueryCache, THIRTY_MINUTES_MS } from "@/lib/cache";
import { buildSearchQuery, normalizePersianText } from "@/lib/persian";
import {
  NO_VALID_PRICE_MESSAGE,
  reconcileProviderReports,
  sanitizeProviderMessage,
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

export const CUSTOM_BACKEND_STORAGE_KEY = "yadak-nerkh-backend-url-v3";
export const DEFAULT_CLOUD_WORKER_BACKEND =
  "https://yadak-nerkh-tuk4.onrender.com";
export const FALLBACK_CLOUD_WORKER_BACKEND =
  "https://divine-lake-76b1.s-mhmmdreza-akbari.workers.dev";

type CachedPayload = Omit<PriceSearchApiResponse, "cache">;

const clientPriceCache = new InMemoryQueryCache<CachedPayload>(
  THIRTY_MINUTES_MS,
  200
);

export function normalizeBackendOrigin(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  try {
    const parsed = new URL(
      trimmed.startsWith("http://") || trimmed.startsWith("https://")
        ? trimmed
        : `https://${trimmed}`
    );
    return parsed.origin;
  } catch {
    return "";
  }
}

export function getSavedBackendOrigin(): string {
  if (typeof window === "undefined") return DEFAULT_CLOUD_WORKER_BACKEND;
  const envUrl = process.env.NEXT_PUBLIC_API_BASE_URL ?? "";
  if (envUrl) {
    const normalizedEnv = normalizeBackendOrigin(envUrl);
    if (normalizedEnv) return normalizedEnv;
  }
  try {
    const saved = window.localStorage.getItem(CUSTOM_BACKEND_STORAGE_KEY) ?? "";
    const normalizedSaved = normalizeBackendOrigin(saved);
    if (normalizedSaved) return normalizedSaved;
  } catch {
    // نادیده گرفتن خطا
  }
  return DEFAULT_CLOUD_WORKER_BACKEND;
}

async function fetchRemoteWorkerAttempt(
  origin: string,
  params: URLSearchParams,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<PriceSearchApiResponse | null> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  externalSignal?.addEventListener("abort", onAbort, { once: true });

  try {
    const res = await fetch(`${origin}/api/prices?${params.toString()}`, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as PriceSearchApiResponse;
    if (data && data.ok && Array.isArray(data.providers)) {
      const sanitizedProviders = data.providers.map((p) => ({
        ...p,
        message: sanitizeProviderMessage(p.message),
      }));

      if (Array.isArray(data.items) && data.items.length > 0) {
        const revalidated = validateAndAnalyzePrices(
          data.items.map((item) => ({
            id: item.id,
            title: item.title,
            rawPrice: item.priceToman,
            currency: "IRT" as const,
            isAvailable: true,
            url: item.url,
            providerId: item.providerId,
            providerName: item.providerName,
            sellerName: item.sellerName,
            imageUrl: item.imageUrl,
          })),
          params.get("q") ?? "",
          params.get("car") ?? ""
        );

        return {
          ...data,
          hasValidPrices: revalidated.hasValidPrices,
          message: revalidated.message,
          stats: revalidated.stats,
          items: revalidated.items,
          filtering: {
            totalRawItems: data.filtering?.totalRawItems ?? data.items.length,
            unavailableOrZeroRemoved:
              (data.filtering?.unavailableOrZeroRemoved ?? 0) +
              revalidated.filtering.unavailableOrZeroRemoved,
            duplicatesRemoved:
              (data.filtering?.duplicatesRemoved ?? 0) +
              revalidated.filtering.duplicatesRemoved,
            outliersRemoved:
              (data.filtering?.outliersRemoved ?? 0) +
              revalidated.filtering.outliersRemoved,
            outlierRatioThreshold: 0.35,
          },
          providers: reconcileProviderReports(
            sanitizedProviders,
            revalidated.validCountsByProvider
          ),
        };
      }

      return {
        ...data,
        providers: sanitizedProviders,
      };
    }
    return null;
  } catch (err) {
    if (externalSignal?.aborted) {
      throw err;
    }
    return null;
  } finally {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener("abort", onAbort);
  }
}

async function tryRemoteNextBackend(
  origin: string,
  params: URLSearchParams,
  externalSignal?: AbortSignal
): Promise<PriceSearchApiResponse | null> {
  if (!origin) return null;

  const isRenderColdStartHost = origin.includes("onrender.com");
  const firstTimeout = isRenderColdStartHost ? 35000 : 11000;

  const firstAttempt = await fetchRemoteWorkerAttempt(
    origin,
    params,
    firstTimeout,
    externalSignal
  );
  if (firstAttempt) return firstAttempt;

  if (externalSignal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  // تلاش مجدد خودکار در صورت نوسان لحظه‌ای اینترنت موبایل یا بیدار شدن سرور
  return fetchRemoteWorkerAttempt(
    origin,
    params,
    isRenderColdStartHost ? 20000 : 12000,
    externalSignal
  );
}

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

async function fetchDirectBrowserFast(
  targetUrl: string,
  externalSignal?: AbortSignal
): Promise<unknown> {
  if (externalSignal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  const controller = new AbortController();
  // سقف زمانی کوتاه ۲.۲ ثانیه‌ای در حالت بدون بک‌اند تا هرگز ۱۶ ثانیه معطل نشود
  const timeoutId = setTimeout(() => controller.abort(), 2200);
  const onAbort = () => controller.abort();
  externalSignal?.addEventListener("abort", onAbort, { once: true });

  try {
    const res = await fetch(targetUrl, {
      method: "GET",
      headers: { Accept: "application/json, text/plain, */*" },
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new Error(`کد وضعیت ${res.status}`);
    }

    const rawText = await res.text();
    if (!rawText || !rawText.trim()) {
      throw new Error("پاسخ خالی از منبع");
    }
    return JSON.parse(rawText);
  } catch {
    if (externalSignal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    throw new Error("مسدود توسط CORS مرورگر (نیاز به سرور بک‌اند)");
  } finally {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener("abort", onAbort);
  }
}

function mergeBackendResponses(
  primary: PriceSearchApiResponse,
  secondary: PriceSearchApiResponse,
  part: string,
  car: string
): PriceSearchApiResponse {
  const improvedProviderIds = new Set<ProviderId>();
  const mergedProviders = primary.providers.map((p) => {
    if (p.status !== "error") return p;
    const secProv = secondary.providers.find(
      (sp) => sp.providerId === p.providerId
    );
    if (secProv && secProv.status === "ok" && secProv.validCount > 0) {
      improvedProviderIds.add(p.providerId);
      return secProv;
    }
    return p;
  });

  if (improvedProviderIds.size === 0) {
    return primary;
  }

  const secondaryNewItems = secondary.items.filter((it) =>
    improvedProviderIds.has(it.providerId)
  );
  const combinedRaw: RawProviderItem[] = [
    ...primary.items,
    ...secondaryNewItems,
  ].map((item) => ({
    id: item.id,
    title: item.title,
    rawPrice: item.priceToman,
    currency: "IRT" as const,
    isAvailable: true,
    url: item.url,
    providerId: item.providerId,
    providerName: item.providerName,
    sellerName: item.sellerName,
    imageUrl: item.imageUrl,
  }));

  const revalidated = validateAndAnalyzePrices(combinedRaw, part, car);

  return {
    ...primary,
    hasValidPrices: revalidated.hasValidPrices,
    message: revalidated.message,
    stats: revalidated.stats,
    items: revalidated.items,
    filtering: {
      totalRawItems:
        (primary.filtering?.totalRawItems ?? primary.items.length) +
        secondaryNewItems.length,
      unavailableOrZeroRemoved:
        (primary.filtering?.unavailableOrZeroRemoved ?? 0) +
        revalidated.filtering.unavailableOrZeroRemoved,
      duplicatesRemoved:
        (primary.filtering?.duplicatesRemoved ?? 0) +
        revalidated.filtering.duplicatesRemoved,
      outliersRemoved:
        (primary.filtering?.outliersRemoved ?? 0) +
        revalidated.filtering.outliersRemoved,
      outlierRatioThreshold: 0.35,
    },
    providers: reconcileProviderReports(
      mergedProviders,
      revalidated.validCountsByProvider
    ),
  };
}

/**
 * موتور استعلام ویژه میزبانی استاتیک (GitHub Pages):
 * ۱. ابتدا از سرور Render (منطقه آمریکا) استعلام می‌گیرد.
 * ۲. اگر ترب روی سرور اول به محدودیت ۴۹۰ خورد، به‌صورت خودکار ترب را از سرور دوم (Cloudflare Worker) می‌گیرد و ترکیب می‌کند.
 */
export async function executeClientSideStaticLookup(options: {
  part: string;
  car: string;
  brand: string;
  forceRefresh?: boolean;
  signal?: AbortSignal;
}): Promise<PriceSearchApiResponse & { staticCorsBlocked?: boolean }> {
  const part = normalizePersianText(options.part);
  const car = normalizePersianText(options.car);
  const brand = normalizePersianText(options.brand);
  const combinedQuery = buildSearchQuery(part, car, brand);

  const params = new URLSearchParams();
  params.set("q", part);
  if (car) params.set("car", car);
  if (brand) params.set("brand", brand);
  if (options.forceRefresh) params.set("refresh", "1");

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

  // ۱. استعلام مستقیم از سرور اصلی (Render آمریکا)
  const savedOrigin = getSavedBackendOrigin();
  let remoteResult = await tryRemoteNextBackend(
    savedOrigin,
    params,
    options.signal
  );

  if (remoteResult) {
    // اگر ترب روی سرور اول محدودیت ۴۹۰ خورد، به‌طور خودکار از سرور دوم (Cloudflare) هم می‌گیرد و ترکیب می‌کند
    const torobFailedOnPrimary = remoteResult.providers.some(
      (p) => p.providerId === "torob" && p.status === "error"
    );
    if (
      torobFailedOnPrimary &&
      savedOrigin !== FALLBACK_CLOUD_WORKER_BACKEND &&
      !options.signal?.aborted
    ) {
      const secondaryResult = await fetchRemoteWorkerAttempt(
        FALLBACK_CLOUD_WORKER_BACKEND,
        params,
        8500,
        options.signal
      );
      if (secondaryResult) {
        remoteResult = mergeBackendResponses(
          remoteResult,
          secondaryResult,
          part,
          car
        );
      }
    }

    if (remoteResult.hasValidPrices) {
      const { cache: _ignoredCache, ...cacheable } = remoteResult;
      void _ignoredCache;
      clientPriceCache.set(combinedQuery, cacheable, THIRTY_MINUTES_MS);
    }
    return remoteResult;
  }

  if (savedOrigin !== FALLBACK_CLOUD_WORKER_BACKEND) {
    const fallbackWorkerResult = await tryRemoteNextBackend(
      FALLBACK_CLOUD_WORKER_BACKEND,
      params,
      options.signal
    );
    if (fallbackWorkerResult) {
      if (fallbackWorkerResult.hasValidPrices) {
        const { cache: _ignoredCache, ...cacheable } = fallbackWorkerResult;
        void _ignoredCache;
        clientPriceCache.set(combinedQuery, cacheable, THIRTY_MINUTES_MS);
      }
      return fallbackWorkerResult;
    }
  }

  if (savedOrigin) {
    const nowIso = new Date().toISOString();
    return {
      ok: true,
      query: { part, car, brand, combined: combinedQuery },
      hasValidPrices: false,
      message: NO_VALID_PRICE_MESSAGE,
      stats: null,
      items: [],
      filtering: {
        totalRawItems: 0,
        unavailableOrZeroRemoved: 0,
        duplicatesRemoved: 0,
        outliersRemoved: 0,
        outlierRatioThreshold: 0.35,
      },
      providers: [
        {
          providerId: "basalam",
          providerName: "باسلام",
          status: "error",
          rawCount: 0,
          validCount: 0,
          durationMs: 0,
          message: "اختلال لحظه‌ای اینترنت در اتصال به سرور استعلام",
        },
      ],
      cache: {
        hit: false,
        cachedAt: nowIso,
        expiresAt: nowIso,
        remainingSeconds: 0,
        ttlMinutes: 30,
      },
      fetchedAt: nowIso,
      staticCorsBlocked: false,
    };
  }

  const settled = await Promise.allSettled(
    BROWSER_PROVIDERS.map(async (provider) => {
      const startedAt = Date.now();
      try {
        const targetUrl = provider.buildTargetUrl(combinedQuery);
        const payload = await fetchDirectBrowserFast(targetUrl, options.signal);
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
          errorCode: "STATIC_CORS_BLOCKED",
          message:
            err instanceof Error && err.message
              ? err.message
              : "مسدود توسط CORS مرورگر",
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

  const analysis = validateAndAnalyzePrices(rawItems, part, car);
  const finalReports = reconcileProviderReports(
    initialReports,
    analysis.validCountsByProvider
  );

  const nowIso = new Date().toISOString();
  const allBlockedByCors =
    finalReports.length > 0 &&
    finalReports.every((r) => r.errorCode === "STATIC_CORS_BLOCKED");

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
    staticCorsBlocked: allBlockedByCors,
  };
}
