"use client";

import {
  AlertCircle,
  ArrowDownUp,
  CheckCircle2,
  Clock,
  ExternalLink,
  Filter,
  History,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import {
  type FormEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  BRAND_OPTIONS,
  QUICK_PART_PRESETS,
  type QuickPartPreset,
  VEHICLE_OPTIONS,
} from "@/lib/catalog";
import {
  CUSTOM_BACKEND_STORAGE_KEY,
  executeClientSideStaticLookup,
  getSavedBackendOrigin,
  normalizeBackendOrigin,
} from "@/lib/client-price-lookup";
import {
  buildSearchQuery,
  detectVehicleInPartText,
  englishDigitsToPersian,
  formatToman,
  normalizePersianText,
} from "@/lib/persian";
import type {
  PriceSearchApiResponse,
  ProviderId,
  ProviderReport,
} from "@/lib/providers/types";
import { ProductResultCard } from "./ProductResultCard";
import { PwaInstallControl } from "./PwaInstallControl";
import { VoiceSearchButton } from "./VoiceSearchButton";

type SortMode = "cheapest" | "closest-average" | "expensive";

const RECENT_STORAGE_KEY = "yadak-nerkh-recent-searches-v1";
const RECENT_CHANGE_EVENT = "yadak-nerkh-recent-change";

interface RecentQueryItem {
  part: string;
  car: string;
  brand: string;
  combined: string;
}

const EMPTY_RECENT_QUERIES: RecentQueryItem[] = [];
let cachedRawRecentJson: string | null = null;
let cachedParsedRecent: RecentQueryItem[] = EMPTY_RECENT_QUERIES;

function subscribeRecentQueries(callback: () => void): () => void {
  window.addEventListener("storage", callback);
  window.addEventListener(RECENT_CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(RECENT_CHANGE_EVENT, callback);
  };
}

function getRecentQueriesSnapshot(): RecentQueryItem[] {
  try {
    const raw = window.localStorage.getItem(RECENT_STORAGE_KEY);
    if (raw === cachedRawRecentJson) {
      return cachedParsedRecent;
    }
    cachedRawRecentJson = raw;
    if (!raw) {
      cachedParsedRecent = EMPTY_RECENT_QUERIES;
      return cachedParsedRecent;
    }
    const parsed = JSON.parse(raw);
    cachedParsedRecent = Array.isArray(parsed)
      ? (parsed.slice(0, 6) as RecentQueryItem[])
      : EMPTY_RECENT_QUERIES;
    return cachedParsedRecent;
  } catch {
    return EMPTY_RECENT_QUERIES;
  }
}

function ProviderStatusBadge({ report }: { report: ProviderReport }) {
  const icon =
    report.status === "ok" ? (
      <CheckCircle2
        aria-hidden="true"
        className="h-3.5 w-3.5 shrink-0"
        style={{ color: "var(--price-low-ink)" }}
      />
    ) : report.status === "empty" ? (
      <AlertCircle
        aria-hidden="true"
        className="h-3.5 w-3.5 shrink-0"
        style={{ color: "var(--accent-amber)" }}
      />
    ) : (
      <XCircle
        aria-hidden="true"
        className="h-3.5 w-3.5 shrink-0"
        style={{ color: "var(--price-high-ink)" }}
      />
    );

  const containerStyle =
    report.status === "ok"
      ? {
          backgroundColor: "var(--price-low-bg)",
          borderColor: "var(--price-low-border)",
          color: "var(--price-low-ink)",
        }
      : report.status === "empty"
        ? {
            backgroundColor: "var(--bg-surface-subtle)",
            borderColor: "var(--border-default)",
            color: "var(--text-secondary)",
          }
        : {
            backgroundColor: "var(--price-high-bg)",
            borderColor: "var(--price-high-border)",
            color: "var(--price-high-ink)",
          };

  const safeMsg =
    report.message.includes("<!DOCTYPE") ||
    report.message.includes("<html") ||
    report.message.length > 48
      ? report.status === "error"
        ? "محدودیت فایروال منبع"
        : `${report.message.slice(0, 42)}…`
      : report.message;

  return (
    <div
      className="inline-flex max-w-full items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium overflow-hidden"
      style={containerStyle}
    >
      {icon}
      <span className="font-bold shrink-0">{report.providerName}:</span>
      <span className="truncate max-w-[13rem] sm:max-w-[18rem]">
        {englishDigitsToPersian(safeMsg)}
      </span>
    </div>
  );
}

export function PriceLookupApp() {
  const [partInput, setPartInput] = useState("");
  const [selectedCar, setSelectedCar] = useState("");
  const [selectedBrand, setSelectedBrand] = useState("");

  const [isLoading, setIsLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [voiceStatus, setVoiceStatus] = useState<{
    text: string;
    isError: boolean;
  } | null>(null);

  const [apiResponse, setApiResponse] = useState<
    (PriceSearchApiResponse & { staticCorsBlocked?: boolean }) | null
  >(null);
  const [networkError, setNetworkError] = useState<string | null>(null);
  const [backendUrlInput, setBackendUrlInput] = useState<string>(() =>
    typeof window !== "undefined" ? getSavedBackendOrigin() : ""
  );
  const [backendSavedNotice, setBackendSavedNotice] = useState<string | null>(
    null
  );

  const [sortMode, setSortMode] = useState<SortMode>("cheapest");
  const [providerFilter, setProviderFilter] = useState<ProviderId | "all">(
    "all"
  );
  const recentQueries = useSyncExternalStore(
    subscribeRecentQueries,
    getRecentQueriesSnapshot,
    () => EMPTY_RECENT_QUERIES
  );

  const inputRef = useRef<HTMLInputElement | null>(null);
  const activeAbortRef = useRef<AbortController | null>(null);

  // بیدار کردن بی‌صدای سرور Render به محض باز شدن صفحه (قبل از اینکه کاربر تایپش را تمام کند)
  useEffect(() => {
    const origin = getSavedBackendOrigin();
    if (!origin) return;
    const controller = new AbortController();
    fetch(`${origin}/`, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    }).catch(() => {
      // نادیده گرفتن خطای پیش‌گرم‌سازی
    });
    return () => controller.abort();
  }, []);

  const saveRecentQuery = useCallback((entry: RecentQueryItem) => {
    try {
      const current = getRecentQueriesSnapshot();
      const filtered = current.filter(
        (item) => item.combined !== entry.combined
      );
      const updated = [entry, ...filtered].slice(0, 6);
      window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(updated));
      window.dispatchEvent(new Event(RECENT_CHANGE_EVENT));
    } catch {
      // نادیده گرفتن محدودیت localStorage
    }
  }, []);

  const combinedPreview = useMemo(() => {
    return buildSearchQuery(partInput, selectedCar, selectedBrand);
  }, [partInput, selectedCar, selectedBrand]);

  const vehicleOverriddenByText = useMemo(() => {
    if (!selectedCar || !partInput) return false;
    const detected = detectVehicleInPartText(partInput);
    if (!detected) return false;
    return !normalizePersianText(partInput)
      .toLowerCase()
      .includes(normalizePersianText(selectedCar).toLowerCase());
  }, [partInput, selectedCar]);

  const executeLookup = useCallback(
    async (options: {
      part: string;
      car: string;
      brand: string;
      forceRefresh?: boolean;
    }) => {
      const normalizedPart = normalizePersianText(options.part);
      if (!normalizedPart || normalizedPart.length < 2) {
        setValidationError(
          "لطفاً نام قطعه یدکی را وارد کنید (حداقل ۲ حرف، مثلاً: لنت ترمز جلو)."
        );
        inputRef.current?.focus();
        return;
      }

      setValidationError(null);
      setNetworkError(null);

      if (activeAbortRef.current) {
        activeAbortRef.current.abort();
      }
      const controller = new AbortController();
      activeAbortRef.current = controller;

      setIsLoading(true);
      setProviderFilter("all");

      try {
        const isStaticPagesMode =
          process.env.NEXT_PUBLIC_STATIC_EXPORT === "true";

        let typedResponse:
          | (PriceSearchApiResponse & { staticCorsBlocked?: boolean })
          | null = null;

        if (!isStaticPagesMode) {
          const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
          const params = new URLSearchParams();
          params.set("q", normalizedPart);
          if (options.car) params.set("car", options.car);
          if (options.brand) params.set("brand", options.brand);
          if (options.forceRefresh) params.set("refresh", "1");

          const res = await fetch(`${basePath}/api/prices?${params.toString()}`, {
            method: "GET",
            signal: controller.signal,
          });

          if (res.status === 404 || res.status === 405) {
            // اگر روی هاست استاتیک مثل GitHub Pages باز شده که سرور API ندارد، از موتور استاتیک استفاده کن
            typedResponse = await executeClientSideStaticLookup({
              part: normalizedPart,
              car: options.car,
              brand: options.brand,
              forceRefresh: options.forceRefresh,
              signal: controller.signal,
            });
          } else {
            const rawText = await res.text();
            let payload:
              | (Partial<PriceSearchApiResponse> & { error?: string })
              | null = null;
            if (rawText) {
              try {
                payload = JSON.parse(rawText);
              } catch {
                payload = null;
              }
            }

            if (!res.ok || !payload || !payload.ok) {
              setNetworkError(
                payload?.error ||
                  `پاسخ ناموفق از سرور دریافت شد (کد وضعیت HTTP ${res.status}).`
              );
              setApiResponse(null);
              return;
            }
            typedResponse = payload as PriceSearchApiResponse;
          }
        } else {
          typedResponse = await executeClientSideStaticLookup({
            part: normalizedPart,
            car: options.car,
            brand: options.brand,
            forceRefresh: options.forceRefresh,
            signal: controller.signal,
          });
        }

        setApiResponse(typedResponse);
        saveRecentQuery({
          part: normalizedPart,
          car: options.car,
          brand: options.brand,
          combined: typedResponse.query.combined,
        });
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
        setNetworkError(
          "ارتباط با سرور برنامه برقرار نشد. لطفاً اتصال شبکه را بررسی کنید."
        );
      } finally {
        if (activeAbortRef.current === controller) {
          setIsLoading(false);
        }
      }
    },
    [saveRecentQuery]
  );

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void executeLookup({
      part: partInput,
      car: selectedCar,
      brand: selectedBrand,
    });
  };

  // محافظت در برابر ارسال ناقص در حالت تایپ ترکیبی صفحه‌کلید (IME-safe Enter)
  const handleInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      const nativeEvent = e.nativeEvent;
      if (nativeEvent.isComposing || nativeEvent.keyCode === 229) {
        e.preventDefault();
      }
    }
  };

  const handleVoiceFinal = useCallback(
    (spokenText: string) => {
      setPartInput(spokenText);
      setValidationError(null);
      void executeLookup({
        part: spokenText,
        car: selectedCar,
        brand: selectedBrand,
      });
    },
    [executeLookup, selectedBrand, selectedCar]
  );

  const handlePresetClick = (preset: QuickPartPreset) => {
    const nextCar = preset.car ?? "";
    const nextBrand = preset.brand ?? "";
    setPartInput(preset.part);
    setSelectedCar(nextCar);
    setSelectedBrand(nextBrand);
    setValidationError(null);
    void executeLookup({
      part: preset.part,
      car: nextCar,
      brand: nextBrand,
    });
  };

  const handleRecentClick = (recent: RecentQueryItem) => {
    setPartInput(recent.part);
    setSelectedCar(recent.car);
    setSelectedBrand(recent.brand);
    setValidationError(null);
    void executeLookup({
      part: recent.part,
      car: recent.car,
      brand: recent.brand,
    });
  };

  const displayedItems = useMemo(() => {
    if (!apiResponse || !apiResponse.hasValidPrices) return [];

    const filtered =
      providerFilter === "all"
        ? apiResponse.items
        : apiResponse.items.filter(
            (item) => item.providerId === providerFilter
          );

    const avg = apiResponse.stats?.averagePriceToman ?? 0;
    const copy = [...filtered];

    if (sortMode === "cheapest") {
      copy.sort((a, b) => a.priceToman - b.priceToman);
    } else if (sortMode === "expensive") {
      copy.sort((a, b) => b.priceToman - a.priceToman);
    } else {
      copy.sort(
        (a, b) =>
          Math.abs(a.priceToman - avg) - Math.abs(b.priceToman - avg)
      );
    }

    return copy;
  }, [apiResponse, providerFilter, sortMode]);

  return (
    <div className="min-h-screen flex flex-col">
      {/* هدر اصلی برنامه */}
      <header
        className="sticky top-0 z-30 border-b backdrop-blur-md"
        style={{
          backgroundColor: "color-mix(in srgb, var(--bg-surface) 90%, transparent)",
          borderColor: "var(--border-default)",
        }}
      >
        <div className="mx-auto max-w-5xl px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
              style={{
                backgroundColor: "var(--brand-primary)",
                color: "var(--brand-primary-fg)",
              }}
            >
              <Wrench aria-hidden="true" className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <span className="block text-base sm:text-lg font-extrabold leading-tight">
                یدک‌نرخ
              </span>
              <span
                className="block text-xs truncate"
                style={{ color: "var(--text-muted)" }}
              >
                مرجع آزاد استعلام قیمت روز لوازم یدکی خودرو
              </span>
            </div>
          </div>

          <PwaInstallControl />
        </div>
      </header>

      {/* محتوای اصلی */}
      <main id="main-content" className="flex-1 mx-auto w-full max-w-5xl px-4 sm:px-6 py-6 sm:py-9 space-y-6">
        <section className="space-y-2">
          <h1
            id="main-heading"
            tabIndex={-1}
            className="text-2xl sm:text-3xl font-extrabold tracking-tight"
          >
            استعلام آنلاین و هوشمند قیمت قطعات یدکی خودرو
          </h1>
          <p
            className="text-sm sm:text-base max-w-3xl"
            style={{ color: "var(--text-secondary)" }}
          >
            نام قطعه را بنویسید یا با میکروفون بگویید تا قیمت واقعی بازار از منابع عمومی استخراج، از ریال به تومان یکسان‌سازی و پس از حذف قطعات فرعی (پیچ و خار زیر ۳۵٪ میانگین) محاسبه شود.
          </p>
        </section>

        {/* ناحیه جستجو و فیلترها */}
        <search aria-label="استعلام قیمت لوازم یدکی خودرو">
          <form
            id="parts-search-form"
            action="/api/prices"
            method="GET"
            onSubmit={handleSubmit}
            noValidate
            className="surface-card rounded-2xl p-4 sm:p-6 space-y-5"
          >
            {/* ردیف کادر جستجو و دکمه صوتی */}
            <div className="space-y-2">
              <label
                htmlFor="part-search-input"
                className="block text-sm font-bold"
              >
                نام قطعه یدکی <span aria-hidden="true">*</span>
              </label>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <div className="relative flex-1 flex items-center">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute right-3.5 h-5 w-5"
                    style={{ color: "var(--text-muted)" }}
                  />
                  <input
                    ref={inputRef}
                    id="part-search-input"
                    name="q"
                    type="search"
                    value={partInput}
                    onChange={(e) => {
                      setPartInput(e.target.value);
                      if (validationError) setValidationError(null);
                    }}
                    onKeyDown={handleInputKeyDown}
                    placeholder="مثلاً: لنت ترمز جلو، دیسک و صفحه، تسمه تایم، شمع موتور..."
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    enterKeyHint="search"
                    required
                    aria-invalid={validationError ? "true" : undefined}
                    aria-describedby={
                      validationError
                        ? "part-search-error"
                        : "part-search-helper"
                    }
                    className="w-full rounded-xl py-3 pr-11 pl-10 font-medium transition-colors"
                    style={{
                      backgroundColor: "var(--bg-surface-subtle)",
                      color: "var(--text-primary)",
                      border: validationError
                        ? "2px solid hsl(0 75% 50%)"
                        : "1px solid var(--border-default)",
                    }}
                  />
                  {partInput && (
                    <button
                      id="clear-search-button"
                      type="button"
                      onClick={() => {
                        setPartInput("");
                        setValidationError(null);
                        inputRef.current?.focus();
                      }}
                      aria-label="پاک کردن متن جستجو"
                      className="absolute left-2 inline-flex items-center justify-center rounded-lg p-1.5 cursor-pointer"
                      style={{ color: "var(--text-muted)" }}
                    >
                      <X aria-hidden="true" className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <VoiceSearchButton
                    disabled={isLoading}
                    onInterimTranscript={(text) => setPartInput(text)}
                    onFinalTranscript={handleVoiceFinal}
                    onVoiceFeedback={(text, isError) =>
                      setVoiceStatus(
                        text ? { text, isError: Boolean(isError) } : null
                      )
                    }
                  />

                  <button
                    id="submit-search-button"
                    type="submit"
                    disabled={isLoading}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 rounded-xl px-6 py-3 text-sm sm:text-base font-bold transition-colors cursor-pointer disabled:opacity-60"
                    style={{
                      backgroundColor: "var(--brand-primary)",
                      color: "var(--brand-primary-fg)",
                    }}
                  >
                    {isLoading ? (
                      <>
                        <RefreshCw
                          aria-hidden="true"
                          className="h-4 w-4 animate-spin"
                        />
                        <span>در حال استعلام...</span>
                      </>
                    ) : (
                      <>
                        <Search aria-hidden="true" className="h-4 w-4" />
                        <span>استعلام قیمت</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {validationError ? (
                <p
                  id="part-search-error"
                  role="alert"
                  className="text-xs sm:text-sm font-semibold"
                  style={{ color: "hsl(0 75% 48%)" }}
                >
                  {validationError}
                </p>
              ) : (
                <p
                  id="part-search-helper"
                  className="text-xs"
                  style={{ color: "var(--text-muted)" }}
                >
                  حروف عربی (ي/ك) و اعداد فارسی به‌طور خودکار استانداردسازی می‌شوند.
                </p>
              )}

              {voiceStatus && (
                <div
                  role={voiceStatus.isError ? "alert" : "status"}
                  aria-live="polite"
                  className="rounded-xl px-3.5 py-2 text-xs sm:text-sm font-medium"
                  style={{
                    backgroundColor: voiceStatus.isError
                      ? "var(--price-high-bg)"
                      : "var(--price-avg-bg)",
                    color: voiceStatus.isError
                      ? "var(--price-high-ink)"
                      : "var(--price-avg-ink)",
                    border: `1px solid ${
                      voiceStatus.isError
                        ? "var(--price-high-border)"
                        : "var(--price-avg-border)"
                    }`,
                  }}
                >
                  {voiceStatus.text}
                </div>
              )}
            </div>

            {/* فیلترهای اختیاری خودرو و برند/نوع قطعه */}
            <fieldset className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-0 p-0 m-0">
              <legend className="visually-hidden">
                فیلترهای اختیاری خودرو و برند قطعه
              </legend>

              <div className="space-y-1.5">
                <label
                  htmlFor="car-filter-select"
                  className="block text-xs sm:text-sm font-semibold"
                  style={{ color: "var(--text-secondary)" }}
                >
                  فیلتر خودرو (اختیاری)
                </label>
                <select
                  id="car-filter-select"
                  name="car"
                  value={selectedCar}
                  onChange={(e) => setSelectedCar(e.target.value)}
                  className="w-full rounded-xl px-3.5 py-2.5 text-sm font-medium cursor-pointer"
                  style={{
                    backgroundColor: "var(--bg-surface-subtle)",
                    color: "var(--text-primary)",
                    border: "1px solid var(--border-default)",
                  }}
                >
                  {VEHICLE_OPTIONS.map((opt) => (
                    <option key={opt.value || "all-cars"} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="brand-filter-select"
                  className="block text-xs sm:text-sm font-semibold"
                  style={{ color: "var(--text-secondary)" }}
                >
                  برند / نوع قطعه (اختیاری)
                </label>
                <select
                  id="brand-filter-select"
                  name="brand"
                  value={selectedBrand}
                  onChange={(e) => setSelectedBrand(e.target.value)}
                  className="w-full rounded-xl px-3.5 py-2.5 text-sm font-medium cursor-pointer"
                  style={{
                    backgroundColor: "var(--bg-surface-subtle)",
                    color: "var(--text-primary)",
                    border: "1px solid var(--border-default)",
                  }}
                >
                  {BRAND_OPTIONS.map((opt) => (
                    <option key={opt.value || "all-brands"} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </fieldset>

            {/* پیش‌نمایش عبارت ترکیب‌شده نهایی */}
            {combinedPreview && (
              <div
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2 text-xs"
                style={{
                  backgroundColor: "var(--bg-surface-subtle)",
                  color: "var(--text-secondary)",
                }}
              >
                <div className="space-y-0.5">
                  <div>
                    <span>عبارت نهایی جستجو: </span>
                    <strong style={{ color: "var(--text-primary)" }}>
                      «{combinedPreview}»
                    </strong>
                  </div>
                  {vehicleOverriddenByText && (
                    <p style={{ color: "var(--accent-amber-ink)" }}>
                      نام خودرو در متن قطعه تشخیص داده شد؛ از الحاق تکراری فیلتر خودرو جلوگیری شد.
                    </p>
                  )}
                </div>
                {(selectedCar || selectedBrand) && (
                  <button
                    id="reset-filters-button"
                    type="button"
                    onClick={() => {
                      setSelectedCar("");
                      setSelectedBrand("");
                    }}
                    className="underline font-semibold cursor-pointer"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    حذف فیلترها
                  </button>
                )}
              </div>
            )}

            {/* استعلام‌های پرکاربرد یک‌کلیکی */}
            <div className="space-y-2 pt-1">
              <span
                className="block text-xs font-semibold"
                style={{ color: "var(--text-muted)" }}
              >
                جستجوهای آماده پرمصرف:
              </span>
              <div className="flex flex-wrap gap-2">
                {QUICK_PART_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => handlePresetClick(preset)}
                    disabled={isLoading}
                    className="rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
                    style={{
                      backgroundColor: "var(--bg-surface-subtle)",
                      color: "var(--text-primary)",
                      border: "1px solid var(--border-default)",
                    }}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* تاریخچه جستجوهای اخیر کاربر */}
            {recentQueries.length > 0 && (
              <div
                className="space-y-2 pt-3 border-t"
                style={{ borderColor: "var(--border-default)" }}
              >
                <div className="flex items-center justify-between">
                  <span
                    className="inline-flex items-center gap-1.5 text-xs font-semibold"
                    style={{ color: "var(--text-muted)" }}
                  >
                    <History aria-hidden="true" className="h-3.5 w-3.5" />
                    <span>جستجوهای اخیر شما:</span>
                  </span>
                  <button
                    id="clear-recent-button"
                    type="button"
                    onClick={() => {
                      try {
                        window.localStorage.removeItem(RECENT_STORAGE_KEY);
                        window.dispatchEvent(new Event(RECENT_CHANGE_EVENT));
                      } catch {
                        // نادیده گرفتن
                      }
                    }}
                    className="text-xs underline cursor-pointer"
                    style={{ color: "var(--text-muted)" }}
                  >
                    پاک کردن تاریخچه
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {recentQueries.map((item) => (
                    <button
                      key={item.combined}
                      type="button"
                      onClick={() => handleRecentClick(item)}
                      disabled={isLoading}
                      className="rounded-lg px-2.5 py-1 text-xs font-medium cursor-pointer"
                      style={{
                        backgroundColor: "var(--accent-amber-soft)",
                        color: "var(--accent-amber-ink)",
                      }}
                    >
                      {item.combined}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </form>
        </search>

        {/* خطای شبکه داخلی */}
        {networkError && (
          <div
            role="alert"
            className="surface-card rounded-2xl p-5 flex items-start gap-3"
            style={{
              borderColor: "var(--price-high-border)",
              backgroundColor: "var(--price-high-bg)",
              color: "var(--price-high-ink)",
            }}
          >
            <AlertCircle aria-hidden="true" className="h-5 w-5 shrink-0 mt-0.5" />
            <div className="text-sm font-medium">{networkError}</div>
          </div>
        )}

        {/* وضعیت در حال بارگذاری */}
        {isLoading && (
          <section
            aria-label="در حال دریافت قیمت از منابع بازار"
            className="surface-card rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center gap-3">
              <RefreshCw
                aria-hidden="true"
                className="h-5 w-5 animate-spin"
                style={{ color: "var(--accent-amber)" }}
              />
              <p className="text-sm sm:text-base font-bold">
                در حال استعلام هم‌زمان از منابع عمومی (ترب، دیجی‌کالا و باسلام) و پالایش قیمت‌های پرت...
              </p>
            </div>
            <progress className="w-full h-2 rounded-full overflow-hidden" />
          </section>
        )}

        {/* نمایش نتایج استعلام */}
        {!isLoading && apiResponse && (
          <section aria-labelledby="results-heading" className="space-y-5">
            {/* نوار وضعیت منابع + وضعیت کش ۳۰ دقیقه‌ای */}
            <div className="surface-card rounded-2xl p-4 sm:p-5 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id="results-heading" className="text-base sm:text-lg font-extrabold">
                  نتیجه استعلام: «{apiResponse.query.combined}»
                </h2>

                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1 text-xs font-semibold"
                    style={{
                      backgroundColor: apiResponse.cache.hit
                        ? "var(--accent-amber-soft)"
                        : "var(--bg-surface-subtle)",
                      color: apiResponse.cache.hit
                        ? "var(--accent-amber-ink)"
                        : "var(--text-secondary)",
                    }}
                  >
                    <Clock aria-hidden="true" className="h-3.5 w-3.5" />
                    {apiResponse.cache.hit ? (
                      <span>
                        از کش ۳۰ دقیقه‌ای (
                        {englishDigitsToPersian(
                          Math.max(1, Math.ceil(apiResponse.cache.remainingSeconds / 60))
                        )}{" "}
                        دقیقه باقی‌مانده)
                      </span>
                    ) : (
                      <span>استعلام زنده از منابع</span>
                    )}
                  </span>

                  <button
                    id="force-refresh-button"
                    type="button"
                    onClick={() =>
                      void executeLookup({
                        part: apiResponse.query.part,
                        car: apiResponse.query.car,
                        brand: apiResponse.query.brand,
                        forceRefresh: true,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer"
                    style={{
                      backgroundColor: "var(--bg-surface-subtle)",
                      color: "var(--text-primary)",
                      border: "1px solid var(--border-default)",
                    }}
                  >
                    <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
                    <span>بروزرسانی آنی (بدون کش)</span>
                  </button>
                </div>
              </div>

              {/* وضعیت تک‌تک منابع */}
              <div className="flex flex-wrap items-center gap-2">
                {apiResponse.providers.map((report) => (
                  <ProviderStatusBadge
                    key={report.providerId}
                    report={report}
                  />
                ))}
              </div>

              {/* گزارش شفاف لایه ضدخطا و حذف قیمت‌های پرت */}
              {(apiResponse.filtering.outliersRemoved > 0 ||
                apiResponse.filtering.unavailableOrZeroRemoved > 0) && (
                <div
                  className="flex flex-wrap items-center gap-2 text-xs pt-2 border-t"
                  style={{
                    borderColor: "var(--border-default)",
                    color: "var(--text-secondary)",
                  }}
                >
                  <ShieldCheck
                    aria-hidden="true"
                    className="h-4 w-4 shrink-0"
                    style={{ color: "var(--accent-amber)" }}
                  />
                  <span>پالایش خودکار ضدخطا:</span>
                  {apiResponse.filtering.unavailableOrZeroRemoved > 0 && (
                    <span className="font-semibold">
                      حذف{" "}
                      {englishDigitsToPersian(
                        apiResponse.filtering.unavailableOrZeroRemoved
                      )}{" "}
                      کالای ناموجود یا بدون قیمت
                    </span>
                  )}
                  {apiResponse.filtering.outliersRemoved > 0 && (
                    <span className="font-semibold">
                      • حذف{" "}
                      {englishDigitsToPersian(
                        apiResponse.filtering.outliersRemoved
                      )}{" "}
                      قیمت پرت (لوازم فرعی زیر ۳۵٪ یا قیمت نامتعارف سقف بالا)
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* قانون عدم خطا: اگر هیچ قیمت معتبری یافت نشد، هیچ عددی نساز */}
            {!apiResponse.hasValidPrices || !apiResponse.stats ? (
              <div
                role="status"
                aria-live="polite"
                className="surface-card rounded-2xl p-6 sm:p-9 text-center space-y-4"
              >
                <div
                  className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-2xl"
                  style={{
                    backgroundColor: "var(--accent-amber-soft)",
                    color: "var(--accent-amber-ink)",
                  }}
                >
                  <AlertCircle aria-hidden="true" className="h-7 w-7" />
                </div>

                <h3 className="text-xl sm:text-2xl font-extrabold">
                  قیمت معتبر یافت نشد
                </h3>

                <p
                  className="mx-auto max-w-xl text-sm"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {apiResponse.staticCorsBlocked
                    ? "هاست استاتیک GitHub Pages سرور بک‌اند ندارد و مرورگر به دلیل قانون امنیتی CORS اجازه استعلام مستقیم از دیجی‌کالا، ترب و باسلام را بدون سرور واسط نمی‌دهد."
                    : apiResponse.providers.every((p) => p.status === "error")
                      ? "در حال حاضر دسترسی شبکه‌ای به سرورهای منابع استعلام برقرار نشد. مطابق قانون عدم خطا، هیچ قیمت تخمینی یا ساختگی نمایش داده نمی‌شود."
                      : "برای این عبارت، کالای موجود با قیمت معتبر در منابع بررسی‌شده پیدا نشد. نام قطعه را کوتاه‌تر یا عمومی‌تر وارد کنید یا فیلتر برند را تغییر دهید."}
                </p>

                {apiResponse.staticCorsBlocked && (
                  <div
                    className="mx-auto max-w-xl rounded-2xl p-4 sm:p-5 text-right space-y-4 border"
                    style={{
                      backgroundColor: "var(--bg-surface-subtle)",
                      borderColor: "var(--border-default)",
                    }}
                  >
                    <div className="flex items-start gap-2.5">
                      <Server
                        aria-hidden="true"
                        className="h-5 w-5 shrink-0 mt-0.5"
                        style={{ color: "var(--accent-amber)" }}
                      />
                      <div className="space-y-1.5 text-xs sm:text-sm">
                        <p className="font-bold">
                          فعال‌سازی سرور بک‌اند رایگان بدون نیاز به شماره موبایل و پیامک:
                        </p>
                        <p style={{ color: "var(--text-secondary)" }}>
                          چون Vercel شماره موبایل می‌خواهد، دو سرویس کاملاً رایگان که <strong>فقط با ایمیل یا اکانت گیت‌هاب (بدون پیامک و بدون کارت بانکی)</strong> باز می‌شوند برای پروژه شما آماده شده است:
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <a
                        href="https://dash.cloudflare.com/sign-up/workers-and-pages"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs sm:text-sm font-bold"
                        style={{
                          backgroundColor: "var(--brand-primary)",
                          color: "var(--brand-primary-fg)",
                        }}
                      >
                        <span>۱. ساخت Worker در کلودفلر (فقط با ایمیل)</span>
                        <ExternalLink aria-hidden="true" className="h-4 w-4" />
                      </a>

                      <a
                        href="https://raw.githubusercontent.com/mohammadreza-yadak/yadak-nerkh/main/cloudflare-worker/worker.js"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-bold border"
                        style={{
                          backgroundColor: "var(--bg-surface)",
                          color: "var(--text-primary)",
                          borderColor: "var(--border-default)",
                        }}
                      >
                        <span>دریافت کد آماده worker.js</span>
                        <ExternalLink aria-hidden="true" className="h-4 w-4" />
                      </a>

                      <a
                        href="https://render.com/deploy?repo=https://github.com/mohammadreza-yadak/yadak-nerkh"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-bold border"
                        style={{
                          backgroundColor: "var(--bg-surface)",
                          color: "var(--text-primary)",
                          borderColor: "var(--border-default)",
                        }}
                      >
                        <span>یا نصب یک‌کلیکی روی Render</span>
                        <ExternalLink aria-hidden="true" className="h-4 w-4" />
                      </a>
                    </div>

                    <div
                      className="pt-3 border-t space-y-2"
                      style={{ borderColor: "var(--border-default)" }}
                    >
                      <label
                        htmlFor="custom-backend-url-input"
                        className="block text-xs font-bold"
                      >
                        آدرس Worker یا سرور بک‌اند ساخته‌شده را اینجا وارد و ذخیره کنید:
                      </label>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          id="custom-backend-url-input"
                          type="url"
                          dir="ltr"
                          value={backendUrlInput}
                          onChange={(e) => setBackendUrlInput(e.target.value)}
                          placeholder="https://yadak-nerkh.YOUR-NAME.workers.dev"
                          className="flex-1 rounded-xl px-3 py-2 text-xs sm:text-sm font-mono"
                          style={{
                            backgroundColor: "var(--bg-surface)",
                            color: "var(--text-primary)",
                            border: "1px solid var(--border-default)",
                          }}
                        />
                        <button
                          id="save-backend-url-button"
                          type="button"
                          onClick={() => {
                            const cleanOrigin =
                              normalizeBackendOrigin(backendUrlInput);
                            if (!cleanOrigin) {
                              window.localStorage.removeItem(
                                CUSTOM_BACKEND_STORAGE_KEY
                              );
                              setBackendSavedNotice(
                                "آدرس سرور بک‌اند پاک شد."
                              );
                              return;
                            }
                            window.localStorage.setItem(
                              CUSTOM_BACKEND_STORAGE_KEY,
                              cleanOrigin
                            );
                            setBackendUrlInput(cleanOrigin);
                            setBackendSavedNotice(
                              `سرور ${cleanOrigin} ذخیره شد. در حال استعلام مجدد...`
                            );
                            void executeLookup({
                              part: apiResponse.query.part,
                              car: apiResponse.query.car,
                              brand: apiResponse.query.brand,
                              forceRefresh: true,
                            });
                          }}
                          className="rounded-xl px-4 py-2 text-xs sm:text-sm font-bold cursor-pointer"
                          style={{
                            backgroundColor: "var(--accent-amber-soft)",
                            color: "var(--accent-amber-ink)",
                            border: "1px solid var(--border-default)",
                          }}
                        >
                          ذخیره و استعلام مجدد
                        </button>
                      </div>
                      {backendSavedNotice && (
                        <p
                          className="text-xs font-medium"
                          style={{ color: "var(--price-low-ink)" }}
                        >
                          {backendSavedNotice}
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <>
                {/* سه کارت خلاصه قیمت بازار: کمترین، میانگین منطقی بازار، بیشترین */}
                <div
                  role="status"
                  aria-live="polite"
                  className="grid grid-cols-1 md:grid-cols-3 gap-3.5"
                >
                  <div
                    className="rounded-2xl p-4 sm:p-5 border"
                    style={{
                      backgroundColor: "var(--price-low-bg)",
                      borderColor: "var(--price-low-border)",
                      color: "var(--price-low-ink)",
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs sm:text-sm font-bold">
                        کمترین قیمت معتبر
                      </span>
                      <TrendingDown aria-hidden="true" className="h-5 w-5 shrink-0" />
                    </div>
                    <div className="mt-2 flex items-baseline gap-1.5">
                      <span className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                        {formatToman(apiResponse.stats.minPriceToman)}
                      </span>
                      <span className="text-xs sm:text-sm font-bold">
                        تومان
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs opacity-85">
                      حذف خودکار لوازم فرعی زیر{" "}
                      {formatToman(apiResponse.stats.outlierThresholdToman)}{" "}
                      تومان
                    </p>
                  </div>

                  <div
                    className="rounded-2xl p-4 sm:p-5 border"
                    style={{
                      backgroundColor: "var(--price-avg-bg)",
                      borderColor: "var(--price-avg-border)",
                      color: "var(--price-avg-ink)",
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs sm:text-sm font-bold">
                        میانگین منطقی بازار
                      </span>
                      <ShieldCheck aria-hidden="true" className="h-5 w-5 shrink-0" />
                    </div>
                    <div className="mt-2 flex items-baseline gap-1.5">
                      <span className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                        {formatToman(apiResponse.stats.averagePriceToman)}
                      </span>
                      <span className="text-xs sm:text-sm font-bold">
                        تومان
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs opacity-85">
                      میانه بازار:{" "}
                      {formatToman(apiResponse.stats.medianPriceToman)} تومان (
                      {englishDigitsToPersian(apiResponse.stats.validCount)}{" "}
                      کالای مرتبط)
                    </p>
                  </div>

                  <div
                    className="rounded-2xl p-4 sm:p-5 border"
                    style={{
                      backgroundColor: "var(--price-high-bg)",
                      borderColor: "var(--price-high-border)",
                      color: "var(--price-high-ink)",
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs sm:text-sm font-bold">
                        بیشترین قیمت منطقی
                      </span>
                      <TrendingUp aria-hidden="true" className="h-5 w-5 shrink-0" />
                    </div>
                    <div className="mt-2 flex items-baseline gap-1.5">
                      <span className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                        {formatToman(apiResponse.stats.maxPriceToman)}
                      </span>
                      <span className="text-xs sm:text-sm font-bold">
                        تومان
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs opacity-85">
                      پس از حذف پک‌های چندتایی و قیمت‌های پرت سقف بالا
                    </p>
                  </div>
                </div>

                {/* نوار ابزار مرتب‌سازی و فیلتر منبع */}
                <div className="surface-card rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className="inline-flex items-center gap-1 text-xs font-bold ml-1"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      <Filter aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>منبع:</span>
                    </span>
                    {(
                      [
                        { id: "all", label: "همه" },
                        { id: "torob", label: "ترب" },
                        { id: "digikala", label: "دیجی‌کالا" },
                        { id: "basalam", label: "باسلام" },
                      ] as const
                    ).map((tab) => {
                      const count =
                        tab.id === "all"
                          ? apiResponse.items.length
                          : apiResponse.items.filter(
                              (i) => i.providerId === tab.id
                            ).length;
                      const active = providerFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setProviderFilter(tab.id)}
                          aria-pressed={active}
                          className="rounded-xl px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer"
                          style={{
                            backgroundColor: active
                              ? "var(--brand-primary)"
                              : "var(--bg-surface-subtle)",
                            color: active
                              ? "var(--brand-primary-fg)"
                              : "var(--text-primary)",
                          }}
                        >
                          {tab.label} ({englishDigitsToPersian(count)})
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="sort-order-select"
                      className="inline-flex items-center gap-1 text-xs font-bold"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      <ArrowDownUp aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>چینش:</span>
                    </label>
                    <select
                      id="sort-order-select"
                      value={sortMode}
                      onChange={(e) => setSortMode(e.target.value as SortMode)}
                      className="rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer"
                      style={{
                        backgroundColor: "var(--bg-surface-subtle)",
                        color: "var(--text-primary)",
                        border: "1px solid var(--border-default)",
                      }}
                    >
                      <option value="cheapest">ارزان‌ترین قیمت</option>
                      <option value="closest-average">
                        نزدیک‌ترین به میانگین بازار
                      </option>
                      <option value="expensive">بیشترین قیمت</option>
                    </select>
                  </div>
                </div>

                {/* لیست کارت‌های محصولات */}
                <div className="product-results-container">
                  {displayedItems.length === 0 ? (
                    <div className="surface-card rounded-2xl p-6 text-center text-sm font-medium">
                      در این منبع خاص کالای معتبری ثبت نشده است. فیلتر «همه منابع» را انتخاب کنید.
                    </div>
                  ) : (
                    <ul
                      role="list"
                      className="grid grid-cols-1 md:grid-cols-2 gap-4"
                    >
                      {displayedItems.map((item) => (
                        <ProductResultCard
                          key={item.id}
                          item={item}
                          isLowestPrice={
                            item.priceToman ===
                            apiResponse.stats?.minPriceToman
                          }
                        />
                      ))}
                    </ul>
                  )}
                </div>
              </>
            )}
          </section>
        )}
      </main>

      {/* فوتر برنامه */}
      <footer
        className="border-t mt-10"
        style={{
          borderColor: "var(--border-default)",
          backgroundColor: "var(--bg-surface)",
        }}
      >
        <div className="mx-auto max-w-5xl px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs" style={{ color: "var(--text-muted)" }}>
          <p>
            <strong>یدک‌نرخ</strong> — استعلام رایگان بدون نیاز به کلید API • یکسان‌سازی خودکار به تومان • کش ۳۰ دقیقه‌ای حافظه
          </p>
          <p>
            قابل نصب به‌صورت اپلیکیشن PWA روی موبایل و دسکتاپ
          </p>
        </div>
      </footer>
    </div>
  );
}
