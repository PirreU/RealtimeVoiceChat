import unittest

from app.audio import MAX_BYTES, SAMPLE_RATE, validate_pcm
from app.sessions import SessionStore


class AudioValidationTests(unittest.TestCase):
    def test_accepts_five_seconds_of_mono_pcm16(self):
        validate_pcm(bytes(SAMPLE_RATE * 2 * 5))

    def test_rejects_empty_or_short_audio(self):
        with self.assertRaises(ValueError):
            validate_pcm(b"")
        with self.assertRaises(ValueError):
            validate_pcm(bytes(SAMPLE_RATE * 2 - 2))

    def test_rejects_odd_or_oversized_payload(self):
        with self.assertRaises(ValueError):
            validate_pcm(bytes(SAMPLE_RATE * 2 + 1))
        with self.assertRaises(ValueError):
            validate_pcm(bytes(MAX_BYTES + 2))


class SessionTests(unittest.TestCase):
    def test_cloud_requires_session_confirmation(self):
        with self.assertRaises(PermissionError):
            SessionStore().create("azure", "auto", False)

    def test_provider_is_explicit_and_stop_discards_session(self):
        store = SessionStore()
        session_id = store.create("local", "auto", False)
        self.assertEqual(store.get(session_id).provider, "local")
        store.delete(session_id)
        self.assertIsNone(store.get(session_id))

    def test_unknown_provider_is_rejected(self):
        with self.assertRaises(ValueError):
            SessionStore().create("automatic-fallback", "auto", True)


if __name__ == "__main__":
    unittest.main()
