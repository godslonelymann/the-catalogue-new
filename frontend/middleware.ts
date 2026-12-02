// Vercel Routing Middleware. It runs on Vercel before the /api rewrite in vercel.json.
//
// It adds X-Proxy-Secret to every /api request, so the API on EC2 can trust the visitor IP that
// Vercel puts in X-Real-Ip. Set PROXY_SECRET in the Vercel project (Production) to the same value
// as PROXY_SECRET in the EC2 .env. Without it, the API keeps the Vercel IP, as before.

import { next } from "@vercel/functions";

export const config = { matcher: "/api/:path*" };

export default function middleware(request: Request): Response {
  const headers = new Headers(request.headers);
  // Never pass on a value that the visitor sent.
  headers.delete("x-proxy-secret");
  const secret = process.env.PROXY_SECRET;
  if (secret) headers.set("x-proxy-secret", secret);
  return next({ request: { headers } });
}
