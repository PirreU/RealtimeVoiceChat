from __future__ import annotations

import asyncio
import base64
import os
from pathlib import Path
import re
import secrets
import uuid

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .audio import MAX_BYTES, SAMPLE_RATE, validate_pcm
from .cloud_providers import process_cloud, provider_readiness
from .local_pipeline import local_readiness, transcribe_translate
from .sessions import SessionStore

app = FastAPI(title="YouTube Finnish Dubber Companion", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"chrome-extension://[a-p]{32}",
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Content-Type", "X-Dubber-Session"],
    allow_credentials=False,
)

sessions = SessionStore()
SOURCE_LANGUAGES = {"auto", "en", "sv", "de", "fr", "es", "fi"}
VOICES = {
    "azure": {"fi-FI-NooraNeural", "fi-FI-HarriNeural"},
    "google": {"fi-FI-Standard-A", "fi-FI-Wavenet-A"},
}


class SessionRequest(BaseModel):
    provider: str = Field(pattern=r"^(local|azure|google)$")
    source_language: str = Field(default="auto", pattern=r"^(auto|en|sv|de|fr|es|fi)$")
    cloud_confirmed: bool = False


def _cloud_ready(provider: str) -> None:
    readiness = provider_readiness()[provider]
    if not readiness["sdk"]:
        raise HTTPException(503, f"{provider.title()} SDKs are not installed. Run setup-cloud.ps1 and restart.")
    if not readiness["credentials"]:
        raise HTTPException(503, f"{provider.title()} credentials are not configured in the local companion.")


def _process_local(pcm16: bytes):
    text, detected_language = transcribe_translate(pcm16)
    return text, detected_language, None, None


@app.get("/health")
def health():
    local = local_readiness()
    providers = provider_readiness()
    return {
        "status": "ok",
        "bind": "127.0.0.1",
        "sample_rate_hz": SAMPLE_RATE,
        "local": local,
        "cloud": providers,
        "media_persistence": False,
        "transcript_persistence": False,
    }


@app.post("/v1/sessions")
def start_session(body: SessionRequest):
    if body.provider == "local":
        readiness = local_readiness()
        if not readiness["ready"]:
            raise HTTPException(503, "Local model files are missing. Run service\\setup.ps1; no cloud fallback will occur.")
    elif not body.cloud_confirmed:
        raise HTTPException(400, "Cloud processing needs explicit confirmation for this session.")
    else:
        _cloud_ready(body.provider)
    try:
        session_id = sessions.create(body.provider, body.source_language, body.cloud_confirmed)
    except (ValueError, PermissionError, RuntimeError) as error:
        raise HTTPException(400, str(error)) from error
    return {"session_id": session_id, "provider": body.provider, "expires_in_seconds": 7200}


@app.post("/v1/sessions/{session_id}/chunks")
async def process_chunk(session_id: str, request: Request):
    session = sessions.get(session_id)
    if session is None:
        raise HTTPException(404, "Session expired or stopped.")
    if session.provider != "local" and not session.cloud_confirmed:
        raise HTTPException(403, "Cloud session was not confirmed.")
    if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/octet-stream":
        raise HTTPException(415, "Send raw mono PCM16 audio only; media containers are not accepted.")
    try:
        body = await request.body()
        if len(body) > MAX_BYTES:
            raise ValueError("Audio chunk is too long; send at most eight seconds.")
        validate_pcm(body)
    except ValueError as error:
        raise HTTPException(422, str(error)) from error

    try:
        if session.provider == "local":
            text, language, audio, mime_type = await asyncio.to_thread(_process_local, body)
        else:
            voice = request.query_params.get("voice", "")
            if voice not in VOICES[session.provider]:
                raise HTTPException(422, "Choose one of the supported Finnish voices.")
            text, audio, mime_type = await asyncio.to_thread(
                process_cloud, session.provider, body, session.source_language, voice
            )
            language = session.source_language
    except HTTPException:
        raise
    except Exception as error:
        # Do not log request content, transcripts, API credentials, or provider response bodies.
        raise HTTPException(502, f"{session.provider.title()} processing failed: {error}") from error

    result = {"text": text, "source_language": language, "audio_base64": None, "audio_mime_type": mime_type}
    if audio:
        result["audio_base64"] = base64.b64encode(audio).decode("ascii")
    return result


@app.delete("/v1/sessions/{session_id}", status_code=204)
def stop_session(session_id: str):
    sessions.delete(session_id)
    return Response(status_code=204)
