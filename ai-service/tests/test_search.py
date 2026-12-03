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
