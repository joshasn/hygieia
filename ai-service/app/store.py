"""Supabase access for the worker through PostgREST RPCs (all service-role only in the database)."""
from __future__ import annotations
import hashlib
import logging
from dataclasses import dataclass
from urllib.parse import urlparse
import httpx
from . import config
from .errors import EmbeddingError

log = logging.getLogger("store")


@dataclass
class Job:
    media_id: str
    image_url: str
    attempts: int


def vec_literal(v: list[float]) -> str:
    return "[" + ",".join(f"{x:.8g}" for x in v) + "]"


class SupabaseStore:
    def __init__(self, url: str = "", key: str = ""):
        self.url, self.key = (url or config.SUPABASE_URL), (key or config.SUPABASE_SERVICE_ROLE_KEY)
        if not self.url or not self.key:
            raise RuntimeError("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set for the worker.")
        self.http = httpx.Client(timeout=config.FETCH_TIMEOUT, headers={"apikey": self.key, "Authorization": f"Bearer {self.key}"})
        self._host = urlparse(self.url).hostname

    def _rpc(self, name: str, body: dict):
        r = self.http.post(f"{self.url}/rest/v1/rpc/{name}", json=body)
        if r.status_code >= 400:
            raise RuntimeError(f"rpc {name} failed: {r.status_code} {r.text[:200]}")
        return r.json() if r.content else None

    def claim(self, n: int) -> list[Job]:
        return [Job(r["media_id"], r["image_url"], r["attempts"]) for r in self._rpc("claim_embedding_jobs", {"p_limit": n}) or []]

    def by_hash(self, sha: str, model: str, pretrained: str):
        return self._rpc("embedding_by_hash", {"p_sha": sha, "p_model": model, "p_pretrained": pretrained})

    def complete(self, job: Job, model: str, pretrained: str, dim: int, sha: str, vec) -> bool:
        literal = vec if isinstance(vec, str) else vec_literal(vec)
        return bool(self._rpc("complete_embedding_job", {"p_media": job.media_id, "p_image_url": job.image_url, "p_model": model,
                                                          "p_pretrained": pretrained, "p_dim": dim, "p_sha": sha, "p_embedding": literal}))

    def fail(self, job: Job, error: str):
        return self._rpc("fail_embedding_job", {"p_media": job.media_id, "p_image_url": job.image_url, "p_error": error})

    def fetch(self, url: str) -> bytes:
        """Only downloads from this project's own Supabase Storage (prevents a crafted image_url from making the service fetch arbitrary hosts)."""
        u = urlparse(url)
        if u.scheme != "https" and not (u.hostname in ("localhost", "127.0.0.1")):
            raise EmbeddingError("Image URL must be https.")
        if u.hostname != self._host or "/storage/v1/object/public/" not in u.path:
            raise EmbeddingError("Image is not in this project's storage.")
        with self.http.stream("GET", url, headers={"apikey": "", "Authorization": ""}) as r:
            if r.status_code != 200:
                raise RuntimeError(f"download failed: HTTP {r.status_code}")
            buf = bytearray()
            for chunk in r.iter_bytes():
                buf += chunk
                if len(buf) > config.MAX_IMAGE_BYTES:
                    raise EmbeddingError("Image is larger than the 5 MB limit.", 413)
            return bytes(buf)


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()
