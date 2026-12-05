import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Cache Components is off on purpose: every screen in this tool is live,
  // per-user, per-brand data, so the classic dynamic-rendering model is the
  // simpler fit. Revisit before Next 17, which turns it on everywhere.
  cacheComponents: false,
  // Dev-only "N" badge; bottom-left would sit on the sidebar's user avatar.
  devIndicators: { position: "bottom-right" },
  serverExternalPackages: ["@prisma/client", "bcryptjs"],
  experimental: {
    serverActions: {
      // Local-dev uploads go through a route handler, not an action; this only
      // needs to cover form posts.
      bodySizeLimit: "2mb",
    },
  },
};

export default nextConfig;
