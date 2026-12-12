const rawBaseUrl = process.env.LLM_BASE_URL?.trim() || "http://127.0.0.1:31415";
const normalizedBaseUrl = rawBaseUrl.replace(/\/+$/, "").replace(/\/v1$/i, "");
const rawKey = process.env.LLM_API_KEY?.trim() || "";

export const LLM_BASE_URL = normalizedBaseUrl;
export const LLM_OPENAI_URL = `${normalizedBaseUrl}/v1`;
export const LLM_API_KEY = rawKey;
export const LLM_KEY_CONFIGURED = Boolean(rawKey) && !/^(PASTE_|YOUR_|REPLACE_|MY_)/i.test(rawKey);
export const CODE_MODEL = process.env.REGIEREN_CODE_MODEL?.trim() || "claude-sonnet-4-5";
export const CHAT_MODEL = process.env.REGIEREN_CHAT_MODEL?.trim() || "auto";
export const IMAGE_MODEL = process.env.REGIEREN_IMAGE_MODEL?.trim() || "auto";
export const LLM_SETUP_MESSAGE = "The AI service is not configured. Contact the workspace administrator.";

export function openAiHeaders(): Record<string, string> {
  if (!LLM_KEY_CONFIGURED) throw new Error(LLM_SETUP_MESSAGE);
  return {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    Authorization: `Bearer ${LLM_API_KEY}`,
    "User-Agent": "Regieren-Web/3.0",
  };
}

export function anthropicHeaders(): Record<string, string> {
  if (!LLM_KEY_CONFIGURED) throw new Error(LLM_SETUP_MESSAGE);
  return {
    "Content-Type": "application/json",
    Accept: "text/event-stream",
    "x-api-key": LLM_API_KEY,
    "anthropic-version": "2023-06-01",
    "User-Agent": "Regieren-Web/3.0",
  };
}

export function llmConnectionError(error: unknown): string {
  if (error instanceof Error && error.name === "AbortError") return "Generation stopped.";
  if (error instanceof Error && error.message === LLM_SETUP_MESSAGE) return error.message;
  if (error instanceof Error) console.error("LLM gateway connection failed:", error.message);
  return "The AI gateway is currently unreachable. Please try again later or contact the workspace administrator.";
}

export const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY?.trim() || "";
export const OPENROUTER_IMAGE_URL = "https://openrouter.ai/api/v1/images/generations";
export const OPENROUTER_IMAGE_MODEL = process.env.OPENROUTER_IMAGE_MODEL?.trim() || "google/gemini-2.5-flash-image-preview";
