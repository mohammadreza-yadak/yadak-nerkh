import { basalamProvider } from "./basalam";
import { digikalaProvider } from "./digikala";
import { ProviderFetchError } from "./http";
import { torobProvider } from "./torob";
import type {
  PartPriceProvider,
  ProviderReport,
  RawProviderItem,
} from "./types";

export const DEFAULT_PROVIDERS: readonly PartPriceProvider[] = [
  torobProvider,
  digikalaProvider,
  basalamProvider,
];

export interface MultiProviderFetchOutput {
  items: RawProviderItem[];
  reports: ProviderReport[];
}

/**
 * اجرای موازی و ضدخطای تمامی منابع قیمت با Promise.allSettled
 * در صورت خرابی، Timeout یا تغییر ساختار یک منبع، سایر منابع بدون کرش کردن به کار ادامه می‌دهند.
 */
export async function fetchFromProviders(
  query: string,
  providers: readonly PartPriceProvider[] = DEFAULT_PROVIDERS
): Promise<MultiProviderFetchOutput> {
  const executions = await Promise.allSettled(
    providers.map(async (provider) => {
      const startedAt = Date.now();
      try {
        const items = await provider.search(query);
        const durationMs = Date.now() - startedAt;
        const availablePositiveCount = items.filter(
          (i) =>
            i.isAvailable &&
            typeof i.rawPrice === "number" &&
            Number.isFinite(i.rawPrice) &&
            i.rawPrice > 0
        ).length;

        const report: ProviderReport =
          items.length === 0 || availablePositiveCount === 0
            ? {
                providerId: provider.id,
                providerName: provider.name,
                status: "empty",
                rawCount: items.length,
                validCount: 0,
                durationMs,
                message:
                  items.length === 0
                    ? "کالایی یافت نشد"
                    : "فقط کالای ناموجود یافت شد",
              }
            : {
                providerId: provider.id,
                providerName: provider.name,
                status: "ok",
                rawCount: items.length,
                validCount: availablePositiveCount,
                durationMs,
                message: `${availablePositiveCount} قیمت دریافت شد`,
              };

        return { items, report };
      } catch (err) {
        const durationMs = Date.now() - startedAt;
        const errorCode =
          err instanceof ProviderFetchError ? err.code : "UNKNOWN_ERROR";
        const message =
          err instanceof Error && err.message
            ? err.message
            : "خطا در ارتباط با منبع";

        const report: ProviderReport = {
          providerId: provider.id,
          providerName: provider.name,
          status: "error",
          rawCount: 0,
          validCount: 0,
          durationMs,
          message,
          errorCode,
        };

        return { items: [] as RawProviderItem[], report };
      }
    })
  );

  const allItems: RawProviderItem[] = [];
  const reports: ProviderReport[] = [];

  for (const result of executions) {
    if (result.status === "fulfilled") {
      allItems.push(...result.value.items);
      reports.push(result.value.report);
    }
  }

  return {
    items: allItems,
    reports,
  };
}
