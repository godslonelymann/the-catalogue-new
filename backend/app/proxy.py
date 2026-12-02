"""
The visitor's IP address for requests that come through Vercel.

Production path: browser -> Vercel -> Caddy -> uvicorn. Caddy does not trust Vercel (Vercel has no
fixed IP addresses), so uvicorn sees a Vercel IP. Vercel puts the visitor's IP in X-Real-Ip, and
Vercel middleware adds X-Proxy-Secret. Anyone can call the API directly and send these headers, so
X-Real-Ip counts only when X-Proxy-Secret matches PROXY_SECRET.

This is a pure ASGI middleware. It changes scope["client"] in place, so request.client, the rate
limits, the sessions list, and uvicorn's access log all show the visitor's IP.
"""

import hmac
import ipaddress

from starlette.types import ASGIApp, Receive, Scope, Send

SECRET_HEADER = b"x-proxy-secret"
IP_HEADER = b"x-real-ip"


class TrustedProxyMiddleware:
    def __init__(self, app: ASGIApp, secret: str):
        self.app = app
        self.secret = secret.encode()

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http":
            headers = scope["headers"]
            given = next((value for name, value in headers if name == SECRET_HEADER), None)
            # The app never needs the secret, so no handler or error report can show it.
            scope["headers"] = [(name, value) for name, value in headers if name != SECRET_HEADER]
            if self.secret and given is not None and hmac.compare_digest(given, self.secret):
                ip = _valid_ip(next((value for name, value in headers if name == IP_HEADER), b""))
                if ip:
                    scope["client"] = (ip, 0)
        await self.app(scope, receive, send)


def _valid_ip(value: bytes) -> str | None:
    try:
        return str(ipaddress.ip_address(value.decode("ascii").strip()))
    except (UnicodeDecodeError, ValueError):
        return None
