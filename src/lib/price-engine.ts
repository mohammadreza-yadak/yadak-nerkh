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
 * کلمات کلیدی که نشان‌دهنده بسته عمده، کارتن، یا کیت چندتایی گران‌قیمت هستند
 * یا برعکس قطعات فرعی خیلی کوچک (پیچ/خار/واشر) هستند.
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
  "۱۰ عددی",
  "6 عددی",
  "۶ عددی",
  "12 عددی",
  "۱۲ عددی",
  "پک کامل تعمیرگاه",
];

/**
 * پاک‌سازی پیام وضعیت منبع تا هرگز متن HTML خام یا خطای چندخطی باعث بهم‌ریختگی UI موبایل نشود
 */
export function sanitizeProviderMessage(rawMessage: string): string {
  if (!rawMessage) return "خطا در ارتباط";
  const clean = normalizePersianText(rawMessage);
  if (
    clean.includes("<!DOCTYPE") ||
    clean.includes("<html") ||
    clean.includes("<head") ||
    clean.includes("Unexpected token") ||
    clean.includes("JSON")
  ) {
    return "پاسخ نامعتبر از فایروال منبع";
  }
  if (clean.includes("403") || clean.includes("429")) {
    return "محدودیت فایروال منبع";
  }
  if (clean.includes("Timeout") || clean.includes("abort") || clean.includes("کندی")) {
    return "عدم پاسخ‌گویی در زمان مجاز";
  }
  if (clean.length > 52) {
    return `${clean.slice(0, 50)}…`;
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

  const tokens = clean
    .split(" ")
    .map((t) => t.trim())
    .filter(
      (t) =>
        t.length >= 2 &&
        !PART_STOP_WORDS.has(t) &&
        (!detectedCar || t !== detectedCar.toLowerCase())
    );

  return Array.from(new Set(tokens));
}

/**
 * تطبیق دقیق و هوشمند عنوان کالا با نام قطعه و خودرو:
 * - برای قطعات ۲ کلمه‌ای (مثل «دوشاخ کلاچ» یا «پمپ بنزین» یا «لنت ترمز»)، هر دو کلمه اصلی قطعه باید در عنوان باشند
 *   تا مثلاً در جستجوی «دوشاخ کلاچ سمند»، کیت کامل دیسک و صفحه کلاچ ۸ میلیونی وارد نتایج نشود!
 * - برای قطعات ۳ کلمه به بالا، حداقل ۷۰٪ کلمات کلیدی قطعه باید در عنوان حضور داشته باشند.
 * - اگر خودرو مشخص شده باشد (در فیلتر یا در متن قطعه)، عنوان کالا باید یا نام آن خودرو را داشته باشد یا نام هیچ خودروی متضاد دیگری را نداشته باشد.
 */
export function doesTitleMatchQueryStrictly(
  normalizedTitle: string,
  corePartKeywords: string[],
  targetVehicle?: string | null
): boolean {
  const comparableTitle = normalizedTitle
    .replace(/\u200C/g, " ")
    .replace(/[()،,\-_/]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

  // ۱. حذف بسته‌های عمده/کارتنی که قیمت سقف را غیرواقعی می‌کنند
  if (BULK_OR_BUNDLE_PATTERNS.some((pat) => comparableTitle.includes(pat))) {
    return false;
  }

  // ۲. بررسی تطابق کلمات اصلی قطعه
  if (corePartKeywords.length > 0) {
    const matchedCount = corePartKeywords.filter((kw) =>
      comparableTitle.includes(kw)
    ).length;

    const requiredMatches =
      corePartKeywords.length <= 2
        ? corePartKeywords.length
        : Math.ceil(corePartKeywords.length * 0.67);

    if (matchedCount < requiredMatches) {
      return false;
    }
  }

  // ۳. بررسی تطابق خودرو (اگر کاربر خودرو را انتخاب کرده یا در متن نوشته باشد)
  if (targetVehicle) {
    const cleanTargetCar = targetVehicle.replace(/\u200C/g, " ").toLowerCase();
    const carTokens = cleanTargetCar.split(" ").filter((t) => t.length >= 2);
    const matchesTargetCar = carTokens.some((ct) =>
      comparableTitle.includes(ct)
    );

    if (!matchesTargetCar) {
      // اگر عنوان محصول نام خودروی دیگری (مثلاً پراید یا نیسان وقتی دنبال سمند هستیم) داشت، حذف شود
      const otherCarInTitle = detectVehicleInPartText(comparableTitle);
      if (otherCarInTitle && !cleanTargetCar.includes(otherCarInTitle.toLowerCase())) {
        return false;
      }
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
 * ۱. نرمال‌سازی عنوان فارسی و تطبیق سخت‌گیرانه تمام کلمات اصلی قطعه + خودرو
 * ۲. حذف کالاهای ناموجود، بدون قیمت، قیمت صفر یا آگهی‌های صوری زیر ۱۰٬۰۰۰ تومان
 * ۳. تبدیل دقیق ریال به تومان (÷۱۰)
 * ۴. حذف رکوردهای تکراری
 * ۵. حذف دوطرفه قیمت‌های پرت (Outlier):
 *    - کف قیمت: حذف قیمت‌های کمتر از ۳۵٪ میانگین یا ۳۵٪ میانه (حذف پیچ، خار، واشر و لوازم فرعی)
 *    - سقف قیمت: حذف قیمت‌های نجومی/پرت بالا (بیش از ۲.۶ برابر میانه بازار و خارج از بازه آماری Q3 + 1.5*IQR)
 *      تا کیت‌های کامل یا قیمت‌های اشتباه فروشندگان، میانگین و بیشترین قیمت را خراب نکنند.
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

    if (
      !doesTitleMatchQueryStrictly(normalizedTitle, coreKeywords, targetVehicle)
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
        outliersRemoved: 0,
        outlierRatioThreshold: OUTLIER_MEAN_RATIO_THRESHOLD,
      },
    };
  }

  // مرتب‌سازی اولیه برای محاسبه میانه و صدک‌های مقاوم در برابر قیمت‌های ۸ میلیونی پرت
  candidates.sort((a, b) => a.priceToman - b.priceToman);
  const initialPrices = candidates.map((c) => c.priceToman);
  const initialSum = initialPrices.reduce((sum, p) => sum + p, 0);
  const initialMeanExact = initialSum / candidates.length;
  const initialMedian = computeMedianSorted(initialPrices);

  // ۱. مرز پایین (حذف قطعات جانبی ارزان مثل خار/پیچ: کمتر از ۳۵٪ میانگین پس از حذف پرت‌های نجومی، یا ۳۵٪ میانه)
  // ابتدا پرت‌های خیلی بالا (بیش از ۲.۶ برابر میانه یا Q3 + 1.5*IQR) را علامت می‌زنیم تا میانگین را کاذب بالا نبرند
  const q1 = computePercentileSorted(initialPrices, 0.25);
  const q3 = computePercentileSorted(initialPrices, 0.75);
  const iqr = Math.max(0, q3 - q1);

  const upperOutlierCap =
    candidates.length >= 3
      ? Math.max(initialMedian * 2.6, q3 + 1.5 * iqr)
      : Number.POSITIVE_INFINITY;

  const withoutUpperOutliers = candidates.filter(
    (item) => item.priceToman <= upperOutlierCap
  );
  const baseForMean =
    withoutUpperOutliers.length > 0 ? withoutUpperOutliers : candidates;
  const realisticMean =
    baseForMean.reduce((s, i) => s + i.priceToman, 0) / baseForMean.length;

  // اعمال دقیق قانون ۳۵ درصد میانگین روی میانگین واقعی (بدون تأثیر قیمت پرت ۸ میلیونی)
  const lowerOutlierCutoff = Math.max(
    realisticMean * OUTLIER_MEAN_RATIO_THRESHOLD,
    initialMedian * OUTLIER_MEAN_RATIO_THRESHOLD
  );

  const cleanedCandidates = baseForMean.filter(
    (item) => item.priceToman >= lowerOutlierCutoff
  );

  const outliersRemoved = candidates.length - cleanedCandidates.length;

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

  // میانگین منطقی بازار (Trimmed Mean در صورت وجود ۵ نمونه یا بیشتر برای حداکثر دقت بازاری)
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
            : "کالای مرتبط با این قطعه نبود",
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
