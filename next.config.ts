import type { NextConfig } from "next";

function supabaseImagePatterns(): NonNullable<
  NextConfig["images"]
>["remotePatterns"] {
  // Always allow every Supabase project's public storage bucket. Production
  // avatars may live on a different project host than SUPABASE_URL (e.g. media
  // project vs database project). Narrowing to one hostname caused
  // INVALID_IMAGE_OPTIMIZE_REQUEST 400s for live profile photos.
  const patterns: NonNullable<NextConfig["images"]>["remotePatterns"] = [
    {
      protocol: "https",
      hostname: "*.supabase.co",
      pathname: "/storage/v1/object/public/**",
    },
  ];
  const url = process.env.SUPABASE_URL?.trim();
  if (!url) return patterns;
  try {
    const { hostname } = new URL(url);
    if (hostname && hostname !== "*.supabase.co") {
      patterns.push({
        protocol: "https",
        hostname,
        pathname: "/storage/v1/object/public/**",
      });
    }
  } catch {
    // Keep the wildcard fallback above.
  }
  return patterns;
}

const nextConfig: NextConfig = {
  /**
   * Ship libvips with the functions that resize uploaded media.
   *
   * `sharp` is already on Next's auto-external list, so it is loaded with a
   * native `require` at runtime rather than bundled — but its platform binary
   * lives in an *optional* dependency (`@img/sharp-libvips-linux-x64`), and
   * file tracing was not following the external module into it. The function
   * shipped with `sharp` present and `libvips-cpp.so` absent, so every avatar
   * and cover upload died in `optimizeProfileMediaImage` with
   * ERR_DLOPEN_FAILED and told the capper their photo was the problem:
   *
   *   Could not load the "sharp" module using the linux-x64 runtime
   *   ERR_DLOPEN_FAILED: libvips-cpp.so.8.18.3: cannot open shared object file
   *
   * Keyed by route because tracing is per-function: upload actions are reached
   * from the capper profile and admin email pages, while `/api/*` covers any
   * future route handler that resizes. Globbed across every `@img` platform
   * package so a sharp upgrade that renames the binary cannot silently
   * re-break it.
   */
  /**
   * Load the recap canvas natively instead of bundling it.
   *
   * `@napi-rs/canvas` resolves a platform `.node` binary at require time.
   * Webpack has no loader for one, so bundling it fails the build outright —
   * the same shape of problem `sharp` has above, and the same cure.
   */
  serverExternalPackages: ["@napi-rs/canvas"],
  outputFileTracingIncludes: {
    "/dashboard/profile": ["./node_modules/@img/**/*"],
    "/admin/messages": ["./node_modules/@img/**/*"],
    "/admin/emails": ["./node_modules/@img/**/*"],
    "/api/*": ["./node_modules/@img/**/*"],
    "/api/og/honor/**": [
      "./data/og/honor-neon-plate.jpg",
      "./data/og/fonts/*.ttf",
    ],
    // The scheduler draws the recap graphic server-side, so the native canvas
    // and every brand face it registers must ship with that function.
    "/api/cron/recap-schedules": [
      "./node_modules/@napi-rs/canvas*/**/*",
      "./data/og/fonts/*.ttf",
    ],
    "/api/cron/odds-replay": [
      "./data/odds-snapshots/2026-08-25T15-08Z.json.gz",
    ],
  },

  // Profile media server actions accept up to 5 MB (cover) plus multipart
  // overhead — the default 1 MB Server Action limit rejects most phone photos.
  experimental: {
    serverActions: {
      bodySizeLimit: "6mb",
      // www and apex both serve the app with no redirect. Server Actions
      // reject a POST whose Origin does not match Host — that throw is the
      // live "We couldn't save your profile" toast. Allow both public hosts.
      allowedOrigins: [
        "sportscappersleaderboard.com",
        "www.sportscappersleaderboard.com",
        "scl-marketplace.vercel.app",
      ],
    },
  },
  images: {
    remotePatterns: [
      ...(supabaseImagePatterns() ?? []),
      {
        protocol: "https",
        hostname: "a.espncdn.com",
        pathname: "/i/teamlogos/**",
      },
    ],
  },
  /**
   * Recap captions link to `/cappers/<handle>?window=30d`. A page that reads
   * `searchParams` cannot be cached, so the scope becomes a path segment and
   * both routes stay cached. Keep the list in step with PROFILE_PERF_WINDOWS
   * (guarded by profile-page-cache.test.ts).
   */
  async rewrites() {
    return [
      {
        source: "/cappers/:handle",
        has: [
          {
            type: "query",
            key: "window",
            value: "(?<window>1d|7d|14d|30d|60d|90d|ytd|all)",
          },
        ],
        destination: "/cappers/:handle/window/:window",
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          { key: "Reporting-Endpoints", value: 'scl-policy="/api/csp-report"' },
          // Start with document boundaries. Script policy needs a separate review
          // of streaming, inline theme setup, analytics and cached public HTML.
          {
            key: "Content-Security-Policy-Report-Only",
            value: [
              "base-uri 'self'",
              "object-src 'none'",
              "frame-ancestors 'self'",
              "report-uri /api/csp-report",
              "report-to scl-policy",
            ].join("; "),
          },
        ],
      },
    ];
  },
  async redirects() {
    return [
      {
        source: "/cappers",
        destination: "/discover",
        permanent: false,
      },
      {
        source: "/cappers/wgs",
        destination: "/cappers/wisegentlemensports",
        permanent: true,
      },
      {
        source: "/cappers/WGS",
        destination: "/cappers/wisegentlemensports",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
