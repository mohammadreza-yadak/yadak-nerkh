import { NextRequest, NextResponse } from "next/server";
import { getGlobalPriceCache, THIRTY_MINUTES_MS } from "@/lib/cache";
import { buildSearchQuery, normalizePersianText } from "@/lib/persian";
import {
  NO_VALID_PRICE_MESSAGE,
  reconcileProviderReports,
  validateAndAnalyzePrices,
} from "@/lib/price-engine";
import { fetchFromProviders } from "@/lib/providers";
import type { PriceSearchApiResponse } from "@/lib/providers/types";

type CachedPayload = Omit<PriceSearchApiResponse, "cache">;

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
};

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: CORS_HEADERS,
  });
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;

  const rawPart = searchParams.get("q") ?? "";
  const rawCar = searchParams.get("car") ?? "";
  const rawBrand = searchParams.get("brand") ?? "";
  const forceRefresh =
    searchParams.get("refresh") === "1" ||
    searchParams.get("refresh") === "true";

  const part = normalizePersianText(rawPart);
  const car = normalizePersianText(rawCar);
  const brand = normalizePersianText(rawBrand);

  if (!part || part.length < 2) {
    return NextResponse.json(
      {
        ok: false,
        error: "لطفاً نام قطعه یدکی مورد نظر را وارد کنید (حداقل ۲ حرف).",
      },
      {
        status: 400,
        headers: {
          ...CORS_HEADERS,
          "Cache-Control": "private, no-store",
        },
      }
    );
  }

  const combinedQuery = buildSearchQuery(part, car, brand);
  const priceCache = getGlobalPriceCache<CachedPayload>();

  if (!forceRefresh) {
    const cached = priceCache.get(combinedQuery);
    if (cached) {
      const responseBody: PriceSearchApiResponse = {
        ...cached.value,
        query: {
          part,
          car,
          brand,
          combined: combinedQuery,
        },
        cache: {
          hit: true,
          cachedAt: cached.cachedAt,
          expiresAt: cached.expiresAt,
          remainingSeconds: cached.remainingSeconds,
          ttlMinutes: 30,
        },
      };

      return NextResponse.json(responseBody, {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          "Cache-Control": "private, no-store",
          "X-Price-Cache": "HIT",
        },
      });
    }
  }

  const { items: rawItems, reports: initialReports } =
    await fetchFromProviders(combinedQuery);

  const analysis = validateAndAnalyzePrices(rawItems, part, car);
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

  // کش ۳۰ دقیقه‌ای زمانی ذخیره می‌شود که حداقل یکی از منابع پاسخ معتبر (حتی خالی) داده باشد
  const atLeastOneProviderResponded = finalReports.some(
    (r) => r.status === "ok" || r.status === "empty"
  );

  let cacheMeta: PriceSearchApiResponse["cache"];
  if (atLeastOneProviderResponded) {
    const saved = priceCache.set(combinedQuery, basePayload, THIRTY_MINUTES_MS);
    cacheMeta = {
      hit: false,
      cachedAt: saved.cachedAt,
      expiresAt: saved.expiresAt,
      remainingSeconds: saved.remainingSeconds,
      ttlMinutes: 30,
    };
  } else {
    cacheMeta = {
      hit: false,
      cachedAt: nowIso,
      expiresAt: nowIso,
      remainingSeconds: 0,
      ttlMinutes: 30,
    };
  }

  const responseBody: PriceSearchApiResponse = {
    ...basePayload,
    cache: cacheMeta,
  };

  return NextResponse.json(responseBody, {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      "Cache-Control": "private, no-store",
      "X-Price-Cache": "MISS",
    },
  });
}
