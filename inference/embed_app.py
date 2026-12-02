"""dali-gallery-embed: Modal app that embeds gallery images and search text.

Deploy per environment:

    modal deploy inference/embed_app.py --env staging

EMBED_MODEL (env var at deploy time) picks the registered spec in
embed_pipeline.MODEL_SPECS; both models' weights are baked into the image
and only the selected one loads at container start.

Pure logic lives in embed_pipeline.py so tests need no model or Modal.
"""

from __future__ import annotations

import io
import os

import fastapi
import modal

APP_NAME = "dali-gallery-embed"
HF_HOME = "/models/hf"
SIGLIP2_TEXT_LENGTH = 64

# Local sources are mounted at container start, so import them lazily.


def _bake_model_weights():
    """Build step: download both models into the image."""
    from huggingface_hub import snapshot_download

    from embed_pipeline import MODEL_SPECS

    for spec in MODEL_SPECS.values():
        snapshot_download(spec.repo_id)


image = (
    modal.Image.debian_slim(python_version="3.12")
    .pip_install(
        "torch==2.8.0",
        "torchvision==0.23.0",
        extra_index_url="https://download.pytorch.org/whl/cpu",
    )
    .pip_install(
        "transformers>=4.56",
        "open_clip_torch>=3.0",
        "timm>=1.0.19",
        "huggingface_hub",
        "pillow",
        "httpx",
        "numpy",
        "fastapi[standard]",
    )
    .env({"HF_HOME": HF_HOME})
    .add_local_python_source("pipeline", "embed_pipeline", copy=True)
    .run_function(_bake_model_weights)
    .env({"HF_HUB_OFFLINE": "1", "EMBED_MODEL": os.environ.get("EMBED_MODEL", "")})
)

app = modal.App(APP_NAME, image=image)


class SiglipAdapter:
    def __init__(self, repo_id: str):
        import torch
        from transformers import AutoModel, AutoProcessor

        self._torch = torch
        self._model = AutoModel.from_pretrained(repo_id).eval()
        self._processor = AutoProcessor.from_pretrained(repo_id)

    def embed_images(self, pil_list: list) -> list:
        inputs = self._processor(images=pil_list, return_tensors="pt")
        import embed_pipeline as ep

        with self._torch.inference_mode():
            return ep.pooled_features(self._model.get_image_features(**inputs)).tolist()

    def embed_text(self, text: str) -> list:
        inputs = self._processor(
            text=[text.lower()], padding="max_length", max_length=SIGLIP2_TEXT_LENGTH, return_tensors="pt"
        )
        import embed_pipeline as ep

        with self._torch.inference_mode():
            return ep.pooled_features(self._model.get_text_features(**inputs))[0].tolist()


class OpenClipAdapter:
    def __init__(self, repo_id: str):
        import open_clip
        import torch

        hub_id = f"hf-hub:{repo_id}"
        self._torch = torch
        self._model, _, self._preprocess = open_clip.create_model_and_transforms(hub_id)
        self._model.eval()
        self._tokenizer = open_clip.get_tokenizer(hub_id)

    def embed_images(self, pil_list: list) -> list:
        batch = self._torch.stack([self._preprocess(img) for img in pil_list])
        with self._torch.inference_mode():
            return self._model.encode_image(batch).tolist()

    def embed_text(self, text: str) -> list:
        with self._torch.inference_mode():
            return self._model.encode_text(self._tokenizer([text]))[0].tolist()


ADAPTERS = {"transformers": SiglipAdapter, "open_clip": OpenClipAdapter}


def _reject(status: int, detail: str):
    raise fastapi.HTTPException(status_code=status, detail=detail)


@app.cls(
    cpu=2,
    memory=4096,
    scaledown_window=600,
    secrets=[modal.Secret.from_name("dali-gallery-embed")],
)
class Embedder:
    @modal.enter()
    def load(self):
        import embed_pipeline as ep
        import httpx

        self.spec = ep.get_model_spec(os.environ.get("EMBED_MODEL") or None)
        self.adapter = ADAPTERS[self.spec.loader](self.spec.repo_id)
        self.http = httpx.Client(timeout=ep.FETCH_TIMEOUT_SECONDS, follow_redirects=True)

    def _authorize(self, request: fastapi.Request):
        import embed_pipeline as ep

        failure = ep.auth_failure(request.headers.get("authorization"), os.environ.get("EMBED_SECRET"))
        if failure:
            _reject(*failure)

    def _load_image(self, url: str):
        from PIL import Image

        response = self.http.get(url)
        response.raise_for_status()
        return Image.open(io.BytesIO(response.content)).convert("RGB")

    @modal.fastapi_endpoint(method="POST", label="embed-image")
    async def embed_image(self, request: fastapi.Request) -> dict:
        import embed_pipeline as ep

        self._authorize(request)
        try:
            urls = ep.parse_image_request(await request.json())
        except (ep.ValidationError, ValueError) as exc:
            _reject(400, str(exc))
        images = ep.load_images(urls, self._load_image)
        return ep.build_image_response(self.spec, images, self.adapter.embed_images)

    @modal.fastapi_endpoint(method="POST", label="embed-text")
    async def embed_text(self, request: fastapi.Request) -> dict:
        import embed_pipeline as ep

        self._authorize(request)
        try:
            text = ep.parse_text_request(await request.json())
        except (ep.ValidationError, ValueError) as exc:
            _reject(400, str(exc))
        return ep.build_text_response(self.spec, self.adapter.embed_text(text))
