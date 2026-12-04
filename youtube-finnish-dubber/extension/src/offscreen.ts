import { API, errorMessage, type Provider, type SourceLanguage } from "./shared";

const CHUNK_SECONDS = 5;
const SAMPLE_RATE = 16000;

let mediaStream: MediaStream | undefined;
let audioContext: AudioContext | undefined;
let sourceNode: MediaStreamAudioSourceNode | undefined;
let originalGain: GainNode | undefined;
let processor: ScriptProcessorNode | undefined;
let silenceGain: GainNode | undefined;
let sessionId: string | undefined;
let selectedProvider: Provider = "local";
let selectedVoice = "";
let syncDelayMs = 250;
let outputGain = 0.25;
let queuedSamples: number[] = [];
let pendingQueue: Promise<void> = Promise.resolve();
let activeRequest: AbortController | undefined;
let stopping = false;

function report(status: "starting" | "capturing" | "processing" | "stopped" | "error", message: string): void {
  void chrome.runtime.sendMessage({
    type: "OFFSCREEN_STATUS",
    state: { status, message, provider: selectedProvider }
  }).catch(() => undefined);
}

async function startSession(message: {
  streamId: string;
  provider: Provider;
  sourceLanguage: SourceLanguage;
  voice: string;
  cloudConfirmed: boolean;
}): Promise<void> {
  if (mediaStream || sessionId) throw new Error("A dubbing session is already running.");
  stopping = false;
  selectedProvider = message.provider;
  selectedVoice = message.voice;
  report("starting", "Connecting to the local companion…");

  const response = await fetch(`${API}/v1/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      provider: message.provider,
      source_language: message.sourceLanguage,
      cloud_confirmed: message.cloudConfirmed
    })
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.detail ?? `Companion returned HTTP ${response.status}.`);
  sessionId = data.session_id as string;

  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        mandatory: {
          chromeMediaSource: "tab",
          chromeMediaSourceId: message.streamId
        } as MediaTrackConstraints
      } as MediaTrackConstraints,
      video: false
    });
    audioContext = new AudioContext({ sampleRate: SAMPLE_RATE });
    await audioContext.resume();
    sourceNode = audioContext.createMediaStreamSource(mediaStream);
    originalGain = audioContext.createGain();
    originalGain.gain.value = outputGain;
    sourceNode.connect(originalGain);
    originalGain.connect(audioContext.destination);

    processor = audioContext.createScriptProcessor(4096, 1, 1);
    silenceGain = audioContext.createGain();
    silenceGain.gain.value = 0;
    sourceNode.connect(processor);
    processor.connect(silenceGain);
    silenceGain.connect(audioContext.destination);
    processor.onaudioprocess = (event: AudioProcessingEvent) => {
      if (stopping) return;
      const channel = event.inputBuffer.getChannelData(0);
      for (let index = 0; index < channel.length; index += 1) queuedSamples.push(channel[index]);
      const samplesPerChunk = SAMPLE_RATE * CHUNK_SECONDS;
      while (queuedSamples.length >= samplesPerChunk) {
        const samples = queuedSamples.splice(0, samplesPerChunk);
        pendingQueue = pendingQueue.then(() => sendChunk(samples)).catch(async (error: unknown) => {
          report("error", `Processing stopped: ${errorMessage(error)}`);
          await stopSession("error", `Processing stopped: ${errorMessage(error)}`);
        });
      }
    };
    mediaStream.getAudioTracks()[0]?.addEventListener("ended", () => {
      void stopSession("stopped", "The captured tab audio ended.");
    }, { once: true });
    report("capturing", "Capturing the active tab. Audio is sent only to this computer in local mode.");
  } catch (error) {
    await stopSession("error", `Capture could not start: ${errorMessage(error)}`);
    throw error;
  }
}

async function sendChunk(samples: number[]): Promise<void> {
  if (!sessionId || stopping) return;
  const pcm = new Int16Array(samples.length);
  for (let index = 0; index < samples.length; index += 1) {
    const value = Math.max(-1, Math.min(1, samples[index]));
    pcm[index] = value < 0 ? value * 32768 : value * 32767;
  }
  const controller = new AbortController();
  activeRequest = controller;
  report("processing", "Transcribing and preparing the Finnish dub…");
  const response = await fetch(
    `${API}/v1/sessions/${sessionId}/chunks?voice=${encodeURIComponent(selectedVoice)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: new Blob([pcm.buffer as ArrayBuffer], { type: "application/octet-stream" }),
      signal: controller.signal
    }
  );
  activeRequest = undefined;
  const result = await response.json();
  if (!response.ok) throw new Error(result.detail ?? `Companion returned HTTP ${response.status}.`);
  if (result.audio_base64) {
    await playCloudAudio(result.audio_base64 as string);
  } else if (result.text) {
    await speakLocally(result.text as string);
  }
  if (!stopping) report("capturing", result.text ? "Dub ready. Capturing the next audio chunk." : "Listening for speech…");
}

async function speakLocally(text: string): Promise<void> {
  if (!audioContext || stopping) return;
  const voices = window.speechSynthesis.getVoices();
  const voice = voices.find((candidate) => candidate.lang.toLowerCase().startsWith("fi") &&
    (!selectedVoice || candidate.name === selectedVoice));
  if (!voice) {
    throw new Error("No matching Finnish system voice is available. Install a Finnish speech voice in Windows Settings and restart the browser.");
  }
  await new Promise<void>((resolve, reject) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "fi-FI";
    utterance.voice = voice;
    utterance.onend = () => resolve();
    utterance.onerror = (event) => reject(new Error(`Finnish speech synthesis failed: ${event.error}.`));
    window.speechSynthesis.speak(utterance);
  });
}

async function playCloudAudio(encodedAudio: string): Promise<void> {
  if (!audioContext || stopping) return;
  const binary = atob(encodedAudio);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  const buffer = await audioContext.decodeAudioData(bytes.buffer);
  if (stopping) return;
  const output = audioContext.createBufferSource();
  output.buffer = buffer;
  output.connect(audioContext.destination);
  output.start(audioContext.currentTime + syncDelayMs / 1000);
}

async function stopSession(status: "stopped" | "error" = "stopped", message = "Capture stopped."): Promise<void> {
  if (stopping) return;
  stopping = true;
  activeRequest?.abort();
  activeRequest = undefined;
  queuedSamples = [];
  processor?.disconnect();
  sourceNode?.disconnect();
  originalGain?.disconnect();
  silenceGain?.disconnect();
  processor = undefined;
  sourceNode = undefined;
  originalGain = undefined;
  silenceGain = undefined;
  for (const track of mediaStream?.getTracks() ?? []) track.stop();
  mediaStream = undefined;
  window.speechSynthesis.cancel();
  if (audioContext && audioContext.state !== "closed") {
    try { await audioContext.close(); } catch { /* Already closed by browser shutdown. */ }
  }
  audioContext = undefined;
  const oldSession = sessionId;
  sessionId = undefined;
  if (oldSession) {
    try {
      await fetch(`${API}/v1/sessions/${oldSession}`, { method: "DELETE", keepalive: true });
    } catch { /* Stopping capture and dropping local buffers take priority. */ }
  }
  pendingQueue = Promise.resolve();
  report(status, message);
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "OFFSCREEN_START") {
    void startSession(message).then(
      () => sendResponse({ ok: true }),
      (error: unknown) => {
        report("error", errorMessage(error));
        sendResponse({ ok: false, error: errorMessage(error) });
      }
    );
    return true;
  }
  if (message?.type === "OFFSCREEN_STOP") {
    void stopSession().then(() => sendResponse({ ok: true }));
    return true;
  }
  if (message?.type === "OFFSCREEN_CONTROLS") {
    const controls = message.controls as { volume: number; delay: number };
    outputGain = Math.max(0, Math.min(1, controls.volume / 100));
    syncDelayMs = Math.max(0, Math.min(3000, controls.delay));
    if (originalGain) originalGain.gain.value = outputGain;
    sendResponse({ ok: true });
    return false;
  }
  return false;
});

window.addEventListener("pagehide", () => {
  void stopSession("stopped", "Browser closed; capture stopped and buffers discarded.");
});
