import io
import httpx
import pytest
from fastapi.testclient import TestClient
from PIL import Image
from app import config, search
from app.errors import EmbeddingError


class P:  # provider stub: only name/pretrained are used by run_search
    name, pretrained = "ViT-B-32", "laion2b_s34b_b79k"


@pytest.fixture(autouse=True)
def cfg(monkeypatch):
    monkeypatch.setattr(config, "SUPABASE_URL", "https://x.supabase.co"); monkeypatch.setattr(config, "SUPABASE_PUBLISHABLE_KEY", "pub")


def mock(captured):
    def h(req):
        captured.append(req); return httpx.Response(200, json=[{"id": "1", "similarity": 0.9}])
    return httpx.Client(transport=httpx.MockTransport(h))


def test_sends_filters_and_uses_only_the_public_key():
    cap = []; vec = [0.0] * 512
    out = search.run_search(P, vec, business="4f29e02e-9df4-411a-aaaf-f1fbd006873a", category="Nails-Gel-Nails", limit=500, client=mock(cap))
    assert out[0]["id"] == "1"
    import json; body = json.loads(cap[0].content)
    assert body["p_limit"] == 60 and body["p_category"] == "nails-gel-nails" and body["p_model"] == "ViT-B-32"
    assert cap[0].headers["apikey"] == "pub" and cap[0].headers["authorization"] == "Bearer pub"


@pytest.mark.parametrize("kw", [{"business": "not-a-uuid"}, {"staff": "1; drop table"}, {"service": "x"}, {"category": "a b;--"}])
def test_rejects_malformed_filters(kw):
    with pytest.raises(EmbeddingError):
        search.run_search(P, [0.0] * 512, client=mock([]), **kw)


def test_database_error_is_not_leaked():
    c = httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(500, text="secret internals")))
    with pytest.raises(EmbeddingError) as e:
        search.run_search(P, [0.0] * 512, client=c)
    assert "secret" not in str(e.value) and e.value.status == 502


# ---- "Find this look near me" -------------------------------------------------------------------------------------
def _body(cap):
    import json; return json.loads(cap[0].content)


def test_near_me_uses_the_near_function_with_a_rounded_position():
    cap = []
    search.run_search(P, [0.0] * 512, lat=14.55478, lng=121.02441, radius_km=8, category="nails", client=mock(cap))
    assert str(cap[0].url).endswith("/rpc/search_inspiration_near")
    b = _body(cap)
    assert b["p_lat"] == 14.55 and b["p_lng"] == 121.02 and b["p_radius_km"] == 8.0 and b["p_category"] == "nails"
    assert "p_business" not in b and "p_staff" not in b


def test_without_a_position_the_normal_search_is_used():
    cap = []
    search.run_search(P, [0.0] * 512, client=mock(cap))
    assert str(cap[0].url).endswith("/rpc/search_inspiration_by_embedding") and "p_lat" not in _body(cap)


def test_near_me_radius_defaults_and_is_clamped():
    for given, want in [(None, 10.0), (0, 1.0), (-5, 1.0), (9999, 50.0)]:
        cap = []; search.run_search(P, [0.0] * 512, lat=14.5, lng=121.0, radius_km=given, client=mock(cap)); assert _body(cap)["p_radius_km"] == want


@pytest.mark.parametrize("kw", [{"lat": 200, "lng": 121}, {"lat": 14.5, "lng": 400}, {"lat": 14.5}, {"lng": 121.0}, {"lat": "x", "lng": 1}, {"lat": float("nan"), "lng": 1}])
def test_near_me_rejects_bad_positions(kw):
    with pytest.raises(EmbeddingError):
        search.run_search(P, [0.0] * 512, client=mock([]), **kw)


def test_position_is_never_logged(caplog):
    import logging
    caplog.set_level(logging.DEBUG)
    search.run_search(P, [0.0] * 512, lat=14.5547, lng=121.0244, client=mock([]))
    text = " ".join(r.getMessage() for r in caplog.records)
    assert "14.55" not in text and "121.02" not in text
