import { IMAGE_MODEL, LLM_KEY_CONFIGURED, LLM_OPENAI_URL, llmConnectionError, openAiHeaders, OPENROUTER_API_KEY, OPENROUTER_IMAGE_MODEL, OPENROUTER_IMAGE_URL } from "@/lib/llm";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const sizeForRatio: Record<string, string> = {
  "1:1": "1024x1024",
  "16:9": "1536x1024",
  "9:16": "1024x1536",
  "4:3": "1152x864",
  "3:4": "864x1152",
};

function mimeFromBytes(bytes: Buffer): string {
  if (bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  if (bytes.length > 12 && bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP") return "image/webp";
  return "image/png";
}

async function imageFromResult(result: Record<string, unknown>): Promise<string> {
  const data = Array.isArray(result.data) ? result.data as Array<{ b64_json?: string; url?: string }> : [];
  const item = data[0];
  if (item?.b64_json) {
    const bytes = Buffer.from(item.b64_json, "base64");
    if (bytes.length > 20_000_000) throw new Error("The generated image is too large to save locally.");
    return `data:${mimeFromBytes(bytes)};base64,${bytes.toString("base64")}`;
  }
  if (item?.url?.startsWith("data:image/")) return item.url;
  if (item?.url?.startsWith("http://") || item?.url?.startsWith("https://")) {
    const downloaded = await fetch(item.url, { cache: "no-store" });
    if (!downloaded.ok) throw new Error("The generated image URL could not be downloaded.");
    const bytes = Buffer.from(await downloaded.arrayBuffer());
    if (bytes.length > 20_000_000) throw new Error("The generated image is too large to save locally.");
    return `data:${mimeFromBytes(bytes)};base64,${bytes.toString("base64")}`;
  }
  throw new Error("The image provider returned no image data.");
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as { prompt?: string; sessionId?: string; userMessageId?: string; assistantMessageId?: string; aspectRatio?: string; refine?: boolean };
    const prompt = body.prompt?.trim();
    if (!prompt) return Response.json({ error: "Describe the image you want to generate." }, { status: 400 });

    const sessionId = body.sessionId || crypto.randomUUID();
    const userMessageId = body.userMessageId || crypto.randomUUID();
    const assistantMessageId = body.assistantMessageId || crypto.randomUUID();
    const aspectRatio = Object.hasOwn(sizeForRatio, String(body.aspectRatio)) ? String(body.aspectRatio) : "1:1";
    let renderedPrompt = prompt;

    if (OPENROUTER_API_KEY) {
      try {
        const headers = {
          "Content-Type": "application/json",
          Authorization: `Bearer ${OPENROUTER_API_KEY}`,
          "HTTP-Referer": process.env.OPENROUTER_SITE_URL?.trim() || "http://localhost:3000",
          "X-Title": "Regieren",
        };
        const response = await fetch(OPENROUTER_IMAGE_URL, {
          method: "POST",
          headers,
          body: JSON.stringify({
            model: OPENROUTER_IMAGE_MODEL,
            prompt: `${renderedPrompt}\nAspect ratio: ${aspectRatio}.`,
            n: 1,
            size: sizeForRatio[aspectRatio],
            response_format: "b64_json",
          }),
          signal: request.signal,
          cache: "no-store",
        });
        if (response.ok) {
          const result = await response.json() as Record<string, unknown>;
          const image = await imageFromResult(result);
          const routed = response.headers.get("x-model") || OPENROUTER_IMAGE_MODEL;
          return Response.json({
            message: { id: assistantMessageId, sessionId, role: "assistant", mode: "imagine", content: `Generated with OpenRouter · ${aspectRatio}`, reasoning: "", modelId: `OpenRouter · ${routed}`, generatedImage: image, isError: false, createdAt: new Date().toISOString() },
            sessionId,
            userMessageId,
          });
        }
      } catch (error) {
        console.error("OpenRouter image generation failed, trying fallback:", error instanceof Error ? error.message : error);
      }
    }

    if (!LLM_KEY_CONFIGURED) {
      return Response.json({ error: "Image generation is not configured. Set OPENROUTER_API_KEY or configure the FreeLLMAPI image service.", message: null, sessionId, userMessageId, assistantMessageId }, { status: 503 });
    }

    try {
      const headers = openAiHeaders();
      const model = IMAGE_MODEL !== "auto" ? IMAGE_MODEL : "auto";
      const response = await fetch(`${LLM_OPENAI_URL}/images/generations`, {
        method: "POST",
        headers: { ...headers, "X-Session-Id": sessionId },
        body: JSON.stringify({ model, prompt: `${renderedPrompt}\nAspect ratio: ${aspectRatio}.`, n: 1, size: sizeForRatio[aspectRatio], response_format: "b64_json" }),
        signal: request.signal,
        cache: "no-store",
      });
      if (!response.ok) {
        const detail = await response.text();
        return Response.json({ error: detail || `FreeLLMAPI returned HTTP ${response.status}.`, message: null, sessionId, userMessageId, assistantMessageId }, { status: response.status });
      }
      const result = await response.json() as Record<string, unknown>;
      const image = await imageFromResult(result);
      const routed = response.headers.get("x-model") || response.headers.get("x-routed-via") || model;
      return Response.json({
        message: { id: assistantMessageId, sessionId, role: "assistant", mode: "imagine", content: `Generated · ${aspectRatio}`, reasoning: "", modelId: `FreeLLMAPI · ${routed}`, generatedImage: image, isError: false, createdAt: new Date().toISOString() },
        sessionId,
        userMessageId,
      });
    } catch (error) {
      return Response.json({ error: llmConnectionError(error), message: null, sessionId, userMessageId, assistantMessageId }, { status: 502 });
    }
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Image generation failed.", message: null }, { status: 500 });
  }
}
