"""Image validation and decoding. The same function is used for portfolio images and customer query photos."""
import io
from PIL import Image, UnidentifiedImageError
from . import config
from .errors import EmbeddingError

Image.MAX_IMAGE_PIXELS = config.MAX_IMAGE_PIXELS  # Pillow raises DecompressionBombError above 2x this


def sniff(data: bytes) -> str | None:
    """File signature, not the declared content-type."""
    if data[:3] == b"\xff\xd8\xff":
        return "jpeg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def load_image(data: bytes) -> Image.Image:
    if not data:
        raise EmbeddingError("Empty image.")
    if len(data) > config.MAX_IMAGE_BYTES:
        raise EmbeddingError("Image is larger than the 5 MB limit.", 413)
    if sniff(data) is None:
        raise EmbeddingError("Only JPG, PNG or WebP images are allowed.", 415)
    try:
        img = Image.open(io.BytesIO(data))
        img.load()
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError, ValueError) as e:
        raise EmbeddingError(f"The image could not be decoded: {type(e).__name__}.") from e
    if img.width * img.height > config.MAX_IMAGE_PIXELS:
        raise EmbeddingError("Image dimensions are too large.", 413)
    # Flatten transparency onto white and force RGB so every image goes through identical preprocessing.
    if img.mode in ("RGBA", "LA", "P"):
        img = img.convert("RGBA")
        bg = Image.new("RGBA", img.size, (255, 255, 255, 255))
        bg.alpha_composite(img)
        img = bg
    return img.convert("RGB")
