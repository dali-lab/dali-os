"""Pure logic for the dali-gallery-embed Modal app: request validation,
L2 normalization, model spec lookup and response shaping. No torch, no
Modal SDK, so it is testable with plain pytest.
"""

from __future__ import annotations

import math
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from typing import Callable, Optional, Sequence

try:
    from inference.pipeline import check_bearer_token
except ImportError:  # mounted as a top-level module inside the Modal image
    from pipeline import check_bearer_token

MAX_URLS = 100
MAX_TEXT_CHARS = 200
FETCH_TIMEOUT_SECONDS = 30
FETCH_WORKERS = 8
MODEL_VERSION = 1
DEFAULT_MODEL = "siglip2-base-p16-224"


class ValidationError(ValueError):
    """A request body doesn't match the endpoint's shape or limits."""


class UnknownModelError(ValueError):
    """EMBED_MODEL names a spec that isn't registered."""


@dataclass(frozen=True)
class ModelSpec:
    name: str
    repo_id: str
    loader: str
    dims: int


MODEL_SPECS = {
    spec.name: spec
    for spec in (
        ModelSpec("siglip2-base-p16-224", "google/siglip2-base-patch16-224", "transformers", 768),
        ModelSpec("pe-core-b16-224", "timm/PE-Core-B-16", "open_clip", 1024),
    )
}


def get_model_spec(name: Optional[str]) -> ModelSpec:
    key = name or DEFAULT_MODEL
    try:
        return MODEL_SPECS[key]
    except KeyError:
        raise UnknownModelError(f"unknown EMBED_MODEL {key!r}; expected one of {sorted(MODEL_SPECS)}") from None


def model_label(spec: ModelSpec) -> str:
    return f"{spec.name}@{MODEL_VERSION}"


def auth_failure(header_value: Optional[str], secret: Optional[str]) -> Optional[tuple[int, str]]:
    """(status, detail) when the request must be rejected, else None."""
    if not secret:
        return 503, "EMBED_SECRET is not configured"
    if not check_bearer_token(header_value, secret):
        return 401, "unauthorized"
    return None


def parse_image_request(body: object) -> list[str]:
    if not isinstance(body, dict):
        raise ValidationError("body must be a JSON object")
    urls = body.get("urls")
    if not isinstance(urls, list):
        raise ValidationError("urls must be an array")
    if not urls:
        raise ValidationError("urls must not be empty")
    if len(urls) > MAX_URLS:
        raise ValidationError(f"at most {MAX_URLS} urls per request")
    for url in urls:
        if not isinstance(url, str) or not url.startswith(("https://", "http://")):
            raise ValidationError("every url must be an http(s) string")
    return list(urls)


def parse_text_request(body: object) -> str:
    if not isinstance(body, dict):
        raise ValidationError("body must be a JSON object")
    text = body.get("text")
    if not isinstance(text, str):
        raise ValidationError("text must be a string")
    if not 1 <= len(text) <= MAX_TEXT_CHARS:
        raise ValidationError(f"text must be 1 to {MAX_TEXT_CHARS} characters")
    return text


def pooled_features(output):
    # Newer transformers return a model output from get_*_features instead of a tensor.
    pooled = getattr(output, "pooler_output", None)
    return output if pooled is None else pooled


def l2_normalize(vector: Sequence[float]) -> list[float]:
    norm = math.sqrt(sum(x * x for x in vector))
    if norm == 0 or not math.isfinite(norm):
        raise ValueError("cannot normalize a zero or non-finite vector")
    return [x / norm for x in vector]


def load_images(urls: Sequence[str], load_one: Callable[[str], object]) -> list[Optional[object]]:
    """Fetch and decode every url; a failure becomes None at that index."""

    def safe(url: str) -> Optional[object]:
        try:
            return load_one(url)
        except Exception:
            return None

    with ThreadPoolExecutor(max_workers=FETCH_WORKERS) as pool:
        return list(pool.map(safe, urls))


def build_image_response(
    spec: ModelSpec, images: Sequence[Optional[object]], embed: Callable[[list], Sequence[Sequence[float]]]
) -> dict:
    """Embed the images that loaded, in one call, and slot the normalized
    vectors back by index with None where loading failed."""
    present = [(i, img) for i, img in enumerate(images) if img is not None]
    vectors: list[Optional[list[float]]] = [None] * len(images)
    if present:
        embedded = embed([img for _, img in present])
        if len(embedded) != len(present):
            raise RuntimeError("adapter returned the wrong number of vectors")
        for (i, _), vec in zip(present, embedded):
            vectors[i] = l2_normalize(vec)
    return {"model": model_label(spec), "vectors": vectors}


def build_text_response(spec: ModelSpec, vector: Sequence[float]) -> dict:
    return {"model": model_label(spec), "vector": l2_normalize(vector)}
