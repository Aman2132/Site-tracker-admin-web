import type { NextConfig } from "next";

import { httpsBase } from "./src/lib/photoFiles";

const r2Images = httpsBase(process.env.R2_PUBLIC_BASE_URL);

const nextConfig: NextConfig = {
  images: {
    // The phone supplies thumbnails. Browsers fetch images directly from both providers.
    unoptimized: true,
    remotePatterns: [
      { protocol: "https", hostname: "*.supabase.co" },
      ...(r2Images ? [{
        protocol: "https" as const,
        hostname: r2Images.hostname,
        port: r2Images.port,
        pathname: `${r2Images.pathname.replace(/\/$/, "")}/**`,
      }] : []),
    ],
  },
};

export default nextConfig;
