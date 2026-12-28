import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/prices/route";
import { getGlobalPriceCache } from "@/lib/cache";
import { NO_VALID_PRICE_MESSAGE } from "@/lib/price-engine";
import * as providersIndex from "@/lib/providers";
import type { PriceSearchApiResponse } from "@/lib/providers/types";

describe("GET /api/prices Route Handler", () => {
  beforeEach(() => {
    getGlobalPriceCache().clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns 400 when part query is missing or shorter than 2 characters", async () => {
    const req = new NextRequest("http://localhost:3000/api/prices?q=");
    const res = await GET(req);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.error).toContain("نام قطعه");
  });

  it("aggregates providers, normalizes query, removes <35% outliers, and serves 30-min cache on repeat query", async () => {
    const fetchSpy = vi
      .spyOn(providersIndex, "fetchFromProviders")
      .mockResolvedValue({
        items: [
          {
            id: "torob:1",
            title: "لنت ترمز جلو پراید عظام",
            rawPrice: 430000,
            currency: "IRT",
            isAvailable: true,
            url: "https://torob.com/p/1/",
            providerId: "torob",
            providerName: "ترب",
          },
          {
            id: "digikala:1",
            title: "لنت ترمز جلو پراید عظام اصلی",
            rawPrice: 4700000, // Rial -> 470,000 Toman
            currency: "IRR",
            isAvailable: true,
            url: "https://www.digikala.com/product/dkp-1/",
            providerId: "digikala",
            providerName: "دیجی‌کالا",
          },
          {
            // خار فنر لنت (قیمت پرت زیر ۳۵٪ میانگین)
            id: "torob:clip",
            title: "خار لنت ترمز پراید",
            rawPrice: 20000,
            currency: "IRT",
            isAvailable: true,
            url: "https://torob.com/p/clip/",
            providerId: "torob",
            providerName: "ترب",
          },
        ],
        reports: [
          {
            providerId: "torob",
            providerName: "ترب",
            status: "ok",
            rawCount: 2,
            validCount: 2,
            durationMs: 120,
            message: "2 قیمت دریافت شد",
          },
          {
            providerId: "digikala",
            providerName: "دیجی‌کالا",
            status: "ok",
            rawCount: 1,
            validCount: 1,
            durationMs: 185,
            message: "1 قیمت دریافت شد",
          },
          {
            providerId: "basalam",
            providerName: "باسلام",
            status: "error",
            rawCount: 0,
            validCount: 0,
            durationMs: 8000,
            message: "عدم پاسخ‌گویی منبع در زمان مجاز (Timeout)",
            errorCode: "TIMEOUT",
          },
        ],
      });

    // درخواست اول (Cache MISS) با حروف عربی ي و اعداد فارسی
    const req1 = new NextRequest(
      "http://localhost:3000/api/prices?q=%D9%84%D9%86%D8%AA+%D8%AA%D8%B1%D9%85%D8%B2+%D8%AC%D9%84%D9%88+%D9%BE%D8%B1%D8%A7%D9%8A%D8%AF&car=%D9%BE%D8%B1%D8%A7%DB%8C%D8%AF&brand=%D8%B9%D8%B8%D8%A7%D9%85"
    );
    const res1 = await GET(req1);
    expect(res1.status).toBe(200);
    expect(res1.headers.get("X-Price-Cache")).toBe("MISS");

    const data1 = (await res1.json()) as PriceSearchApiResponse;
    expect(data1.ok).toBe(true);
    expect(data1.query.combined).toBe("لنت ترمز جلو پراید عظام");
    expect(data1.hasValidPrices).toBe(true);
    expect(data1.cache.hit).toBe(false);
    expect(data1.filtering.outliersRemoved).toBe(1);
    expect(data1.stats?.minPriceToman).toBe(430000);
    expect(data1.stats?.maxPriceToman).toBe(470000);
    expect(data1.stats?.averagePriceToman).toBe(450000);
    expect(data1.items).toHaveLength(2);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // درخواست دوم با املای فارسی استاندارد -> باید فوری از کش ۳۰ دقیقه‌ای برگردد
    const req2 = new NextRequest(
      "http://localhost:3000/api/prices?q=%D9%84%D9%86%D8%AA+%D8%AA%D8%B1%D9%85%D8%B2+%D8%AC%D9%84%D9%88&car=%D9%BE%D8%B1%D8%A7%DB%8C%D8%AF&brand=%D8%B9%D8%B8%D8%A7%D9%85"
    );
    const res2 = await GET(req2);
    expect(res2.status).toBe(200);
    expect(res2.headers.get("X-Price-Cache")).toBe("HIT");

    const data2 = (await res2.json()) as PriceSearchApiResponse;
    expect(data2.cache.hit).toBe(true);
    expect(data2.stats?.averagePriceToman).toBe(450000);
    expect(fetchSpy).toHaveBeenCalledTimes(1); // هیچ درخواست تکراری به سایت‌ها ارسال نشده!
  });

  it("returns exact 'قیمت معتبر یافت نشد' with null stats when no valid prices exist", async () => {
    vi.spyOn(providersIndex, "fetchFromProviders").mockResolvedValue({
      items: [],
      reports: [
        {
          providerId: "torob",
          providerName: "ترب",
          status: "empty",
          rawCount: 0,
          validCount: 0,
          durationMs: 95,
          message: "کالایی یافت نشد",
        },
        {
          providerId: "digikala",
          providerName: "دیجی‌کالا",
          status: "error",
          rawCount: 0,
          validCount: 0,
          durationMs: 310,
          message: "پاسخ ناموفق از سرور منبع (کد 503)",
          errorCode: "HTTP_ERROR",
        },
      ],
    });

    const req = new NextRequest(
      "http://localhost:3000/api/prices?q=%D9%82%D8%B7%D8%B9%D9%87+%D9%86%D8%A7%D9%85%D9%88%D8%AC%D9%88%D8%AF+%D8%AA%D8%B3%D8%AA%DB%8C"
    );
    const res = await GET(req);
    expect(res.status).toBe(200);

    const data = (await res.json()) as PriceSearchApiResponse;
    expect(data.ok).toBe(true);
    expect(data.hasValidPrices).toBe(false);
    expect(data.stats).toBeNull();
    expect(data.items).toEqual([]);
    expect(data.message).toBe(NO_VALID_PRICE_MESSAGE);
  });
});
