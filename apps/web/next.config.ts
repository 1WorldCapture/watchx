import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@watchx/shared", "@watchx/client"],
  async headers() {
    return ["/authorize", "/connections"].map((source) => ({
      source,
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "same-origin" },
      ],
    }));
  },
};

export default nextConfig;
