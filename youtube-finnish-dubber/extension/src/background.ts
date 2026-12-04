import type { DubberState, StartMessage } from "./shared";

let capturedTabId: number | undefined;
let commandBusy = false;

async function ensureOffscreenDocument(): Promise<void> {
  const exists = await chrome.offscreen.hasDocument();
  if (!exists) {
    await chrome.offscreen.createDocument({
      url: "offscreen.html",
      reasons: [chrome.offscreen.Reason.USER_MEDIA, chrome.offscreen.Reason.AUDIO_PLAYBACK],
      justification: "Capture only user-authorized active-tab audio and play its Finnish dub."
    });
  }
}

async function setStatus(state: DubberState): Promise<void> {
  await chrome.storage.session.set({ dubberState: state });
  try {
    await chrome.runtime.sendMessage({ type: "STATUS_UPDATE", state });
  } catch {
    // The popup is often closed while audio capture continues in the offscreen document.
  }
}

async function start(message: StartMessage): Promise<void> {
  if (commandBusy) throw new Error("A dubbing command is already running.");
  commandBusy = true;
  await setStatus({ status: "starting", message: "Checking the active tab and local companion…", provider: message.provider });
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url || !/^https:\/\/(www\.)?youtube\.com\/watch(?:\?|$)/i.test(tab.url)) {
      throw new Error("Open a YouTube watch page in the active tab before starting.");
    }
    const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
    await ensureOffscreenDocument();
    capturedTabId = tab.id;
    await chrome.runtime.sendMessage({
      type: "OFFSCREEN_START",
      streamId,
      provider: message.provider,
      sourceLanguage: message.sourceLanguage,
      voice: message.voice,
      cloudConfirmed: message.cloudConfirmed
    });
  } catch (error) {
    capturedTabId = undefined;
    const reason = error instanceof Error ? error.message : String(error);
    await setStatus({ status: "error", message: `Could not start: ${reason}`, provider: message.provider });
    throw error;
  } finally {
    commandBusy = false;
  }
}

async function stop(): Promise<void> {
  try {
    await chrome.runtime.sendMessage({ type: "OFFSCREEN_STOP" });
  } catch {
    await setStatus({ status: "stopped", message: "Capture stopped." });
  }
  capturedTabId = undefined;
}

chrome.tabs.onRemoved.addListener((tabId) => {
  if (capturedTabId === tabId) void stop();
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "START_DUBBING") {
    void start(message as StartMessage)
      .then(() => sendResponse({ ok: true }))
      .catch((error: unknown) => sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) }));
    return true;
  }
  if (message?.type === "STOP_DUBBING") {
    void stop().then(() => sendResponse({ ok: true }));
    return true;
  }
  if (message?.type === "GET_DUBBER_STATE") {
    void chrome.storage.session.get("dubberState").then((value) => {
      sendResponse(value.dubberState ?? { status: "idle", message: "Ready when you are." });
    });
    return true;
  }
  if (message?.type === "SET_DUBBER_CONTROLS") {
    void chrome.runtime.sendMessage({ type: "OFFSCREEN_CONTROLS", controls: message.controls }).catch(() => undefined);
    sendResponse({ ok: true });
    return false;
  }
  if (message?.type === "OFFSCREEN_STATUS") {
    const state = message.state as DubberState;
    void setStatus(state);
    if (state.status === "stopped" || state.status === "error") {
      capturedTabId = undefined;
      void chrome.offscreen.closeDocument().catch(() => undefined);
    }
    sendResponse({ ok: true });
    return false;
  }
  return false;
});
