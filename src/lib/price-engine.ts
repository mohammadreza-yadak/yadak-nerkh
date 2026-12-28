import {
  buildNormalizedCacheKey,
  detectVehicleInPartText,
  normalizePersianText,
} from "./persian";
import type {
  CurrencyCode,
  MarketPriceStats,
  ProviderId,
  ProviderReport,
  RawProviderItem,
  ValidatedProductItem,
} from "./providers/types";

export const OUTLIER_MEAN_RATIO_THRESHOLD = 0.35;
export const MIN_REAL_PART_PRICE_TOMAN = 10000;

export const NO_VALID_PRICE_MESSAGE = "قیمت معتبر یافت نشد";

const PART_STOP_WORDS = new Set([
  "و",
  "یا",
  "به",
  "از",
  "با",
  "برای",
  "در",
  "جلو",
  "عقب",
  "چپ",
  "راست",
  "بالا",
  "پایین",
  "کامل",
  "تکی",
  "تک",
  "عدد",
  "مدل",
  "طرح",
  "نوع",
  "مناسب",
  "مخصوص",
  "خودرو",
  "ماشین",
  "اتومبیل",
  "اصلی",
  "اورجینال",
  "شرکتی",
  "متفرقه",
]);

/**
 * پیشوندهای لوازم جانبی کوچک که اگر کاربر خودش نخواسته باشد، باید از نتایج قطعه اصلی حذف شوند.
 * مثلاً وقتی کاربر «دوشاخ کلاچ نیسان» می‌خواهد، «گردگیر دوشاخ کلاچ نیسان» یا «خار دوشاخ کلاچ» نباید کمترین قیمت را خراب کند!
 */
const ACCESSORY_PREFIX_WORDS = [
  "گردگیر",
  "خار",
  "واشر",
  "پین",
  "پیچ",
  "مهره",
  "بست",
  "اورینگ",
  "کاسه نمد",
  "قاب",
  "روکش",
  "برچسب",
  "سوکت",
  "فیش",
];

/**
 * کلمات کلیدی که نشان‌دهنده بسته عمده، کارتن، یا کیت چندتایی گران‌قیمت هستند
 */
const BULK_OR_BUNDLE_PATTERNS = [
  "کارتن",
  "عمده",
  "بسته 10",
  "بسته ۱۰",
  "بسته 5",
  "بسته ۵",
  "بسته 6",
  "بسته ۶",
  "بسته 12",
  "بسته ۱۲",
  "10 عددی",
  "10عدد",
  "6 عددی",
  "12 عددی",
  "پک کامل تعمیرگاه",
];

/**
 * گروه‌های هم‌ارز املایی در بازار لوازم یدکی ایران (مثلاً دوشاخ = دوشاخه = دو شاخ)
 */
const PART_SYNONYM_GROUPS: readonly (readonly string[])[] = [
  ["دوشاخ", "دوشاخه", "دو شاخ", "دو شاخه"],
  ["لنت", "لنت ترمز"],
  ["پلوس", "سرپلوس"],
  ["کمک", "کمک فنر"],
  ["تسمه تایم", "تسمه تایمینگ"],
  ["استارت", "استارتر"],
  ["دینام", "آلترناتور"],
];

/**
 * مترادف‌های نام خودروها در بازار ایران
 */
const VEHICLE_ALIASES: Record<string, readonly string[]> = {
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

/**
 * خودروهای خارجی همنام با «نیسان وانت زامیاد» که نباید در استعلام نیسان وانت قاطی شوند
 */
const NISSAN_SUV_EXCLUSIONS = [
  "قشقایی",
  "ماکسیما",
  "مورانو",
  "ایکستریل",
  "ایکس تریل",
  "جوک",
  "تیانا",
  "رونیز",
  "سرانزا",
  "پیکاپ",
  "سانی",
  "آلتیما",
];

/**
 * پاک‌سازی پیام وضعیت منبع تا هرگز متن HTML خام یا خطای چندخطی باعث بهم‌ریختگی UI موبایل نشود
 */
export function sanitizeProviderMessage(rawMessage: string): string {
  if (!rawMessage) return "خطا در ارتباط";
  const clean = normalizePersianText(rawMessage);
  if (
    clean.includes("Too many redirects") ||
    clean.includes("redirect")
  ) {
    return "محدودیت ریدایرکت فایروال منبع";
  }
  if (
    clean.includes("<!DOCTYPE") ||
    clean.includes("<html") ||
    clean.includes("<head") ||
    clean.includes("Unexpected token") ||
    clean.includes("JSON")
  ) {
    return "پاسخ نامعتبر از فایروال منبع";
  }
  if (clean.includes("403") || clean.includes("429") || clean.includes("490")) {
    return "محدودیت فایروال منبع برای IP ابری";
  }
  if (
    clean.includes("Timeout") ||
    clean.includes("abort") ||
    clean.includes("کندی")
  ) {
    return "عدم پاسخ‌گویی در زمان مجاز";
  }
  if (clean.length > 48) {
    return `${clean.slice(0, 45)}…`;
  }
  return clean;
}

/**
 * استخراج کلمات کلیدی اصلی نام قطعه (بدون نام خودرو و بدون حروف اضافه)
 */
export function extractCorePartKeywords(partQuery?: string): string[] {
  if (!partQuery) return [];
  const clean = buildNormalizedCacheKey(partQuery);
  if (!clean) return [];

  const detectedCar = detectVehicleInPartText(clean);
  const carParts = new Set(
    detectedCar ? detectedCar.toLowerCase().split(" ") : []
  );

  const tokens = clean
    .split(" ")
    .map((t) => t.trim())
    .filter(
      (t) =>
        t.length >= 2 &&
        !PART_STOP_WORDS.has(t) &&
        !carParts.has(t)
    );

  return Array.from(new Set(tokens));
}

function matchesKeywordOrSynonym(title: string, keyword: string): boolean {
  if (title.includes(keyword)) return true;
  for (const group of PART_SYNONYM_GROUPS) {
    if (group.includes(keyword)) {
      return group.some((syn) => title.includes(syn));
    }
  }
  return false;
}

function titleMatchesTargetVehicle(
  comparableTitle: string,
  targetVehicle: string,
  rawQueryClean: string
): boolean {
  const cleanCar = targetVehicle.replace(/\u200C/g, " ").trim().toLowerCase();
  const aliases = VEHICLE_ALIASES[cleanCar] ?? [cleanCar];

  const hasVehicleAlias = aliases.some((alias) =>
    comparableTitle.includes(alias.toLowerCase())
  );
  if (!hasVehicleAlias) {
    return false;
  }

  // جلوگیری از ورود قطعات شاسی‌بلند نیسان قشقایی/ماکسیما هنگام جستجوی نیسان وانت ایران
  if (
    (cleanCar === "نیسان" || cleanCar === "زامیاد") &&
    !NISSAN_SUV_EXCLUSIONS.some((ex) => rawQueryClean.includes(ex))
  ) {
    if (NISSAN_SUV_EXCLUSIONS.some((ex) => comparableTitle.includes(ex))) {
      return false;
    }
  }

  return true;
}

export function isAccessoryPrefixTitle(
  normalizedTitle: string,
  rawPartQuery?: string
): boolean {
  if (!rawPartQuery) return false;
  const comparableTitle = normalizedTitle
    .replace(/\u200C/g, " ")
    .replace(/[()،,\-_/]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  const rawQueryClean = buildNormalizedCacheKey(rawPartQuery);

  for (const acc of ACCESSORY_PREFIX_WORDS) {
    if (!rawQueryClean.includes(acc)) {
      if (comparableTitle.startsWith(`${acc} `)) {
        return true;
      }
    }
  }
  return false;
}

export function doesTitleMatchQueryStrictly(
  normalizedTitle: string,
  corePartKeywords: string[],
  targetVehicle?: string | null,
  rawPartQuery?: string
): boolean {
  const comparableTitle = normalizedTitle
    .replace(/\u200C/g, " ")
    .replace(/[()،,\-_/]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

  const rawQueryClean = buildNormalizedCacheKey(rawPartQuery ?? "");

  // ۱. حذف بسته‌های عمده/کارتنی
  if (BULK_OR_BUNDLE_PATTERNS.some((pat) => comparableTitle.includes(pat))) {
    return false;
  }

  // ۳. بررسی تطابق کلمات اصلی قطعه با هم‌ارزی املایی (دوشاخ == دوشاخه)
  if (corePartKeywords.length > 0) {
    const matchedCount = corePartKeywords.filter((kw) =>
      matchesKeywordOrSynonym(comparableTitle, kw)
    ).length;

    const requiredMatches =
      corePartKeywords.length <= 2
        ? corePartKeywords.length
        : Math.ceil(corePartKeywords.length * 0.67);

    if (matchedCount < requiredMatches) {
      return false;
    }
  }

  // ۴. الزام حضور نام خودرو در عنوان کالا (اگر کاربر خودرو مشخص کرده باشد)
  if (targetVehicle) {
    if (!titleMatchesTargetVehicle(comparableTitle, targetVehicle, rawQueryClean)) {
      return false;
    }
  }

  return true;
}

/**
 * تبدیل دقیق واحد پول به تومان:
 * - ریال (IRR) -> تقسیم بر ۱۰
 * - تومان (IRT) -> بدون تغییر واحد
 */
export function convertToToman(
  rawPrice: number,
  currency: CurrencyCode
): number {
  if (!Number.isFinite(rawPrice) || rawPrice <= 0) {
    return 0;
  }
  if (currency === "IRR") {
    return Math.round(rawPrice / 10);
  }
  return Math.round(rawPrice);
}

function computeMedianSorted(sortedPrices: number[]): number {
  const len = sortedPrices.length;
  if (len === 0) return 0;
  const mid = Math.floor(len / 2);
  return len % 2 === 1
    ? sortedPrices[mid]
    : Math.round((sortedPrices[mid - 1] + sortedPrices[mid]) / 2);
}

function computePercentileSorted(sortedPrices: number[], p: number): number {
  if (sortedPrices.length === 0) return 0;
  if (sortedPrices.length === 1) return sortedPrices[0];
  const idx = (sortedPrices.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sortedPrices[lo];
  return sortedPrices[lo] + (sortedPrices[hi] - sortedPrices[lo]) * (idx - lo);
}

export interface PriceValidationResult {
  hasValidPrices: boolean;
  message: string;
  stats: MarketPriceStats | null;
  items: ValidatedProductItem[];
  validCountsByProvider: Record<ProviderId, number>;
  filtering: {
    totalRawItems: number;
    unavailableOrZeroRemoved: number;
    duplicatesRemoved: number;
    outliersRemoved: number;
    outlierRatioThreshold: number;
  };
}

interface CandidateItem {
  id: string;
  title: string;
  priceToman: number;
  originalCurrency: CurrencyCode;
  originalRawPrice: number;
  url: string;
  providerId: ProviderId;
  providerName: string;
  sellerName?: string;
  imageUrl?: string;
}

const UNAVAILABLE_TITLE_PATTERNS = [
  "ناموجود",
  "توقف تولید",
  "غیر قابل فروش",
];

/**
 * لایه ضدخطا و اعتبارسنجی دوطرفه قیمت:
 * ۱. نرمال‌سازی عنوان فارسی و تطبیق سخت‌گیرانه تمام کلمات اصلی قطعه + خودرو + حذف لوازم فرعی (گردگیر/خار/...)
 * ۲. حذف کالاهای ناموجود، بدون قیمت، قیمت صفر یا آگهی‌های صوری زیر ۱۰٬۰۰۰ تومان
 * ۳. تبدیل دقیق ریال به تومان (÷۱۰)
 * ۴. حذف رکوردهای تکراری
 * ۵. حذف دوطرفه قیمت‌های پرت (Outlier):
 *    - کف قیمت: حذف قیمت‌های کمتر از ۳۵٪ میانگین یا ۳۵٪ میانه
 *    - سقف قیمت: حذف قیمت‌های پرت بالا (بیش از ۲.۳ برابر میانه بازار و خارج از Q3 + 1.5*IQR)
 * ۶. قانون عدم خطا: در صورت نبود قیمت معتبر، هیچ عددی ساخته نمی‌شود.
 */
export function validateAndAnalyzePrices(
  rawItems: RawProviderItem[],
  partQueryForRelevance?: string,
  carFilter?: string
): PriceValidationResult {
  const validCountsByProvider: Record<ProviderId, number> = {
    torob: 0,
    digikala: 0,
    basalam: 0,
  };

  const coreKeywords = extractCorePartKeywords(partQueryForRelevance);
  const targetVehicle =
    (carFilter && normalizePersianText(carFilter)) ||
    (partQueryForRelevance && detectVehicleInPartText(partQueryForRelevance)) ||
    null;

  const totalRawItems = rawItems.length;
  let unavailableOrZeroRemoved = 0;
  let duplicatesRemoved = 0;
  let accessoryOutliersRemoved = 0;

  const candidates: CandidateItem[] = [];
  const seenKeys = new Set<string>();

  for (const raw of rawItems) {
    const normalizedTitle = normalizePersianText(raw.title || "");

    const hasUnavailableTitle = UNAVAILABLE_TITLE_PATTERNS.some((marker) =>
      normalizedTitle.includes(marker)
    );

    if (
      !raw.isAvailable ||
      hasUnavailableTitle ||
      !normalizedTitle ||
      !raw.url ||
      typeof raw.rawPrice !== "number" ||
      !Number.isFinite(raw.rawPrice) ||
      raw.rawPrice <= 0
    ) {
      unavailableOrZeroRemoved += 1;
      continue;
    }

    const priceToman = convertToToman(raw.rawPrice, raw.currency);
    if (priceToman < MIN_REAL_PART_PRICE_TOMAN) {
      unavailableOrZeroRemoved += 1;
      continue;
    }

    if (isAccessoryPrefixTitle(normalizedTitle, partQueryForRelevance)) {
      accessoryOutliersRemoved += 1;
      continue;
    }

    if (
      !doesTitleMatchQueryStrictly(
        normalizedTitle,
        coreKeywords,
        targetVehicle,
        partQueryForRelevance
      )
    ) {
      unavailableOrZeroRemoved += 1;
      continue;
    }

    const dedupeKey = `${raw.providerId}::${raw.url.trim().toLowerCase()}`;
    const titlePriceKey = `${raw.providerId}::${normalizedTitle.toLowerCase()}::${priceToman}`;
    if (seenKeys.has(dedupeKey) || seenKeys.has(titlePriceKey)) {
      duplicatesRemoved += 1;
      continue;
    }
    seenKeys.add(dedupeKey);
    seenKeys.add(titlePriceKey);

    candidates.push({
      id: raw.id,
      title: normalizedTitle,
      priceToman,
      originalCurrency: raw.currency,
      originalRawPrice: raw.rawPrice,
      url: raw.url.trim(),
      providerId: raw.providerId,
      providerName: raw.providerName,
      sellerName: raw.sellerName
        ? normalizePersianText(raw.sellerName)
        : undefined,
      imageUrl: raw.imageUrl,
    });
  }

  if (candidates.length === 0) {
    return {
      hasValidPrices: false,
      message: NO_VALID_PRICE_MESSAGE,
      stats: null,
      items: [],
      validCountsByProvider,
      filtering: {
        totalRawItems,
        unavailableOrZeroRemoved,
        duplicatesRemoved,
        outliersRemoved: accessoryOutliersRemoved,
        outlierRatioThreshold: OUTLIER_MEAN_RATIO_THRESHOLD,
      },
    };
  }

  candidates.sort((a, b) => a.priceToman - b.priceToman);
  const initialPrices = candidates.map((c) => c.priceToman);
  const initialSum = initialPrices.reduce((sum, p) => sum + p, 0);
  const initialMeanExact = initialSum / candidates.length;
  const initialMedian = computeMedianSorted(initialPrices);

  const q1 = computePercentileSorted(initialPrices, 0.25);
  const q3 = computePercentileSorted(initialPrices, 0.75);
  const iqr = Math.max(0, q3 - q1);

  const upperOutlierCap =
    candidates.length >= 3
      ? Math.max(initialMedian * 2.35, q3 + 1.5 * iqr)
      : Number.POSITIVE_INFINITY;

  const withoutUpperOutliers = candidates.filter(
    (item) => item.priceToman <= upperOutlierCap
  );
  const baseForMean =
    withoutUpperOutliers.length > 0 ? withoutUpperOutliers : candidates;
  const realisticMean =
    baseForMean.reduce((s, i) => s + i.priceToman, 0) / baseForMean.length;

  const lowerOutlierCutoff = Math.max(
    realisticMean * OUTLIER_MEAN_RATIO_THRESHOLD,
    initialMedian * OUTLIER_MEAN_RATIO_THRESHOLD
  );

  const cleanedCandidates = baseForMean.filter(
    (item) => item.priceToman >= lowerOutlierCutoff
  );

  const outliersRemoved =
    accessoryOutliersRemoved + (candidates.length - cleanedCandidates.length);

  if (cleanedCandidates.length === 0) {
    return {
      hasValidPrices: false,
      message: NO_VALID_PRICE_MESSAGE,
      stats: null,
      items: [],
      validCountsByProvider,
      filtering: {
        totalRawItems,
        unavailableOrZeroRemoved,
        duplicatesRemoved,
        outliersRemoved,
        outlierRatioThreshold: OUTLIER_MEAN_RATIO_THRESHOLD,
      },
    };
  }

  cleanedCandidates.sort((a, b) => a.priceToman - b.priceToman);
  const finalPrices = cleanedCandidates.map((c) => c.priceToman);

  const minPriceToman = finalPrices[0];
  const maxPriceToman = finalPrices[finalPrices.length - 1];
  const medianPriceToman = computeMedianSorted(finalPrices);

  let averagePriceToman: number;
  if (finalPrices.length >= 5) {
    const trimmed = finalPrices.slice(1, -1);
    averagePriceToman = Math.round(
      trimmed.reduce((s, p) => s + p, 0) / trimmed.length
    );
  } else {
    averagePriceToman = Math.round(
      finalPrices.reduce((s, p) => s + p, 0) / finalPrices.length
    );
  }

  const validatedItems: ValidatedProductItem[] = cleanedCandidates.map(
    (item) => {
      validCountsByProvider[item.providerId] =
        (validCountsByProvider[item.providerId] ?? 0) + 1;

      const deviationFromAveragePercent =
        averagePriceToman > 0
          ? Math.round(
              ((item.priceToman - averagePriceToman) / averagePriceToman) * 100
            )
          : 0;

      return {
        ...item,
        deviationFromAveragePercent,
      };
    }
  );

  return {
    hasValidPrices: true,
    message: `${validatedItems.length} قیمت معتبر پس از اعتبارسنجی یافت شد`,
    stats: {
      minPriceToman,
      averagePriceToman,
      maxPriceToman,
      medianPriceToman,
      initialMeanBeforeOutliersToman: Math.round(initialMeanExact),
      outlierThresholdToman: Math.round(lowerOutlierCutoff),
      validCount: validatedItems.length,
    },
    items: validatedItems,
    validCountsByProvider,
    filtering: {
      totalRawItems,
      unavailableOrZeroRemoved,
      duplicatesRemoved,
      outliersRemoved,
      outlierRatioThreshold: OUTLIER_MEAN_RATIO_THRESHOLD,
    },
  };
}

/**
 * همگام‌سازی گزارش وضعیت هر منبع با تعداد نهایی قیمت‌های معتبر + کوتاه‌سازی پیام خطا
 */
export function reconcileProviderReports(
  reports: ProviderReport[],
  validCountsByProvider: Record<ProviderId, number>
): ProviderReport[] {
  return reports.map((report) => {
    if (report.status === "error") {
      return {
        ...report,
        message: sanitizeProviderMessage(report.message),
      };
    }
    const finalValid = validCountsByProvider[report.providerId] ?? 0;
    if (finalValid === 0) {
      return {
        ...report,
        status: "empty",
        validCount: 0,
        message:
          report.rawCount === 0
            ? "کالایی یافت نشد"
            : "کالای منطبق با این خودرو نبود",
      };
    }
    return {
      ...report,
      status: "ok",
      validCount: finalValid,
      message: `${finalValid} قیمت معتبر`,
    };
  });
}
