"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { CheckCircle2, CircleAlert, X } from "lucide-react";
import JSZip from "jszip";
import type { BootstrapData, ChatMessage, ModelCatalog, SessionSummary, WorkerHealth, WorkspaceSettings } from "@/lib/types";
import { copyToClipboard } from "@/lib/clipboard";
import { AUTO_ROUTE_LABEL, CODE_ROUTE_LABEL, IMAGE_ROUTE_LABEL } from "@/lib/routing";
import { Sidebar } from "./sidebar";
import { Workspace, type Attachment } from "./workspace";
import { AboutDialog, DiagnosticsDialog, Dialog, HtmlPreviewDialog, ModelDialog, SettingsDialog } from "./dialogs";
import { BrandMark } from "./brand";
import { addUsage, estimateTokens, loadUsageFromIndexedDb, makeInitialUsage, modeLimit, reconcileWeeklyUsage, saveUsageToIndexedDb, usageRemaining, type TokenUsage, type UsageMode } from "@/lib/usage";

interface StreamEvent {
  type: "meta" | "delta" | "done" | "error";
  content?: string;
  reasoning?: string;
  model?: string;
  error?: string;
  message?: ChatMessage | null;
  stopped?: boolean;
}

type DialogName = "models" | "settings" | "diagnostics" | "about" | null;

export function RegierenApp({ bootstrap }: { bootstrap: BootstrapData }) {
  const [settings, setSettings] = useState<WorkspaceSettings>(bootstrap.settings);
  const [sessions, setSessions] = useState<SessionSummary[]>(bootstrap.sessions);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [composer, setComposer] = useState("");
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [catalog, setCatalog] = useState<ModelCatalog | null>(null);
  const [modelsLoading, setModelsLoading] = useState(true);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [health, setHealth] = useState<WorkerHealth | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [dialog, setDialog] = useState<DialogName>(null);
  const [previewCode, setPreviewCode] = useState<string | null>(null);
  const [toast, setToast] = useState<{ id: number; message: string; error?: boolean } | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [tokenUsage, setTokenUsage] = useState<TokenUsage>(makeInitialUsage());
  const abortRef = useRef<AbortController | null>(null);
  const firstSettingsSave = useRef(true);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restoredRef = useRef(false);
  const activeSession = useMemo(() => sessions.find((session) => session.id === activeSessionId) ?? null, [sessions, activeSessionId]);

  const showToast = useCallback((message: string, error = false) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), message, error });
    toastTimer.current = setTimeout(() => setToast(null), 3400);
  }, []);

  const loadHealth = useCallback(async () => {
    setHealthLoading(true);
    try {
      const response = await fetch("/api/diagnostics", { cache: "no-store" });
      if (!response.ok) throw new Error("Diagnostics request failed");
      setHealth(await readJson<WorkerHealth>(response));
    } catch (error) {
      setHealth({ isOnline: false, keyConfigured: false, providerName: "Regieren", codeModel: "regieren-code", chatModel: "regieren-chat", imageModels: [], statusText: "Unavailable", latencyMs: 0, checkedAt: Date.now(), errorDetail: "The AI service is temporarily unavailable." });
    } finally {
      setHealthLoading(false);
    }
  }, []);

  const loadCatalog = useCallback(async (force = false) => {
    setModelsLoading(true);
    setModelsError(null);
    try {
      const response = await fetch(`/api/models${force ? "?refresh=1" : ""}`, { cache: "no-store" });
      const data = await readJson<ModelCatalog & { error?: string }>(response);
      if (!response.ok) throw new Error(data.error || "Unable to load models");
      setCatalog(data);
    } catch (error) {
      setModelsError(error instanceof Error ? error.message : "The live catalog is unavailable");
    } finally {
      setModelsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
    void loadHealth();
  }, [loadCatalog, loadHealth]);

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.style.colorScheme = settings.theme === "paper" ? "light" : "dark";
    const timer = setTimeout(() => {
      localStorage.setItem("regieren-settings-v3", JSON.stringify(settings));
      localStorage.setItem("regieren-workspace-v3", JSON.stringify({ settings, sessions, messages }));
      let allMessages: ChatMessage[] = [];
      try { allMessages = JSON.parse(localStorage.getItem("regieren-messages-v3") || "[]") as ChatMessage[]; } catch { allMessages = []; }
      const activeIds = new Set(messages.map((message) => message.sessionId));
      for (const id of activeIds) allMessages = allMessages.filter((message) => message.sessionId !== id);
      allMessages = [...allMessages, ...messages];
      localStorage.setItem("regieren-messages-v3", JSON.stringify(allMessages));
    }, 250);
    return () => clearTimeout(timer);
  }, [settings, sessions, messages]);

  const refreshSessions = useCallback(async () => {
    setSessions((current) => current.map((session) => activeSessionId && session.id === activeSessionId
      ? { ...session, updatedAt: new Date().toISOString() }
      : session));
  }, [activeSessionId]);

  const newSession = useCallback(() => {
    abortRef.current?.abort();
    setActiveSessionId(null);
    setMessages([]);
    setComposer("");
    setAttachment(null);
    setIsStreaming(false);
    setIsGenerating(false);
    localStorage.removeItem("regieren-active-session");
    window.history.replaceState({}, "", window.location.pathname);
  }, []);

  const openSession = useCallback(async (id: string) => {
    abortRef.current?.abort();
    setIsStreaming(false);
    setIsGenerating(false);
    setActiveSessionId(id);
    setComposer("");
    setAttachment(null);
    localStorage.setItem("regieren-active-session", id);
    window.history.replaceState({}, "", `${window.location.pathname}?session=${encodeURIComponent(id)}`);
    try {
      const saved = JSON.parse(localStorage.getItem("regieren-workspace-v3") || "{}") as { sessions?: SessionSummary[]; messages?: ChatMessage[] };
      const session = saved.sessions?.find((item) => item.id === id);
      const sessionMessages = (JSON.parse(localStorage.getItem("regieren-messages-v3") || "[]") as ChatMessage[]).filter((message) => message.sessionId === id);
      if (session) {
        setSettings((current) => ({ ...current, activeMode: session.mode }));
        setSessions(saved.sessions || []);
      }
      setMessages(sessionMessages);
    } catch {
      showToast("This local session could not be opened", true);
    }
  }, [showToast]);

  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    const requested = new URLSearchParams(window.location.search).get("session");
    const remembered = localStorage.getItem("regieren-active-session");
    const target = requested || remembered;
    if (target && (requested || bootstrap.sessions.some((session) => session.id === target))) void openSession(target);
  }, [bootstrap.sessions, openSession]);

  useEffect(() => {
    try {
      const savedSettings = localStorage.getItem("regieren-settings-v3");
      if (savedSettings) setSettings({ ...bootstrap.settings, ...JSON.parse(savedSettings) as Partial<WorkspaceSettings> });
      const savedWorkspace = localStorage.getItem("regieren-workspace-v3");
      if (savedWorkspace) {
        const workspace = JSON.parse(savedWorkspace) as { sessions?: SessionSummary[]; messages?: ChatMessage[] };
        if (workspace.sessions) setSessions(workspace.sessions);
      }
    } catch {
      showToast("Local workspace data could not be restored", true);
    }
  }, [bootstrap.settings, showToast]);

  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "o") {
        event.preventDefault();
        newSession();
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setDialog("models");
      }
    };
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  }, [newSession]);

  const updateSettings = useCallback((updates: Partial<WorkspaceSettings>) => {
    setSettings((current) => {
      const next = { ...current, ...updates };
      if (updates.activeMode === "code" && next.temperature > 1) next.temperature = 1;
      return next;
    });
  }, []);

  const attachFile = useCallback(async (file: File) => {
    if (file.name.toLowerCase().endsWith(".zip") || file.type === "application/zip") {
      try {
        const zip = await JSZip.loadAsync(await file.arrayBuffer());
        const parts: string[] = [];
        for (const [path, entry] of Object.entries(zip.files)) {
          if (entry.dir || /(^|\/)(node_modules|\.git|dist|build|\.next)(\/|$)/.test(path)) continue;
          if (!/\.(txt|md|html?|css|js|jsx|ts|tsx|json|xml|ya?ml|env|kts?|java|py|php|c|cpp|h|sh)$/i.test(path)) continue;
          const text = await entry.async("text");
          if (text.length <= 40_000) parts.push(`--- ${path} ---\n${text.slice(0, 40_000)}`);
          if (parts.join("\n").length > 300_000) break;
        }
        const context = parts.join("\n\n").slice(0, 300_000);
        setComposer((current) => `${current ? `${current}\n\n` : ""}Read this uploaded project archive (${file.name}) and propose or apply the requested changes.\n\n${context}`);
        setSettings((current) => ({ ...current, activeMode: "code" }));
        showToast(`${file.name} loaded. Ask Regieren Code to edit it.`);
      } catch {
        showToast("The ZIP project could not be read.", true);
      }
      return;
    }
    if (!file.type.startsWith("image/")) {
      showToast("Choose an image, PDF/DOCX document, text file, or ZIP project.", true);
      return;
    }
    if (file.size > 6_000_000) {
      showToast("That image is over 6 MB. Choose a smaller file.", true);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") return;
      setAttachment({ name: file.name, data: reader.result });
      setSettings((current) => ({ ...current, activeMode: current.activeMode === "imagine" ? "chat" : current.activeMode }));
      showToast("Image attached and ready to analyze");
    };
    reader.onerror = () => showToast("The selected file could not be read.", true);
    reader.readAsDataURL(file);
  }, [showToast]);

  const replaceMessage = useCallback((id: string, updater: (message: ChatMessage) => ChatMessage) => {
    setMessages((current) => current.map((message) => message.id === id ? updater(message) : message));
  }, []);

  const sendNotification = useCallback((title: string, body: string) => {
    try {
      if (typeof Notification !== "undefined" && Notification.permission === "granted") new Notification(title, { body, icon: "/regieren-mark.svg" });
      const nativeWindow = window as unknown as { RegierenNative?: { notify?: (title: string, body: string) => void } };
      nativeWindow.RegierenNative?.notify?.(title, body);
    } catch { /* notifications are optional */ }
  }, []);

  const sendPrompt = useCallback(async (overridePrompt?: string) => {
    if (isStreaming || isGenerating) return;
    const prompt = (overridePrompt ?? composer).trim() || (attachment && !overridePrompt ? "Analyze this attached image." : "");
    if (!prompt) return;
    const currentAttachment = overridePrompt ? null : attachment;
    const mode = settings.activeMode;
    const usageMode: UsageMode = mode === "imagine" ? "imagine" : mode;
    const promptTokens = estimateTokens(prompt + (currentAttachment?.name || "") + (currentAttachment?.data ? currentAttachment.data.slice(0, 4000) : ""));
    const remainingBeforeSend = usageRemaining(tokenUsage, usageMode);
    if (remainingBeforeSend <= 0 || promptTokens > remainingBeforeSend) {
      showToast(`${usageMode === "chat" ? "Regieren Chat" : usageMode === "code" ? "Regieren Code" : "Regieren Image"} has reached its weekly limit.`, true);
      sendNotification("Regieren weekly limit reached", "This model mode can no longer be used until its limit reset rules allow it.");
      return;
    }
    setTokenUsage((current) => addUsage(current, usageMode, promptTokens));
    const sessionId = activeSessionId ?? crypto.randomUUID();
    const userMessageId = crypto.randomUUID();
    const assistantMessageId = crypto.randomUUID();
    const now = new Date().toISOString();
    const optimisticUser: ChatMessage = {
      id: userMessageId, sessionId, role: "user", mode, content: prompt, reasoning: "", modelId: mode === "imagine" ? `${settings.aspectRatio} · ${settings.refineImagePrompt ? "Refined" : "Direct"}` : mode === "code" ? CODE_ROUTE_LABEL : AUTO_ROUTE_LABEL,
      attachmentName: currentAttachment?.name || null, attachmentData: currentAttachment?.data || null, isError: false, createdAt: now,
    };
    const optimisticAssistant: ChatMessage = {
      id: assistantMessageId, sessionId, role: "assistant", mode, content: "", reasoning: "", modelId: mode === "imagine" ? IMAGE_ROUTE_LABEL : mode === "code" ? CODE_ROUTE_LABEL : AUTO_ROUTE_LABEL,
      isError: false, createdAt: new Date(Date.now() + 1).toISOString(), isStreaming: true,
    };
    if (!activeSessionId) {
      const session: SessionSummary = { id: sessionId, title: prompt.replace(/\s+/g, " ").slice(0, 64), mode, modelId: mode === "code" ? CODE_ROUTE_LABEL : mode === "imagine" ? IMAGE_ROUTE_LABEL : AUTO_ROUTE_LABEL, previewSnippet: prompt.slice(0, 180), pinned: false, createdAt: now, updatedAt: now };
      setSessions((current) => [session, ...current]);
      setActiveSessionId(sessionId);
      localStorage.setItem("regieren-active-session", sessionId);
      window.history.replaceState({}, "", `${window.location.pathname}?session=${encodeURIComponent(sessionId)}`);
    }
    setMessages((current) => [...current, optimisticUser, optimisticAssistant]);
    setComposer("");
    setAttachment(null);
    const controller = new AbortController();
    const requestTimeout = window.setTimeout(() => controller.abort(), 300_000);
    abortRef.current = controller;

    const handleFailure = (detail: string, serverMessage?: ChatMessage | null) => {
      if (serverMessage) replaceMessage(assistantMessageId, () => ({ ...serverMessage, isStreaming: false }));
      else replaceMessage(assistantMessageId, (message) => ({ ...message, content: message.content || detail, isError: true, isStreaming: false }));
      showToast(detail, true);
    };

    if (mode === "imagine") {
      setIsGenerating(true);
      try {
        const response = await fetch("/api/image", {
          method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
          body: JSON.stringify({ prompt, sessionId, userMessageId, assistantMessageId, aspectRatio: settings.aspectRatio, refine: settings.refineImagePrompt }),
        });
        const data = await readJson<{ message?: ChatMessage; error?: string }>(response);
        if (!response.ok || !data.message) handleFailure(data.error || "Image generation failed.", data.message);
        else {
          replaceMessage(assistantMessageId, () => ({ ...data.message!, isStreaming: false }));
          sendNotification("Regieren project finished", "Your Regieren Image artwork is ready.");
        }
        await refreshSessions();
      } catch (error) {
        if (controller.signal.aborted) {
          replaceMessage(assistantMessageId, (message) => ({ ...message, content: message.content || "Image generation stopped.", isStreaming: false }));
          showToast("Image generation stopped");
        } else handleFailure(error instanceof Error ? error.message : "Image generation failed.");
      } finally {
        window.clearTimeout(requestTimeout);
        setIsGenerating(false);
        abortRef.current = null;
      }
      return;
    }

    setIsStreaming(true);
    try {
      const response = await fetch("/api/chat", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
        body: JSON.stringify({
          prompt, sessionId, userMessageId, assistantMessageId, mode,
          temperature: settings.temperature, maxTokens: Math.min(settings.maxTokens, Math.max(256, remainingBeforeSend - promptTokens)), codeMaxTokens: Math.min(settings.codeMaxTokens, Math.max(1000, remainingBeforeSend - promptTokens)), responseStyle: settings.responseStyle,
          userName: settings.userName, attachmentName: currentAttachment?.name, attachmentData: currentAttachment?.data,
          history: messages.filter((message) => message.sessionId === sessionId).slice(-18).map((message) => ({ role: message.role, content: message.content, isError: message.isError })),
        }),
      });
      if (!response.ok) {
        const data = await readJson<{ error?: string; message?: ChatMessage }>(response);
        handleFailure(data.error || `Request failed with HTTP ${response.status}.`, data.message);
        return;
      }
      if (!response.body) throw new Error("Streaming is not supported by this browser.");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const processEvent = (event: StreamEvent) => {
        if (event.type === "meta" && event.model) replaceMessage(assistantMessageId, (message) => ({ ...message, modelId: event.model! }));
        if (event.type === "delta") replaceMessage(assistantMessageId, (message) => ({ ...message, content: message.content + (event.content || ""), reasoning: message.reasoning + (event.reasoning || "") }));
        if (event.type === "done") {
          if (event.message) replaceMessage(assistantMessageId, () => ({ ...event.message!, isStreaming: false }));
          else replaceMessage(assistantMessageId, (message) => ({ ...message, isStreaming: false, isError: !message.content }));
          sendNotification("Regieren project finished", mode === "code" ? "Your Regieren Code response is complete." : "Your Regieren Chat response is complete.");
        }
        if (event.type === "error") {
          if (event.message) replaceMessage(assistantMessageId, () => ({ ...event.message!, isStreaming: false, content: event.message!.content || event.error || "Generation stopped." }));
          else replaceMessage(assistantMessageId, (message) => ({ ...message, content: message.content || event.error || "The connection was interrupted.", isError: !message.content, isStreaming: false }));
          if (!event.stopped) showToast(event.error || "The response was interrupted.", true);
        }
      };
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        for (const line of lines) {
          if (!line.trim()) continue;
          try { processEvent(JSON.parse(line) as StreamEvent); } catch { /* ignore an incomplete event; the next chunk will complete it */ }
        }
      }
      if (buffer.trim()) {
        try { processEvent(JSON.parse(buffer) as StreamEvent); } catch { /* no complete event remained */ }
      }
      replaceMessage(assistantMessageId, (message) => ({ ...message, isStreaming: false }));
      await refreshSessions();
    } catch (error) {
      if (controller.signal.aborted) {
        replaceMessage(assistantMessageId, (message) => ({ ...message, isStreaming: false, content: message.content || "Generation stopped." }));
        showToast("Generation stopped. Partial output is kept in this thread.");
      } else handleFailure(error instanceof Error ? error.message : "The streaming connection failed.");
    } finally {
      window.clearTimeout(requestTimeout);
      setIsStreaming(false);
      abortRef.current = null;
    }
  }, [activeSessionId, attachment, composer, isGenerating, isStreaming, refreshSessions, replaceMessage, sendNotification, settings, showToast, tokenUsage]);

  const deleteSession = useCallback(async (id: string) => {
    if (id === activeSessionId) newSession();
    setSessions((current) => current.filter((session) => session.id !== id));
    try {
      const allMessages = JSON.parse(localStorage.getItem("regieren-messages-v3") || "[]") as ChatMessage[];
      localStorage.setItem("regieren-messages-v3", JSON.stringify(allMessages.filter((message) => message.sessionId !== id)));
      showToast("Session deleted");
    } catch {
      showToast("Session could not be deleted", true);
    }
  }, [activeSessionId, newSession, showToast]);

  const pinSession = useCallback(async (id: string, pinned: boolean) => {
    setSessions((current) => current.map((session) => session.id === id ? { ...session, pinned } : session).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt)));
    showToast(pinned ? "Session pinned to the top" : "Session unpinned");
  }, [showToast]);

  const clearHistory = useCallback(async () => {
    setSessions([]);
    setMessages([]);
    localStorage.removeItem("regieren-messages-v3");
    localStorage.removeItem("regieren-workspace-v3");
    localStorage.removeItem("regieren-active-session");
    newSession();
    showToast("All sessions and messages deleted");
  }, [newSession, showToast]);

  const shareSession = useCallback(async () => {
    if (!activeSessionId) return;
    const url = `${window.location.origin}${window.location.pathname}?session=${encodeURIComponent(activeSessionId)}`;
    try {
      await copyToClipboard(url);
      showToast("Share link copied to clipboard");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not copy the share link", true);
    }
  }, [activeSessionId, showToast]);

  const exportSession = useCallback(async () => {
    if (!activeSession) return;
    const body = messages.map((message) => {
      const label = message.role === "user" ? "You" : message.mode === "code" ? "Regieren Code" : message.mode === "imagine" ? "Regieren Image" : "Regieren Chat";
      const image = message.generatedImage ? "\n\n*[A generated image is saved in the workspace.]*" : "";
      const attachmentNote = message.attachmentName ? `\n\n*[Attachment: ${message.attachmentName}]*` : "";
      return `## ${label}\n\n${message.content}${attachmentNote}${image}`;
    }).join("\n\n---\n\n");
    const filename = activeSession.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "regieren-document";
    const markdown = `# ${activeSession.title}\n\nExported from Regieren on ${new Date().toLocaleString()}.\n\nMode: ${activeSession.mode}\n\n---\n\n${body}\n`;

    const downloadBlob = (blob: Blob, name: string) => {
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = name;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    downloadBlob(new Blob([markdown], { type: "text/markdown;charset=utf-8" }), `${filename}.md`);

    try {
      const { Document, Packer, Paragraph, HeadingLevel, TextRun } = await import("docx");
      const doc = new Document({ sections: [{ children: [
        new Paragraph({ text: activeSession.title, heading: HeadingLevel.TITLE }),
        new Paragraph({ children: [new TextRun(`Exported from Regieren on ${new Date().toLocaleString()}`)] }),
        ...body.split(/\n+/).filter(Boolean).map((line) => new Paragraph({ text: line.slice(0, 3000) })),
      ] }] });
      downloadBlob(await Packer.toBlob(doc), `${filename}.docx`);
    } catch { showToast("DOCX export could not be completed.", true); }

    try {
      const { PDFDocument, StandardFonts } = await import("pdf-lib");
      const pdf = await PDFDocument.create();
      const font = await pdf.embedFont(StandardFonts.Helvetica);
      let page = pdf.addPage([612, 792]);
      let y = 750;
      for (const line of body.replace(/\r/g, "").split("\n")) {
        if (y < 44) { page = pdf.addPage([612, 792]); y = 750; }
        page.drawText(line.slice(0, 105).replace(/[\u0000-\u001F]/g, "") || " ", { x: 48, y, size: 10, font, maxWidth: 516 });
        y -= 14;
      }
      const pdfBytes = await pdf.save();
      const pdfBuffer = new Uint8Array(pdfBytes).buffer;
      downloadBlob(new Blob([pdfBuffer], { type: "application/pdf" }), `${filename}.pdf`);
    } catch { showToast("PDF export could not be completed.", true); }

    showToast("Document exported as MD, DOCX, and PDF");
  }, [activeSession, messages, showToast]);

  const openProjectFolder = useCallback(async () => {
    const nativeWindow = window as unknown as { RegierenNative?: { requestProjectFolder?: () => void } };
    if (nativeWindow.RegierenNative?.requestProjectFolder) {
      nativeWindow.RegierenNative.requestProjectFolder();
      showToast("Choose a project folder on this phone");
      return;
    }
    try {
      const picker = (window as unknown as { showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker;
      if (!picker) {
        showToast("This browser does not allow project-folder access. Upload a ZIP instead.", true);
        return;
      }
      const handle = await picker.call(window);
      const parts: string[] = [];
      const visit = async (directory: FileSystemDirectoryHandle, prefix = "") => {
        for await (const [name, entry] of (directory as unknown as { entries: () => AsyncIterable<[string, FileSystemHandle]> }).entries()) {
          if (parts.join("\n").length > 300_000) return;
          if (name === "node_modules" || name === ".git" || name === ".next" || name === "build" || name === "dist") continue;
          const path = prefix ? `${prefix}/${name}` : name;
          if (entry.kind === "directory") await visit(entry as FileSystemDirectoryHandle, path);
          else if (/\.(txt|md|html?|css|js|jsx|ts|tsx|json|xml|ya?ml|env|kts?|java|py|php|c|cpp|h|sh)$/i.test(name)) {
            const file = await (entry as FileSystemFileHandle).getFile();
            const text = await file.text();
            if (text.length <= 40_000) parts.push(`--- ${path} ---\n${text.slice(0, 40_000)}`);
          }
        }
      };
      await visit(handle);
      setComposer((current) => `${current ? `${current}\n\n` : ""}Read this local project folder (${handle.name}) and edit or explain the requested project changes.\n\n${parts.join("\n\n").slice(0, 300_000)}`);
      setSettings((current) => ({ ...current, activeMode: "code" }));
      showToast(`Project folder ${handle.name} loaded`);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) showToast("The project folder could not be opened.", true);
    }
  }, [showToast]);

  useEffect(() => {
    if (typeof Notification !== "undefined" && Notification.permission === "default") void Notification.requestPermission();
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const lastDaily = localStorage.getItem("regieren-daily-reset") || "";
    if (lastDaily !== today) {
      localStorage.setItem("regieren-daily-reset", today);
      localStorage.removeItem("regieren-daily-usage");
      sendNotification("Regieren daily reset", "Your daily workspace limits and usage counters have reset.");
    }
    const weeklyKey = `${now.getUTCFullYear()}-${Math.ceil((((now as unknown as Date).getTime() - Date.UTC(now.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7)}`;
    const lastWeekly = localStorage.getItem("regieren-weekly-reset") || "";
    if (lastWeekly !== weeklyKey) {
      localStorage.setItem("regieren-weekly-reset", weeklyKey);
      localStorage.removeItem("regieren-weekly-usage");
      sendNotification("Regieren weekly reset", "Your weekly usage counters have reset.");
    }
  }, [sendNotification]);

  useEffect(() => {
    if (!localStorage.getItem("regieren-setup-v3")) setSetupOpen(true);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const restore = async () => {
      let localUsage: Partial<TokenUsage> | null = null;
      try { localUsage = JSON.parse(localStorage.getItem("regieren-token-usage-v3") || "null") as Partial<TokenUsage> | null; } catch { localUsage = null; }
      const indexedUsage = await loadUsageFromIndexedDb();
      const candidates = [localUsage, indexedUsage].filter(Boolean) as Partial<TokenUsage>[];
      const highestTier = candidates.reduce((highest, item) => Math.max(highest, Number(item.tier || 0)), 0);
      const base = candidates.find((item) => Number(item.tier || 0) === highestTier) || localUsage || null;
      const reconciled = reconcileWeeklyUsage(base);
      if (cancelled) return;
      setTokenUsage(reconciled);
      localStorage.setItem("regieren-token-usage-v3", JSON.stringify(reconciled));
      void saveUsageToIndexedDb(reconciled);
    };
    void restore();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    localStorage.setItem("regieren-token-usage-v3", JSON.stringify(tokenUsage));
    void saveUsageToIndexedDb(tokenUsage);
  }, [tokenUsage]);

  useEffect(() => {
    const receiveProjectFolder = (event: Event) => {
      const text = (event as CustomEvent<{ text?: string }>).detail?.text || "";
      if (!text) return;
      setComposer((current) => `${current ? `${current}\n\n` : ""}Read this local project folder and edit or explain the requested project changes.\n\n${text}`);
      setSettings((current) => ({ ...current, activeMode: "code" }));
      showToast("Project folder loaded on this phone");
    };
    window.addEventListener("regieren-project-folder", receiveProjectFolder);
    return () => window.removeEventListener("regieren-project-folder", receiveProjectFolder);
  }, [showToast]);

  return (
    <MotionConfig reducedMotion="user">
      <div className="app-shell">
      <Sidebar
        open={sidebarOpen} settings={settings} sessions={sessions} activeSessionId={activeSessionId} health={health}
        onClose={() => setSidebarOpen(false)} onMode={(mode) => updateSettings({ activeMode: mode })} onNew={newSession}
        onOpenSession={(id) => void openSession(id)} onDeleteSession={(id) => void deleteSession(id)} onPinSession={(id, pinned) => void pinSession(id, pinned)}
        onOpenSettings={() => setDialog("settings")} onOpenDiagnostics={() => { setDialog("diagnostics"); void loadHealth(); }}
      />
      <Workspace
        settings={settings} models={catalog?.models ?? []} modelsLoading={modelsLoading} health={health} activeSession={activeSession}
        messages={messages} composer={composer} attachment={attachment} isStreaming={isStreaming} isGenerating={isGenerating}
        onComposer={setComposer} onAttachment={attachFile} onClearAttachment={() => setAttachment(null)} onSend={() => void sendPrompt()} onStop={() => abortRef.current?.abort()}
        onRetry={(prompt) => void sendPrompt(prompt)} onMode={(mode) => updateSettings({ activeMode: mode })} onUpdateSettings={updateSettings}
        onOpenModels={() => setDialog("models")} onOpenSettings={() => setDialog("settings")} onOpenSidebar={() => setSidebarOpen(true)} onOpenFolder={() => void openProjectFolder()}
        onPreview={setPreviewCode} onShare={() => void shareSession()} onExport={exportSession} onToast={showToast}
      />
      <ModelDialog open={dialog === "models"} onClose={() => setDialog(null)} catalog={catalog} loading={modelsLoading} error={modelsError} mode={settings.activeMode} onRefresh={() => void loadCatalog(true)} />
      <SettingsDialog open={dialog === "settings"} onClose={() => setDialog(null)} settings={settings} onUpdate={updateSettings} onClearHistory={() => void clearHistory()} onOpenDiagnostics={() => { setDialog("diagnostics"); void loadHealth(); }} onOpenAbout={() => setDialog("about")} />
      <DiagnosticsDialog open={dialog === "diagnostics"} onClose={() => setDialog(null)} health={health} catalog={catalog} loading={healthLoading || modelsLoading} onRefresh={() => { void loadHealth(); void loadCatalog(true); }} />
      <AboutDialog open={dialog === "about"} onClose={() => setDialog(null)} />
      <HtmlPreviewDialog code={previewCode} onClose={() => setPreviewCode(null)} />
      <Dialog open={setupOpen} onClose={() => {}} title="Set up Regieren" eyebrow="First-time setup" className="setup-dialog">
        <div className="setup-panel">
          <BrandMark size={72} />
          <p>Personalize your local workspace. This setup is saved automatically on this device.</p>
          <label className="text-setting"><span>Display name</span><input value={settings.userName} maxLength={60} onChange={(event) => updateSettings({ userName: event.target.value })} placeholder="How should Regieren address you?" /></label>
          <div className="setup-modes">{(["chat", "code", "imagine"] as const).map((mode) => <button type="button" key={mode} className={settings.activeMode === mode ? "active" : ""} onClick={() => updateSettings({ activeMode: mode })}>{mode === "chat" ? "Regieren Chat" : mode === "code" ? "Regieren Code" : "Regieren Image"}</button>)}</div>
          <button type="button" className="primary-cta" onClick={async () => {
            if (typeof Notification !== "undefined" && Notification.permission === "default") await Notification.requestPermission();
            const nativeWindow = window as unknown as { RegierenNative?: { requestNotifications?: () => void } };
            nativeWindow.RegierenNative?.requestNotifications?.();
            localStorage.setItem("regieren-setup-v3", "complete");
            localStorage.setItem("regieren-settings-v3", JSON.stringify(settings));
            setSetupOpen(false);
            sendNotification("Regieren setup complete", "Your workspace is ready and saved locally.");
          }}>Save and start</button>
        </div>
      </Dialog>
      <AnimatePresence>
        {toast && <motion.div className={`toast ${toast.error ? "error" : ""}`} key={toast.id} initial={{ opacity: 0, y: 18, scale: .96, x: "-50%" }} animate={{ opacity: 1, y: 0, scale: 1, x: "-50%" }} exit={{ opacity: 0, y: 10, scale: .98, x: "-50%" }} role="status">
          {toast.error ? <CircleAlert size={17} /> : <CheckCircle2 size={17} />}<span>{toast.message}</span><button type="button" onClick={() => setToast(null)} aria-label="Dismiss notification"><X size={14} /></button>
        </motion.div>}
      </AnimatePresence>
      </div>
    </MotionConfig>
  );
}

async function readJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  if (!text.trim()) return {} as T;
  try { return JSON.parse(text) as T; } catch { throw new Error("The server returned an invalid response."); }
}
