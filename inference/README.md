# dali-asr

Modal app (T4 GPU, scale to zero) for batch meeting transcription and
speaker diarization. See `specs/meeting-transcription.md` ("dali-asr
(Modal, T4)") for the full design.

## One-time setup (admin)

1. Modal workspace, Starter plan, `staging` and `prod` environments.
2. `MODAL_TOKEN_ID` / `MODAL_TOKEN_SECRET` as GitHub secrets (used by
   `.github/workflows/deploy-inference.yml`).
3. Accept the gated terms for `pyannote/speaker-diarization-community-1`
   on Hugging Face, create a read token, and store it as Modal Secret
   `huggingface` with key `HF_TOKEN` in both environments. Weights are
   baked into the image at build time, so this token is never read at
   request time.
4. Modal Secret `dali-asr` per environment with key `DIARIZE_SECRET` —
   the same value must be set on the matching `dali-api` Fly app.
5. After the first deploy, copy the endpoint URL Modal prints into the
   matching `dali-api` Fly app as `DIARIZE_URL`.

## Deploy

```sh
cd inference
uv sync
uv run modal deploy modal_app.py --env staging
uv run modal deploy modal_app.py --env prod
```

The project is managed with [uv](https://docs.astral.sh/uv/); `uv sync`
creates `inference/.venv` from `pyproject.toml` + `uv.lock`. Model dependencies
(torch, onnx-asr, pyannote) are installed inside the Modal image only.

`deploy-inference.yml` does this automatically on push to `staging`/`prod`
when `inference/**` changes.

## Tests

Pure logic only (PCM assembly, request validation, response shaping,
HMAC signing) — no GPU, no torch, no Modal SDK needed:

```sh
cd inference
uv run pytest
```

## Benchmark

Run manually against a real T4, with a local WAV file (never uploads to
S3):

```sh
cd inference && uv run modal run --env staging bench.py --wav-path path/to/meeting.wav
```

Prints word/segment counts and transcribe/diarize stage timings. `--gpu L4`
(any Modal GPU name) runs on a different card; `--repeat 2` adds a warm pass
after the one that loads the models.

## Verified model call shapes (2026-10-09, staging T4)

`bench.py` on pyannote's 30 s two-speaker sample: 81 words, 13 speaker
segments, transcribe 0.3 s and diarize 9.6 s warm, 22 s including cold
start and round trip.

- onnx-asr: `load_model(...).with_timestamps().recognize(audio, sample_rate=16000)`
  returns `tokens` (word starts carry a leading space, not `▁`) and one
  emission time per token; `pipeline.tokens_to_words` folds them into words.
- pyannote 4: the pipeline returns a `DiarizeOutput`; `speaker_diarization`
  is the `Annotation` with `itertracks(yield_label=True)`. Adjacent
  same-speaker turns are merged in `pipeline.merge_adjacent_segments`.

## dali-gallery-embed

Second Modal app in this project (`embed_app.py`, CPU only, 2 cores and
4 GB, `scaledown_window=600`, no always-on container). It turns gallery
photos and search text into L2-normalized vectors so the gallery can
find photos by what is in them. Pure logic (validation, normalizing,
response shape, model lookup) is in `embed_pipeline.py`; tests are
`tests/test_embed_*.py` and need no model.

Endpoints, both `POST` with `Authorization: Bearer <EMBED_SECRET>`:

- `embed-image` takes `{"urls": [...]}` (1 to 100 URLs, 30 second fetch
  timeout each) and returns `{"model", "vectors"}`. A URL that fails to
  fetch or decode gives `null` at its index and does not fail the batch.
- `embed-text` takes `{"text": "..."}` (1 to 200 characters) and returns
  `{"model", "vector"}`.

`model` is `<spec name>@1`, so changing models changes the string.

### Setup

1. Modal Secret `dali-gallery-embed` per environment with key
   `EMBED_SECRET`.
2. After the first deploy (`uv run modal deploy embed_app.py --env <env>`,
   also run by `deploy-inference.yml`), copy the two endpoint URLs Modal
   prints. On the matching `dali-api` Fly app set
   `GALLERY_EMBED_IMAGE_URL`, `GALLERY_EMBED_TEXT_URL` and
   `GALLERY_EMBED_SECRET` (the same value as `EMBED_SECRET`). `dali-api`
   reads them in `app/lib/gallery-embed.server.ts`.

### Choosing the model

`EMBED_MODEL` selects a spec from `embed_pipeline.MODEL_SPECS`. It is
read when the image is built, so set it in the shell that runs
`modal deploy`. Both models' weights are baked into the image; only the
selected one loads at container start.

| `EMBED_MODEL` | Hugging Face repo | Licence | Dims |
|---|---|---|---|
| `siglip2-base-p16-224` (default) | `google/siglip2-base-patch16-224` | Apache-2.0 | 768 |
| `pe-core-b16-224` | `timm/PE-Core-B-16` (open_clip) | Apache-2.0 | 1024 |

Vectors from different models are not comparable, so switching models
means re-embedding every photo. `dali-api` only accepts 768-dimension
vectors (`GALLERY_EMBED_DIMS`) and compares against the label in
`GALLERY_EMBED_MODEL` (default `siglip2-base-p16-224@1`), so a model
switch needs a `dali-api` change too.

### Example

```sh
curl -X POST "$GALLERY_EMBED_IMAGE_URL" \
  -H "Authorization: Bearer $EMBED_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"urls": ["https://example.com/photo.jpg"]}'

curl -X POST "$GALLERY_EMBED_TEXT_URL" \
  -H "Authorization: Bearer $EMBED_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"text": "group photo"}'
```
