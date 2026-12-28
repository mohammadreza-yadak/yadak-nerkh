import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

const vazirmatn = localFont({
  src: "./fonts/Vazirmatn-Variable.woff2",
  variable: "--font-vazirmatn",
  weight: "100 900",
  display: "swap",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8f7f4" },
    { media: "(prefers-color-scheme: dark)", color: "#12161c" },
  ],
};

export const metadata: Metadata = {
  title: "یدک‌نرخ | استعلام آنلاین و رایگان قیمت لوازم یدکی خودرو",
  description:
    "استعلام آنی، رایگان و بدون کلید API قیمت روز قطعات و لوازم یدکی خودرو از منابع بازار ایران با حذف هوشمند قیمت‌های پرت، تبدیل خودکار ریال به تومان و جستجوی صوتی فارسی.",
  applicationName: "یدک‌نرخ",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "یدک‌نرخ",
  },
  icons: {
    icon: [
      { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="fa"
      dir="rtl"
      className={`${vazirmatn.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col">
        <a
          href="#main-heading"
          className="visually-hidden focus:fixed focus:top-3 focus:right-3 focus:z-50 focus:rounded-lg focus:px-4 focus:py-2.5 focus:font-semibold focus:shadow-lg"
          style={{
            backgroundColor: "var(--brand-primary)",
            color: "var(--brand-primary-fg)",
          }}
        >
          پرش به محتوای اصلی
        </a>
        {children}
      </body>
    </html>
  );
}
