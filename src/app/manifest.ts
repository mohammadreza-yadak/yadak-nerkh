import type { MetadataRoute } from "next";

export const dynamic = "force-static";

const basePath =
  process.env.GITHUB_PAGES_EXPORT === "true"
    ? process.env.NEXT_PUBLIC_BASE_PATH ?? "/yadak-nerkh"
    : "";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "یدک‌نرخ | استعلام آنلاین قیمت لوازم یدکی خودرو",
    short_name: "یدک‌نرخ",
    description:
      "استعلام رایگان، آنی و هوشمند قیمت روز قطعات و لوازم یدکی خودرو از منابع معتبر بازار ایران همراه با جستجوی صوتی فارسی",
    start_url: `${basePath}/`,
    scope: `${basePath}/`,
    display: "standalone",
    orientation: "portrait-primary",
    dir: "rtl",
    lang: "fa-IR",
    background_color: "#f8f7f4",
    theme_color: "#0f172a",
    categories: ["shopping", "utilities", "auto"],
    icons: [
      {
        src: `${basePath}/icons/icon-192.png`,
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: `${basePath}/icons/icon-192.png`,
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: `${basePath}/icons/icon-512.png`,
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: `${basePath}/icons/icon-512.png`,
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
