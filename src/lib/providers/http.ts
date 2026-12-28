export type ProviderErrorCode =
  | "TIMEOUT"
  | "HTTP_ERROR"
  | "INVALID_JSON"
  | "SCHEMA_CHANGED"
  | "NETWORK_ERROR";

export class ProviderFetchError extends Error {
  readonly code: ProviderErrorCode;
  readonly statusCode?: number;

  constructor(
    message: string,
    code: ProviderErrorCode,
    statusCode?: number
  ) {
    super(message);
    this.name = "ProviderFetchError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

export const STANDARD_BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export function buildBrowserHeaders(options?: {
  referer?: string;
  origin?: string;
}): Record<string, string> {
  const headers: Record<string, string> = {
    "User-Agent": STANDARD_BROWSER_USER_AGENT,
    Accept: "application/json, text/plain, */*",
    "Accept-Language": "fa-IR,fa;q=0.9,en-US;q=0.8,en;q=0.7",
    "Cache-Control": "no-cache",
    Pragma: "no-cache",
    "Sec-Ch-Ua":
      '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
    "Sec-Ch-Ua-Mobile": "?0",
    "Sec-Ch-Ua-Platform": '"Windows"',
    "Sec-Fetch-Dest": "empty",
    "Sec-Fetch-Mode": "cors",
    "Sec-Fetch-Site": "same-site",
  };

  if (options?.referer) {
    headers.Referer = options.referer;
  }
  if (options?.origin) {
    headers.Origin = options.origin;
  }

  return headers;
}

export async function fetchJsonWithBrowserHeaders<T>(
  url: string,
  options: {
    referer?: string;
    origin?: string;
    timeoutMs?: number;
    signal?: AbortSignal;
    fetchImpl?: typeof fetch;
  } = {}
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 8000;
  const fetchFn = options.fetchImpl ?? fetch;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) {
      clearTimeout(timeoutId);
      throw new ProviderFetchError(
        "مهلت زمانی پاسخ‌گویی منبع به پایان رسید",
        "TIMEOUT"
      );
    }
    options.signal.addEventListener("abort", onExternalAbort, { once: true });
  }

  try {
    const response = await fetchFn(url, {
      method: "GET",
      headers: buildBrowserHeaders({
        referer: options.referer,
        origin: options.origin,
      }),
      cache: "no-store",
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new ProviderFetchError(
        `پاسخ ناموفق از سرور منبع (کد ${response.status})`,
        "HTTP_ERROR",
        response.status
      );
    }

    const rawText = await response.text();
    if (!rawText || !rawText.trim()) {
      throw new ProviderFetchError(
        "پاسخ خالی از منبع دریافت شد",
        "INVALID_JSON"
      );
    }

    try {
      return JSON.parse(rawText) as T;
    } catch {
      throw new ProviderFetchError(
        "پاسخ دریافتی فرمت JSON معتبر ندارد (احتمال محدودیت WAF یا تغییر ساختار)",
        "INVALID_JSON"
      );
    }
  } catch (err) {
    if (err instanceof ProviderFetchError) {
      throw err;
    }
    if (
      err instanceof Error &&
      (err.name === "AbortError" || err.name === "TimeoutError")
    ) {
      throw new ProviderFetchError(
        "عدم پاسخ‌گویی منبع در زمان مجاز (Timeout)",
        "TIMEOUT"
      );
    }
    throw new ProviderFetchError(
      "عدم دسترسی شبکه‌ای به منبع استعلام",
      "NETWORK_ERROR"
    );
  } finally {
    clearTimeout(timeoutId);
    if (options.signal) {
      options.signal.removeEventListener("abort", onExternalAbort);
    }
  }
}
