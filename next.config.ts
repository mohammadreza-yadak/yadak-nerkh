import os from "node:os";
import type { NextConfig } from "next";

const isGithubPagesExport = process.env.GITHUB_PAGES_EXPORT === "true";
const pagesBasePath = isGithubPagesExport
  ? process.env.NEXT_PUBLIC_BASE_PATH ?? "/yadak-nerkh"
  : "";

function getLocalNetworkOrigins(): string[] {
  const origins = new Set<string>(["localhost", "127.0.0.1", "0.0.0.0"]);
  const interfaces = os.networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === "IPv4" && entry.address) {
        origins.add(entry.address);
      }
    }
  }
  return Array.from(origins);
}

const nextConfig: NextConfig = {
  ...(isGithubPagesExport
    ? {
        output: "export",
        basePath: pagesBasePath,
        images: { unoptimized: true },
      }
    : {
        cacheComponents: true,
        partialPrefetching: true,
        allowedDevOrigins: getLocalNetworkOrigins(),
        async headers() {
          return [
            {
              source: "/sw.js",
              headers: [
                {
                  key: "Content-Type",
                  value: "application/javascript; charset=utf-8",
                },
                {
                  key: "Cache-Control",
                  value: "no-cache, no-store, must-revalidate",
                },
                {
                  key: "Service-Worker-Allowed",
                  value: "/",
                },
              ],
            },
          ];
        },
      }),
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
