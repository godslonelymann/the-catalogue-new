import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

from app.proxy import TrustedProxyMiddleware

SECRET = "s3cret-from-vercel"


def echo_app(secret: str) -> TestClient:
    app = FastAPI()

    @app.get("/ip")
    def ip(request: Request):
        return {"ip": request.client.host, "secret_seen": "x-proxy-secret" in request.headers}

    app.add_middleware(TrustedProxyMiddleware, secret=secret)
    return TestClient(app, client=("16.16.182.228", 5000))


def test_uses_vercel_ip_header_when_the_secret_matches():
    body = echo_app(SECRET).get("/ip", headers={"X-Proxy-Secret": SECRET, "X-Real-Ip": "79.170.83.201"}).json()
    assert body == {"ip": "79.170.83.201", "secret_seen": False}


@pytest.mark.parametrize(
    ("secret", "headers"),
    [
        (SECRET, {"X-Real-Ip": "79.170.83.201"}),  # A direct caller without the secret.
        (SECRET, {"X-Proxy-Secret": "guess", "X-Real-Ip": "79.170.83.201"}),
        (SECRET, {"X-Proxy-Secret": SECRET, "X-Real-Ip": "not-an-ip"}),
        (SECRET, {"X-Proxy-Secret": SECRET}),
        ("", {"X-Proxy-Secret": "", "X-Real-Ip": "79.170.83.201"}),  # No secret set: trust nothing.
    ],
)
def test_keeps_the_connecting_ip_otherwise(secret, headers):
    body = echo_app(secret).get("/ip", headers=headers).json()
    assert body == {"ip": "16.16.182.228", "secret_seen": False}


def test_accepts_ipv6():
    body = echo_app(SECRET).get("/ip", headers={"X-Proxy-Secret": SECRET, "X-Real-Ip": "2620:127:f00f:e::1"}).json()
    assert body["ip"] == "2620:127:f00f:e::1"
