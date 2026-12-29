import { describe, expect, it, vi } from "vitest";
import { InMemoryQueryCache, THIRTY_MINUTES_MS } from "../cache";
import {
  buildSearchQuery,
  formatToman,
  normalizePersianText,
} from "../persian";
import {
  convertToToman,
  NO_VALID_PRICE_MESSAGE,
  validateAndAnalyzePrices,
} from "../price-engine";
import { fetchFromProviders } from "../providers";
import { createBasalamProvider } from "../providers/basalam";
import { createDigikalaProvider } from "../providers/digikala";
import { createTorobProvider } from "../providers/torob";
import type { PartPriceProvider, RawProviderItem } from "../providers/types";

describe("Persian text & digit normalization", () => {
  it("converts Arabic Yeh/Kaf and Persian/Arabic digits to normalized Persian + English digits", () => {
    const raw = "  لنت ترمز جلو پرايد ۱۳۱ كيهان مدل ٤٠٥  ";
    expect(normalizePersianText(raw)).toBe(
      "لنت ترمز جلو پراید 131 کیهان مدل 405"
    );
  });

  it("builds combined search query with car and brand without duplicating or conflicting vehicles", () => {
    expect(buildSearchQuery("لنت ترمز جلو", "پژو ۴۰۵", "ایساکو")).toBe(
      "لنت ترمز جلو پژو 405 ایساکو"
    );
    // اگر کاربر خودش نام خودرو را در کادر نوشته باشد، دوباره اضافه نمی‌شود
    expect(buildSearchQuery("دیسک و صفحه پرايد", "پراید", "عظام")).toBe(
      "دیسک و صفحه پراید عظام"
    );
    // اگر کاربر نام خودروی دیگری (مثلاً نیسان) در متن قطعه گفته باشد، فیلتر خودروی قبلی (مثلاً پراید) تداخل ایجاد نکند
    expect(buildSearchQuery("دیسک و صفحه نیسان", "پراید", "")).toBe(
      "دیسک و صفحه نیسان"
    );
  });

  it("formats Toman display with Persian numerals and thousands separators", () => {
    expect(formatToman(1450000)).toBe("۱٬۴۵۰٬۰۰۰");
    expect(formatToman(0)).toBe("—");
  });
});

describe("Currency conversion, unavailable filtering, and <35% outlier removal", () => {
  it("divides IRR (Rial) by 10 to Toman and keeps IRT as Toman", () => {
    expect(convertToToman(4500000, "IRR")).toBe(450000);
    expect(convertToToman(450000, "IRT")).toBe(450000);
    expect(convertToToman(0, "IRR")).toBe(0);
  });

  it("removes unavailable items, zero prices, and <35% mean outliers (screws/clips)", () => {
    const rawItems: RawProviderItem[] = [
      {
        id: "dk:1",
        title: "لنت ترمز جلو پژو 405 ایساکو",
        rawPrice: 5200000, // 520,000 تومان (ریال -> تقسیم بر ۱۰)
        currency: "IRR",
        isAvailable: true,
        url: "https://www.digikala.com/product/dkp-1/",
        providerId: "digikala",
        providerName: "دیجی‌کالا",
      },
      {
        id: "tr:1",
        title: "لنت ترمز جلو پژو ۴۰۵ شرکتی ایساکو",
        rawPrice: 480000, // 480,000 تومان
        currency: "IRT",
        isAvailable: true,
        url: "https://torob.com/p/abc1/",
        providerId: "torob",
        providerName: "ترب",
      },
      {
        id: "bs:1",
        title: "لنت ترمز جلو 405 اصلی",
        rawPrice: 5600000, // 560,000 تومان
        currency: "IRR",
        isAvailable: true,
        url: "https://basalam.com/shop/product/99",
        providerId: "basalam",
        providerName: "باسلام",
      },
      {
        // قطعه جانبی اشتباهی (خار/پین لنت ترمز ۲۵ هزار تومانی - کمتر از ۳۵ درصد میانگین)
        id: "tr:outlier",
        title: "خار فنر لنت ترمز جلو پژو 405",
        rawPrice: 25000,
        currency: "IRT",
        isAvailable: true,
        url: "https://torob.com/p/clip1/",
        providerId: "torob",
        providerName: "ترب",
      },
      {
        // کالای ناموجود
        id: "dk:out",
        title: "لنت ترمز جلو ناموجود",
        rawPrice: 4900000,
        currency: "IRR",
        isAvailable: false,
        url: "https://www.digikala.com/product/dkp-2/",
        providerId: "digikala",
        providerName: "دیجی‌کالا",
      },
      {
        // کالای بدون قیمت (صفر)
        id: "tr:zero",
        title: "لنت ترمز جلو بدون قیمت",
        rawPrice: 0,
        currency: "IRT",
        isAvailable: true,
        url: "https://torob.com/p/zero/",
        providerId: "torob",
        providerName: "ترب",
      },
    ];

    const result = validateAndAnalyzePrices(rawItems);

    expect(result.hasValidPrices).toBe(true);
    expect(result.filtering.unavailableOrZeroRemoved).toBe(2);
    expect(result.filtering.outliersRemoved).toBe(1);
    expect(result.items).toHaveLength(3);
    expect(result.stats).not.toBeNull();
    expect(result.stats?.minPriceToman).toBe(480000);
    expect(result.stats?.maxPriceToman).toBe(560000);
    expect(result.stats?.averagePriceToman).toBe(520000);
  });

  it("enforces zero-hallucination rule when no valid prices exist", () => {
    const rawItems: RawProviderItem[] = [
      {
        id: "dk:out",
        title: "کمک فنر عقب پراید",
        rawPrice: 0,
        currency: "IRR",
        isAvailable: false,
        url: "https://www.digikala.com/product/dkp-99/",
        providerId: "digikala",
        providerName: "دیجی‌کالا",
      },
    ];

    const result = validateAndAnalyzePrices(rawItems);
    expect(result.hasValidPrices).toBe(false);
    expect(result.stats).toBeNull();
    expect(result.items).toEqual([]);
    expect(result.message).toBe(NO_VALID_PRICE_MESSAGE);
  });

  it("filters out 8M Toman full clutch kits and high outliers when searching for 'دوشاخ کلاچ سمند'", () => {
    const rawItems: RawProviderItem[] = [
      {
        id: "bs:1",
        title: "دوشاخ کلاچ سمند ایساکو",
        rawPrice: 5400000, // 540,000 Toman
        currency: "IRR",
        isAvailable: true,
        url: "https://basalam.com/p/101",
        providerId: "basalam",
        providerName: "باسلام",
      },
      {
        id: "bs:2",
        title: "دوشاخ کلاچ سمند و پژو ۴۰۵ شرکتی",
        rawPrice: 6100000, // 610,000 Toman
        currency: "IRR",
        isAvailable: true,
        url: "https://basalam.com/p/102",
        providerId: "basalam",
        providerName: "باسلام",
      },
      {
        id: "bs:3",
        title: "دوشاخ کلاچ سمند عظام",
        rawPrice: 5800000, // 580,000 Toman
        currency: "IRR",
        isAvailable: true,
        url: "https://basalam.com/p/103",
        providerId: "basalam",
        providerName: "باسلام",
      },
      {
        // نتیجه معنایی اشتباه که فقط کلمه «کلاچ» دارد ولی «دوشاخ» ندارد (۸ میلیون تومان!)
        id: "bs:wrong-kit",
        title: "کیت کامل دیسک و صفحه کلاچ سمند والئو",
        rawPrice: 80600000, // 8,060,000 Toman
        currency: "IRR",
        isAvailable: true,
        url: "https://basalam.com/p/104",
        providerId: "basalam",
        providerName: "باسلام",
      },
      {
        // قیمت پرت سقف بالا حتی اگر عنوان دوشاخ کلاچ هم داشته باشد (مثلاً پک یا اشتباه تایپی ۸ میلیونی)
        id: "bs:high-outlier",
        title: "دوشاخ کلاچ سمند مجموعه ویژه",
        rawPrice: 79000000, // 7,900,000 Toman
        currency: "IRR",
        isAvailable: true,
        url: "https://basalam.com/p/105",
        providerId: "basalam",
        providerName: "باسلام",
      },
      {
        // خار دوشاخ کلاچ ارزان (پرت پایین زیر ۳۵٪)
        id: "bs:clip",
        title: "خار فنر دوشاخ کلاچ سمند",
        rawPrice: 350000, // 35,000 Toman
        currency: "IRR",
        isAvailable: true,
        url: "https://basalam.com/p/106",
        providerId: "basalam",
        providerName: "باسلام",
      },
    ];

    const result = validateAndAnalyzePrices(
      rawItems,
      "دوشاخ کلاچ سمند",
      "سمند"
    );

    expect(result.hasValidPrices).toBe(true);
    expect(result.items).toHaveLength(3);
    expect(result.stats?.minPriceToman).toBe(540000);
    expect(result.stats?.maxPriceToman).toBe(610000);
    expect(result.stats?.averagePriceToman).toBe(576667);
  });

  it("matches دوشاخ/دوشاخه synonyms, excludes گردگیر accessory, and drops Toyota RAV4/Khavar 911/Nissan Qashqai cross-car noise", () => {
    const rawItems: RawProviderItem[] = [
      {
        id: "bs:1",
        title: "گردگیر دوشاخ کلاچ نیسان وانت دیزل",
        rawPrice: 3546000, // باید حذف شود چون گردگیر است نه خود دوشاخ!
        currency: "IRR",
        isAvailable: true,
        url: "https://basalam.com/p/1",
        providerId: "basalam",
        providerName: "باسلام",
      },
      {
        id: "bs:2",
        title: "دوشاخه کلاچ نیسان وانت رایا موتور",
        rawPrice: 5975000, // 597,500 Toman - معتبر
        currency: "IRR",
        isAvailable: true,
        url: "https://basalam.com/p/2",
        providerId: "basalam",
        providerName: "باسلام",
      },
      {
        id: "bs:3",
        title: "دوشاخ کلاچ نیسان وانت زامیاد برند رایا موتور",
        rawPrice: 6000000, // 600,000 Toman - معتبر (با املای دوشاخ بدون ه)
        currency: "IRR",
        isAvailable: true,
        url: "https://basalam.com/p/3",
        providerId: "basalam",
        providerName: "باسلام",
      },
      {
        id: "bs:4",
        title: "دوشاخ کلاچ نیسان برند نوزیکا",
        rawPrice: 12000000, // 1,200,000 Toman - معتبر
        currency: "IRR",
        isAvailable: true,
        url: "https://basalam.com/p/4",
        providerId: "basalam",
        providerName: "باسلام",
      },
      {
        id: "bs:5",
        title: "دوشاخه کلاچ با اهرم 315",
        rawPrice: 80600000, // 8,060,000 Toman - باید حذف شود چون خودروی ام‌وی‌ام 315 است نه نیسان!
        currency: "IRR",
        isAvailable: true,
        url: "https://basalam.com/p/5",
        providerId: "basalam",
        providerName: "باسلام",
      },
      {
        id: "bs:6",
        title: "دوشاخه کلاچ کامیون بنز 911",
        rawPrice: 13990000, // باید حذف شود چون نیسان نیست!
        currency: "IRR",
        isAvailable: true,
        url: "https://basalam.com/p/6",
        providerId: "basalam",
        providerName: "باسلام",
      },
      {
        id: "bs:7",
        title: "دوشاخ کلاچ نیسان قشقایی اصلی",
        rawPrice: 95000000, // باید حذف شود چون نیسان قشقایی شاسی‌بلند است نه نیسان وانت!
        currency: "IRR",
        isAvailable: true,
        url: "https://basalam.com/p/7",
        providerId: "basalam",
        providerName: "باسلام",
      },
    ];

    const result = validateAndAnalyzePrices(rawItems, "دوشاخه کلاچ نیسان", "");
    expect(result.hasValidPrices).toBe(true);
    expect(result.items).toHaveLength(3);
    expect(result.stats?.minPriceToman).toBe(597500);
    expect(result.stats?.maxPriceToman).toBe(1200000);
  });

  it("rejects 'دسته سیم موتور نیسان' for 'دسته موتور نیسان' and 'زنجیر چرخ / دنده تایم' for 'زنجیر موتور نیسان'", () => {
    const wiringHarnesses: RawProviderItem[] = [
      {
        id: "bs:w1",
        title: "دسته سیم محفظه موتور نیسان (کد 24012IA002) برند دناکو",
        rawPrice: 100171000,
        currency: "IRR",
        isAvailable: true,
        url: "https://basalam.com/p/w1",
        providerId: "basalam",
        providerName: "باسلام",
      },
      {
        id: "bs:w2",
        title: "دسته سیم موتور نیسان یورو 4 دوگانه برند دناکو",
        rawPrice: 143117000,
        currency: "IRR",
        isAvailable: true,
        url: "https://basalam.com/p/w2",
        providerId: "basalam",
        providerName: "باسلام",
      },
      {
        id: "bs:maxima",
        title: "دسته موتور عقب رام نیسان ماکسیما برند RBI",
        rawPrice: 84240000,
        currency: "IRR",
        isAvailable: true,
        url: "https://basalam.com/p/w3",
        providerId: "basalam",
        providerName: "باسلام",
      },
    ];
    const mountRes = validateAndAnalyzePrices(
      wiringHarnesses,
      "دسته موتور نیسان",
      ""
    );
    expect(mountRes.hasValidPrices).toBe(false);
    expect(mountRes.stats).toBeNull();
    expect(mountRes.message).toBe(NO_VALID_PRICE_MESSAGE);

    const chainItems: RawProviderItem[] = [
      {
        id: "bs:c1",
        title: "زنجیر موتور نیسان DIDO اصلی",
        rawPrice: 25000000, // 2,500,000 Toman
        currency: "IRR",
        isAvailable: true,
        url: "https://basalam.com/p/c1",
        providerId: "basalam",
        providerName: "باسلام",
      },
      {
        id: "bs:c2",
        title: "زنجیر موتور نیسان IZUMI",
        rawPrice: 48000000, // 4,800,000 Toman
        currency: "IRR",
        isAvailable: true,
        url: "https://basalam.com/p/c2",
        providerId: "basalam",
        providerName: "باسلام",
      },
      {
        id: "bs:c-gear",
        title: "دنده تایم زنجیر موتور نیسان قدیم برند فال",
        rawPrice: 14364000, // دنده است نه زنجیر!
        currency: "IRR",
        isAvailable: true,
        url: "https://basalam.com/p/c3",
        providerId: "basalam",
        providerName: "باسلام",
      },
      {
        id: "bs:c-wheel",
        title: "زنجیر چرخ نیسان زامیاد نیسان باری سایز 16",
        rawPrice: 73000000, // زنجیر چرخ است نه زنجیر موتور!
        currency: "IRR",
        isAvailable: true,
        url: "https://basalam.com/p/c4",
        providerId: "basalam",
        providerName: "باسلام",
      },
      {
        id: "bs:c-bundle",
        title: "مجموعه زنجیر موتور و بالشتک زنجیر و زنجیر سفت کن نیسان والتون",
        rawPrice: 80213900, // مجموعه کامل است نه فقط زنجیر!
        currency: "IRR",
        isAvailable: true,
        url: "https://basalam.com/p/c5",
        providerId: "basalam",
        providerName: "باسلام",
      },
    ];
    const chainRes = validateAndAnalyzePrices(
      chainItems,
      "زنجیر موتور نیسان",
      ""
    );
    expect(chainRes.hasValidPrices).toBe(true);
    expect(chainRes.items).toHaveLength(2);
    expect(chainRes.stats?.minPriceToman).toBe(2500000);
    expect(chainRes.stats?.maxPriceToman).toBe(4800000);
  });
});

describe("Modular multi-provider fault tolerance", () => {
  it("continues seamlessly when one provider crashes or changes JSON structure", async () => {
    const brokenTorobFetch = vi.fn(async () => {
      return new Response(JSON.stringify({ unexpected_new_schema: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const workingDigikalaFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          status: 200,
          data: {
            products: [
              {
                id: 14486886,
                title_fa: "تسمه تایم پژو ۲۰۶ ایساکو",
                status: "marketable",
                url: { uri: "/product/dkp-14486886/" },
                default_variant: {
                  status: "marketable",
                  price: { selling_price: 8900000 }, // 890,000 Toman
                  seller: { title: "یدک مرکزی" },
                },
              },
              {
                id: 14486887,
                title_fa: "تسمه تایم ناموجود",
                status: "out_of_stock",
                default_variant: [],
              },
            ],
          },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }
      );
    }) as unknown as typeof fetch;

    const timeoutBasalamFetch = vi.fn(async () => {
      return new Response("Gateway Timeout", { status: 504 });
    }) as unknown as typeof fetch;

    const providers: PartPriceProvider[] = [
      createTorobProvider({ fetchImpl: brokenTorobFetch }),
      createDigikalaProvider({ fetchImpl: workingDigikalaFetch }),
      createBasalamProvider({ fetchImpl: timeoutBasalamFetch }),
    ];

    const { items, reports } = await fetchFromProviders(
      "تسمه تایم پژو 206",
      providers
    );

    expect(reports).toHaveLength(3);
    expect(reports.find((r) => r.providerId === "torob")?.status).toBe("error");
    expect(reports.find((r) => r.providerId === "torob")?.errorCode).toBe(
      "SCHEMA_CHANGED"
    );
    expect(reports.find((r) => r.providerId === "basalam")?.status).toBe(
      "error"
    );
    expect(reports.find((r) => r.providerId === "digikala")?.status).toBe("ok");

    const validated = validateAndAnalyzePrices(items);
    expect(validated.hasValidPrices).toBe(true);
    expect(validated.items).toHaveLength(1);
    expect(validated.items[0].priceToman).toBe(890000);
    expect(validated.items[0].title).toBe("تسمه تایم پژو 206 ایساکو");
  });

  it("parses Torob v4 response accurately in Toman", async () => {
    const torobFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          results: [
            {
              random_key: "rk-101",
              name1: "شمع موتور بوش پژو ۴۰۵",
              price: 640000,
              price_text: "۶۴۰٬۰۰۰ تومان",
              shop_text: "در ۱۴ فروشگاه",
              web_client_absolute_url: "/p/rk-101/bosch-plug/",
            },
            {
              random_key: "rk-102",
              name1: "شمع موتور ناموجود",
              price: 0,
              price_text: "ناموجود",
            },
          ],
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const provider = createTorobProvider({ fetchImpl: torobFetch });
    const raw = await provider.search("شمع موتور پژو 405");
    const validated = validateAndAnalyzePrices(raw);

    expect(validated.hasValidPrices).toBe(true);
    expect(validated.items).toHaveLength(1);
    expect(validated.items[0].priceToman).toBe(640000);
    expect(validated.items[0].url).toBe("https://torob.com/p/rk-101/bosch-plug/");
  });
});

describe("30-Minute In-Memory Cache", () => {
  it("matches normalized Arabic/Persian queries and expires strictly after 30 minutes", () => {
    const cache = new InMemoryQueryCache<{ min: number }>(THIRTY_MINUTES_MS, 10);
    const t0 = 1_700_000_000_000;

    cache.set("لنت ترمز پرايد ۱۳۱", { min: 420000 }, THIRTY_MINUTES_MS, t0);

    // بازیابی فوری با املای فارسی استاندارد و اعداد انگلیسی
    const hit = cache.get("لنت ترمز پراید 131", t0 + 5_000);
    expect(hit).not.toBeNull();
    expect(hit?.value.min).toBe(420000);
    expect(hit?.remainingSeconds).toBe(1795);

    // پس از گذشت دقیقاً ۳۰ دقیقه منقضی می‌شود
    const expired = cache.get(
      "لنت ترمز پراید 131",
      t0 + THIRTY_MINUTES_MS + 1
    );
    expect(expired).toBeNull();
  });
});
