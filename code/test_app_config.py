import pytest

from app_config import AppSettings, changed_setting_names, validate_settings


def test_default_settings_are_valid():
    settings = validate_settings(AppSettings())
    assert settings.llm_provider == "ollama"
    assert settings.llm_model
    assert settings.tts_engine == "coqui"


def test_custom_openai_compatible_requires_base_url():
    with pytest.raises(ValueError, match="base URL"):
        validate_settings(AppSettings(llm_provider="openai_compatible", llm_base_url=""))


def test_rejects_unsafe_url_values():
    with pytest.raises(ValueError, match="valid HTTP or HTTPS URL"):
        validate_settings(AppSettings(llm_provider="openai_compatible", llm_base_url="file:///tmp/test"))


def test_allows_valid_local_openai_compatible_url():
    settings = validate_settings(
        AppSettings(
            llm_provider="openai_compatible",
            llm_base_url="http://127.0.0.1:8080/v1",
        )
    )
    assert settings.llm_base_url == "http://127.0.0.1:8080/v1"


@pytest.mark.parametrize(
    ("provider", "base_url"),
    [
        ("ollama", "http://127.0.0.1:11434"),
        ("lmstudio", "http://127.0.0.1:1234/v1"),
    ],
)
def test_allows_local_provider_addresses(provider, base_url):
    settings = validate_settings(
        AppSettings(
            llm_provider=provider,
            llm_model="test-model",
            llm_base_url=base_url,
        )
    )
    assert settings.llm_base_url == base_url


def test_changed_setting_names_reports_sorted_differences():
    saved = {"llm_model": "new-model", "tts_engine": "kokoro"}
    active = {"llm_model": "old-model", "tts_engine": "kokoro", "stt_model": "base.en"}

    assert changed_setting_names(saved, active) == ["llm_model", "stt_model"]
