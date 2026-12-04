# YouTube Finnish Live Dubber

A personal-use Chrome/Edge extension and localhost Python companion for near-live Finnish dubbing of audio from the **currently selected YouTube tab**. It does not fetch video, inspect page contents, or save captured audio or transcripts.

> **Prototype status:** the complete local/cloud processing path is scaffolded, but has not been exercised in a real browser in this environment. It needs Windows, Chrome or Edge, Node.js, Python 3.11, the local model downloads, and a Finnish Windows speech voice for local speech synthesis. CPU translation may be slow. Read [limitations](#known-limitations) before using it.

## Privacy and explicit controls

- Nothing is captured until you press **Start dubbing** in the extension and accept the browser's tab-capture permission.
- Capture is limited to the active YouTube watch tab. The extension sends only transient 16 kHz mono PCM chunks to `127.0.0.1`.
- **Local** is the default. Whisper transcription and NLLB translation use models downloaded during setup; Finnish speech synthesis uses an installed Windows Finnish voice. No audio or transcript is sent off-device in local mode.
- Selecting **Azure** or **Google Cloud** prompts for separate, per-session confirmation before capture starts. The confirmation names the provider and states that tab audio will leave this device. Credentials remain in the companion service's local environment.
- There is no automatic cloud failover. Provider errors stop processing and are shown in the popup.
- Press **Stop** to immediately stop capture and discard queued audio. Closing the browser/extension also ends the media stream. In-flight cloud requests already sent cannot be recalled.
- No captured audio or transcript is written to disk. The only persisted things are downloaded model assets, extension settings, and service logs without request bodies or transcript text.

This tool is for media you are authorized to watch and process. It does not download/upload video files, scrape YouTube, or bypass its access controls or restrictions.

## Windows setup

### 1. Install local models and start the companion

Install Python 3.11 (64-bit), then open PowerShell in this directory:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\service\setup.ps1
.\service\run.ps1
```

The first setup downloads the Faster-Whisper base model and Meta NLLB-200 distilled 600M translation model into `service\models\`. These are **model files, not media**. NLLB-200's published license is CC-BY-NC-4.0 (non-commercial use); review its terms before use. Setup downloads roughly gigabytes of model data and requires internet access. Later runs use local model files only.

Install a Finnish speech voice in Windows Settings → Time & language → Language & region → Finnish → Language options → Speech. The extension uses a Finnish voice exposed by Windows/browser speech synthesis. If none is installed, local dubbing reports that clearly; it will not silently use a cloud voice.

The companion binds only to `127.0.0.1:8765`. Check readiness at `http://127.0.0.1:8765/health`.

### 2. Build and load the extension

Install Node.js LTS, then in a second PowerShell window:

```powershell
cd .\extension
npm install
npm run build
```

In Chrome open `chrome://extensions`; in Edge open `edge://extensions`. Enable **Developer mode**, choose **Load unpacked**, and select `youtube-finnish-dubber\extension\dist`. Keep the companion running.

Open a YouTube watch page, start playback, open the extension, choose Local (or a configured cloud provider), then press **Start dubbing**. Grant the browser's tab-audio capture prompt. Use the popup to stop, adjust original volume, choose a Finnish voice, and tune dubbing delay.

## Optional cloud providers

Both integrations support the full speech → Finnish translation → Finnish speech chain, based on the official language support pages linked below. They require credentials and a billing-enabled account even when a free allowance may apply. Pricing and quotas change; check your account's region and current pricing before use.

### Azure Speech + Translator

1. Create Azure Speech and Translator resources in your own Azure account.
2. Copy `service\.env.example` to `service\.env`; set the Speech key/region and Translator key/region.
3. In a separate PowerShell window run `.\service\setup-cloud.ps1` once, then restart the companion.
4. Choose **Azure** in the extension. Each session requires explicit confirmation.

Official pricing currently lists Azure Speech F0 allowances of **5 audio hours/month for real-time STT** and **500,000 characters/month for neural TTS**; Translator F0 lists **2 million characters/month**. Overages, region/tier eligibility, and account limits vary. The app uses separate STT, translation, and TTS operations.

### Google Cloud Speech-to-Text + Translation + Text-to-Speech

1. Enable the three APIs in your Google Cloud project and configure local Application Default Credentials (`gcloud auth application-default login`) or `GOOGLE_APPLICATION_CREDENTIALS` in `service\.env`.
2. Run `.\service\setup-cloud.ps1` once, then restart the companion.
3. Select Google Cloud, choose the source language (Google STT needs an explicit source locale in this prototype), and confirm the named provider for this session.

Google's current published pricing lists Speech-to-Text V2 Standard at **US$0.016/minute** for the first 500,000 minutes/month; Cloud Translation NMT has the first **500,000 characters/month free** then **US$20/million characters**; Standard and WaveNet TTS each have a **4 million characters/month free** allowance before **US$4/million characters**. Billing must be enabled for TTS; taxes, regional prices, product changes and other usage can apply. The selected Google voice is `fi-FI-Standard-A` or `fi-FI-Wavenet-A`.

The extension never stores API keys. Cloud audio is sent from the local service directly to the selected provider only after session confirmation.

## Development and tests

```powershell
cd .\service
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

For the extension, run `npm run build` in `extension`. This workspace did not have Node.js available when scaffolded, so extension build verification remains outstanding.

## API

- `GET /health` — service and model/provider readiness; no model inference.
- `POST /v1/sessions` — create an in-memory local/Azure/Google session. Cloud sessions require `cloud_confirmed: true`.
- `POST /v1/sessions/{id}/chunks` — short raw mono PCM16/16 kHz chunk; returns transient translated text and optional synthesized audio.
- `DELETE /v1/sessions/{id}` — stop and discard the session.

Cloud session selection and confirmation are explicit; requests do not fall back to another provider. No database or media storage is used.

## Known limitations

- Browser tab capture is user initiated and permission gated; behavior still needs validation on supported Chrome and Edge versions. Protected content, browser/system audio policies, and site behavior can prevent capture.
- Local quality, translation accuracy, memory use, and latency depend on hardware and source language. NLLB is large and local CPU inference is not guaranteed to be real-time.
- Local TTS depends on a Finnish operating-system voice. Windows voice availability is detected at runtime.
- The current source-language choices for cloud STT are intentionally limited; Azure auto-detection uses a fixed list of common locales. Google requires an explicit selected locale.
- This is a personal-use prototype, not a production-hardened localhost service. Do not expose its port on a network.

## Official provider references

- [Azure Speech language/voice support](https://learn.microsoft.com/azure/ai-services/speech-service/language-support)
- [Azure Translator language support](https://learn.microsoft.com/azure/ai-services/translator/language-support)
- [Azure Speech pricing](https://azure.microsoft.com/pricing/details/speech/)
- [Azure Translator pricing](https://azure.microsoft.com/pricing/details/translator/)
- [Google STT language/model support](https://cloud.google.com/speech-to-text/docs/speech-to-text-supported-languages)
- [Google Translation language support](https://cloud.google.com/translate/docs/languages)
- [Google TTS voice list](https://cloud.google.com/text-to-speech/docs/list-voices-and-types)
- [Google STT pricing](https://cloud.google.com/speech-to-text/pricing)
- [Google Translation pricing](https://cloud.google.com/translate/pricing)
- [Google TTS pricing](https://cloud.google.com/text-to-speech/pricing)
