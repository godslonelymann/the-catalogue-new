// Vercel Routing Middleware for /api.
//
// It forwards every /api request to the API on EC2 and adds X-Proxy-Secret, so the API can trust
// the visitor IP that Vercel puts in X-Real-Ip. Set PROXY_SECRET in the Vercel project (Production)
// to the same value as PROXY_SECRET in the EC2 .env. Without it, the API keeps the Vercel IP.
//
// The middleware does the rewrite itself: Vercel drops request headers that middleware adds with
// next() when the /api rewrite in vercel.json then sends the request to another host.
// The /api rule in vercel.json stays as a fallback if the middleware is not deployed.

import { rewrite } from "@vercel/functions";

const API_ORIGIN = "https://thecatalogue.duckdns.org";

export const config = { matcher: "/api/:path*" };

export default function middleware(request: Request): Response {
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  // Never pass on a value that the visitor sent.
  headers.delete("x-proxy-secret");
  const secret = process.env.PROXY_SECRET;
  if (secret) headers.set("x-proxy-secret", secret);
  return rewrite(new URL(url.pathname + url.search, API_ORIGIN), {
    request: { headers },
    // Temporary: shows if the middleware ran. Remove after the check.
    headers: { "x-catalogue-proxy": secret ? "secret" : "no-secret" },
  });
}
