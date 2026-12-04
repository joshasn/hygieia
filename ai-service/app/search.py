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


def _near(lat, lng, radius_km) -> tuple[float, float, float] | None:
    """Customer position for "near me". Needs both lat and lng; rounded to 2 decimals (about 1 km) and used only for this request."""
    if lat is None and lng is None:
        return None
    try:
        la, ln = float(lat), float(lng)
        rad = float(radius_km) if radius_km is not None else 10.0
    except (TypeError, ValueError):
        raise EmbeddingError("Invalid location.") from None
    if not (-90 <= la <= 90 and -180 <= ln <= 180) or la != la or ln != ln or rad != rad:
        raise EmbeddingError("Invalid location.")
    return round(la, 2), round(ln, 2), max(1.0, min(rad, 50.0))


def run_search(p: EmbeddingProvider, vec: list[float], *, business=None, staff=None, category=None, service=None, exclude=None, limit=30,
               lat=None, lng=None, radius_km=None, client: httpx.Client | None = None) -> list[dict]:
    if not config.SUPABASE_URL or not config.SUPABASE_PUBLISHABLE_KEY:
        raise EmbeddingError("Search is not configured.", 503)
    near = _near(lat, lng, radius_km)
    limit = max(1, min(int(limit or 30), config.SEARCH_MAX_LIMIT))
    if near:
        # "Find this look near me": radius filter first, then rank by look. Business/staff filters do not apply to near-me.
        rpc = "search_inspiration_near"
        body = {"p_embedding": vec_literal(vec), "p_lat": near[0], "p_lng": near[1], "p_radius_km": near[2], "p_category": _slug(category),
                "p_service": _uuid(service, "service"), "p_exclude": _uuid(exclude, "post"), "p_limit": limit, "p_model": p.name, "p_pretrained": p.pretrained}
    else:
        rpc = "search_inspiration_by_embedding"
        body = {"p_embedding": vec_literal(vec), "p_business": _uuid(business, "business"), "p_staff": _uuid(staff, "staff member"),
                "p_category": _slug(category), "p_service": _uuid(service, "service"), "p_exclude": _uuid(exclude, "post"),
                "p_limit": limit, "p_model": p.name, "p_pretrained": p.pretrained}
    h = {"apikey": config.SUPABASE_PUBLISHABLE_KEY, "Authorization": f"Bearer {config.SUPABASE_PUBLISHABLE_KEY}"}
    c = client or httpx.Client(timeout=15)
    r = c.post(f"{config.SUPABASE_URL}/rest/v1/rpc/{rpc}", json=body, headers=h)
    if r.status_code >= 400:
        raise EmbeddingError("Search is temporarily unavailable.", 502)
    return r.json()
