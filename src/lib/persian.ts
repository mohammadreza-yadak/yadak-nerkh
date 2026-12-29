/**
 * ابزارهای استانداردسازی و نرمال‌سازی متن و اعداد فارسی
 */

const PERSIAN_DIGITS = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"] as const;

const DIGIT_MAP: Record<string, string> = {
  "۰": "0",
  "۱": "1",
  "۲": "2",
  "۳": "3",
  "۴": "4",
  "۵": "5",
  "۶": "6",
  "۷": "7",
  "۸": "8",
  "۹": "9",
  "٠": "0",
  "١": "1",
  "٢": "2",
  "٣": "3",
  "٤": "4",
  "٥": "5",
  "٦": "6",
  "٧": "7",
  "٨": "8",
  "٩": "9",
};

/**
 * کلمات کلیدی خودروهای رایج بازار ایران جهت جلوگیری از ترکیب دو خودروی متضاد
 * (مثلاً جلوگیری از ساخت عبارت اشتباه «دیسک و صفحه نیسان پراید»)
 */
const KNOWN_VEHICLE_KEYWORDS = [
  "پژو 405",
  "پژو 206",
  "پژو 207",
  "پژو پارس",
  "پژو پرشیا",
  "پراید 131",
  "پراید 132",
  "پراید 111",
  "پراید 141",
  "پراید صبا",
  "سایپا 151",
  "پراید وانت",
  "تیبا 2",
  "تیبا2",
  "تندر 90",
  "تندر90",
  "ال 90",
  "ال90",
  "نیسان وانت",
  "نیسان زامیاد",
  "پیکان وانت",
  "ام وی ام 315",
  "ام وی ام 110",
  "ام وی ام x22",
  "ام وی ام x33",
  "ام وی ام",
  "سمند سورن",
  "سمند ملی",
  "سمند ef7",
  "پراید",
  "تیبا",
  "کوییک",
  "کوئیک",
  "ساینا",
  "شاهین",
  "سهند",
  "اطلس",
  "پژو",
  "405",
  "206",
  "207",
  "پارس",
  "پرشیا",
  "سمند",
  "سورن",
  "دنا",
  "رانا",
  "تارا",
  "تندر",
  "نیسان",
  "زامیاد",
  "پیکان",
  "آریسان",
  "mvm",
  "جک",
  "چانگان",
  "برلیانس",
  "مزدا",
  "سراتو",
  "سانتافه",
  "اسپورتیج",
  "اپتیما",
  "توسان",
  "النترا",
  "سوناتا",
];

/**
 * تبدیل اعداد فارسی و عربی به اعداد انگلیسی (0-9)
 */
export function persianDigitsToEnglish(input: string): string {
  if (!input) return "";
  return input.replace(/[۰-۹٠-٩]/g, (char) => DIGIT_MAP[char] ?? char);
}

/**
 * تبدیل اعداد انگلیسی به فارسی جهت نمایش در رابط کاربری
 */
export function englishDigitsToPersian(input: string | number): string {
  const str = String(input);
  return str.replace(/\d/g, (digit) => PERSIAN_DIGITS[Number(digit)] ?? digit);
}

/**
 * نرمال‌سازی کامل متن فارسی:
 * - تبدیل ي و ى عربی به ی فارسی
 * - تبدیل ك عربی به ک فارسی
 * - تبدیل اعداد فارسی/عربی به انگلیسی
 * - حذف کشیده (ـ)، اعراب و کاراکترهای کنترلی مخفی
 * - یکسان‌سازی فاصله‌ها
 */
export function normalizePersianText(input: string): string {
  if (!input) return "";

  return persianDigitsToEnglish(input)
    .replace(/[\u064A\u0649\uFEF1\uFEF2\uFEF3\uFEF4]/g, "\u06CC") // ي / ى -> ی
    .replace(/[\u0643\u06AA\uFED9\uFEDA\uFEDB\uFEDC]/g, "\u06A9") // ك -> ک
    .replace(/\u06C0/g, "\u0647\u0654") // ۀ استاندارد
    .replace(/\u0640/g, "") // حذف کشیده (tatweel)
    .replace(/[\u064B-\u0653\u0670]/g, "") // حذف اعراب (فتحه، کسره، ضمه، تشدید و...)
    .replace(/[\u200B\u200D\uFEFF]/g, "") // حذف کاراکترهای عرض صفر غیر از نیم‌فاصله
    .replace(/\u200C+/g, "\u200C") // ادغام نیم‌فاصله‌های تکراری
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * کلید یکتا برای کش بر اساس متن نرمال‌شده (مستقل از نیم‌فاصله یا حروف عربی/فارسی)
 */
export function buildNormalizedCacheKey(query: string): string {
  return normalizePersianText(query)
    .replace(/\u200C/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * تشخیص اینکه آیا متن نام قطعه خودش شامل نام یک خودرو هست یا خیر
 */
export function detectVehicleInPartText(partQuery: string): string | null {
  const normalized = buildNormalizedCacheKey(partQuery);
  if (!normalized) return null;
  const padded = ` ${normalized} `;

  for (const keyword of KNOWN_VEHICLE_KEYWORDS) {
    const cleanKeyword = keyword.toLowerCase();
    if (padded.includes(` ${cleanKeyword} `)) {
      return keyword;
    }
  }
  return null;
}

/**
 * ساخت عبارت نهایی جستجو از ترکیب نام قطعه + خودرو + برند
 * - جلوگیری از تکرار کلمات موجود
 * - جلوگیری از الحاق خودروی دوم در صورتی که کاربر نام خودرو را در متن قطعه گفته/نوشته باشد
 */
export function buildSearchQuery(
  partQuery: string,
  car?: string,
  brand?: string
): string {
  const normalizedPart = normalizePersianText(partQuery);
  if (!normalizedPart) return "";

  const normalizedCar = car ? normalizePersianText(car) : "";
  const normalizedBrand = brand ? normalizePersianText(brand) : "";

  const comparableBase = normalizedPart.replace(/\u200C/g, " ").toLowerCase();
  const segments: string[] = [normalizedPart];

  if (normalizedCar) {
    const comparableCar = normalizedCar.replace(/\u200C/g, " ").toLowerCase();
    const existingVehicleInPart = detectVehicleInPartText(normalizedPart);
    // فقط زمانی فیلتر خودرو اضافه شود که متن قطعه خودش نام خودروی دیگری نداشته باشد
    if (!existingVehicleInPart && !comparableBase.includes(comparableCar)) {
      segments.push(normalizedCar);
    }
  }

  if (normalizedBrand) {
    const comparableBrand = normalizedBrand
      .replace(/\u200C/g, " ")
      .toLowerCase();
    const currentJoined = segments
      .join(" ")
      .replace(/\u200C/g, " ")
      .toLowerCase();
    if (!currentJoined.includes(comparableBrand)) {
      segments.push(normalizedBrand);
    }
  }

  return segments.join(" ").replace(/\s+/g, " ").trim();
}

/**
 * فرمت نمایش قیمت به تومان با ارقام فارسی و جداکننده هزارگان
 */
export function formatToman(amountToman: number): string {
  if (!Number.isFinite(amountToman) || amountToman <= 0) {
    return "—";
  }
  const rounded = Math.round(amountToman);
  const withCommas = rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, "٬");
  return englishDigitsToPersian(withCommas);
}

/**
 * استخراج عدد قیمت و واحد پول از متن فارسی (در صورتی که منبع فقط متن قیمت برگرداند)
 */
export function parsePersianPriceText(
  priceText: string | null | undefined
): { amount: number; currency: "IRR" | "IRT" } | null {
  if (!priceText) return null;
  const normalized = normalizePersianText(priceText);

  const unavailableMarkers = [
    "ناموجود",
    "تماس",
    "توقف تولید",
    "به زودی",
    "به‌زودی",
    "پایان موجودی",
  ];
  if (unavailableMarkers.some((marker) => normalized.includes(marker))) {
    return null;
  }

  const digitsOnly = normalized.replace(/[^\d]/g, "");
  if (!digitsOnly) return null;

  const amount = Number.parseInt(digitsOnly, 10);
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const isRial =
    normalized.includes("ریال") && !normalized.includes("تومان");

  return {
    amount,
    currency: isRial ? "IRR" : "IRT",
  };
}
