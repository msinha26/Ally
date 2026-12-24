import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // No remote images: the MEP ships no uploaded photos, and avatars are initials.
  images: { remotePatterns: [] },
  // The prompt .md files are read with readFileSync at request time, not
  // imported, so the bundler does not trace them - include them explicitly,
  // or a serverless deploy (Netlify) has no lib/prompts at its cwd and the
  // composed prompts throw at runtime.
  outputFileTracingIncludes: {
    "/**": ["./lib/prompts/**/*.md"],
  },
  experimental: {
    // Keep the client bundle small. The app shell has a 180 KB budget
    // (docs/specs/frontend-implementation.md section 7).
    optimizePackageImports: [],
    // PM 2026-12-24: tab taps must open the screen immediately. Every tab
    // page is force-dynamic, whose default client staleTime is 0 - each tap
    // went to the server before painting. The nav links prefetch their
    // route, and with dynamic staleTime 30 the router serves that
    // prefetched payload on tap for 30s instead of re-requesting.
    staleTimes: { dynamic: 30, static: 300 },
  },
};

export default nextConfig;
