import type { AiModel, ModelCatalog } from "@/lib/types";
import { LLM_KEY_CONFIGURED, LLM_OPENAI_URL, LLM_SETUP_MESSAGE, llmConnectionError, openAiHeaders } from "@/lib/llm";

export const dynamic = "force-dynamic";

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function normalizeModel(value: unknown): AiModel | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const id = text(row.id || row.model).trim();
  if (!id) return null;
  const architecture = row.architecture && typeof row.architecture === "object" ? row.architecture as Record<string, unknown> : {};
  const limit = row.limit && typeof row.limit === "object" ? row.limit as Record<string, unknown> : {};
  const inputModalities = Array.isArray(architecture.input_modalities) ? architecture.input_modalities : Array.isArray(row.input_modalities) ? row.input_modalities : [];
  const outputModalities = Array.isArray(architecture.output_modalities) ? architecture.output_modalities : [];
  const modality = `${text(architecture.modality)} ${text(row.modality)} ${text(row.type)}`.toLowerCase();
  const idLower = id.toLowerCase();
  const owner = text(row.owned_by || row.provider, "Regieren");
  const provider = owner.replace(/[-_]/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
  const context = Number(row.context_length ?? row.contextLength ?? row.context_window ?? limit.context ?? 0);
  const supportsVision = row.vision === true || modality.includes("image") || inputModalities.includes("image") ||
    /vision|claude|gpt-4o|gemini|pixtral|qwen.*vl|llama-4/.test(idLower);
  return {
    id,
    name: text(row.name, id.split("/").pop()?.replace(/-/g, " ") || id),
    provider,
    providers: ["regieren", owner.toLowerCase()],
    contextLength: context > 0 ? context : null,
    supportsVision,
    description: text(row.description, outputModalities.includes("image")
      ? "Connected image model available through Regieren."
      : "Connected model available through Regieren routing.").slice(0, 220),
  };
}

export async function GET() {
  if (!LLM_KEY_CONFIGURED) return Response.json({ error: LLM_SETUP_MESSAGE }, { status: 503 });
  try {
    const response = await fetch(`${LLM_OPENAI_URL}/models?available=true`, {
      headers: openAiHeaders(),
      cache: "no-store",
      signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return Response.json({ error: response.status === 401 || response.status === 403 ? "The AI service could not authenticate. Contact the workspace administrator." : "The AI model catalog is temporarily unavailable." }, { status: response.status });
    }
    let data: unknown;
    try {
      data = await response.json();
    } catch {
      await response.body?.cancel();
      return Response.json({ error: "The AI model catalog could not be read." }, { status: 502 });
    }
    const container: Record<string, unknown> = Array.isArray(data) ? { data } : (data as Record<string, unknown>);
    const rawModels = [container.data, container.models, container.items].find(Array.isArray) as unknown[] | undefined;
    const models = (rawModels ?? []).map(normalizeModel).filter((model): model is AiModel => Boolean(model));
    const autoRoute: AiModel = {
      id: "auto",
      name: "Auto · available model",
      provider: "Regieren",
      providers: ["regieren"],
      contextLength: null,
      supportsVision: true,
      description: "Automatic routing across currently healthy models in your configured fallback chain. Chat and image requests use this route by default.",
    };
    const unique = [...new Map([autoRoute, ...models].map((model) => [model.id, model])).values()];
    unique.sort((a, b) => a.id === "auto" ? -1 : b.id === "auto" ? 1 : a.id.includes("claude") && !b.id.includes("claude") ? -1 : !a.id.includes("claude") && b.id.includes("claude") ? 1 : a.name.localeCompare(b.name));
    const imageModels = unique.filter((model) => /gemini.*(image|banana)|imagen|image|flux|banana|dall/i.test(`${model.id} ${model.name} ${model.description}`)).map((model) => model.id);
    const catalog: ModelCatalog = { models: unique, imageModels, count: unique.length };
    return Response.json(catalog, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json({ error: llmConnectionError(error) }, { status: 502 });
  }
}
