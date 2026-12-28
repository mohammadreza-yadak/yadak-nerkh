export type CurrencyCode = "IRR" | "IRT";

export type ProviderId = "torob" | "digikala" | "basalam";

export type ProviderHealthStatus = "ok" | "empty" | "error";

export interface RawProviderItem {
  id: string;
  title: string;
  rawPrice: number | null | undefined;
  currency: CurrencyCode;
  isAvailable: boolean;
  url: string;
  providerId: ProviderId;
  providerName: string;
  sellerName?: string;
  imageUrl?: string;
}

export interface ValidatedProductItem {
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
  deviationFromAveragePercent: number;
}

export interface ProviderReport {
  providerId: ProviderId;
  providerName: string;
  status: ProviderHealthStatus;
  rawCount: number;
  validCount: number;
  durationMs: number;
  message: string;
  errorCode?: string;
}

export interface MarketPriceStats {
  minPriceToman: number;
  averagePriceToman: number;
  maxPriceToman: number;
  medianPriceToman: number;
  initialMeanBeforeOutliersToman: number;
  outlierThresholdToman: number;
  validCount: number;
}

export interface PriceSearchApiResponse {
  ok: boolean;
  query: {
    part: string;
    car: string;
    brand: string;
    combined: string;
  };
  hasValidPrices: boolean;
  message: string;
  stats: MarketPriceStats | null;
  items: ValidatedProductItem[];
  filtering: {
    totalRawItems: number;
    unavailableOrZeroRemoved: number;
    duplicatesRemoved: number;
    outliersRemoved: number;
    outlierRatioThreshold: number;
  };
  providers: ProviderReport[];
  cache: {
    hit: boolean;
    cachedAt: string;
    expiresAt: string;
    remainingSeconds: number;
    ttlMinutes: number;
  };
  fetchedAt: string;
}

export interface PartPriceProvider {
  readonly id: ProviderId;
  readonly name: string;
  readonly defaultCurrency: CurrencyCode;
  readonly homepageUrl: string;
  search(query: string, signal?: AbortSignal): Promise<RawProviderItem[]>;
}
