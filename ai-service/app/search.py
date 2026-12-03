"""Similarity search: embed the query (text or a customer's photo, which is never stored), then call the database RPC.
The RPC applies visibility (published posts of published businesses only) and the filters before ranking."""
from __future__ import annotations
import uuid
import httpx
from . import config
from .errors import EmbeddingError
from .provider import EmbeddingProvider
from .store import vec_literal


def _uuid(v: str | None, label: str) -> str | None:
    if not v:
        return None
    try:
        return str(uuid.UUID(v))
    except ValueError:
        raise EmbeddingError(f"Invalid {label}.") from None


def _slug(v: str | None) -> str | None:
    v = (v or "").strip().lower() or None
    if v and (len(v) > 80 or not all(ch.isalnum() or ch == "-" for ch in v)):
        raise EmbeddingError("Invalid category.")
    return v


def run_search(p: EmbeddingProvider, vec: list[float], *, business=None, staff=None, category=None, service=None, exclude=None, limit=30,
               client: httpx.Client | None = None) -> list[dict]:
    if not config.SUPABASE_URL or not config.SUPABASE_PUBLISHABLE_KEY:
        raise EmbeddingError("Search is not configured.", 503)
    body = {"p_embedding": vec_literal(vec), "p_business": _uuid(business, "business"), "p_staff": _uuid(staff, "staff member"),
            "p_category": _slug(category), "p_service": _uuid(service, "service"), "p_exclude": _uuid(exclude, "post"),
            "p_limit": max(1, min(int(limit or 30), config.SEARCH_MAX_LIMIT)), "p_model": p.name, "p_pretrained": p.pretrained}
    h = {"apikey": config.SUPABASE_PUBLISHABLE_KEY, "Authorization": f"Bearer {config.SUPABASE_PUBLISHABLE_KEY}"}
    c = client or httpx.Client(timeout=15)
    r = c.post(f"{config.SUPABASE_URL}/rest/v1/rpc/search_inspiration_by_embedding", json=body, headers=h)
    if r.status_code >= 400:
        raise EmbeddingError("Search is temporarily unavailable.", 502)
    return r.json()
