"use client";

import { Download, Moon, Smartphone, Sun, Wifi, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

const THEME_EVENT = "yadak-nerkh-theme-change";

function subscribeStandalone(callback: () => void): () => void {
  const mql = window.matchMedia("(display-mode: standalone)");
  mql.addEventListener("change", callback);
  window.addEventListener("appinstalled", callback);
  return () => {
    mql.removeEventListener("change", callback);
    window.removeEventListener("appinstalled", callback);
  };
}

function getStandaloneSnapshot(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone ===
      true
  );
}

function subscribeTheme(callback: () => void): () => void {
  const mql = window.matchMedia("(prefers-color-scheme: dark)");
  mql.addEventListener("change", callback);
  window.addEventListener(THEME_EVENT, callback);
  return () => {
    mql.removeEventListener("change", callback);
    window.removeEventListener(THEME_EVENT, callback);
  };
}

function getThemeSnapshot(): "light" | "dark" {
  const stored = window.localStorage.getItem("yadak-nerkh-theme");
  if (stored === "light" || stored === "dark") {
    return stored;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

export function PwaInstallControl() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const isStandalone = useSyncExternalStore(
    subscribeStandalone,
    getStandaloneSnapshot,
    () => false
  );
  const theme = useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    () => "light"
  );
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const storedTheme = window.localStorage.getItem("yadak-nerkh-theme");
    if (storedTheme === "light" || storedTheme === "dark") {
      document.documentElement.setAttribute("data-theme", storedTheme);
    }

    if ("serviceWorker" in navigator) {
      const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
      navigator.serviceWorker
        .register(`${basePath}/sw.js`, { scope: `${basePath}/` })
        .catch(() => {
          // در شبکه محلی غیر HTTPS ثبت SW بدون کرش رد می‌شود
        });
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt
      );
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const toggleTheme = () => {
    const nextTheme = theme === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", nextTheme);
    try {
      window.localStorage.setItem("yadak-nerkh-theme", nextTheme);
      window.dispatchEvent(new Event(THEME_EVENT));
    } catch {
      // نادیده گرفتن محدودیت ذخیره‌سازی
    }
  };

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setDeferredPrompt(null);
      }
      return;
    }
    dialogRef.current?.showModal();
  };

  return (
    <div className="flex items-center gap-2 shrink-0">
      {!isStandalone && (
        <button
          id="pwa-install-button"
          type="button"
          onClick={handleInstallClick}
          className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer"
          style={{
            backgroundColor: "var(--accent-amber-soft)",
            color: "var(--accent-amber-ink)",
            border: "1px solid var(--border-default)",
          }}
        >
          {deferredPrompt ? (
            <Download aria-hidden="true" className="h-4 w-4 shrink-0" />
          ) : (
            <Smartphone aria-hidden="true" className="h-4 w-4 shrink-0" />
          )}
          <span>{deferredPrompt ? "نصب برنامه" : "نصب موبایل"}</span>
        </button>
      )}

      <button
        id="theme-toggle-button"
        type="button"
        onClick={toggleTheme}
        aria-label={
          theme === "dark" ? "تغییر به حالت روشن" : "تغییر به حالت تیره"
        }
        className="inline-flex items-center justify-center rounded-xl p-2.5 transition-colors cursor-pointer"
        style={{
          backgroundColor: "var(--bg-surface-subtle)",
          color: "var(--text-primary)",
          border: "1px solid var(--border-default)",
        }}
      >
        {theme === "dark" ? (
          <Sun aria-hidden="true" className="h-4 w-4" />
        ) : (
          <Moon aria-hidden="true" className="h-4 w-4" />
        )}
      </button>

      <dialog
        ref={dialogRef}
        id="pwa-guide-dialog"
        aria-labelledby="pwa-guide-title"
        className="m-auto w-[min(92vw,32rem)] rounded-2xl p-0 shadow-2xl"
        style={{
          backgroundColor: "var(--bg-surface)",
          color: "var(--text-primary)",
          border: "1px solid var(--border-default)",
        }}
      >
        <div className="p-5 sm:p-6">
          <div
            className="flex items-start justify-between gap-3 pb-4 border-b"
            style={{ borderColor: "var(--border-default)" }}
          >
            <div className="flex items-center gap-2.5">
              <span
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl"
                style={{
                  backgroundColor: "var(--accent-amber-soft)",
                  color: "var(--accent-amber-ink)",
                }}
              >
                <Wifi aria-hidden="true" className="h-5 w-5" />
              </span>
              <div>
                <h2
                  id="pwa-guide-title"
                  className="text-base sm:text-lg font-bold"
                >
                  نصب روی گوشی موبایل (شبکه محلی)
                </h2>
                <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                  استفاده به‌صورت اپلیکیشن مستقل (PWA)
                </p>
              </div>
            </div>
            <button
              id="close-pwa-dialog-button"
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label="بستن پنجره راهنما"
              className="rounded-lg p-2 cursor-pointer"
              style={{ color: "var(--text-secondary)" }}
            >
              <X aria-hidden="true" className="h-5 w-5" />
            </button>
          </div>

          <ol
            className="mt-4 space-y-3 text-sm list-decimal pr-5"
            style={{ color: "var(--text-secondary)" }}
          >
            <li>
              سرور برنامه به صورت پیش‌فرض روی شبکه محلی (
              <code>0.0.0.0:3000</code>) اجرا می‌شود. گوشی موبایل و کامپیوتر را
              به یک وای‌فای یا هات‌اسپات متصل کنید.
            </li>
            <li>
              در مرورگر موبایل، آدرس IP محلی سیستم را باز کنید (مثلاً{" "}
              <code
                dir="ltr"
                className="rounded px-1.5 py-0.5 text-xs font-mono"
                style={{ backgroundColor: "var(--bg-surface-subtle)" }}
              >
                http://192.168.1.10:3000
              </code>
              ).
            </li>
            <li>
              <strong>در اندروید (کروم):</strong> از منوی سه‌نقطه بالا گزینه{" "}
              <strong>Add to Home screen</strong> یا{" "}
              <strong>نصب برنامه</strong> را بزنید.
            </li>
            <li>
              <strong>در آیفون (سافاری):</strong> دکمه <strong>Share</strong>{" "}
              پایین صفحه و سپس <strong>Add to Home Screen</strong> را انتخاب
              کنید.
            </li>
          </ol>

          <div className="mt-5 flex justify-end">
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="rounded-xl px-4 py-2.5 text-sm font-semibold cursor-pointer"
              style={{
                backgroundColor: "var(--brand-primary)",
                color: "var(--brand-primary-fg)",
              }}
            >
              متوجه شدم
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
