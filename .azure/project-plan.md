# YouTube Finnish Live Dubber

**Status:** Approved by the user

## Goal

Create a separate, personal-use app for watching an authorized YouTube video with Finnish dubbing generated from its audio. The app must not download or save video files.

## MVP experience

1. The user opens a YouTube video in Chrome or Edge and explicitly starts dubbing from the extension.
2. The extension captures only the playing tab's audio, after the user grants browser permission.
3. A local companion service transcribes the audio, translates speech into Finnish, and synthesizes Finnish speech. The user can choose a Finnish voice, adjust synchronization, and lower or mute the original audio.
4. The Finnish audio plays alongside the video. The UI shows capture, processing, and playback status and lets the user stop capture immediately.

Local processing is the default. The user may select a configured cloud pipeline if local performance is inadequate. The app must explain that audio will leave the device, identify the selected provider, and ask for explicit consent before sending any audio. It must never fail over to cloud automatically. Prefer providers with a usable free tier, but do not promise that cloud processing is free; show applicable limits or cost notices where known.

## Privacy and access constraints

- Do not upload or download video files, scrape YouTube, or bypass platform restrictions.
- Capture is user-initiated and limited to the selected browser tab.
- In local mode, keep audio and intermediate results in short-lived memory buffers; do not persist recordings or transcripts.
- Do not send audio to a cloud provider unless the user selects that provider and confirms for the session.
- Keep cloud credentials on the user's device; never put secrets in extension code.
- Stop capture and discard in-memory buffers when the user stops or closes the session.

## Technical direction

- Package the project separately from the existing RealtimeVoiceChat app.
- Browser client: TypeScript Chromium extension (Chrome/Edge), with a small React interface for controls and status.
- Local processing service: Python on `localhost`, with a streaming API for short audio chunks and a clear health/status endpoint.
- Local pipeline: on-device speech recognition, Finnish translation, and Finnish text-to-speech. Download model assets during setup, not media.
- Cloud pipeline: a provider interface that can combine speech recognition, translation, and Finnish speech synthesis. Evaluate official provider support and current free/low-cost limits before choosing initial integrations; make providers selectable and require per-session consent.
- No cloud deployment, account system, database, or persistent media storage in the MVP.

## Scope boundaries

Included: live/near-live dubbing of user-selected YouTube tab audio; start/stop; source-volume control; Finnish voice selection; basic synchronization controls; local-first setup; explicit cloud-provider selection.

Not included: video-file upload/download/export, subtitle generation, public hosting, user accounts, voice cloning, or unattended capture.

## Acceptance criteria

- On a supported Chrome or Edge browser, the user can explicitly start and stop capture of a selected YouTube tab.
- With local mode selected, speech is transcribed from the captured audio, translated into Finnish, synthesized, and played while the video is watched.
- The user can select a Finnish voice and adjust the original-audio level and dubbing synchronization.
- Local mode does not persist media or send audio off-device.
- Cloud mode is never automatic; before a session sends audio, the UI identifies the selected provider and obtains explicit confirmation.
- Unsupported permissions, missing models, provider errors, and insufficient local performance are reported clearly without silently switching modes.
- Setup and limitations are documented for a Windows user.

## Risks to validate

- Tab-audio capture and playback behavior vary by browser and require a user gesture and permission.
- Local recognition, translation, and synthesis latency and Finnish voice quality depend on the user's hardware and downloaded models.
- Cloud providers differ in Finnish language support, streaming capability, privacy terms, and free-tier limits; verify these before adding integrations.
