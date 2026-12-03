"""Unauthorized access, rate limits, load shedding and request-size limits. Auth is faked with a verifier override; the real
verifier is unit-tested with a mocked Supabase Auth."""
import io
import httpx
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from PIL import Image
from app import config, main, security
from app.security import Limiter, Verifier, get_limiter, get_verifier


def png():
    b = io.BytesIO(); Image.new("RGB", (64, 64), (5, 5, 5)).save(b, "PNG"); return b.getvalue()


class FakeVerifier:
    def user_id(self, token):
        if token == "good":
            return "user-1"
        if token == "good2":
            return "user-2"
        raise HTTPException(401, "Please sign in again.")


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setattr(main, "run_search", lambda *a, **k: [])
    main.app.dependency_overrides[get_verifier] = lambda: FakeVerifier()
    lim = Limiter(); main.app.dependency_overrides[get_limiter] = lambda: lim
    with TestClient(main.app) as c:
        yield c
    main.app.dependency_overrides.clear()


GOOD = {"Authorization": "Bearer good"}
def img(c, h): return c.post("/search/image", files={"file": ("q.png", png(), "image/png")}, headers=h)
def txt(c, h): return c.post("/search/text", json={"text": "nails"}, headers=h)


def test_search_requires_sign_in(client):
    assert txt(client, {}).status_code == 401 and img(client, {}).status_code == 401
    assert txt(client, {"Authorization": "Basic abc"}).status_code == 401


def test_invalid_or_anon_key_token_is_rejected(client):
    assert txt(client, {"Authorization": "Bearer the-publishable-key"}).status_code == 401
    assert img(client, {"Authorization": "Bearer expired"}).status_code == 401


def test_signed_in_user_can_search(client):
    assert txt(client, GOOD).status_code == 200 and img(client, GOOD).status_code == 200


def test_raw_embedding_endpoints_are_internal_only(client, monkeypatch):
    monkeypatch.setattr(config, "INTERNAL_API_KEY", "")
    assert client.post("/embed/text", json={"text": "x"}, headers=GOOD).status_code == 403  # disabled when no key configured
    monkeypatch.setattr(config, "INTERNAL_API_KEY", "k1")
    assert client.post("/embed/text", json={"text": "x"}, headers=GOOD).status_code == 403  # a user token is not enough
    assert client.post("/embed/text", json={"text": "x"}, headers={"x-internal-key": "wrong"}).status_code == 403
    assert client.post("/embed/text", json={"text": "x"}, headers={"x-internal-key": "k1"}).status_code == 200


def test_image_rate_limit_is_per_user(client):
    codes = [img(client, GOOD).status_code for _ in range(config.RATE_IMAGE_PER_MIN + 1)]
    assert codes[:-1] == [200] * config.RATE_IMAGE_PER_MIN and codes[-1] == 429
    assert img(client, {"Authorization": "Bearer good2"}).status_code == 200  # another user is unaffected


def test_text_rate_limit(client):
    codes = [txt(client, GOOD).status_code for _ in range(config.RATE_TEXT_PER_MIN + 1)]
    assert codes[-1] == 429


def test_ip_flood_is_throttled_even_without_tokens(client):
    codes = [txt(client, {}).status_code for _ in range(config.RATE_IP_PER_MIN + 1)]
    assert set(codes[:-1]) == {401} and codes[-1] == 429


def test_busy_model_sheds_load(client):
    held = [security.inflight.acquire(blocking=False) for _ in range(config.MAX_INFLIGHT)]
    try:
        assert txt(client, GOOD).status_code == 503
    finally:
        for h in held:
            if h: security.inflight.release()
    assert txt(client, GOOD).status_code == 200


def test_oversized_request_rejected_before_reading(client):
    r = client.post("/search/image", content=b"x", headers={**GOOD, "content-length": str(50 * 1024 * 1024), "content-type": "multipart/form-data; boundary=a"})
    assert r.status_code == 413


def test_bad_uploads_still_refused_for_signed_in_users(client):
    r = client.post("/search/image", files={"file": ("q.gif", b"GIF89a", "image/gif")}, headers=GOOD)
    assert r.status_code == 415


def test_docs_and_model_details_not_exposed(client):
    assert client.get("/docs").status_code == 404 and client.get("/openapi.json").status_code == 404
    assert client.get("/health").json() == {"ok": True}


# ---- real Verifier against a mocked Supabase Auth
def _verifier(handler):
    return Verifier(client=httpx.Client(transport=httpx.MockTransport(handler)))


def test_verifier_accepts_valid_token_and_caches(monkeypatch):
    monkeypatch.setattr(config, "SUPABASE_URL", "https://x.supabase.co")
    calls = []
    v = _verifier(lambda r: calls.append(r) or httpx.Response(200, json={"id": "u-1"}))
    assert v.user_id("t") == "u-1" and v.user_id("t") == "u-1"
    assert len(calls) == 1 and calls[0].headers["authorization"] == "Bearer t"


def test_verifier_rejects_bad_token_and_does_not_cache_failures(monkeypatch):
    monkeypatch.setattr(config, "SUPABASE_URL", "https://x.supabase.co")
    n = []
    v = _verifier(lambda r: n.append(1) or httpx.Response(401, json={"msg": "bad"}))
    for _ in range(2):
        with pytest.raises(HTTPException) as e:
            v.user_id("bad")
        assert e.value.status_code == 401
    assert len(n) == 2


def test_verifier_fails_closed_when_auth_unreachable(monkeypatch):
    monkeypatch.setattr(config, "SUPABASE_URL", "https://x.supabase.co")
    def boom(r): raise httpx.ConnectError("down")
    with pytest.raises(HTTPException) as e:
        _verifier(boom).user_id("t")
    assert e.value.status_code == 503


# ---- /ai prefix (Vercel mounts the service at /ai/* and does not strip the prefix)
def test_routes_work_under_ai_prefix_with_same_security(client):
    assert client.get("/ai/health").json() == {"ok": True}
    assert client.post("/ai/search/text", json={"text": "nails"}).status_code == 401
    assert client.post("/ai/search/text", json={"text": "nails"}, headers=GOOD).status_code == 200
    assert client.post("/ai/embed/text", json={"text": "x"}, headers=GOOD).status_code == 403
