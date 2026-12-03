"""Worker tests with an in-memory store (no network) and the real model: duplicates, failures, stale results, SSRF guard."""
import io
import pytest
from PIL import Image
from app.errors import EmbeddingError
from app.provider import OpenClipProvider
from app.store import Job, SupabaseStore, sha256
from app.worker import process, run_once


@pytest.fixture(scope="module")
def provider():
    return OpenClipProvider()


def png(color):
    b = io.BytesIO(); Image.new("RGB", (64, 64), color).save(b, "PNG"); return b.getvalue()


class FakeStore:
    def __init__(self, files):
        self.files, self.done, self.failed, self.queue, self.current = files, {}, [], [], {}
    def claim(self, n):
        out, self.queue = self.queue[:n], self.queue[n:]; return out
    def fetch(self, url):
        if url not in self.files: raise RuntimeError("download failed: HTTP 404")
        return self.files[url]
    def by_hash(self, sha, model, pre):
        return next((v[1] for v in self.done.values() if v[0] == sha), None)
    def complete(self, job, model, pre, dim, sha, vec):
        if self.current.get(job.media_id, job.image_url) != job.image_url: return False
        assert dim == 512
        self.done[job.media_id] = (sha, vec); return True
    def fail(self, job, error):
        self.failed.append((job.media_id, error)); return "pending"


def job(i, url): return Job(i, url, 0)


def test_embeds_and_stores(provider):
    st = FakeStore({"u1": png((200, 0, 0))}); st.queue = [job("a", "u1")]
    assert run_once(st, provider) == {"ready": 1}
    assert len(st.done["a"][1]) == 512


def test_duplicate_upload_does_not_run_the_model_twice(provider, monkeypatch):
    st = FakeStore({"u1": png((0, 200, 0)), "u2": png((0, 200, 0))}); st.queue = [job("a", "u1"), job("b", "u2")]
    calls = []; orig = provider.embed_image
    monkeypatch.setattr(provider, "embed_image", lambda d: calls.append(1) or orig(d))
    assert run_once(st, provider) == {"ready": 1, "reused": 1}
    assert len(calls) == 1 and st.done["a"][1] == st.done["b"][1]


def test_download_failure_is_recorded_for_retry(provider):
    st = FakeStore({}); st.queue = [job("a", "missing")]
    assert run_once(st, provider) == {"failed:pending": 1}
    assert "404" in st.failed[0][1]


def test_bad_image_is_recorded_as_failure(provider):
    st = FakeStore({"u": b"not an image"}); st.queue = [job("a", "u")]
    assert run_once(st, provider) == {"failed:pending": 1} and "JPG, PNG or WebP" in st.failed[0][1]


def test_failure_does_not_stop_other_jobs(provider):
    st = FakeStore({"ok": png((0, 0, 200))}); st.queue = [job("a", "missing"), job("b", "ok")]
    assert run_once(st, provider) == {"failed:pending": 1, "ready": 1}


def test_result_for_replaced_image_is_discarded(provider):
    st = FakeStore({"old": png((9, 9, 9))}); st.queue = [job("a", "old")]; st.current["a"] = "new"
    assert run_once(st, provider) == {"stale": 1} and "a" not in st.done


def test_fetch_only_from_own_project_storage():
    s = SupabaseStore("https://abc.supabase.co", "k")
    for bad in ["https://evil.example/storage/v1/object/public/x.png", "http://abc.supabase.co/storage/v1/object/public/x.png",
                "https://abc.supabase.co/rest/v1/secret", "file:///etc/passwd", "https://169.254.169.254/latest"]:
        with pytest.raises(EmbeddingError):
            s.fetch(bad)
