import { buildNormalizedCacheKey, normalizePersianText } from "./persian";
import type {
  CurrencyCode,
  MarketPriceStats,
  ProviderId,
  ProviderReport,
  RawProviderItem,
  ValidatedProductItem,
} from "./providers/types";

export const OUTLIER_MEAN_RATIO_THRESHOLD = 0.35;
export const MIN_REAL_PART_PRICE_TOMAN = 5000;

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
  "ست",
  "جفت",
  "عدد",
  "مدل",
  "طرح",
  "نوع",
  "خودرو",
  "ماشین",
  "اتومبیل",
  "اصلی",
  "اورجینال",
  "شرکتی",
  "متفرقه",
]);

/**
 * استخراج کلمات کلیدی اصلی نام قطعه جهت حذف نتایج نامرتبط در جستجوی معنایی فروشگاه‌ها
 */
export function extractCorePartKeywords(partQuery?: string): string[] {
  if (!partQuery) return [];
  const clean = buildNormalizedCacheKey(partQuery);
  if (!clean) return [];

  const tokens = clean
    .split(" ")
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !PART_STOP_WORDS.has(t));

  return Array.from(new Set(tokens));
}

export function doesTitleMatchPartKeywords(
  normalizedTitle: string,
  coreKeywords: string[]
): boolean {
  if (coreKeywords.length === 0) return true;
  const comparableTitle = normalizedTitle
    .replace(/\u200C/g, " ")
    .toLowerCase();
  return coreKeywords.some((kw) => comparableTitle.includes(kw));
}

/**
 * تبدیل دقیق واحد پول به تومان:
 * - اگر ورودی ریال (IRR) باشد (مانند دیجی‌کالا و باسلام)، دقیقاً بر ۱۰ تقسیم می‌شود.
 * - اگر ورودی تومان (IRT) باشد (مانند ترب)، بدون تغییر واحد گرد می‌شود.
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
 * لایه ضدخطا و اعتبارسنجی قیمت:
 * ۱. نرمال‌سازی عنوان فارسی و تطبیق ارتباط عنوان با نام قطعه
 * ۲. حذف کالاهای ناموجود، بدون قیمت، قیمت صفر یا آگهی‌های صوری زیر ۵٬۰۰۰ تومان
 * ۳. تبدیل دقیق ریال به تومان و یکسان‌سازی واحد نمایش
 * ۴. حذف رکوردهای تکراری
 * ۵. حذف قیمت‌های پرت (Outlier) کمتر از ۳۵ درصد میانگین کل نتایج (پیچ، خار، واشر و...)
 * ۶. قانون عدم خطا: در صورت نبود قیمت معتبر، هیچ عددی تولید نمی‌شود (stats = null)
 */
export function validateAndAnalyzePrices(
  rawItems: RawProviderItem[],
  partQueryForRelevance?: string
): PriceValidationResult {
  const validCountsByProvider: Record<ProviderId, number> = {
    torob: 0,
    digikala: 0,
    basalam: 0,
  };

  const coreKeywords = extractCorePartKeywords(partQueryForRelevance);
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

    if (!doesTitleMatchPartKeywords(normalizedTitle, coreKeywords)) {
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

  // قانون عدم خطا: اگر هیچ کالای قیمت‌دار معتبری وجود نداشت، هیچ عددی نساز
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

  // محاسبه میانگین اولیه کل نتایج جهت تشخیص قیمت‌های پرت (< ۳۵٪ میانگین کل)
  const initialSum = candidates.reduce((sum, item) => sum + item.priceToman, 0);
  const initialMeanExact = initialSum / candidates.length;
  const exactOutlierCutoff = initialMeanExact * OUTLIER_MEAN_RATIO_THRESHOLD;

  const cleanedCandidates = candidates.filter(
    (item) => item.priceToman >= exactOutlierCutoff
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

  // مرتب‌سازی صعودی بر اساس قیمت تومان
  cleanedCandidates.sort((a, b) => a.priceToman - b.priceToman);

  const minPriceToman = cleanedCandidates[0].priceToman;
  const maxPriceToman =
    cleanedCandidates[cleanedCandidates.length - 1].priceToman;
  const cleanedSum = cleanedCandidates.reduce(
    (sum, item) => sum + item.priceToman,
    0
  );
  const averagePriceToman = Math.round(cleanedSum / cleanedCandidates.length);

  const midIndex = Math.floor(cleanedCandidates.length / 2);
  const medianPriceToman =
    cleanedCandidates.length % 2 === 1
      ? cleanedCandidates[midIndex].priceToman
      : Math.round(
          (cleanedCandidates[midIndex - 1].priceToman +
            cleanedCandidates[midIndex].priceToman) /
            2
        );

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
      outlierThresholdToman: Math.round(exactOutlierCutoff),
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
 * همگام‌سازی گزارش وضعیت هر منبع با تعداد نهایی قیمت‌های معتبر (پس از حذف قیمت‌های پرت)
 */
export function reconcileProviderReports(
  reports: ProviderReport[],
  validCountsByProvider: Record<ProviderId, number>
): ProviderReport[] {
  return reports.map((report) => {
    if (report.status === "error") {
      return report;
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
            : "قیمت معتبری پس از فیلتر یافت نشد",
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
