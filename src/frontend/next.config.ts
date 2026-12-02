import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // No remote images: the MEP ships no uploaded photos, and avatars are initials.
  images: { remotePatterns: [] },
  experimental: {
    // Keep the client bundle small. The app shell has a 180 KB budget
    // (docs/specs/frontend-implementation.md section 7).
    optimizePackageImports: [],
  },
};

export default nextConfig;
