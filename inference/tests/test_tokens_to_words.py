from pytest import approx

from pipeline import tokens_to_words


def test_groups_sentencepiece_tokens_into_words():
    tokens = ["▁hel", "lo", "▁wor", "ld", "▁there"]
    timestamps = [0.10, 0.18, 0.50, 0.58, 1.00]
    words = tokens_to_words(tokens, timestamps)
    assert [w["text"] for w in words] == ["hello", "world", "there"]
    assert [w["start"] for w in words] == [0.10, 0.50, 1.00]
    assert words[0]["end"] == approx(0.43)
    assert words[1]["end"] == approx(0.83)
    assert words[2]["end"] == approx(1.25)


def test_skips_special_tokens_and_handles_empty():
    assert tokens_to_words([], []) == []
    words = tokens_to_words(["<unk>", "▁ok", "<blk>"], [0.0, 0.3, 0.4])
    assert words == [{"start": 0.3, "end": 0.55, "text": "ok"}]


def test_leading_continuation_token_starts_a_word():
    words = tokens_to_words(["ing", "▁next"], [0.0, 0.4])
    assert [w["text"] for w in words] == ["ing", "next"]


def test_space_prefixed_tokens_start_words():
    words = tokens_to_words([" Hel", "lo", "?", " there"], [0.1, 0.2, 0.3, 0.9])
    assert [w["text"] for w in words] == ["Hello?", "there"]
    assert words[0]["end"] == approx(0.55)


def test_bare_word_marker_starts_the_next_word():
    tokens = ["▁the", "▁", "9", "▁a", ".", "m", "."]
    timestamps = [0.0, 0.3, 0.32, 0.6, 0.64, 0.68, 0.72]
    words = tokens_to_words(tokens, timestamps)
    assert [w["text"] for w in words] == ["the", "9", "a.m."]
    assert words[1]["start"] == 0.3


def test_bare_marker_before_digits_after_punctuation():
    tokens = ["▁end", "?", "▁", "2", "0", "0", "2"]
    timestamps = [0.0, 0.1, 0.4, 0.42, 0.44, 0.46, 0.48]
    words = tokens_to_words(tokens, timestamps)
    assert [w["text"] for w in words] == ["end?", "2002"]


def test_bare_space_token_starts_the_next_word():
    words = tokens_to_words([" to", " ", "5", "0"], [0.0, 0.2, 0.22, 0.24])
    assert [w["text"] for w in words] == ["to", "50"]


def test_word_end_does_not_run_across_a_pause():
    words = tokens_to_words(["▁started", ".", "▁okay"], [268.96, 269.1, 288.0])
    assert words[0]["end"] == approx(269.35)
    assert words[1]["start"] == 288.0


def test_word_end_never_passes_the_next_word_start():
    words = tokens_to_words(["▁a", "▁b"], [1.0, 1.1])
    assert words[0]["end"] == 1.1


def test_merge_adjacent_segments():
    from pipeline import merge_adjacent_segments

    raw = [
        {"start": 1.0, "end": 1.2, "speaker": "A"},
        {"start": 1.3, "end": 2.0, "speaker": "A"},
        {"start": 2.1, "end": 2.5, "speaker": "B"},
        {"start": 4.0, "end": 4.5, "speaker": "B"},
    ]
    merged = merge_adjacent_segments(raw)
    assert merged == [
        {"start": 1.0, "end": 2.0, "speaker": "A"},
        {"start": 2.1, "end": 2.5, "speaker": "B"},
        {"start": 4.0, "end": 4.5, "speaker": "B"},
    ]
