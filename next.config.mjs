/** @type {import('next').NextConfig} */
const config = {
  distDir: process.env.TPA_NEXT_DIST_DIR || ".next",
  output: "standalone",
  outputFileTracingRoot: process.cwd(),
  turbopack: { root: process.cwd() },
  experimental: { globalNotFound: true },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      ...[
        "/api/documents/:path*",
        "/api/event-assets/:path*",
        "/api/email/unsubscribe",
        "/api/auth/verify-email",
        "/api/newsletter/:path*",
        "/newsletter/:path*",
      ].map((source) => ({
        source,
        headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
      })),
    ];
  },
  outputFileTracingIncludes: {
    "/api/locations": ["./data/postal/*.gz"],
    "/api/member/*": ["./data/postal/*.gz"],
    "/api/staff/*": ["./data/postal/*.gz"],
  },
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.tpassociation.org" }],
        destination: "https://tpassociation.org/:path*",
        permanent: true,
      },
    ];
  },
};
export default config;
