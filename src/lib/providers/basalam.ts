import { normalizePersianText } from "../persian";
import { fetchJsonWithBrowserHeaders, ProviderFetchError } from "./http";
import type { PartPriceProvider, RawProviderItem } from "./types";

interface BasalamRawProduct {
  id?: number | string;
  name?: string | null;
  title?: string | null;
  price?: number | string | null;
  stock?: number | null;
  has_stock?: boolean | null;
  is_available?: boolean | null;
  status?: {
    id?: number;
    title?: string | null;
  } | null;
  vendor?: {
    name?: string | null;
    identifier?: string | null;
  } | null;
  photo?: {
    MEDIUM?: string | null;
    SMALL?: string | null;
    url?: string | null;
  } | null;
}

interface BasalamSearchPayload {
  products?: unknown;
  data?: {
    products?: unknown;
  };
}

export function parseBasalamResponse(payload: unknown): RawProviderItem[] {
  if (!payload || typeof payload !== "object") {
    throw new ProviderFetchError(
      "ساختار پاسخ دریافتی از باسلام معتبر نیست",
      "SCHEMA_CHANGED"
    );
  }

  const typed = payload as BasalamSearchPayload;
  const products = Array.isArray(typed.products)
    ? (typed.products as BasalamRawProduct[])
    : Array.isArray(typed.data?.products)
      ? (typed.data?.products as BasalamRawProduct[])
      : null;

  if (!products) {
    throw new ProviderFetchError(
      "فیلد products در پاسخ باسلام یافت نشد (احتمال تغییر ساختار API)",
      "SCHEMA_CHANGED"
    );
  }

  return products.map((item, idx) => {
    const idStr = String(item.id ?? `bs-${idx}`);
    const title = normalizePersianText(
      String(item.name || item.title || "")
    );

    let numericRialPrice: number | null = null;
    if (typeof item.price === "number" && Number.isFinite(item.price)) {
      numericRialPrice = item.price;
    } else if (typeof item.price === "string" && item.price.trim() !== "") {
      const parsed = Number(
        normalizePersianText(item.price).replace(/[^\d.]/g, "")
      );
      if (Number.isFinite(parsed)) {
        numericRialPrice = parsed;
      }
    }

    const statusTitle = item.status?.title
      ? normalizePersianText(String(item.status.title))
      : "";

    const explicitlyOutOfStock =
      item.has_stock === false ||
      item.is_available === false ||
      (typeof item.stock === "number" && item.stock <= 0) ||
      statusTitle.includes("ناموجود");

    let url = "";
    if (item.vendor?.identifier && item.id !== undefined) {
      url = `https://basalam.com/${encodeURIComponent(String(item.vendor.identifier))}/product/${encodeURIComponent(String(item.id))}`;
    } else if (item.id !== undefined) {
      url = `https://basalam.com/p/${encodeURIComponent(String(item.id))}`;
    }

    const imageUrl =
      item.photo?.MEDIUM ||
      item.photo?.SMALL ||
      item.photo?.url ||
      undefined;

    return {
      id: `basalam:${idStr}`,
      title,
      rawPrice: numericRialPrice,
      // خروجی قیمت API جستجوی باسلام به ریال (IRR) است و بر ۱۰ تقسیم می‌شود
      currency: "IRR",
      isAvailable:
        !explicitlyOutOfStock &&
        numericRialPrice !== null &&
        numericRialPrice > 0,
      url,
      providerId: "basalam",
      providerName: "باسلام",
      sellerName: item.vendor?.name
        ? normalizePersianText(String(item.vendor.name))
        : "غرفه‌دار باسلام",
      imageUrl: imageUrl ?? undefined,
    };
  });
}

export function createBasalamProvider(options?: {
  endpointBaseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): PartPriceProvider {
  const baseEndpoint =
    options?.endpointBaseUrl ||
    process.env.BASALAM_SEARCH_URL ||
    "https://search.basalam.com/ai-engine/api/v2.0/product/search";

  return {
    id: "basalam",
    name: "باسلام",
    defaultCurrency: "IRR",
    homepageUrl: "https://basalam.com",
    async search(query: string, signal?: AbortSignal): Promise<RawProviderItem[]> {
      const url = new URL(baseEndpoint);
      url.searchParams.set("from", "0");
      url.searchParams.set("q", query);
      url.searchParams.set("dynamicFacets", "true");
      url.searchParams.set("size", "24");
      url.searchParams.set("adsImpressionDisable", "true");

      const payload = await fetchJsonWithBrowserHeaders<unknown>(
        url.toString(),
        {
          referer: "https://basalam.com/",
          origin: "https://basalam.com",
          timeoutMs: options?.timeoutMs ?? 3200,
          retries: 1,
          signal,
          fetchImpl: options?.fetchImpl,
        }
      );

      return parseBasalamResponse(payload);
    },
  };
}

export const basalamProvider = createBasalamProvider();
