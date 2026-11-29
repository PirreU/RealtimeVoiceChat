# Next-session handoff

## Project

PirreU/RealtimeVoiceChat, branch `main`. At handoff, the worktree was clean and the latest commit was `0929ba1` (`Gui_addons`).

## Recent work

- Moved the provider address into the main Settings form and added provider-specific port guidance: Ollama `11434`; LM Studio `1234` with `/v1`.
- Added first-run setup guidance to Settings.
- Improved restart feedback so it lists changed settings.
- Updated the README setup and handoff guidance.
- Focused settings/provider tests passed: `10 passed`.

## Next task: Sandbox install and audio check

The user plans to test Windows Sandbox first, then bare-metal Windows 11 if needed. No complete microphone → STT → LLM → TTS round trip has been verified yet.

1. Use a `.wsb` file with a read-only mapped folder for the host repository. Copy the mapped contents into a writable folder inside Sandbox before running the installer, since `install.bat` creates a local `venv`.
2. Run `install.bat`, then `start_venv.bat`, and from that terminal run `python code\server.py`.
3. Open `http://localhost:8000` in the Sandbox browser. Allow microphone access.
4. First test provider connectivity separately. If Ollama or LM Studio is on the host, use the host IP instead of `localhost`; typical addresses are `http://HOST_IP:11434` for Ollama and `http://HOST_IP:1234/v1` for LM Studio. The provider must allow network access and the host firewall must permit it.
5. Test the full voice round trip. RDP and Sandbox can both affect audio-device redirection; if audio fails, repeat on bare-metal Windows 11 to isolate the cause.

Example `.wsb` configuration (adjust the host path if needed):

```xml
<Configuration>
  <MappedFolders>
    <MappedFolder>
      <HostFolder>C:\Rapellykset\Juttukaveri\RealtimeVoiceChat_fresh</HostFolder>
      <SandboxFolder>C:\Users\WDAGUtilityAccount\Desktop\RealtimeVoiceChat-shared</SandboxFolder>
      <ReadOnly>true</ReadOnly>
    </MappedFolder>
  </MappedFolders>
  <Networking>Enable</Networking>
  <AudioInput>Enable</AudioInput>
</Configuration>
```

Do not copy `.env`, `code\data\settings.json`, or a host `venv` into shared test material.

## Still deferred

- Evaluate speech dependency updates only after compatibility checks and STT/TTS smoke tests.
- Microphone/TTS and Sandbox/second-device behavior are not yet confirmed.
- SSL is intentionally out of scope for the GUI.
