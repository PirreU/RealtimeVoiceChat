import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { API, type DubberState, type Provider, type SourceLanguage } from "./shared";
import "./style.css";

type Health = {
  local?: { ready: boolean; asr_model: boolean; translation_model: boolean };
  cloud?: {
    azure?: { sdk: boolean; credentials: boolean };
    google?: { sdk: boolean; credentials: boolean };
  };
};

const languages: { code: SourceLanguage; name: string }[] = [
  { code: "auto", name: "Auto-detect (local / Azure)" },
  { code: "en", name: "English" },
  { code: "sv", name: "Swedish" },
  { code: "de", name: "German" },
  { code: "fr", name: "French" },
  { code: "es", name: "Spanish" },
  { code: "fi", name: "Finnish" }
];

const voiceSets: Record<Provider, string[]> = {
  local: [],
  azure: ["fi-FI-NooraNeural", "fi-FI-HarriNeural"],
  google: ["fi-FI-Standard-A", "fi-FI-Wavenet-A"]
};

function App() {
  const [provider, setProvider] = useState<Provider>("local");
  const [sourceLanguage, setSourceLanguage] = useState<SourceLanguage>("auto");
  const [voice, setVoice] = useState("");
  const [systemVoices, setSystemVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [health, setHealth] = useState<Health>();
  const [state, setState] = useState<DubberState>({ status: "idle", message: "Ready when you are." });
  const [volume, setVolume] = useState(25);
  const [delay, setDelay] = useState(250);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void chrome.runtime.sendMessage({ type: "GET_DUBBER_STATE" }).then((value) => setState(value as DubberState));
    void fetch(`${API}/health`).then((response) => response.json()).then(setHealth).catch(() => setHealth(undefined));
    const loadVoices = () => setSystemVoices(window.speechSynthesis.getVoices().filter((item) => item.lang.toLowerCase().startsWith("fi")));
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
    const listener = (message: { type?: string; state?: DubberState }) => {
      if (message.type === "STATUS_UPDATE" && message.state) setState(message.state);
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => {
      chrome.runtime.onMessage.removeListener(listener);
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, []);

  useEffect(() => {
    if (provider === "local") {
      const preferred = systemVoices.find((item) => item.name === voice) ?? systemVoices[0];
      setVoice(preferred?.name ?? "");
    } else {
      setVoice((current) => voiceSets[provider].includes(current) ? current : voiceSets[provider][0]);
    }
  }, [provider, systemVoices]);

  useEffect(() => {
    void chrome.runtime.sendMessage({
      type: "SET_DUBBER_CONTROLS",
      controls: { volume, delay }
    }).catch(() => undefined);
  }, [volume, delay]);

  const isRunning = state.status === "starting" || state.status === "capturing" || state.status === "processing";
  const providerReady = useMemo(() => {
    if (!health) return false;
    if (provider === "local") return Boolean(health.local?.ready && systemVoices.length);
    const cloud = health.cloud?.[provider];
    return Boolean(cloud?.sdk && cloud.credentials);
  }, [health, provider, systemVoices.length]);

  async function begin(): Promise<void> {
    if (provider === "google" && sourceLanguage === "auto") {
      setState({ status: "error", message: "Google STT needs a source language. Choose one explicitly first." });
      return;
    }
    if (provider === "local" && !voice) {
      setState({ status: "error", message: "Install a Finnish Windows speech voice before using local mode." });
      return;
    }
    const cloudConfirmed = provider === "local" || window.confirm(
      `Cloud privacy confirmation\n\n${provider === "azure" ? "Azure Speech + Translator" : "Google Cloud Speech-to-Text + Translation + Text-to-Speech"} will receive live audio from this YouTube tab and process its transcription/translation. This may incur charges. This consent applies only to this session. Continue?`
    );
    if (!cloudConfirmed) return;
    setBusy(true);
    try {
      const result = await chrome.runtime.sendMessage({
        type: "START_DUBBING",
        provider,
        sourceLanguage,
        voice,
        cloudConfirmed
      });
      if (!result?.ok) throw new Error(result?.error ?? "Could not start the session.");
    } catch (error) {
      setState({ status: "error", message: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  }

  async function stop(): Promise<void> {
    setBusy(true);
    try {
      await chrome.runtime.sendMessage({ type: "STOP_DUBBING" });
    } finally {
      setBusy(false);
    }
  }

  const providerInfo = provider === "local"
    ? "On-device Whisper + Finnish translation. Requires downloaded models and a Finnish Windows voice."
    : provider === "azure"
      ? "Azure Speech + Translator. Finnish STT/TTS and translation supported. F0 quotas are limited; overages may be billed."
      : "Google Cloud speech, translation and Finnish voices. Billing is required; choose a source language.";

  return (
    <main>
      <header className="brand">
        <div className="brand-mark" aria-hidden="true">FI</div>
        <div>
          <p className="eyebrow">PERSONAL TAB DUBBING</p>
          <h1>Finnish Live Dubber</h1>
        </div>
      </header>

      <section className={`status ${state.status}`} aria-live="polite">
        <span className="status-dot" />
        <div>
          <strong>{state.status === "capturing" ? "Live session" : state.status === "processing" ? "Processing" : state.status === "starting" ? "Starting" : state.status === "error" ? "Needs attention" : "Session status"}</strong>
          <p>{state.message}</p>
        </div>
      </section>

      <label className="field">
        <span>Processing provider</span>
        <select value={provider} disabled={isRunning || busy} onChange={(event) => setProvider(event.target.value as Provider)}>
          <option value="local">Local on this device (default)</option>
          <option value="azure">Azure Speech + Translator (cloud)</option>
          <option value="google">Google Cloud (cloud)</option>
        </select>
      </label>
      <p className="hint">{providerInfo}</p>

      <label className="field">
        <span>Source language</span>
        <select value={sourceLanguage} disabled={isRunning || busy} onChange={(event) => setSourceLanguage(event.target.value as SourceLanguage)}>
          {languages.map((language) => <option key={language.code} value={language.code}>{language.name}</option>)}
        </select>
      </label>

      <label className="field">
        <span>Finnish voice</span>
        <select value={voice} disabled={isRunning || busy || (provider === "local" && !systemVoices.length)} onChange={(event) => setVoice(event.target.value)}>
          {provider === "local"
            ? systemVoices.map((item) => <option key={item.name} value={item.name}>{item.name} ({item.lang})</option>)
            : voiceSets[provider].map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
      </label>
      {provider === "local" && systemVoices.length === 0 && <p className="warning">No Finnish system voice found. Install one in Windows language settings; no cloud voice will be substituted.</p>}

      <div className="range-field">
        <label htmlFor="volume">Original audio <strong>{volume}%</strong></label>
        <input id="volume" type="range" min="0" max="100" value={volume} onChange={(event) => setVolume(Number(event.target.value))} />
        <div className="range-labels"><span>Muted</span><span>Full volume</span></div>
      </div>

      <div className="range-field">
        <label htmlFor="delay">Dub delay <strong>{delay} ms</strong></label>
        <input id="delay" type="range" min="0" max="3000" step="50" value={delay} onChange={(event) => setDelay(Number(event.target.value))} />
        <div className="range-labels"><span>Immediate</span><span>3 seconds</span></div>
      </div>

      <div className="actions">
        {!isRunning
          ? <button className="primary" disabled={busy || !providerReady} onClick={() => void begin()}>{busy ? "Starting…" : "Start dubbing"}</button>
          : <button className="stop" disabled={busy} onClick={() => void stop()}>{busy ? "Stopping…" : "Stop capture"}</button>}
      </div>
      {!providerReady && <p className="warning readiness">
        {!health ? "Companion not detected. Start service\\run.ps1 and refresh this popup."
          : provider === "local" ? "Local models or Finnish voice are not ready. Follow the Windows setup guide."
            : `${provider === "azure" ? "Azure" : "Google Cloud"} SDK or local credentials are not ready. Configure service/.env and setup-cloud.ps1.`}
      </p>}

      <footer>
        <span>Capture starts only when you press Start.</span>
        <span>Cloud sends audio only after session confirmation.</span>
      </footer>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
