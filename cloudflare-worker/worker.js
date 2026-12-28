// Yadak Nerkh Cloudflare Worker v2 (Mobile Copy-Paste Safe, Strict Two-Sided Outlier Engine)

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
};

const DIGIT_MAP = {
  "\u06F0": "0", "\u06F1": "1", "\u06F2": "2", "\u06F3": "3", "\u06F4": "4",
  "\u06F5": "5", "\u06F6": "6", "\u06F7": "7", "\u06F8": "8", "\u06F9": "9",
  "\u0660": "0", "\u0661": "1", "\u0662": "2", "\u0663": "3", "\u0664": "4",
  "\u0665": "5", "\u0666": "6", "\u0667": "7", "\u0668": "8", "\u0669": "9",
};

const KNOWN_VEHICLE_KEYWORDS = [
  "پراید", "تیبا", "کوییک", "ساینا", "شاهین", "پژو", "405", "206", "207",
  "پارس", "سمند", "سورن", "دنا", "رانا", "تارا", "ال 90", "ال90", "تندر",
  "نیسان", "زامیاد", "پیکان", "ام وی ام", "mvm", "جک", "چانگان", "برلیانس", "مزدا",
];

const PART_STOP_WORDS = new Set([
  "و", "یا", "به", "از", "با", "برای", "در", "جلو", "عقب", "چپ", "راست",
  "بالا", "پایین", "کامل", "تکی", "تک", "عدد", "مدل", "طرح", "نوع",
  "مناسب", "مخصوص", "خودرو", "ماشین", "اتومبیل", "اصلی", "اورجینال", "شرکتی", "متفرقه",
]);

const ACCESSORY_PREFIX_WORDS = [
  "گردگیر", "خار", "واشر", "پین", "پیچ", "مهره", "بست", "اورینگ",
  "کاسه نمد", "قاب", "روکش", "برچسب", "سوکت", "فیش",
];

const BULK_PATTERNS = [
  "کارتن", "عمده", "بسته 10", "بسته 5", "بسته 6", "بسته 12",
  "10 عددی", "10عدد", "6 عددی", "12 عددی", "پک کامل تعمیرگاه",
];

const PART_SYNONYM_GROUPS = [
  ["دوشاخ", "دوشاخه", "دو شاخ", "دو شاخه"],
  ["لنت", "لنت ترمز"],
  ["پلوس", "سرپلوس"],
  ["کمک", "کمک فنر"],
  ["تسمه تایم", "تسمه تایمینگ"],
  ["استارت", "استارتر"],
  ["دینام", "آلترناتور"],
];

const VEHICLE_ALIASES = {
  "پراید": ["پراید", "131", "132", "111", "صبا", "نسیم", "سایپا 151"],
  "پژو 405": ["405", "پژو 405", "xu7", "glx", "slx"],
  "405": ["405", "پژو 405", "xu7"],
  "پژو 206": ["206", "پژو 206"],
  "206": ["206", "پژو 206"],
  "پژو 207": ["207", "پژو 207"],
  "207": ["207", "پژو 207"],
  "پژو پارس": ["پارس", "پرشیا"],
  "پارس": ["پارس", "پرشیا"],
  "سمند": ["سمند", "سورن", "ef7", "lx"],
  "تیبا": ["تیبا", "تیبا 2", "تیبا2"],
  "کوییک": ["کوییک", "کوئیک"],
  "ساینا": ["ساینا"],
  "شاهین": ["شاهین"],
  "دنا": ["دنا"],
  "رانا": ["رانا"],
  "تارا": ["تارا"],
  "ال 90": ["ال 90", "ال90", "تندر", "تندر 90", "تندر90", "l90"],
  "ال90": ["ال 90", "ال90", "تندر", "تندر 90", "تندر90", "l90"],
  "تندر": ["ال 90", "ال90", "تندر", "تندر 90", "تندر90", "l90"],
  "نیسان": ["نیسان", "زامیاد"],
  "زامیاد": ["نیسان", "زامیاد"],
  "پیکان": ["پیکان", "آردی", "روآ"],
};

const NISSAN_SUV_EXCLUSIONS = [
  "قشقایی", "ماکسیما", "مورانو", "ایکستریل", "ایکس تریل",
  "جوک", "تیانا", "رونیز", "سرانزا", "پیکاپ", "سانی", "آلتیما",
];

const RX_DIGITS = new RegExp("[\\u06F0-\\u06F9\\u0660-\\u0669]", "g");
const RX_YEH = new RegExp("[\\u064A\\u0649\\uFEF1-\\uFEF4]", "g");
const RX_KAF = new RegExp("[\\u0643\\u06AA\\uFED9-\\uFEDC]", "g");
const RX_DIACRITICS = new RegExp("[\\u0640\\u064B-\\u0653\\u0670\\u200B\\u200D\\uFEFF]", "g");
const RX_ZWNJ = new RegExp("\\u200C+", "g");
const RX_SPACES = new RegExp("\\s+", "g");
const RX_PUNCT = new RegExp("[()،,\\-_/]", "g");

function normalizePersianText(input) {
  if (!input) return "";
  return String(input)
    .replace(RX_DIGITS, (ch) => DIGIT_MAP[ch] ?? ch)
    .replace(RX_YEH, "\u06CC")
    .replace(RX_KAF, "\u06A9")
    .replace(RX_DIACRITICS, "")
    .replace(RX_ZWNJ, "\u200C")
    .replace(RX_SPACES, " ")
    .trim();
}

function buildNormalizedKey(query) {
  return normalizePersianText(query)
    .replaceAll("\u200C", " ")
    .replace(RX_SPACES, " ")
    .trim()
    .toLowerCase();
}

function detectVehicleInText(text) {
  const padded = ` ${buildNormalizedKey(text)} `;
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
  const base = np.replaceAll("\u200C", " ").toLowerCase();
  const segments = [np];

  if (nc) {
    const cc = nc.replaceAll("\u200C", " ").toLowerCase();
    if (!detectVehicleInText(np) && !base.includes(cc)) {
      segments.push(nc);
    }
  }
  if (nb) {
    const cb = nb.replaceAll("\u200C", " ").toLowerCase();
    const joined = segments.join(" ").replaceAll("\u200C", " ").toLowerCase();
    if (!joined.includes(cb)) {
      segments.push(nb);
    }
  }
  return segments.join(" ").replace(RX_SPACES, " ").trim();
}

function sanitizeError(msg) {
  const s = String(msg || "");
  if (s.includes("Too many redirects") || s.includes("redirect")) {
    return "محدودیت ریدایرکت فایروال منبع";
  }
  if (s.includes("<!DOCTYPE") || s.includes("<html") || s.includes("JSON")) {
    return "محدودیت فایروال منبع";
  }
  if (s.includes("403") || s.includes("429") || s.includes("490")) {
    return "محدودیت فایروال منبع برای IP ابری";
  }
  if (s.includes("abort") || s.includes("Timeout")) {
    return "عدم پاسخ‌گویی در زمان مجاز";
  }
  return s.length > 48 ? `${s.slice(0, 45)}…` : (s || "عدم پاسخ‌گویی منبع");
}

async function fetchProviderJson(url, referer, origin, timeoutMs = 4200) {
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
      throw new Error(res.status === 403 || res.status === 429 ? "محدودیت فایروال منبع" : `کد خطا ${res.status}`);
    }
    const text = await res.text();
    const trimmed = text.trimStart();
    if (!trimmed || trimmed.startsWith("<")) {
      throw new Error("محدودیت فایروال منبع");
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
  if (!Array.isArray(products)) throw new Error("تغییر ساختار دیجی‌کالا");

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
  if (!Array.isArray(products)) throw new Error("تغییر ساختار باسلام");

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
  const payload = await fetchProviderJson(u.toString(), "https://torob.com/", "https://torob.com", 3500);
  const results = payload?.results || payload?.data?.results;
  if (!Array.isArray(results)) throw new Error("تغییر ساختار ترب");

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

function medianSorted(arr) {
  if (!arr.length) return 0;
  const m = Math.floor(arr.length / 2);
  return arr.length % 2 === 1 ? arr[m] : Math.round((arr[m - 1] + arr[m]) / 2);
}

function percentileSorted(arr, p) {
  if (!arr.length) return 0;
  if (arr.length === 1) return arr[0];
  const idx = (arr.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return lo === hi ? arr[lo] : arr[lo] + (arr[hi] - arr[lo]) * (idx - lo);
}

function matchesKeywordOrSynonym(cleanTitle, keyword) {
  if (cleanTitle.includes(keyword)) return true;
  for (const group of PART_SYNONYM_GROUPS) {
    if (group.includes(keyword)) {
      return group.some((syn) => cleanTitle.includes(syn));
    }
  }
  return false;
}

function matchesTargetVehicle(cleanTitle, targetCar, rawQueryClean) {
  const cleanCar = targetCar.replaceAll("\u200C", " ").trim().toLowerCase();
  const aliases = VEHICLE_ALIASES[cleanCar] || [cleanCar];
  if (!aliases.some((a) => cleanTitle.includes(a.toLowerCase()))) {
    return false;
  }
  if (
    (cleanCar === "نیسان" || cleanCar === "زامیاد") &&
    !NISSAN_SUV_EXCLUSIONS.some((ex) => rawQueryClean.includes(ex))
  ) {
    if (NISSAN_SUV_EXCLUSIONS.some((ex) => cleanTitle.includes(ex))) {
      return false;
    }
  }
  return true;
}

function validatePrices(rawItems, partQuery, carFilter) {
  const rawQueryClean = buildNormalizedKey(partQuery);
  const detectedCarFromQuery = detectVehicleInText(partQuery);
  const targetCar = (carFilter && normalizePersianText(carFilter)) || detectedCarFromQuery || null;
  const carTokensToStrip = new Set(
    detectedCarFromQuery ? detectedCarFromQuery.toLowerCase().split(" ") : []
  );

  const coreKeywords = rawQueryClean
    .split(" ")
    .filter((t) => t.length >= 2 && !PART_STOP_WORDS.has(t) && !carTokensToStrip.has(t));

  const validCounts = { torob: 0, digikala: 0, basalam: 0 };
  let unavailableOrZeroRemoved = 0;
  let duplicatesRemoved = 0;
  let accessoryOutliersRemoved = 0;
  const seen = new Set();
  const candidates = [];

  for (const raw of rawItems) {
    if (!raw.isAvailable || !raw.title || !raw.url || !Number.isFinite(raw.rawPrice) || raw.rawPrice <= 0) {
      unavailableOrZeroRemoved += 1;
      continue;
    }
    const priceToman = raw.currency === "IRR" ? Math.round(raw.rawPrice / 10) : Math.round(raw.rawPrice);
    if (priceToman < 10000) {
      unavailableOrZeroRemoved += 1;
      continue;
    }

    const cleanTitle = raw.title.replaceAll("\u200C", " ").replace(RX_PUNCT, " ").replace(RX_SPACES, " ").trim().toLowerCase();

    const isAccessoryPrefix = ACCESSORY_PREFIX_WORDS.some(
      (acc) => !rawQueryClean.includes(acc) && cleanTitle.startsWith(`${acc} `)
    );
    if (isAccessoryPrefix) {
      accessoryOutliersRemoved += 1;
      continue;
    }

    if (BULK_PATTERNS.some((pat) => cleanTitle.includes(pat))) {
      unavailableOrZeroRemoved += 1;
      continue;
    }

    if (coreKeywords.length > 0) {
      const matched = coreKeywords.filter((kw) => matchesKeywordOrSynonym(cleanTitle, kw)).length;
      const required = coreKeywords.length <= 2 ? coreKeywords.length : Math.ceil(coreKeywords.length * 0.67);
      if (matched < required) {
        unavailableOrZeroRemoved += 1;
        continue;
      }
    }

    if (targetCar) {
      if (!matchesTargetVehicle(cleanTitle, targetCar, rawQueryClean)) {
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
        outliersRemoved: accessoryOutliersRemoved,
        outlierRatioThreshold: 0.35,
      },
    };
  }

  candidates.sort((a, b) => a.priceToman - b.priceToman);
  const initialPrices = candidates.map((c) => c.priceToman);
  const initialMean = initialPrices.reduce((s, p) => s + p, 0) / initialPrices.length;
  const initMed = medianSorted(initialPrices);
  const q1 = percentileSorted(initialPrices, 0.25);
  const q3 = percentileSorted(initialPrices, 0.75);
  const upperCap = candidates.length >= 3 ? Math.max(initMed * 2.35, q3 + 1.5 * Math.max(0, q3 - q1)) : Infinity;

  const withoutUpper = candidates.filter((i) => i.priceToman <= upperCap);
  const baseList = withoutUpper.length > 0 ? withoutUpper : candidates;
  const realisticMean = baseList.reduce((s, i) => s + i.priceToman, 0) / baseList.length;
  const lowerCutoff = Math.max(realisticMean * 0.35, initMed * 0.35);

  const cleaned = baseList.filter((i) => i.priceToman >= lowerCutoff);
  const outliersRemoved = accessoryOutliersRemoved + (candidates.length - cleaned.length);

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
  const finalPrices = cleaned.map((c) => c.priceToman);
  const median = medianSorted(finalPrices);
  const avgSlice = finalPrices.length >= 5 ? finalPrices.slice(1, -1) : finalPrices;
  const avg = Math.round(avgSlice.reduce((s, p) => s + p, 0) / avgSlice.length);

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
      minPriceToman: finalPrices[0],
      averagePriceToman: avg,
      maxPriceToman: finalPrices[finalPrices.length - 1],
      medianPriceToman: median,
      initialMeanBeforeOutliersToman: Math.round(initialMean),
      outlierThresholdToman: Math.round(lowerCutoff),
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

const workerHandler = {
  async fetch(request) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    if (url.pathname === "/" && !url.searchParams.has("q")) {
      return Response.json(
        { ok: true, service: "yadak-nerkh-worker-v2", status: "ready" },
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
              message: sanitizeError(err?.message),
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

    const analysis = validatePrices(rawItems, part, car);
    const reconciledReports = reports.map((rep) => {
      if (rep.status === "error") return rep;
      const valid = analysis.validCounts[rep.providerId] || 0;
      return {
        ...rep,
        status: valid > 0 ? "ok" : "empty",
        validCount: valid,
        message: valid > 0 ? `${valid} قیمت معتبر` : "کالای مرتبط نبود",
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

export default workerHandler;
