"""FastAPI app. User search endpoints need a signed-in Supabase user; raw embedding endpoints need INTERNAL_API_KEY."""
import logging
import threading
from contextlib import asynccontextmanager
from typing import Optional
from fastapi import APIRouter, Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from . import config
from .errors import EmbeddingError
from .provider import EmbeddingProvider, OpenClipProvider
from .search import run_search
from .security import image_user, internal_only, shed_load, text_user

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("api")
state: dict[str, EmbeddingProvider] = {}


@asynccontextmanager
async def lifespan(_: FastAPI):
    state["provider"] = OpenClipProvider()
    stop = threading.Event()
    if config.WORKER_ENABLED:
        from .store import SupabaseStore
        from .worker import run_forever
        threading.Thread(target=run_forever, args=(SupabaseStore(), state["provider"], stop), daemon=True, name="embedding-worker").start()
    yield
    stop.set()
    state.clear()


app = FastAPI(title="HYGIEIA embeddings", lifespan=lifespan, docs_url="/docs" if config.ENABLE_DOCS else None,
              redoc_url=None, openapi_url="/openapi.json" if config.ENABLE_DOCS else None)
if config.CORS_ORIGINS:
    app.add_middleware(CORSMiddleware, allow_origins=config.CORS_ORIGINS, allow_methods=["POST", "GET"], allow_headers=["Authorization", "Content-Type"])


@app.middleware("http")
async def _limit_body(request: Request, call_next):
    cl = request.headers.get("content-length")
    if cl and cl.isdigit() and int(cl) > config.MAX_IMAGE_BYTES + 64 * 1024:
        return JSONResponse({"error": "Request is too large."}, status_code=413)
    return await call_next(request)


@app.exception_handler(EmbeddingError)
async def _embedding_error(_, e: EmbeddingError):
    return JSONResponse({"error": str(e)}, status_code=e.status)


# Routes are served at the root (local/standalone use) AND under /ai (when Vercel mounts this service at /ai/(.*); it does not
# strip the prefix, so the service sees the original path). Registered at the bottom of this file.
router = APIRouter()


def provider() -> EmbeddingProvider:
    p = state.get("provider")
    if not p:
        raise HTTPException(503, "Model is not loaded yet.")
    return p


class TextIn(BaseModel):
    text: str


def _out(p: EmbeddingProvider, v: list[float]):
    return {"model": p.name, "pretrained": p.pretrained, "dim": p.dim, "embedding": v}


@router.get("/health")
def health():
    p = state.get("provider")
    return {"ok": p is not None}


@router.post("/embed/text", dependencies=[Depends(internal_only), Depends(shed_load)])
def embed_text(body: TextIn):
    p = provider()
    return _out(p, p.embed_text(body.text))


@router.post("/embed/image", dependencies=[Depends(internal_only), Depends(shed_load)])
def embed_image(file: UploadFile = File(...)):
    p = provider()
    data = file.file.read(config.MAX_IMAGE_BYTES + 1)  # never buffer more than the limit
    return _out(p, p.embed_image(data))


class TextSearch(BaseModel):
    text: str
    business: Optional[str] = None
    staff: Optional[str] = None
    category: Optional[str] = None
    service: Optional[str] = None
    limit: int = 30
    # Optional "near me": the position is used for this request only (rounded, never stored or logged).
    lat: Optional[float] = None
    lng: Optional[float] = None
    radius_km: Optional[float] = None


@router.post("/search/text", dependencies=[Depends(text_user), Depends(shed_load)])
def search_text(b: TextSearch):
    p = provider()
    rows = run_search(p, p.embed_text(b.text), business=b.business, staff=b.staff, category=b.category, service=b.service, limit=b.limit,
                     lat=b.lat, lng=b.lng, radius_km=b.radius_km)
    return {"results": rows}


@router.post("/search/image", dependencies=[Depends(image_user), Depends(shed_load)])
def search_image(file: UploadFile = File(...), business: Optional[str] = Form(None), staff: Optional[str] = Form(None),
                       category: Optional[str] = Form(None), service: Optional[str] = Form(None), limit: int = Form(30),
                 lat: Optional[float] = Form(None), lng: Optional[float] = Form(None), radius_km: Optional[float] = Form(None)):
    """The customer's photo is embedded in memory and discarded; nothing is stored or logged."""
    p = provider()
    data = file.file.read(config.MAX_IMAGE_BYTES + 1)
    rows = run_search(p, p.embed_image(data), business=business, staff=staff, category=category, service=service, limit=limit,
                      lat=lat, lng=lng, radius_km=radius_km)
    return {"results": rows}


app.include_router(router)
app.include_router(router, prefix="/ai")
