export type ProviderErrorCode =
  | "TIMEOUT"
  | "HTTP_ERROR"
  | "INVALID_JSON"
  | "WAF_CHALLENGE"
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
    retries?: number;
    signal?: AbortSignal;
    fetchImpl?: typeof fetch;
  } = {}
): Promise<T> {
  // کاهش زمان Timeout پیش‌فرض از ۸ ثانیه به ۳.۸ ثانیه تا برنامه هرگز کند نشود
  const timeoutMs = options.timeoutMs ?? 3800;
  const maxAttempts = Math.max(1, (options.retries ?? 0) + 1);
  const fetchFn = options.fetchImpl ?? fetch;

  let lastError: ProviderFetchError | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    const onExternalAbort = () => controller.abort();
    if (options.signal) {
      if (options.signal.aborted) {
        clearTimeout(timeoutId);
        throw new ProviderFetchError(
          "درخواست لغو شد",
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
        const isWaf = response.status === 403 || response.status === 429;
        throw new ProviderFetchError(
          isWaf
            ? `محدودیت فایروال منبع (کد ${response.status})`
            : `پاسخ ناموفق سرور منبع (کد ${response.status})`,
          isWaf ? "WAF_CHALLENGE" : "HTTP_ERROR",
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

      const trimmed = rawText.trimStart();
      if (trimmed.startsWith("<!DOCTYPE") || trimmed.startsWith("<html")) {
        throw new ProviderFetchError(
          "فایروال منبع صفحه چالش امنیتی برگرداند",
          "WAF_CHALLENGE"
        );
      }

      try {
        return JSON.parse(rawText) as T;
      } catch {
        throw new ProviderFetchError(
          "ساختار پاسخ منبع JSON معتبر نیست",
          "INVALID_JSON"
        );
      }
    } catch (err) {
      if (err instanceof ProviderFetchError) {
        lastError = err;
        // خطاهای فایروال یا ساختار JSON را تکرار نکن تا زمان تلف نشود
        if (
          err.code === "WAF_CHALLENGE" ||
          err.code === "INVALID_JSON" ||
          err.code === "HTTP_ERROR"
        ) {
          throw err;
        }
      } else if (
        err instanceof Error &&
        (err.name === "AbortError" || err.name === "TimeoutError")
      ) {
        lastError = new ProviderFetchError(
          "کندی پاسخ منبع (Timeout)",
          "TIMEOUT"
        );
      } else {
        lastError = new ProviderFetchError(
          "عدم دسترسی شبکه‌ای به منبع",
          "NETWORK_ERROR"
        );
      }

      if (attempt === maxAttempts) {
        throw lastError;
      }
    } finally {
      clearTimeout(timeoutId);
      if (options.signal) {
        options.signal.removeEventListener("abort", onExternalAbort);
      }
    }
  }

  throw (
    lastError ??
    new ProviderFetchError("عدم دسترسی شبکه‌ای به منبع", "NETWORK_ERROR")
  );
}
