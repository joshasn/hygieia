"""Background embedding worker. Claims queued jobs, downloads the stored image, embeds it once, stores the vector.
Run standalone:  python -m app.worker          (loop)   |   python -m app.worker --once
or inside the API process with WORKER_ENABLED=1 (cheapest hosting: one process, one model in memory)."""
from __future__ import annotations
import logging
import sys
import threading
import time
from . import config
from .errors import EmbeddingError
from .provider import EmbeddingProvider
from .store import Job, sha256

log = logging.getLogger("worker")


def process(job: Job, store, provider: EmbeddingProvider) -> str:
    """Returns 'ready', 'reused', 'stale', or 'failed:<status>'. Never raises."""
    try:
        data = store.fetch(job.image_url)
        sha = sha256(data)
        existing = store.by_hash(sha, provider.name, provider.pretrained)  # identical bytes already embedded -> skip the model
        reused = existing is not None
        vec = existing if reused else provider.embed_image(data)
        ok = store.complete(job, provider.name, provider.pretrained, provider.dim, sha, vec)
        if not ok:
            log.info("job %s: image changed while processing; result discarded (a newer job is queued)", job.media_id)
            return "stale"
        return "reused" if reused else "ready"
    except EmbeddingError as e:
        msg = str(e)
    except Exception as e:  # network, storage, database: retried with backoff by the database
        msg = f"{type(e).__name__}: {e}"
    log.warning("job %s failed (attempt %d): %s", job.media_id, job.attempts + 1, msg)
    try:
        status = store.fail(job, msg)
    except Exception:
        log.exception("could not record failure for %s", job.media_id)
        status = "unknown"
    return f"failed:{status}"


def run_once(store, provider: EmbeddingProvider, batch: int = config.WORKER_BATCH) -> dict[str, int]:
    counts: dict[str, int] = {}
    for job in store.claim(batch):
        r = process(job, store, provider)
        counts[r] = counts.get(r, 0) + 1
    return counts


def run_forever(store, provider: EmbeddingProvider, stop: threading.Event | None = None):
    stop = stop or threading.Event()
    log.info("worker started")
    while not stop.is_set():
        try:
            counts = run_once(store, provider)
        except Exception:
            log.exception("worker cycle failed")
            counts = {}
        if counts:
            log.info("processed %s", counts)
        else:
            stop.wait(config.WORKER_IDLE_SECONDS)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    from .provider import OpenClipProvider
    from .store import SupabaseStore
    st, pr = SupabaseStore(), OpenClipProvider()
    if "--once" in sys.argv:
        while True:
            c = run_once(st, pr)
            print(c)
            if not c:
                break
    else:
        run_forever(st, pr)
