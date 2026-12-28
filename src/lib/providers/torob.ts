import { normalizePersianText, parsePersianPriceText } from "../persian";
import { fetchJsonWithBrowserHeaders, ProviderFetchError } from "./http";
import type { CurrencyCode, PartPriceProvider, RawProviderItem } from "./types";

interface TorobRawProduct {
  random_key?: string;
  prk?: string;
  name1?: string;
  name2?: string;
  title?: string;
  price?: number | string | null;
  min_price?: number | string | null;
  price_text?: string | null;
  price_text_mode?: string | null;
  shop_text?: string | null;
  stock_status?: string | null;
  is_available?: boolean;
  image_url?: string | null;
  web_client_absolute_url?: string | null;
}

interface TorobSearchPayload {
  results?: unknown;
  data?: {
    results?: unknown;
  };
}

export function parseTorobResponse(payload: unknown): RawProviderItem[] {
  if (!payload || typeof payload !== "object") {
    throw new ProviderFetchError(
      "ساختار پاسخ دریافتی از ترب معتبر نیست",
      "SCHEMA_CHANGED"
    );
  }

  const typed = payload as TorobSearchPayload;
  const results = Array.isArray(typed.results)
    ? (typed.results as TorobRawProduct[])
    : Array.isArray(typed.data?.results)
      ? (typed.data?.results as TorobRawProduct[])
      : null;

  if (!results) {
    throw new ProviderFetchError(
      "فیلد results در پاسخ ترب یافت نشد (احتمال تغییر ساختار API)",
      "SCHEMA_CHANGED"
    );
  }

  return results.map((item, idx) => {
    const key = String(item.random_key || item.prk || `torob-${idx}`);
    const title = normalizePersianText(
      String(item.name1 || item.name2 || item.title || "")
    );

    const priceText = item.price_text ? String(item.price_text) : "";
    const normalizedPriceText = normalizePersianText(priceText);

    const explicitlyUnavailable =
      item.is_available === false ||
      item.stock_status === "out_of_stock" ||
      normalizedPriceText.includes("ناموجود") ||
      normalizedPriceText.includes("توقف تولید");

    let numericPrice: number | null = null;
    let currency: CurrencyCode = "IRT"; // خروجی عددی ترب به صورت پیش‌فرض تومان است

    const candidateNumeric = item.price ?? item.min_price;
    if (typeof candidateNumeric === "number" && Number.isFinite(candidateNumeric)) {
      numericPrice = candidateNumeric;
    } else if (
      typeof candidateNumeric === "string" &&
      candidateNumeric.trim() !== ""
    ) {
      const parsed = Number(normalizePersianText(candidateNumeric).replace(/[^\d.]/g, ""));
      if (Number.isFinite(parsed)) {
        numericPrice = parsed;
      }
    }

    // اگر فیلد عددی نبود، از price_text استخراج می‌کنیم
    if ((numericPrice === null || numericPrice <= 0) && priceText) {
      const parsedFromText = parsePersianPriceText(priceText);
      if (parsedFromText) {
        numericPrice = parsedFromText.amount;
        currency = parsedFromText.currency;
      }
    }

    let url = "";
    if (item.web_client_absolute_url) {
      const rawUrl = String(item.web_client_absolute_url);
      url = rawUrl.startsWith("http")
        ? rawUrl
        : `https://torob.com${rawUrl.startsWith("/") ? "" : "/"}${rawUrl}`;
    } else if (item.random_key || item.prk) {
      url = `https://torob.com/p/${encodeURIComponent(String(item.random_key || item.prk))}/`;
    }

    let imageUrl: string | undefined;
    if (item.image_url && typeof item.image_url === "string") {
      imageUrl = item.image_url.startsWith("//")
        ? `https:${item.image_url}`
        : item.image_url;
    }

    return {
      id: `torob:${key}`,
      title,
      rawPrice: numericPrice,
      currency,
      isAvailable:
        !explicitlyUnavailable &&
        numericPrice !== null &&
        numericPrice > 0,
      url,
      providerId: "torob",
      providerName: "ترب",
      sellerName: item.shop_text
        ? normalizePersianText(String(item.shop_text))
        : undefined,
      imageUrl,
    };
  });
}

export function createTorobProvider(options?: {
  endpointBaseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): PartPriceProvider {
  const baseEndpoint =
    options?.endpointBaseUrl ||
    process.env.TOROB_SEARCH_URL ||
    "https://api.torob.com/v4/base-product/search/";

  return {
    id: "torob",
    name: "ترب",
    defaultCurrency: "IRT",
    homepageUrl: "https://torob.com",
    async search(query: string, signal?: AbortSignal): Promise<RawProviderItem[]> {
      const url = new URL(baseEndpoint);
      url.searchParams.set("page", "0");
      url.searchParams.set("sort", "popularity");
      url.searchParams.set("size", "24");
      url.searchParams.set("q", query);

      const payload = await fetchJsonWithBrowserHeaders<unknown>(
        url.toString(),
        {
          referer: "https://torob.com/",
          origin: "https://torob.com",
          timeoutMs: options?.timeoutMs ?? 3200,
          retries: 0,
          signal,
          fetchImpl: options?.fetchImpl,
        }
      );

      return parseTorobResponse(payload);
    },
  };
}

export const torobProvider = createTorobProvider();
