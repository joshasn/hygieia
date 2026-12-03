"""Embedding providers. The rest of the service (and the database) only see EmbeddingProvider, so Voyage or another model
can be added as a new class. Model name and weights are stored with every vector and vectors of different models are never compared."""
from __future__ import annotations
import logging
import threading
from abc import ABC, abstractmethod
import numpy as np
from . import config
from .errors import EmbeddingError
from .images import load_image

log = logging.getLogger("embeddings")


class EmbeddingProvider(ABC):
    name: str
    pretrained: str
    dim: int

    @abstractmethod
    def embed_image(self, data: bytes) -> list[float]: ...

    @abstractmethod
    def embed_text(self, text: str) -> list[float]: ...


def _normalize(v: np.ndarray) -> list[float]:
    n = float(np.linalg.norm(v))
    if not np.isfinite(n) or n == 0:
        raise EmbeddingError("Model returned an unusable embedding.", 500)
    return (v / n).astype(np.float32).tolist()


class OpenClipProvider(EmbeddingProvider):
    """OpenCLIP ViT-B-32 / laion2b_s34b_b79k on CPU. Loaded once per process; inference is serialized with a lock."""

    def __init__(self, name: str = config.MODEL_NAME, pretrained: str = config.PRETRAINED):
        import torch
        import open_clip

        if config.TORCH_THREADS > 0:
            torch.set_num_threads(config.TORCH_THREADS)
        self._torch = torch
        self.name, self.pretrained = name, pretrained
        log.info("loading OpenCLIP %s / %s", name, pretrained)
        model, _, preprocess = open_clip.create_model_and_transforms(name, pretrained=pretrained, cache_dir=config.CACHE_DIR)
        model.eval()
        self._model, self._preprocess = model, preprocess
        self._tokenizer = open_clip.get_tokenizer(name)
        self._lock = threading.Lock()
        # Verify the dimension programmatically instead of trusting the docs.
        with torch.inference_mode():
            probe = model.encode_text(self._tokenizer(["probe"]))
        self.dim = int(probe.shape[-1])
        if self.dim != config.EXPECTED_DIM:
            raise RuntimeError(f"{name}/{pretrained} produces {self.dim}-d vectors; the database column expects {config.EXPECTED_DIM}")
        log.info("OpenCLIP ready, dim=%d", self.dim)

    def embed_image(self, data: bytes) -> list[float]:
        img = load_image(data)
        torch = self._torch
        with self._lock, torch.inference_mode():
            x = self._preprocess(img).unsqueeze(0)
            feat = self._model.encode_image(x)[0].float().cpu().numpy()
        return _normalize(feat)

    def embed_text(self, text: str) -> list[float]:
        text = " ".join((text or "").split())
        if not text:
            raise EmbeddingError("Enter some text to search for.")
        if len(text) > config.MAX_TEXT_CHARS:
            raise EmbeddingError(f"Search text is limited to {config.MAX_TEXT_CHARS} characters.", 413)
        torch = self._torch
        with self._lock, torch.inference_mode():
            feat = self._model.encode_text(self._tokenizer([text]))[0].float().cpu().numpy()
        return _normalize(feat)
