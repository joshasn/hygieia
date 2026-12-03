"""Retrieval quality on REAL photos. Skipped until photos exist. Uses the same provider and cosine ranking as the database
(vectors are normalized, so dot product == cosine). Thresholds are deliberately modest: CLIP finds visually similar work, it is
not exact matching."""
import itertools
from pathlib import Path
import numpy as np
import pytest
from app.provider import OpenClipProvider

ROOT = Path(__file__).parent / "photos"
CATS = ["nails", "lashes", "tattoo", "hair", "teeth"]  # teeth = tooth gems, an extra category some salons post
EXT = {".jpg", ".jpeg", ".png", ".webp"}
PROMPTS = {"nails": ["manicured fingernails with nail polish", "nail art design"], "lashes": ["eyelash extensions on closed eyes", "long false eyelashes"],
           "tattoo": ["a tattoo on skin", "tattoo artwork on a body"], "hair": ["a hairstyle", "hair coloring on a person's hair"], "teeth": ["teeth with a tooth gem", "a close-up smile with white teeth"]}


def load():
    items = []  # (category, style, path)
    for cat in CATS:
        for f in sorted((ROOT / cat).rglob("*")):
            if f.suffix.lower() in EXT:
                rel = f.relative_to(ROOT / cat)
                items.append((cat, rel.parts[0] if len(rel.parts) > 1 else None, f))
    return items


ITEMS = load()
have = {c: sum(1 for i in ITEMS if i[0] == c) for c in CATS}
SCORED = [c for c in CATS if have[c] >= 2]  # categories with <2 photos stay in the pool as distractors but cannot be scored
UNTESTED = [c for c in CATS if have[c] < 2]
pytestmark = pytest.mark.skipif(len(SCORED) < 2, reason=f"need >=2 photos in at least 2 categories in {ROOT} (have {have})")


def test_report_coverage():
    print(f"\nphotos per category: {have}; scored: {SCORED}; NOT tested (fewer than 2 photos): {UNTESTED}")


@pytest.fixture(scope="module")
def emb():
    p = OpenClipProvider()
    return p, np.array([p.embed_image(i[2].read_bytes()) for i in ITEMS])


def test_dimension_and_norm(emb):
    p, E = emb
    assert E.shape[1] == 512 == p.dim and np.allclose(np.linalg.norm(E, axis=1), 1, atol=1e-4)


def test_image_to_image_retrieves_same_category(emb):
    """Leave-one-out: for each photo, the top-3 neighbours (excluding itself) should mostly be the same category."""
    _, E = emb; cats = np.array([i[0] for i in ITEMS]); report = {}
    for c in SCORED:
        hits = total = 0
        for q in np.where(cats == c)[0]:
            s = E @ E[q]; s[q] = -9
            top = np.argsort(-s)[:2]; hits += int((cats[top] == c).sum() > 0); total += 1  # is a same-category photo within the top 2?
        report[c] = hits / total
    print("\nimage->image: same-category photo in top 2:", {k: round(v, 2) for k, v in report.items()})
    assert all(v >= 0.5 for v in report.values()), report  # tiny sets: 2 photos means 1 possible same-category neighbour


def test_style_level_retrieval_when_styles_given(emb):
    _, E = emb; keys = [(i[0], i[1]) for i in ITEMS]; hits = total = 0
    for q, k in enumerate(keys):
        if k[1] is None: continue
        s = E @ E[q]; s[q] = -9
        peers = [j for j, kk in enumerate(keys) if kk == k and j != q]
        if not peers: continue
        top = int(np.argmax(s)); hits += keys[top] == k; total += 1
    if not total: pytest.skip("no style subfolders with 2+ photos")
    print(f"\nstyle-level top-1 accuracy: {hits}/{total}")
    assert hits / total >= 0.5


def test_text_to_image_prefers_right_category(emb):
    p, E = emb; cats = np.array([i[0] for i in ITEMS]); ok = n = 0
    for c in SCORED:
        for t in PROMPTS[c]:
            s = E @ np.array(p.embed_text(t)); top = np.argsort(-s)[:have[c]]
            hit = int((cats[top] == c).sum()); ok += hit; n += have[c]
            print(f"  '{t}': {hit}/{have[c]} of its top {have[c]} are {c}")
    print(f"text->image precision (top-k, k = photos in category): {ok}/{n}")
    assert ok / n >= 0.6


def test_text_ranks_category_above_others(emb):
    p, E = emb; cats = np.array([i[0] for i in ITEMS])
    present = [o for o in CATS if have[o] > 0]
    for c in SCORED:
        s = E @ np.array(p.embed_text(PROMPTS[c][0]))
        assert s[cats == c].mean() > max(s[cats == o].mean() for o in present if o != c), c


def test_duplicate_image_is_identical(emb):
    p, E = emb; v = np.array(p.embed_image(ITEMS[0][2].read_bytes()))
    assert float(v @ E[0]) > 0.9999
