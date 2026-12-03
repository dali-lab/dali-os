import math

import pytest

from inference.embed_pipeline import (
    MAX_TEXT_CHARS,
    MAX_URLS,
    MODEL_SPECS,
    UnknownModelError,
    ValidationError,
    auth_failure,
    build_image_response,
    build_text_response,
    get_model_spec,
    l2_normalize,
    load_images,
    model_label,
    parse_image_request,
    parse_text_request,
)

URL = "https://bucket.example.test/a.jpg?sig=x"


def test_image_request_accepts_up_to_the_limit():
    assert len(parse_image_request({"urls": [URL] * MAX_URLS})) == MAX_URLS


@pytest.mark.parametrize(
    "body",
    [
        None,
        [],
        {},
        {"urls": "x"},
        {"urls": []},
        {"urls": [URL] * (MAX_URLS + 1)},
        {"urls": [URL, 5]},
        {"urls": ["ftp://example.test/a.jpg"]},
    ],
)
def test_image_request_rejects_bad_bodies(body):
    with pytest.raises(ValidationError):
        parse_image_request(body)


def test_text_request_bounds():
    assert parse_text_request({"text": "a"}) == "a"
    assert len(parse_text_request({"text": "x" * MAX_TEXT_CHARS})) == MAX_TEXT_CHARS


@pytest.mark.parametrize("body", [None, {}, {"text": 3}, {"text": ""}, {"text": "x" * (MAX_TEXT_CHARS + 1)}])
def test_text_request_rejects_bad_bodies(body):
    with pytest.raises(ValidationError):
        parse_text_request(body)


def test_l2_normalize_gives_unit_length():
    out = l2_normalize([3.0, 4.0])
    assert out == pytest.approx([0.6, 0.8])
    assert math.isclose(sum(x * x for x in out), 1.0)


@pytest.mark.parametrize("bad", [[0.0, 0.0], [float("nan"), 1.0], [float("inf"), 1.0]])
def test_l2_normalize_rejects_degenerate_vectors(bad):
    with pytest.raises(ValueError):
        l2_normalize(bad)


def test_failed_loads_become_null_and_do_not_fail_the_batch():
    def load_one(url):
        if "bad" in url:
            raise OSError("fetch failed")
        return url

    images = load_images(["https://x/ok1", "https://x/bad", "https://x/ok2"], load_one)
    assert images == ["https://x/ok1", None, "https://x/ok2"]

    seen = []

    def embed(batch):
        seen.append(batch)
        return [[3.0, 4.0] for _ in batch]

    body = build_image_response(get_model_spec(None), images, embed)
    assert seen == [["https://x/ok1", "https://x/ok2"]]
    assert body["model"] == "siglip2-base-p16-224@1"
    assert body["vectors"][1] is None
    assert body["vectors"][0] == pytest.approx([0.6, 0.8])
    assert len(body["vectors"]) == 3


def test_all_failed_skips_the_model():
    def embed(batch):
        raise AssertionError("must not run")

    assert build_image_response(get_model_spec(None), [None, None], embed)["vectors"] == [None, None]


def test_adapter_count_mismatch_is_an_error():
    with pytest.raises(RuntimeError):
        build_image_response(get_model_spec(None), ["a", "b"], lambda batch: [[1.0]])


def test_text_response_is_normalized_and_labelled():
    body = build_text_response(get_model_spec("pe-core-b16-224"), [0.0, 2.0])
    assert body == {"model": "pe-core-b16-224@1", "vector": [0.0, 1.0]}


def test_model_specs():
    assert get_model_spec(None).name == "siglip2-base-p16-224"
    assert get_model_spec("").name == "siglip2-base-p16-224"
    assert get_model_spec("siglip2-base-p16-224").dims == 768
    assert get_model_spec("pe-core-b16-224").repo_id == "timm/PE-Core-B-16"
    assert model_label(get_model_spec(None)) == "siglip2-base-p16-224@1"
    assert set(MODEL_SPECS) == {"siglip2-base-p16-224", "pe-core-b16-224"}


def test_unknown_model_spec():
    with pytest.raises(UnknownModelError):
        get_model_spec("nope")


def test_auth_failure_covers_both_endpoints_via_shared_check():
    assert auth_failure("Bearer s3", "s3") is None
    assert auth_failure(None, "s3") == (401, "unauthorized")
    assert auth_failure("Bearer wrong", "s3") == (401, "unauthorized")
    assert auth_failure("Basic s3", "s3") == (401, "unauthorized")
    assert auth_failure("Bearer s3", None)[0] == 503
    assert auth_failure("Bearer ", "")[0] == 503


def test_pooled_features_unwraps_model_output():
    from inference.embed_pipeline import pooled_features

    class Output:
        pooler_output = "pooled"
        last_hidden_state = "hidden"

    assert pooled_features(Output()) == "pooled"


def test_pooled_features_passes_tensors_through():
    from inference.embed_pipeline import pooled_features

    tensor = [[0.1, 0.2]]
    assert pooled_features(tensor) is tensor
