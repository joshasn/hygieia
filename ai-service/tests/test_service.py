"""Service tests. The model is loaded once (first run downloads the weights). Synthetic images are used only to check
mechanics (dimension, normalization, validation, text/image comparability); retrieval quality on real photos is tested in tests/quality."""
import io
import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image
from app.main import app


KEY = "test-internal-key"


@pytest.fixture(scope="module")
def client():
    from app import config
    config.INTERNAL_API_KEY = KEY
    with TestClient(app, headers={"x-internal-key": KEY}) as c:
        yield c


def png(color, size=(224, 224), mode="RGB"):
    b = io.BytesIO()
    Image.new(mode, size, color).save(b, "PNG")
    return b.getvalue()


def post_img(client, data, name="a.png", ctype="image/png"):
    return client.post("/embed/image", files={"file": (name, data, ctype)})


def test_health_reports_model_and_dim(client):
    assert client.get("/health").json() == {"ok": True}  # health reveals nothing about the model
    j = post_img(client, png((1, 2, 3))).json()
    assert (j["model"], j["pretrained"], j["dim"]) == ("ViT-B-32", "laion2b_s34b_b79k", 512)


def test_image_embedding_is_512_unit_vector(client):
    j = post_img(client, png((200, 30, 30))).json()
    v = np.array(j["embedding"])
    assert j["dim"] == 512 and v.shape == (512,)
    assert abs(np.linalg.norm(v) - 1) < 1e-4


def test_text_embedding_is_512_unit_vector(client):
    v = np.array(client.post("/embed/text", json={"text": "red nails"}).json()["embedding"])
    assert v.shape == (512,) and abs(np.linalg.norm(v) - 1) < 1e-4


def test_same_image_gives_same_embedding(client):
    a = np.array(post_img(client, png((10, 120, 200))).json()["embedding"])
    b = np.array(post_img(client, png((10, 120, 200))).json()["embedding"])
    assert float(a @ b) > 0.9999


def test_text_and_image_share_one_space(client):
    red, blue = (np.array(post_img(client, png(c)).json()["embedding"]) for c in [(220, 20, 20), (20, 20, 220)])
    t = np.array(client.post("/embed/text", json={"text": "a solid red color"}).json()["embedding"])
    assert float(t @ red) > float(t @ blue)


def test_transparent_png_is_flattened(client):
    assert post_img(client, png((255, 0, 0, 0), mode="RGBA")).status_code == 200


def test_rejects_wrong_type(client):
    r = post_img(client, b"GIF89a....", "a.gif", "image/gif")
    assert r.status_code == 415


def test_rejects_declared_png_that_is_not(client):
    assert post_img(client, b"<html>not an image</html>").status_code == 415


def test_rejects_corrupt_image(client):
    assert post_img(client, png((1, 2, 3))[:60]).status_code == 422


def test_rejects_oversized_file(client):
    big = b"\x89PNG\r\n\x1a\n" + b"0" * (5 * 1024 * 1024 + 10)
    assert post_img(client, big).status_code == 413


def test_rejects_empty_and_long_text(client):
    assert client.post("/embed/text", json={"text": "   "}).status_code == 422
    assert client.post("/embed/text", json={"text": "x" * 301}).status_code == 413
