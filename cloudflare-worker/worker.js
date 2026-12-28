/**
 * بک‌اند رایگان یک‌فایلی «یدک‌نرخ» برای Cloudflare Workers
 * - بدون نیاز به شماره موبایل یا کارت بانکی (فقط ایمیل یا ورود با گیت‌هاب/گوگل در dash.cloudflare.com)
 * - شامل: نرمال‌سازی فارسی، استعلام موازی دیجی‌کالا + ترب + باسلام، تبدیل ریال به تومان (÷۱۰)،
 *   حذف کالاهای ناموجود/صفر، حذف قیمت‌های پرت زیر ۳۵٪ میانگین کل، قانون عدم خطا و کش ۳۰ دقیقه‌ای لبه (Edge Cache).
 *
 * نحوه نصب در ۳۰ ثانیه:
 * ۱. وارد dash.cloudflare.com شوید -> Workers & Pages -> Create -> Start with Hello World!
 * ۲. روی Edit Code بزنید، کل کد موجود را پاک کنید و این فایل را Paste کرده و Deploy را بزنید.
 * ۳. آدرس ساخته شده (مثلاً https://yadak-nerkh.YOURNAME.workers.dev) را در سایت یدک‌نرخ وارد و ذخیره کنید.
 */

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
};

const DIGIT_MAP = {
  "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4",
  "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9",
  "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4",
  "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9",
};

const KNOWN_VEHICLE_KEYWORDS = [
  "پراید", "تیبا", "کوییک", "ساینا", "شاهین", "پژو", "405", "206", "207",
  "پارس", "سمند", "سورن", "دنا", "رانا", "تارا", "ال 90", "ال90", "تندر",
  "نیسان", "زامیاد", "پیکان", "ام وی ام", "mvm", "جک", "چانگان", "برلیانس", "مزدا",
];

const PART_STOP_WORDS = new Set([
  "و", "یا", "به", "از", "با", "برای", "در", "جلو", "عقب", "چپ", "راست",
  "بالا", "پایین", "کامل", "ست", "جفت", "عدد", "مدل", "طرح", "نوع",
  "خودرو", "ماشین", "اتومبیل", "اصلی", "اورجینال", "شرکتی", "متفرقه",
]);

function normalizePersianText(input) {
  if (!input) return "";
  return String(input)
    .replace(/[۰-۹٠-٩]/g, (ch) => DIGIT_MAP[ch] ?? ch)
    .replace(/[\u064A\u0649\uFEF1\uFEF2\uFEF3\uFEF4]/g, "\u06CC")
    .replace(/[\u0643\u06AA\uFED9\uFEDA\uFEDB\uFEDC]/g, "\u06A9")
    .replace(/\u06C0/g, "\u0647\u0654")
    .replace(/\u0640/g, "")
    .replace(/[\u064B-\u0653\u0670]/g, "")
    .replace(/[\u200B\u200D\uFEFF]/g, "")
    .replace(/\u200C+/g, "\u200C")
    .replace(/\s+/g, " ")
    .trim();
}

function buildNormalizedKey(query) {
  return normalizePersianText(query).replace(/\u200C/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
}

function detectVehicleInPartText(partQuery) {
  const padded = ` ${buildNormalizedKey(partQuery)} `;
  for (const kw of KNOWN_VEHICLE_KEYWORDS) {
    if (padded.includes(` ${kw.toLowerCase()} `)) return kw;
  }
  return null;
}

function buildSearchQuery(part, car, brand) {
  const np = normalizePersianText(part);
  if (!np) return "";
  const nc = car ? normalizePersianText(car) : "";
  const nb = brand ? normalizePersianText(brand) : "";
  const base = np.replace(/\u200C/g, " ").toLowerCase();
  const segments = [np];

  if (nc) {
    const cc = nc.replace(/\u200C/g, " ").toLowerCase();
    if (!detectVehicleInPartText(np) && !base.includes(cc)) {
      segments.push(nc);
    }
  }
  if (nb) {
    const cb = nb.replace(/\u200C/g, " ").toLowerCase();
    const joined = segments.join(" ").replace(/\u200C/g, " ").toLowerCase();
    if (!joined.includes(cb)) {
      segments.push(nb);
    }
  }
  return segments.join(" ").replace(/\s+/g, " ").trim();
}

async function fetchProviderJson(url, referer, origin, timeoutMs = 4500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept": "application/json, text/plain, */*",
        "Accept-Language": "fa-IR,fa;q=0.9,en-US;q=0.8,en;q=0.7",
        "Referer": referer,
        "Origin": origin,
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(res.status === 403 || res.status === 429 ? `محدودیت فایروال منبع (${res.status})` : `کد خطا ${res.status}`);
    }
    const text = await res.text();
    const trimmed = text.trimStart();
    if (!trimmed || trimmed.startsWith("<!DOCTYPE") || trimmed.startsWith("<html")) {
      throw new Error("فایروال منبع صفحه چالش امنیتی برگرداند");
    }
    return JSON.parse(text);
  } finally {
    clearTimeout(timer);
  }
}

async function searchDigikala(query) {
  const u = new URL("https://api.digikala.com/v1/search/");
  u.searchParams.set("q", query);
  u.searchParams.set("has_selling_stock", "1");
  u.searchParams.set("page", "1");
  const payload = await fetchProviderJson(u.toString(), "https://www.digikala.com/", "https://www.digikala.com");
  const products = payload?.data?.products || payload?.products || [];
  if (!Array.isArray(products)) throw new Error("تغییر ساختار API دیجی‌کالا");

  return products.map((p, idx) => {
    const variant = p.default_variant && !Array.isArray(p.default_variant) ? p.default_variant : null;
    const rawPrice = Number(variant?.price?.selling_price ?? p?.price?.selling_price ?? 0);
    const uri = typeof p.url === "string" ? p.url : p.url?.uri;
    const url = uri
      ? (uri.startsWith("http") ? uri : `https://www.digikala.com${uri.startsWith("/") ? "" : "/"}${uri}`)
      : `https://www.digikala.com/product/dkp-${p.id}/`;
    const isMarketable = (!p.status || p.status === "marketable") && (!variant?.status || variant.status === "marketable");
    return {
      id: `digikala:${p.id ?? idx}`,
      title: normalizePersianText(p.title_fa || p.title || ""),
      rawPrice,
      currency: "IRR",
      isAvailable: isMarketable && rawPrice > 0,
      url,
      providerId: "digikala",
      providerName: "دیجی‌کالا",
      sellerName: variant?.seller?.title ? normalizePersianText(variant.seller.title) : "دیجی‌کالا",
      imageUrl: p.images?.main?.webp_url?.[0] || p.images?.main?.url?.[0],
    };
  });
}

async function searchBasalam(query) {
  const u = new URL("https://search.basalam.com/ai-engine/api/v2.0/product/search");
  u.searchParams.set("from", "0");
  u.searchParams.set("q", query);
  u.searchParams.set("dynamicFacets", "true");
  u.searchParams.set("size", "24");
  u.searchParams.set("adsImpressionDisable", "true");
  const payload = await fetchProviderJson(u.toString(), "https://basalam.com/", "https://basalam.com");
  const products = payload?.products || payload?.data?.products;
  if (!Array.isArray(products)) throw new Error("تغییر ساختار API باسلام");

  return products.map((p, idx) => {
    const rawPrice = Number(p.price ?? 0);
    const outOfStock = p.has_stock === false || p.is_available === false || (typeof p.stock === "number" && p.stock <= 0);
    const url = p.vendor?.identifier && p.id
      ? `https://basalam.com/${encodeURIComponent(p.vendor.identifier)}/product/${encodeURIComponent(p.id)}`
      : `https://basalam.com/p/${encodeURIComponent(p.id ?? idx)}`;
    return {
      id: `basalam:${p.id ?? idx}`,
      title: normalizePersianText(p.name || p.title || ""),
      rawPrice,
      currency: "IRR",
      isAvailable: !outOfStock && rawPrice > 0,
      url,
      providerId: "basalam",
      providerName: "باسلام",
      sellerName: p.vendor?.name ? normalizePersianText(p.vendor.name) : "غرفه باسلام",
      imageUrl: p.photo?.MEDIUM || p.photo?.SMALL || p.photo?.url,
    };
  });
}

async function searchTorob(query) {
  const u = new URL("https://api.torob.com/v4/base-product/search/");
  u.searchParams.set("page", "0");
  u.searchParams.set("sort", "popularity");
  u.searchParams.set("size", "24");
  u.searchParams.set("q", query);
  const payload = await fetchProviderJson(u.toString(), "https://torob.com/", "https://torob.com", 3800);
  const results = payload?.results || payload?.data?.results;
  if (!Array.isArray(results)) throw new Error("تغییر ساختار API ترب");

  return results.map((item, idx) => {
    const rawPrice = Number(item.price ?? item.min_price ?? 0);
    const priceText = normalizePersianText(item.price_text || "");
    const unavailable = item.is_available === false || priceText.includes("ناموجود");
    const webUrl = item.web_client_absolute_url || "";
    const url = webUrl
      ? (webUrl.startsWith("http") ? webUrl : `https://torob.com${webUrl.startsWith("/") ? "" : "/"}${webUrl}`)
      : `https://torob.com/p/${encodeURIComponent(item.random_key || item.prk || idx)}/`;
    return {
      id: `torob:${item.random_key || item.prk || idx}`,
      title: normalizePersianText(item.name1 || item.name2 || item.title || ""),
      rawPrice,
      currency: "IRT",
      isAvailable: !unavailable && rawPrice > 0,
      url,
      providerId: "torob",
      providerName: "ترب",
      sellerName: item.shop_text ? normalizePersianText(item.shop_text) : undefined,
      imageUrl: item.image_url,
    };
  });
}

function validatePrices(rawItems, partQuery) {
  const coreKeywords = buildNormalizedKey(partQuery)
    .split(" ")
    .filter((t) => t.length >= 2 && !PART_STOP_WORDS.has(t));

  const validCounts = { torob: 0, digikala: 0, basalam: 0 };
  let unavailableOrZeroRemoved = 0;
  let duplicatesRemoved = 0;
  const seen = new Set();
  const candidates = [];

  for (const raw of rawItems) {
    if (!raw.isAvailable || !raw.title || !raw.url || !Number.isFinite(raw.rawPrice) || raw.rawPrice <= 0) {
      unavailableOrZeroRemoved += 1;
      continue;
    }
    const priceToman = raw.currency === "IRR" ? Math.round(raw.rawPrice / 10) : Math.round(raw.rawPrice);
    if (priceToman < 5000) {
      unavailableOrZeroRemoved += 1;
      continue;
    }
    if (coreKeywords.length > 0) {
      const lowerTitle = raw.title.replace(/\u200C/g, " ").toLowerCase();
      if (!coreKeywords.some((kw) => lowerTitle.includes(kw))) {
        unavailableOrZeroRemoved += 1;
        continue;
      }
    }
    const key1 = `${raw.providerId}::${raw.url.toLowerCase()}`;
    const key2 = `${raw.providerId}::${raw.title.toLowerCase()}::${priceToman}`;
    if (seen.has(key1) || seen.has(key2)) {
      duplicatesRemoved += 1;
      continue;
    }
    seen.add(key1);
    seen.add(key2);
    candidates.push({
      id: raw.id,
      title: raw.title,
      priceToman,
      originalCurrency: raw.currency,
      originalRawPrice: raw.rawPrice,
      url: raw.url,
      providerId: raw.providerId,
      providerName: raw.providerName,
      sellerName: raw.sellerName,
      imageUrl: raw.imageUrl,
    });
  }

  if (candidates.length === 0) {
    return {
      hasValidPrices: false,
      message: "قیمت معتبر یافت نشد",
      stats: null,
      items: [],
      validCounts,
      filtering: {
        totalRawItems: rawItems.length,
        unavailableOrZeroRemoved,
        duplicatesRemoved,
        outliersRemoved: 0,
        outlierRatioThreshold: 0.35,
      },
    };
  }

  const initialMean = candidates.reduce((s, i) => s + i.priceToman, 0) / candidates.length;
  const cutoff = initialMean * 0.35;
  const cleaned = candidates.filter((i) => i.priceToman >= cutoff);
  const outliersRemoved = candidates.length - cleaned.length;

  if (cleaned.length === 0) {
    return {
      hasValidPrices: false,
      message: "قیمت معتبر یافت نشد",
      stats: null,
      items: [],
      validCounts,
      filtering: {
        totalRawItems: rawItems.length,
        unavailableOrZeroRemoved,
        duplicatesRemoved,
        outliersRemoved,
        outlierRatioThreshold: 0.35,
      },
    };
  }

  cleaned.sort((a, b) => a.priceToman - b.priceToman);
  const avg = Math.round(cleaned.reduce((s, i) => s + i.priceToman, 0) / cleaned.length);
  const mid = Math.floor(cleaned.length / 2);
  const median = cleaned.length % 2 === 1 ? cleaned[mid].priceToman : Math.round((cleaned[mid - 1].priceToman + cleaned[mid].priceToman) / 2);

  const items = cleaned.map((item) => {
    validCounts[item.providerId] = (validCounts[item.providerId] || 0) + 1;
    return {
      ...item,
      deviationFromAveragePercent: avg > 0 ? Math.round(((item.priceToman - avg) / avg) * 100) : 0,
    };
  });

  return {
    hasValidPrices: true,
    message: `${items.length} قیمت معتبر پس از اعتبارسنجی یافت شد`,
    stats: {
      minPriceToman: cleaned[0].priceToman,
      averagePriceToman: avg,
      maxPriceToman: cleaned[cleaned.length - 1].priceToman,
      medianPriceToman: median,
      initialMeanBeforeOutliersToman: Math.round(initialMean),
      outlierThresholdToman: Math.round(cutoff),
      validCount: items.length,
    },
    items,
    validCounts,
    filtering: {
      totalRawItems: rawItems.length,
      unavailableOrZeroRemoved,
      duplicatesRemoved,
      outliersRemoved,
      outlierRatioThreshold: 0.35,
    },
  };
}

const memoryCache = new Map();
const TTL_MS = 30 * 60 * 1000;

export default {
  async fetch(request) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    if (url.pathname === "/" && !url.searchParams.has("q")) {
      return Response.json(
        { ok: true, service: "yadak-nerkh-worker", status: "ready" },
        { headers: CORS_HEADERS }
      );
    }

    const part = normalizePersianText(url.searchParams.get("q") || "");
    const car = normalizePersianText(url.searchParams.get("car") || "");
    const brand = normalizePersianText(url.searchParams.get("brand") || "");
    const refresh = url.searchParams.get("refresh") === "1";

    if (!part || part.length < 2) {
      return Response.json(
        { ok: false, error: "لطفاً نام قطعه یدکی را وارد کنید (حداقل ۲ حرف)." },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const combined = buildSearchQuery(part, car, brand);
    const cacheKey = buildNormalizedKey(combined);
    const now = Date.now();

    if (!refresh && memoryCache.has(cacheKey)) {
      const entry = memoryCache.get(cacheKey);
      if (now < entry.expiresAt) {
        return Response.json(
          {
            ...entry.payload,
            query: { part, car, brand, combined },
            cache: {
              hit: true,
              cachedAt: new Date(entry.cachedAt).toISOString(),
              expiresAt: new Date(entry.expiresAt).toISOString(),
              remainingSeconds: Math.ceil((entry.expiresAt - now) / 1000),
              ttlMinutes: 30,
            },
          },
          { headers: { ...CORS_HEADERS, "X-Price-Cache": "HIT" } }
        );
      }
      memoryCache.delete(cacheKey);
    }

    const providers = [
      { id: "digikala", name: "دیجی‌کالا", fn: searchDigikala },
      { id: "basalam", name: "باسلام", fn: searchBasalam },
      { id: "torob", name: "ترب", fn: searchTorob },
    ];

    const settled = await Promise.allSettled(
      providers.map(async (p) => {
        const t0 = Date.now();
        try {
          const items = await p.fn(combined);
          return {
            items,
            report: {
              providerId: p.id,
              providerName: p.name,
              status: items.length > 0 ? "ok" : "empty",
              rawCount: items.length,
              validCount: items.length,
              durationMs: Date.now() - t0,
              message: items.length > 0 ? `${items.length} کالا دریافت شد` : "کالایی یافت نشد",
            },
          };
        } catch (err) {
          return {
            items: [],
            report: {
              providerId: p.id,
              providerName: p.name,
              status: "error",
              rawCount: 0,
              validCount: 0,
              durationMs: Date.now() - t0,
              message: err?.message || "عدم پاسخ‌گویی منبع",
            },
          };
        }
      })
    );

    const rawItems = [];
    const reports = [];
    for (const r of settled) {
      if (r.status === "fulfilled") {
        rawItems.push(...r.value.items);
        reports.push(r.value.report);
      }
    }

    const analysis = validatePrices(rawItems, part);
    const reconciledReports = reports.map((rep) => {
      if (rep.status === "error") return rep;
      const valid = analysis.validCounts[rep.providerId] || 0;
      return {
        ...rep,
        status: valid > 0 ? "ok" : "empty",
        validCount: valid,
        message: valid > 0 ? `${valid} قیمت معتبر` : "قیمت معتبری پس از فیلتر یافت نشد",
      };
    });

    const nowIso = new Date(now).toISOString();
    const basePayload = {
      ok: true,
      query: { part, car, brand, combined },
      hasValidPrices: analysis.hasValidPrices,
      message: analysis.message,
      stats: analysis.stats,
      items: analysis.items,
      filtering: analysis.filtering,
      providers: reconciledReports,
      fetchedAt: nowIso,
    };

    const atLeastOneOk = reconciledReports.some((r) => r.status === "ok" || r.status === "empty");
    if (atLeastOneOk) {
      memoryCache.set(cacheKey, {
        payload: basePayload,
        cachedAt: now,
        expiresAt: now + TTL_MS,
      });
    }

    return Response.json(
      {
        ...basePayload,
        cache: {
          hit: false,
          cachedAt: nowIso,
          expiresAt: new Date(now + (atLeastOneOk ? TTL_MS : 0)).toISOString(),
          remainingSeconds: atLeastOneOk ? 1800 : 0,
          ttlMinutes: 30,
        },
      },
      { headers: { ...CORS_HEADERS, "X-Price-Cache": "MISS" } }
    );
  },
};
