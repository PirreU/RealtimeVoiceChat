"""PCM framing helpers. Payloads are held in memory and never written to files."""

SAMPLE_RATE = 16000
MIN_CHUNK_SECONDS = 1
MAX_CHUNK_SECONDS = 8
MAX_BYTES = SAMPLE_RATE * 2 * MAX_CHUNK_SECONDS


def validate_pcm(payload: bytes) -> None:
    if len(payload) % 2:
        raise ValueError("Audio must be signed 16-bit PCM.")
    if len(payload) < SAMPLE_RATE * 2 * MIN_CHUNK_SECONDS:
        raise ValueError("Audio chunk is too short; send at least one second.")
    if len(payload) > MAX_BYTES:
        raise ValueError("Audio chunk is too long; send at most eight seconds.")
