"""Short-lived in-memory session state; audio and transcripts are never stored here."""

from dataclasses import dataclass
import time
import uuid


PROVIDERS = {"local", "azure", "google"}


@dataclass(frozen=True)
class Session:
    provider: str
    source_language: str
    created_at: float
    cloud_confirmed: bool


class SessionStore:
    def __init__(self) -> None:
        self._sessions: dict[str, Session] = {}

    def create(self, provider: str, source_language: str, cloud_confirmed: bool) -> str:
        if provider not in PROVIDERS:
            raise ValueError("Choose local, azure, or google explicitly.")
        if provider != "local" and not cloud_confirmed:
            raise PermissionError("Cloud processing requires explicit per-session confirmation.")
        self.expire_old()
        if len(self._sessions) >= 4:
            raise RuntimeError("Too many active sessions. Stop an existing session first.")
        session_id = str(uuid.uuid4())
        self._sessions[session_id] = Session(provider, source_language, time.monotonic(), cloud_confirmed)
        return session_id

    def get(self, session_id: str) -> Session | None:
        self.expire_old()
        return self._sessions.get(session_id)

    def delete(self, session_id: str) -> None:
        self._sessions.pop(session_id, None)

    def expire_old(self) -> None:
        cutoff = time.monotonic() - 2 * 60 * 60
        expired = [key for key, value in self._sessions.items() if value.created_at < cutoff]
        for key in expired:
            self._sessions.pop(key, None)
