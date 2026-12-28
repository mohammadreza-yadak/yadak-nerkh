import { normalizePersianText } from "../persian";
import { fetchJsonWithBrowserHeaders, ProviderFetchError } from "./http";
import type { PartPriceProvider, RawProviderItem } from "./types";

interface DigikalaVariantPrice {
  selling_price?: number | string | null;
  rrp_price?: number | string | null;
  is_incredible?: boolean;
}

interface DigikalaDefaultVariant {
  price?: DigikalaVariantPrice | null;
  seller?: {
    title?: string | null;
  } | null;
  status?: string | null;
}

interface DigikalaRawProduct {
  id?: number | string;
  title_fa?: string | null;
  title_en?: string | null;
  title?: string | null;
  status?: string | null;
  url?: { uri?: string | null } | string | null;
  default_variant?: DigikalaDefaultVariant | unknown[] | null;
  price?: DigikalaVariantPrice | null;
  images?: {
    main?: {
      webp_url?: string[];
      url?: string[];
    };
  } | null;
}

interface DigikalaSearchPayload {
  status?: number;
  data?: {
    products?: unknown;
    items?: unknown;
  };
  products?: unknown;
}

export function parseDigikalaResponse(payload: unknown): RawProviderItem[] {
  if (!payload || typeof payload !== "object") {
    throw new ProviderFetchError(
      "ساختار پاسخ دریافتی از دیجی‌کالا معتبر نیست",
      "SCHEMA_CHANGED"
    );
  }

  const typed = payload as DigikalaSearchPayload;
  const products = Array.isArray(typed.data?.products)
    ? (typed.data?.products as DigikalaRawProduct[])
    : Array.isArray(typed.products)
      ? (typed.products as DigikalaRawProduct[])
      : Array.isArray(typed.data?.items)
        ? (typed.data?.items as DigikalaRawProduct[])
        : null;

  if (!products) {
    throw new ProviderFetchError(
      "لیست محصولات در پاسخ دیجی‌کالا یافت نشد (احتمال تغییر ساختار API)",
      "SCHEMA_CHANGED"
    );
  }

  return products.map((product, idx) => {
    const idStr = String(product.id ?? `dk-${idx}`);
    const title = normalizePersianText(
      String(product.title_fa || product.title || product.title_en || "")
    );

    // در API دیجی‌کالا زمانی که کالا ناموجود است default_variant ممکن است آرایه خالی [] یا null باشد
    const variant =
      product.default_variant && !Array.isArray(product.default_variant)
        ? product.default_variant
        : null;

    const rawSellingPrice =
      variant?.price?.selling_price ?? product.price?.selling_price ?? null;

    let numericRialPrice: number | null = null;
    if (
      typeof rawSellingPrice === "number" &&
      Number.isFinite(rawSellingPrice)
    ) {
      numericRialPrice = rawSellingPrice;
    } else if (
      typeof rawSellingPrice === "string" &&
      rawSellingPrice.trim() !== ""
    ) {
      const parsed = Number(
        normalizePersianText(rawSellingPrice).replace(/[^\d.]/g, "")
      );
      if (Number.isFinite(parsed)) {
        numericRialPrice = parsed;
      }
    }

    const isMarketable =
      (!product.status || product.status === "marketable") &&
      (!variant?.status || variant.status === "marketable");

    let url = "";
    if (typeof product.url === "string" && product.url.trim()) {
      url = product.url.startsWith("http")
        ? product.url
        : `https://www.digikala.com${product.url.startsWith("/") ? "" : "/"}${product.url}`;
    } else if (
      product.url &&
      typeof product.url === "object" &&
      typeof product.url.uri === "string" &&
      product.url.uri.trim()
    ) {
      const uri = product.url.uri;
      url = uri.startsWith("http")
        ? uri
        : `https://www.digikala.com${uri.startsWith("/") ? "" : "/"}${uri}`;
    } else if (product.id !== undefined) {
      url = `https://www.digikala.com/product/dkp-${encodeURIComponent(String(product.id))}/`;
    }

    const imageUrl =
      product.images?.main?.webp_url?.[0] ||
      product.images?.main?.url?.[0] ||
      undefined;

    const sellerTitle = variant?.seller?.title
      ? normalizePersianText(String(variant.seller.title))
      : "دیجی‌کالا";

    return {
      id: `digikala:${idStr}`,
      title,
      rawPrice: numericRialPrice,
      // خروجی قیمت API دیجی‌کالا به ریال (IRR) است و در موتور اعتبارسنجی دقیقاً بر ۱۰ تقسیم می‌شود
      currency: "IRR",
      isAvailable:
        isMarketable &&
        numericRialPrice !== null &&
        numericRialPrice > 0,
      url,
      providerId: "digikala",
      providerName: "دیجی‌کالا",
      sellerName: sellerTitle,
      imageUrl,
    };
  });
}

export function createDigikalaProvider(options?: {
  endpointBaseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): PartPriceProvider {
  const baseEndpoint =
    options?.endpointBaseUrl ||
    process.env.DIGIKALA_SEARCH_URL ||
    "https://api.digikala.com/v1/search/";

  return {
    id: "digikala",
    name: "دیجی‌کالا",
    defaultCurrency: "IRR",
    homepageUrl: "https://www.digikala.com",
    async search(query: string, signal?: AbortSignal): Promise<RawProviderItem[]> {
      const url = new URL(baseEndpoint);
      url.searchParams.set("q", query);
      url.searchParams.set("has_selling_stock", "1");
      url.searchParams.set("page", "1");

      const payload = await fetchJsonWithBrowserHeaders<unknown>(
        url.toString(),
        {
          referer: "https://www.digikala.com/",
          origin: "https://www.digikala.com",
          timeoutMs: options?.timeoutMs ?? 3200,
          retries: 1,
          signal,
          fetchImpl: options?.fetchImpl,
        }
      );

      return parseDigikalaResponse(payload);
    },
  };
}

export const digikalaProvider = createDigikalaProvider();
