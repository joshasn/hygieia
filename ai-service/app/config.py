"""All configuration comes from environment variables (see ai-service/.env.example). Nothing secret has a default."""
import os

MODEL_NAME = os.getenv("CLIP_MODEL", "ViT-B-32")
PRETRAINED = os.getenv("CLIP_PRETRAINED", "laion2b_s34b_b79k")
EXPECTED_DIM = int(os.getenv("CLIP_DIM", "512"))
MAX_IMAGE_BYTES = int(os.getenv("MAX_IMAGE_BYTES", str(5 * 1024 * 1024)))
MAX_IMAGE_PIXELS = int(os.getenv("MAX_IMAGE_PIXELS", str(40_000_000)))
MAX_TEXT_CHARS = int(os.getenv("MAX_TEXT_CHARS", "300"))
TORCH_THREADS = int(os.getenv("TORCH_THREADS", "0"))  # 0 = torch default
CACHE_DIR = os.getenv("CLIP_CACHE_DIR")  # where weights are downloaded once; None = open_clip default

# Worker (service-role access; this key must exist ONLY in this service's environment, never in the web or mobile apps)
SUPABASE_URL = os.getenv("SUPABASE_URL", "").rstrip("/")
SUPABASE_SERVICE_ROLE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
WORKER_ENABLED = os.getenv("WORKER_ENABLED", "0") == "1"
WORKER_BATCH = int(os.getenv("WORKER_BATCH", "5"))
WORKER_IDLE_SECONDS = float(os.getenv("WORKER_IDLE_SECONDS", "10"))
FETCH_TIMEOUT = float(os.getenv("FETCH_TIMEOUT", "20"))

# Search endpoints call the public search RPCs with the PUBLISHABLE (anon) key, so they can never see more than any visitor could.
SUPABASE_PUBLISHABLE_KEY = os.getenv("SUPABASE_PUBLISHABLE_KEY", "")
SEARCH_MAX_LIMIT = 60

# Security
INTERNAL_API_KEY = os.getenv("INTERNAL_API_KEY", "")  # guards the raw /embed/* endpoints; unset = those endpoints are disabled
CORS_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()]  # native apps need none
ENABLE_DOCS = os.getenv("ENABLE_DOCS", "0") == "1"
MAX_INFLIGHT = int(os.getenv("MAX_INFLIGHT", "6"))  # concurrent model calls allowed before answering 503
RATE_TEXT_PER_MIN = int(os.getenv("RATE_TEXT_PER_MIN", "30"))
RATE_IMAGE_PER_MIN = int(os.getenv("RATE_IMAGE_PER_MIN", "10"))
RATE_IP_PER_MIN = int(os.getenv("RATE_IP_PER_MIN", "120"))
