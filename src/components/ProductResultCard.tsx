"use client";

import { ExternalLink, Package, Store } from "lucide-react";
import { useState } from "react";
import { englishDigitsToPersian, formatToman } from "@/lib/persian";
import type { ProviderId, ValidatedProductItem } from "@/lib/providers/types";

const PROVIDER_BADGE_STYLES: Record<
  ProviderId,
  { bg: string; ink: string; border: string }
> = {
  torob: {
    bg: "var(--price-high-bg)",
    ink: "var(--price-high-ink)",
    border: "var(--price-high-border)",
  },
  digikala: {
    bg: "var(--price-avg-bg)",
    ink: "var(--price-avg-ink)",
    border: "var(--price-avg-border)",
  },
  basalam: {
    bg: "var(--price-low-bg)",
    ink: "var(--price-low-ink)",
    border: "var(--price-low-border)",
  },
};

function getDeviationLabel(
  deviationPercent: number,
  isLowest: boolean
): { text: string; styleType: "low" | "avg" | "high" } {
  if (isLowest) {
    return { text: "کمترین قیمت بازار", styleType: "low" };
  }
  if (deviationPercent <= -10) {
    return {
      text: `${englishDigitsToPersian(Math.abs(deviationPercent))}٪ پایین‌تر از میانگین`,
      styleType: "low",
    };
  }
  if (Math.abs(deviationPercent) < 10) {
    return { text: "نزدیک به میانگین بازار", styleType: "avg" };
  }
  return {
    text: `${englishDigitsToPersian(deviationPercent)}٪ بالاتر از میانگین`,
    styleType: "high",
  };
}

export interface ProductResultCardProps {
  item: ValidatedProductItem;
  isLowestPrice: boolean;
}

export function ProductResultCard({
  item,
  isLowestPrice,
}: ProductResultCardProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const badgeStyle = PROVIDER_BADGE_STYLES[item.providerId];
  const deviation = getDeviationLabel(
    item.deviationFromAveragePercent,
    isLowestPrice
  );

  const deviationColors =
    deviation.styleType === "low"
      ? {
          bg: "var(--price-low-bg)",
          ink: "var(--price-low-ink)",
          border: "var(--price-low-border)",
        }
      : deviation.styleType === "avg"
        ? {
            bg: "var(--price-avg-bg)",
            ink: "var(--price-avg-ink)",
            border: "var(--price-avg-border)",
          }
        : {
            bg: "var(--price-high-bg)",
            ink: "var(--price-high-ink)",
            border: "var(--price-high-border)",
          };

  return (
    <li className="surface-card-interactive rounded-2xl p-4 flex flex-col justify-between gap-3.5 overflow-hidden">
      <div className="flex items-start gap-3">
        <div
          className="h-16 w-16 sm:h-20 sm:w-20 shrink-0 overflow-hidden rounded-xl flex items-center justify-center"
          style={{
            backgroundColor: "var(--bg-surface-subtle)",
            border: "1px solid var(--border-default)",
          }}
        >
          {item.imageUrl && !imgFailed ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.imageUrl}
              alt=""
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-contain p-1"
            />
          ) : (
            <Package
              aria-hidden="true"
              className="h-7 w-7 opacity-45"
              style={{ color: "var(--text-muted)" }}
            />
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className="inline-flex items-center rounded-lg px-2 py-0.5 text-[11px] font-bold whitespace-nowrap"
              style={{
                backgroundColor: badgeStyle.bg,
                color: badgeStyle.ink,
                border: `1px solid ${badgeStyle.border}`,
              }}
            >
              {item.providerName}
            </span>

            <span
              className="inline-flex items-center rounded-lg px-2 py-0.5 text-[11px] font-medium whitespace-nowrap"
              style={{
                backgroundColor: deviationColors.bg,
                color: deviationColors.ink,
                border: `1px solid ${deviationColors.border}`,
              }}
            >
              {deviation.text}
            </span>
          </div>

          <h3 className="text-sm sm:text-base font-bold leading-snug line-clamp-2">
            {item.title}
          </h3>

          {item.sellerName && (
            <p
              className="flex items-center gap-1.5 text-xs truncate"
              style={{ color: "var(--text-muted)" }}
            >
              <Store aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{item.sellerName}</span>
            </p>
          )}
        </div>
      </div>

      <div
        className="flex items-center justify-between gap-2 pt-3 border-t"
        style={{ borderColor: "var(--border-default)" }}
      >
        <div className="min-w-0">
          <div className="flex items-baseline gap-1">
            <span className="text-lg sm:text-2xl font-extrabold tracking-tight whitespace-nowrap">
              {formatToman(item.priceToman)}
            </span>
            <span
              className="text-xs font-semibold"
              style={{ color: "var(--text-secondary)" }}
            >
              تومان
            </span>
          </div>
        </div>

        <a
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`مشاهده ${item.title} در ${item.providerName}`}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold whitespace-nowrap transition-colors"
          style={{
            backgroundColor: "var(--brand-primary)",
            color: "var(--brand-primary-fg)",
          }}
        >
          <span>مشاهده در {item.providerName}</span>
          <ExternalLink aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        </a>
      </div>
    </li>
  );
}
