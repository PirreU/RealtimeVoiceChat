"""On-device Whisper + NLLB pipeline; model loading is lazy and offline-only."""

from __future__ import annotations

import os
from pathlib import Path
import threading

import numpy as np

ASR_DIR = Path(os.getenv("LOCAL_ASR_MODEL", "models/faster-whisper-base"))
TRANSLATION_DIR = Path(os.getenv("LOCAL_TRANSLATION_MODEL", "models/nllb-200-distilled-600M"))

_lock = threading.Lock()
_asr = None
_tokenizer = None
_translation_model = None

# Whisper language codes mapped to NLLB-200 source language tags.
NLLB_LANGUAGES = {
    "ar": "arb_Arab", "de": "deu_Latn", "en": "eng_Latn", "es": "spa_Latn",
    "et": "est_Latn", "fi": "fin_Latn", "fr": "fra_Latn", "hi": "hin_Deva",
    "it": "ita_Latn", "ja": "jpn_Jpan", "ko": "kor_Hang", "nl": "nld_Latn",
    "pl": "pol_Latn", "pt": "por_Latn", "ru": "rus_Cyrl", "sv": "swe_Latn",
    "tr": "tur_Latn", "uk": "ukr_Cyrl", "zh": "zho_Hans",
}


def local_readiness() -> dict:
    return {
        "asr_model": ASR_DIR.exists(),
        "translation_model": TRANSLATION_DIR.exists(),
        "ready": ASR_DIR.exists() and TRANSLATION_DIR.exists(),
        "speech_synthesis": "Windows/browser Finnish voice required; checked by extension",
    }


def _models():
    global _asr, _tokenizer, _translation_model
    if _asr is not None:
        return _asr, _tokenizer, _translation_model
    with _lock:
        if _asr is None:
            readiness = local_readiness()
            if not readiness["ready"]:
                raise RuntimeError("Local models are missing. Run service\\setup.ps1; no model will be fetched at runtime.")
            from faster_whisper import WhisperModel
            from transformers import AutoModelForSeq2SeqLM, AutoTokenizer

            _asr = WhisperModel(str(ASR_DIR), device="cpu", compute_type="int8")
            _tokenizer = AutoTokenizer.from_pretrained(str(TRANSLATION_DIR), local_files_only=True)
            _translation_model = AutoModelForSeq2SeqLM.from_pretrained(str(TRANSLATION_DIR), local_files_only=True)
            _translation_model.eval()
    return _asr, _tokenizer, _translation_model


def transcribe_translate(pcm16: bytes) -> tuple[str, str]:
    """Return Finnish text and detected source language; samples remain in memory."""
    asr, tokenizer, translator = _models()
    audio = np.frombuffer(pcm16, dtype="<i2").astype(np.float32) / 32768.0
    segments, info = asr.transcribe(audio, beam_size=1, vad_filter=True)
    transcript = " ".join(segment.text.strip() for segment in segments).strip()
    language = (info.language or "").lower()
    if not transcript:
        return "", language
    source_tag = NLLB_LANGUAGES.get(language)
    if not source_tag:
        raise RuntimeError(f"Local Finnish translation does not support detected language '{language}' yet.")
    tokenizer.src_lang = source_tag
    encoded = tokenizer(transcript, return_tensors="pt", truncation=True, max_length=512)
    import torch

    with torch.inference_mode():
        generated = translator.generate(
            **encoded,
            forced_bos_token_id=tokenizer.convert_tokens_to_ids("fin_Latn"),
            max_new_tokens=256,
            num_beams=2,
        )
    translated = tokenizer.batch_decode(generated, skip_special_tokens=True)[0].strip()
    return translated, language
