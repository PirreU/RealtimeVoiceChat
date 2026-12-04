"""Explicit cloud adapters. Each adapter raises on failure; there is no fallback."""

from __future__ import annotations

import importlib.util
import os
from pathlib import Path
import requests

AUTO_AZURE_LOCALES = ["en-US", "sv-SE", "de-DE", "fr-FR", "es-ES", "fi-FI"]
GOOGLE_LOCALES = {
    "en": "en-US", "sv": "sv-SE", "de": "de-DE", "fr": "fr-FR",
    "es": "es-ES", "fi": "fi-FI",
}


def _module_available(name: str) -> bool:
    try:
        return importlib.util.find_spec(name) is not None
    except (ImportError, ModuleNotFoundError, ValueError):
        return False


def provider_readiness() -> dict:
    google_adc = bool(os.getenv("GOOGLE_APPLICATION_CREDENTIALS")) or (
        Path.home() / "AppData" / "Roaming" / "gcloud" / "application_default_credentials.json"
    ).exists()
    azure_sdk = _module_available("azure.cognitiveservices.speech")
    google_sdk = all(_module_available(name) for name in (
        "google.cloud.speech", "google.cloud.translate_v2", "google.cloud.texttospeech"
    ))
    return {
        "azure": {
            "sdk": azure_sdk,
            "credentials": bool(os.getenv("AZURE_SPEECH_KEY") and os.getenv("AZURE_SPEECH_REGION")
                                and os.getenv("AZURE_TRANSLATOR_KEY") and os.getenv("AZURE_TRANSLATOR_REGION")),
        },
        "google": {"sdk": google_sdk, "credentials": google_adc},
    }


def _azure(pcm16: bytes, text_source_language: str, voice: str) -> tuple[str, bytes | None, str | None]:
    import azure.cognitiveservices.speech as speechsdk

    speech_key = os.environ["AZURE_SPEECH_KEY"]
    speech_region = os.environ["AZURE_SPEECH_REGION"]
    speech_config = speechsdk.SpeechConfig(subscription=speech_key, region=speech_region)
    speech_config.speech_recognition_language = "en-US"
    stream_format = speechsdk.audio.AudioStreamFormat(
        samples_per_second=16000, bits_per_sample=16, channels=1
    )
    audio_stream = speechsdk.audio.PushAudioInputStream(stream_format=stream_format)
    audio_stream.write(pcm16)
    audio_stream.close()
    audio_config = speechsdk.audio.AudioConfig(stream=audio_stream)
    if text_source_language == "auto":
        auto_config = speechsdk.languageconfig.AutoDetectSourceLanguageConfig(languages=AUTO_AZURE_LOCALES)
        recognizer = speechsdk.SpeechRecognizer(
            speech_config=speech_config, audio_config=audio_config,
            auto_detect_source_language_config=auto_config,
        )
    else:
        locale = GOOGLE_LOCALES.get(text_source_language)
        if not locale:
            raise RuntimeError("Choose a supported source language for Azure STT.")
        speech_config.speech_recognition_language = locale
        recognizer = speechsdk.SpeechRecognizer(speech_config=speech_config, audio_config=audio_config)
    recognized = recognizer.recognize_once()
    if recognized.reason == speechsdk.ResultReason.NoMatch:
        return "", None, None
    if recognized.reason != speechsdk.ResultReason.RecognizedSpeech or not recognized.text.strip():
        raise RuntimeError(f"Azure Speech recognition failed: {recognized.reason}.")

    translator_endpoint = os.getenv(
        "AZURE_TRANSLATOR_ENDPOINT", "https://api.cognitive.microsofttranslator.com"
    ).rstrip("/")
    response = requests.post(
        f"{translator_endpoint}/translate",
        params={"api-version": "3.0", "to": "fi"},
        headers={
            "Ocp-Apim-Subscription-Key": os.environ["AZURE_TRANSLATOR_KEY"],
            "Ocp-Apim-Subscription-Region": os.environ["AZURE_TRANSLATOR_REGION"],
            "Content-Type": "application/json",
        },
        json=[{"Text": recognized.text}],
        timeout=30,
    )
    response.raise_for_status()
    translated = response.json()[0]["translations"][0]["text"].strip()
    if not translated:
        return "", None, None

    speech_config.speech_synthesis_voice_name = voice
    synthesizer = speechsdk.SpeechSynthesizer(speech_config=speech_config, audio_config=None)
    synthesis = synthesizer.speak_text_async(translated).get()
    if synthesis.reason != speechsdk.ResultReason.SynthesizingAudioCompleted:
        raise RuntimeError("Azure Speech synthesis failed.")
    return translated, bytes(synthesis.audio_data), "audio/wav"


def _google(pcm16: bytes, source_language: str, voice: str) -> tuple[str, bytes | None, str | None]:
    from google.cloud import speech
    from google.cloud import texttospeech
    from google.cloud import translate_v2

    locale = GOOGLE_LOCALES.get(source_language)
    if not locale:
        raise RuntimeError("Google Cloud requires an explicit source language (English, Swedish, German, French, Spanish, or Finnish).")
    speech_client = speech.SpeechClient()
    config = speech.RecognitionConfig(
        encoding=speech.RecognitionConfig.AudioEncoding.LINEAR16,
        sample_rate_hertz=16000,
        language_code=locale,
        enable_automatic_punctuation=True,
    )
    result = speech_client.recognize(config=config, audio=speech.RecognitionAudio(content=pcm16))
    transcript = " ".join(
        alternative.transcript for item in result.results for alternative in item.alternatives[:1]
    ).strip()
    if not transcript:
        return "", None, None
    translation_client = translate_v2.Client()
    translated_result = translation_client.translate(transcript, target_language="fi")
    translated = str(translated_result["translatedText"]).strip()
    if not translated:
        return "", None, None
    tts_client = texttospeech.TextToSpeechClient()
    audio = tts_client.synthesize_speech(
        input=texttospeech.SynthesisInput(text=translated),
        voice=texttospeech.VoiceSelectionParams(language_code="fi-FI", name=voice),
        audio_config=texttospeech.AudioConfig(audio_encoding=texttospeech.AudioEncoding.MP3),
    )
    return translated, bytes(audio.audio_content), "audio/mpeg"


def process_cloud(provider: str, pcm16: bytes, source_language: str, voice: str):
    readiness = provider_readiness()[provider]
    if not readiness["sdk"]:
        raise RuntimeError(f"{provider.title()} SDKs are missing. Install service\\setup-cloud.ps1, then restart the companion.")
    if not readiness["credentials"]:
        raise RuntimeError(f"{provider.title()} credentials are not configured in the local companion.")
    if provider == "azure":
        return _azure(pcm16, source_language, voice)
    if provider == "google":
        return _google(pcm16, source_language, voice)
    raise RuntimeError("Unsupported cloud provider.")
