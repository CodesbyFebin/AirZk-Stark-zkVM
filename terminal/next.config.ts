import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@prisma/client"],
  typescript: { ignoreBuildErrors: false },
  experimental: {
    // this sandbox filesystem cannot persist the turbopack dev cache (os error 22),
    // which triggers repeated rebuilds and full page reloads — keep it in-memory
    turbopackFileSystemCacheForDev: false,
  },
};

export default nextConfig;
