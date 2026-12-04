export type Provider = "local" | "azure" | "google";
export type SourceLanguage = "auto" | "en" | "sv" | "de" | "fr" | "es" | "fi";
export type RuntimeStatus = "idle" | "starting" | "capturing" | "processing" | "stopped" | "error";

export interface DubberState {
  status: RuntimeStatus;
  message: string;
  provider?: Provider;
}

export interface StartMessage {
  type: "START_DUBBING";
  provider: Provider;
  sourceLanguage: SourceLanguage;
  voice: string;
  cloudConfirmed: boolean;
}

export const API = "http://127.0.0.1:8765";

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
