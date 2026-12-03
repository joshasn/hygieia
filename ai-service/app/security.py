"""Authentication, rate limiting and load shedding for the AI service.

* Users are authenticated by asking Supabase Auth to validate their access token (GET /auth/v1/user), so this works with any
  signing-key setup and the service never holds a JWT secret. Results are cached briefly. The publishable (anon) key is NOT a user
  and is rejected.
* Rate limits are in-memory sliding windows (correct for a single process/container; use a shared store if you scale out).
* The raw /embed/* endpoints need a server-side INTERNAL_API_KEY and are disabled when it is not set.
"""
from __future__ import annotations
import hashlib
import hmac
import threading
import time
from collections import defaultdict, deque
import httpx
from fastapi import Depends, Header, HTTPException, Request
from . import config


class Verifier:
    def __init__(self, client: httpx.Client | None = None, ttl: float = 60.0):
        self.client, self.ttl, self.cache, self.lock = client or httpx.Client(timeout=8), ttl, {}, threading.Lock()

    def user_id(self, token: str) -> str:
        key = hashlib.sha256(token.encode()).hexdigest()
        now = time.monotonic()
        with self.lock:
            hit = self.cache.get(key)
            if hit and hit[1] > now:
                return hit[0]
        try:
            r = self.client.get(f"{config.SUPABASE_URL}/auth/v1/user", headers={"apikey": config.SUPABASE_PUBLISHABLE_KEY, "Authorization": f"Bearer {token}"})
        except httpx.HTTPError:
            raise HTTPException(503, "Sign-in check is unavailable. Try again.") from None
        if r.status_code != 200:
            raise HTTPException(401, "Please sign in again.")
        uid = r.json().get("id")
        if not uid:
            raise HTTPException(401, "Please sign in again.")
        with self.lock:
            if len(self.cache) > 2000:
                self.cache.clear()
            self.cache[key] = (uid, now + self.ttl)
        return uid


verifier = Verifier()
get_verifier = lambda: verifier  # overridden in tests


class Limiter:
    def __init__(self):
        self.hits: dict[str, deque] = defaultdict(deque); self.lock = threading.Lock()

    def check(self, key: str, limit: int, window: float = 60.0):
        now = time.monotonic()
        with self.lock:
            q = self.hits[key]
            while q and q[0] <= now - window:
                q.popleft()
            if len(q) >= limit:
                raise HTTPException(429, "Too many searches. Please wait a moment.", headers={"Retry-After": str(int(window))})
            q.append(now)
            if len(self.hits) > 5000:  # drop idle keys
                for k in [k for k, v in self.hits.items() if not v or v[-1] <= now - window]:
                    self.hits.pop(k, None)


limiter = Limiter()
get_limiter = lambda: limiter
inflight = threading.BoundedSemaphore(config.MAX_INFLIGHT)


def client_ip(req: Request) -> str:
    return req.client.host if req.client else "unknown"


def _user(kind: str, per_min: int):
    def dep(req: Request, authorization: str | None = Header(None), v: Verifier = Depends(get_verifier), lim: Limiter = Depends(get_limiter)) -> str:
        lim.check(f"ip:{client_ip(req)}", config.RATE_IP_PER_MIN)  # also throttles bad-token floods
        if not authorization or not authorization.lower().startswith("bearer ") or len(authorization) > 4096:
            raise HTTPException(401, "Please sign in to use visual search.")
        uid = v.user_id(authorization[7:].strip())
        lim.check(f"{kind}:{uid}", per_min)
        return uid
    return dep


text_user = _user("text", config.RATE_TEXT_PER_MIN)
image_user = _user("image", config.RATE_IMAGE_PER_MIN)


def internal_only(x_internal_key: str | None = Header(None)):
    if not config.INTERNAL_API_KEY:
        raise HTTPException(403, "Disabled.")
    if not x_internal_key or not hmac.compare_digest(x_internal_key.encode(), config.INTERNAL_API_KEY.encode()):
        raise HTTPException(403, "Forbidden.")


def shed_load():
    """Dependency: refuse (503) instead of queueing unboundedly when the model is saturated."""
    if not inflight.acquire(blocking=False):
        raise HTTPException(503, "Search is busy. Please try again in a moment.", headers={"Retry-After": "5"})
    try:
        yield
    finally:
        inflight.release()
