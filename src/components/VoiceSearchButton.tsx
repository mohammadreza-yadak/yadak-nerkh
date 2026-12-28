"use client";

import { Mic, MicOff, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { normalizePersianText } from "@/lib/persian";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  readonly error: string;
  readonly message?: string;
}

interface SpeechRecognitionInstance extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: ((this: SpeechRecognitionInstance, ev: Event) => void) | null;
  onend: ((this: SpeechRecognitionInstance, ev: Event) => void) | null;
  onerror:
    | ((
        this: SpeechRecognitionInstance,
        ev: SpeechRecognitionErrorEventLike
      ) => void)
    | null;
  onresult:
    | ((this: SpeechRecognitionInstance, ev: SpeechRecognitionEventLike) => void)
    | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  }
}

export interface VoiceSearchButtonProps {
  onInterimTranscript?: (text: string) => void;
  onFinalTranscript: (normalizedText: string) => void;
  onVoiceFeedback?: (message: string | null, isError?: boolean) => void;
  disabled?: boolean;
}

function getSpeechErrorMessage(errorCode: string): string {
  switch (errorCode) {
    case "not-allowed":
    case "service-not-allowed":
      return "دسترسی به میکروفون مسدود است. لطفاً مجوز میکروفون مرورگر را فعال کنید.";
    case "no-speech":
      return "صدایی تشخیص داده نشد. لطفاً دوباره روی میکروفون بزنید و نام قطعه را بگویید.";
    case "audio-capture":
      return "میکروفونی روی دستگاه شما شناسایی نشد.";
    case "network":
      return "سرویس تشخیص گفتار مرورگر به اتصال اینترنت نیاز دارد.";
    case "aborted":
      return "";
    default:
      return "خطا در تشخیص گفتار فارسی رخ داد. می‌توانید نام قطعه را تایپ کنید.";
  }
}

const noopSubscribe = () => () => {};

export function VoiceSearchButton({
  onInterimTranscript,
  onFinalTranscript,
  onVoiceFeedback,
  disabled = false,
}: VoiceSearchButtonProps) {
  const [isListening, setIsListening] = useState(false);
  const isSupported = useSyncExternalStore(
    noopSubscribe,
    () => Boolean(window.SpeechRecognition || window.webkitSpeechRecognition),
    () => true
  );
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // نادیده گرفتن خطای بستن هنگام unmount
        }
      }
    };
  }, []);

  const toggleListening = useCallback(() => {
    if (typeof window === "undefined") return;

    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      onVoiceFeedback?.(null, false);
      return;
    }

    if (!window.isSecureContext) {
      onVoiceFeedback?.(
        "مرورگرهای موبایل در شبکه محلی (HTTP غیر امن) دسترسی میکروفون را محدود می‌کنند؛ برای جستجوی صوتی از localhost یا HTTPS استفاده کنید.",
        true
      );
      return;
    }

    const Ctor =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Ctor) {
      onVoiceFeedback?.(
        "مرورگر فعلی از Web Speech API پشتیبانی نمی‌کند. لطفاً از مرورگر کروم، اج یا سافاری استفاده کنید.",
        true
      );
      return;
    }

    try {
      const recognition = new Ctor();
      recognition.lang = "fa-IR";
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      let latestFinal = "";

      recognition.onstart = () => {
        setIsListening(true);
        onVoiceFeedback?.(
          "در حال شنیدن به فارسی... نام قطعه (مثلاً: لنت ترمز جلو پراید) را بگویید.",
          false
        );
      };

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        let interim = "";
        let finalChunk = "";

        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          const transcript = result?.[0]?.transcript ?? "";
          if (result.isFinal) {
            finalChunk += transcript;
          } else {
            interim += transcript;
          }
        }

        if (interim) {
          const cleanInterim = normalizePersianText(interim);
          onInterimTranscript?.(cleanInterim);
          onVoiceFeedback?.(`تشخیص لحظه‌ای: «${cleanInterim}»`, false);
        }

        if (finalChunk) {
          latestFinal = normalizePersianText(finalChunk);
          if (latestFinal) {
            onVoiceFeedback?.(`ثبت صوتی: «${latestFinal}»`, false);
            onFinalTranscript(latestFinal);
          }
        }
      };

      recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
        setIsListening(false);
        const msg = getSpeechErrorMessage(event.error);
        if (msg) {
          onVoiceFeedback?.(msg, true);
        }
      };

      recognition.onend = () => {
        setIsListening(false);
        if (!latestFinal) {
          // اگر متنی ثبت نشده، پیام راهنما پس از پایان پاک شود
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setIsListening(false);
      onVoiceFeedback?.(
        "امکان فعال‌سازی میکروفون وجود نداشت. لطفاً دسترسی میکروفون را بررسی کنید.",
        true
      );
    }
  }, [isListening, onFinalTranscript, onInterimTranscript, onVoiceFeedback]);

  return (
    <button
      id="voice-search-button"
      type="button"
      onClick={toggleListening}
      disabled={disabled}
      aria-pressed={isListening}
      aria-label={
        isListening
          ? "توقف ضبط صدای نام قطعه"
          : "جستجوی صوتی نام قطعه به زبان فارسی"
      }
      className="relative inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors cursor-pointer disabled:opacity-50"
      style={{
        backgroundColor: isListening
          ? "hsl(0 78% 52%)"
          : "var(--bg-surface-subtle)",
        color: isListening ? "#ffffff" : "var(--text-primary)",
        border: isListening
          ? "1px solid hsl(0 78% 44%)"
          : "1px solid var(--border-default)",
      }}
    >
      {isListening && (
        <span
          aria-hidden="true"
          className="voice-listening-ring pointer-events-none absolute inset-0 rounded-xl"
          style={{ border: "2px solid hsl(0 82% 56%)" }}
        />
      )}
      {!isSupported ? (
        <MicOff aria-hidden="true" className="h-5 w-5 shrink-0 opacity-70" />
      ) : isListening ? (
        <Square aria-hidden="true" className="h-4 w-4 shrink-0 fill-current" />
      ) : (
        <Mic aria-hidden="true" className="h-5 w-5 shrink-0" />
      )}
      <span className="hidden sm:inline">
        {isListening ? "توقف صدا" : "جستجوی صوتی"}
      </span>
    </button>
  );
}
