import { RegierenApp } from "@/components/regieren-app";

export const dynamic = "force-dynamic";

export default function HomePage() {
  return <RegierenApp bootstrap={{
    settings: {
      userName: "User",
      responseStyle: "balanced",
      activeMode: "chat",
      selectedModelId: "auto",
      temperature: 0.7,
      maxTokens: 100000,
      codeMaxTokens: 450000,
      imageMaxTokens: 50000,
      aspectRatio: "1:1",
      refineImagePrompt: true,
      theme: "carbon"
    },
    sessions: []
  }} />;
}
