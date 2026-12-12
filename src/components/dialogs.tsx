"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Activity, ArrowUpRight, Check, ChevronRight, Code2, Copy, Database, Download, Eye, GitBranch, Image, LoaderCircle, Maximize2, Monitor, RefreshCw, Search, Server, ShieldCheck, Smartphone, Sparkles, Trash2, X, Zap } from "lucide-react";
import { RESPONSE_STYLES } from "@/lib/prompts";
import { copyToClipboard } from "@/lib/clipboard";
import type { AiModel, AssistantMode, ModelCatalog, ResponseStyle, WorkerHealth, WorkspaceSettings } from "@/lib/types";
import { AUTO_ROUTE_LABEL, CHAT_TOKEN_LIMIT, CODE_ROUTE_LABEL, CODE_TOKEN_LIMIT, IMAGE_ROUTE_LABEL, IMAGE_TOKEN_LIMIT } from "@/lib/routing";
import { BrandMark } from "./brand";

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string;
  children: ReactNode;
  className?: string;
}

export function Dialog({ open, onClose, title, eyebrow, children, className = "" }: DialogProps) {
  useEffect(() => {
    if (!open) return;
    const handle = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="dialog-layer" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <motion.button className="dialog-backdrop" type="button" onClick={onClose} aria-label="Close dialog" />
          <motion.section
            role="dialog" aria-modal="true" aria-label={title} className={`dialog-panel ${className}`}
            initial={{ opacity: 0, y: 26, scale: .975 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 18, scale: .98 }}
            transition={{ type: "spring", stiffness: 360, damping: 32 }}
          >
            <header className="dialog-header"><div>{eyebrow && <span>{eyebrow}</span>}<h2>{title}</h2></div><button className="icon-button" type="button" onClick={onClose} aria-label="Close"><X size={18} /></button></header>
            {children}
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function formatContext(value: number | null) {
  if (!value) return "Context n/a";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(value % 1_000_000 ? 1 : 0)}M context`;
  return `${Math.round(value / 1000)}K context`;
}

interface ModelDialogProps {
  open: boolean;
  onClose: () => void;
  catalog: ModelCatalog | null;
  loading: boolean;
  error: string | null;
  mode: AssistantMode;
  onRefresh: () => void;
}

export function ModelDialog({ open, onClose, catalog, loading, error, mode, onRefresh }: ModelDialogProps) {
  const [query, setQuery] = useState("");
  const [provider, setProvider] = useState("all");
  const [visionOnly, setVisionOnly] = useState(false);
  const models = useMemo(() => catalog?.models ?? [], [catalog]);
  const providers = useMemo(() => [...new Set(models.map((model) => model.provider))].sort(), [models]);
  const filtered = useMemo(() => models.filter((model) => {
    const matchesQuery = `${model.name} ${model.id} ${model.description}`.toLowerCase().includes(query.toLowerCase());
    const matchesProvider = provider === "all" || model.provider === provider;
    return matchesQuery && matchesProvider && (!visionOnly || model.supportsVision);
  }), [models, query, provider, visionOnly]);
  const visible = filtered.slice(0, 100);
  return (
    <Dialog open={open} onClose={onClose} title="Model network" eyebrow="Regieren · available routes" className="model-dialog">
      <div className="model-dialog-summary"><p>Only models that can currently serve requests are returned by your local gateway. Regieren applies the routing policy below automatically.</p><button type="button" onClick={onRefresh} disabled={loading}><RefreshCw size={14} className={loading ? "spin" : ""} />Rescan</button></div>
      <div className="route-policy">
        <span className="route-policy-icon">{mode === "code" ? <Code2 size={20} /> : mode === "imagine" ? <Image size={20} /> : <Zap size={20} />}</span>
        <span><small>Active route</small><strong>{mode === "code" ? "Regieren Code" : mode === "imagine" ? "Regieren Image" : "Regieren Chat"}</strong><p>{mode === "code" ? `Engineering and coding with a ${CODE_TOKEN_LIMIT.toLocaleString()}-token request ceiling.` : mode === "imagine" ? "Automatic routing to an available image model, with optional prompt refinement." : "Automatic routing across healthy models, including vision models when attached."}</p></span>
        {mode === "code" && <em>100K MAX</em>}
      </div>
      <div className="model-filters">
        <label className="model-search"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Inspect model, provider, or capability…" autoFocus />{query && <button type="button" onClick={() => setQuery("")}><X size={13} /></button>}</label>
        <select value={provider} onChange={(event) => setProvider(event.target.value)} aria-label="Filter provider"><option value="all">All providers</option>{providers.map((item) => <option value={item} key={item}>{item}</option>)}</select>
        <button type="button" className={`vision-filter ${visionOnly ? "active" : ""}`} onClick={() => setVisionOnly(!visionOnly)}><Eye size={14} />Vision</button>
      </div>
      {error && <div className="inline-error"><span>{error}</span><button type="button" onClick={onRefresh}>Try again</button></div>}
      <div className="model-list">
        {loading && models.length === 0 && <div className="model-loading"><LoaderCircle className="spin" size={25} /><strong>Scanning available models</strong><span>Checking routes registered with Regieren…</span></div>}
        {!loading && visible.length === 0 && <div className="model-loading"><Search size={24} /><strong>{error ? "Service unavailable" : "No models match"}</strong><span>{error ? "The AI service is temporarily unavailable. Please try again later." : "Clear a filter or try a broader search."}</span></div>}
        {visible.map((model) => <ModelRow key={model.id} model={model} />)}
      </div>
      <footer className="model-footer"><span>{filtered.length} matching · {models.length} available</span>{filtered.length > visible.length && <span>Showing first {visible.length}; refine your search for more</span>}<span><span className={`status-dot ${error ? "offline" : "online"}`} />Local catalog</span></footer>
    </Dialog>
  );
}

function ModelRow({ model }: { model: AiModel }) {
  return (
    <div className="model-row">
      <span className="model-provider-mark">{model.provider.slice(0, 1)}</span>
      <span className="model-row-copy"><span><strong>{model.name}</strong>{model.id === "auto" && <em>Default</em>}</span><small>{model.id}</small><p>{model.description || "Available through the Regieren model network."}</p><span className="model-badges"><i>{model.provider}</i><i>{formatContext(model.contextLength)}</i>{model.supportsVision && <i><Eye size={10} />Vision</i>}</span></span>
      <span className="model-check"><span className="status-dot online" /></span>
    </div>
  );
}

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
  settings: WorkspaceSettings;
  onUpdate: (updates: Partial<WorkspaceSettings>) => void;
  onClearHistory: () => void;
  onOpenDiagnostics: () => void;
  onOpenAbout: () => void;
}

export function SettingsDialog({ open, onClose, settings, onUpdate, onClearHistory, onOpenDiagnostics, onOpenAbout }: SettingsDialogProps) {
  const [tab, setTab] = useState<"response" | "workspace">("response");
  const [clearArmed, setClearArmed] = useState(false);
  const isCode = settings.activeMode === "code";
  return (
    <Dialog open={open} onClose={onClose} title="Workspace controls" eyebrow="Tune the system" className="settings-dialog">
      <div className="dialog-tabs"><button type="button" className={tab === "response" ? "active" : ""} onClick={() => setTab("response")}>Response</button><button type="button" className={tab === "workspace" ? "active" : ""} onClick={() => setTab("workspace")}>Workspace</button></div>
      <div className="settings-scroll">
        {tab === "response" ? <>
          <section className="settings-section"><div className="setting-title"><span>01</span><div><h3>Response character</h3><p>Changes the system directive and starting style.</p></div></div><div className="style-options">{(Object.keys(RESPONSE_STYLES) as ResponseStyle[]).map((style) => <button type="button" key={style} className={settings.responseStyle === style ? "active" : ""} onClick={() => onUpdate({ responseStyle: style, temperature: RESPONSE_STYLES[style].temperature })}><span>{settings.responseStyle === style ? <Check size={14} /> : <span />}<strong>{RESPONSE_STYLES[style].label}</strong></span><p>{RESPONSE_STYLES[style].summary}</p></button>)}</div></section>
        </> : <>
          <section className="settings-section"><div className="setting-title"><span>01</span><div><h3>Your workspace</h3><p>Personalization stays with your saved preferences.</p></div></div><label className="text-setting"><span>Display name</span><input value={settings.userName} maxLength={60} onChange={(event) => onUpdate({ userName: event.target.value })} placeholder="How should Regieren address you?" /></label></section>
          <section className="settings-section"><div className="setting-title"><span>02</span><div><h3>Interface appearance</h3><p>Choose the visual theme for your workspace.</p></div></div><div className="theme-options"><button type="button" className={settings.theme === "carbon" ? "active" : ""} onClick={() => onUpdate({ theme: "carbon" })}><span className="theme-preview carbon"><i /><i /><i /></span><strong>Obsidian</strong><small>Black & graphite</small>{settings.theme === "carbon" && <Check size={14} />}</button><button type="button" className={settings.theme === "paper" ? "active" : ""} onClick={() => onUpdate({ theme: "paper" })}><span className="theme-preview paper"><i /><i /><i /></span><strong>Porcelain</strong><small>White & silver</small>{settings.theme === "paper" && <Check size={14} />}</button></div></section>
          <section className="settings-section settings-links"><button type="button" onClick={onOpenDiagnostics}><Activity size={17} /><span><strong>Gateway diagnostics</strong><small>Key state, local latency, routing, and image models</small></span><ChevronRight size={15} /></button><button type="button" onClick={onOpenAbout}><BrandMark size={20} /><span><strong>About Regieren</strong><small>Architecture, privacy, and project source</small></span><ChevronRight size={15} /></button></section>
          <section className="settings-section danger-zone"><div><h3>Session data</h3><p>Delete every saved session and message. Preferences are kept.</p></div>{clearArmed ? <div className="clear-confirm"><span>This cannot be undone.</span><div><button type="button" onClick={() => setClearArmed(false)}>Cancel</button><button type="button" onClick={() => { onClearHistory(); setClearArmed(false); onClose(); }}>Delete everything</button></div></div> : <button type="button" onClick={() => setClearArmed(true)}><Trash2 size={14} />Clear all history</button>}</section>
        </>}
      </div>
      <footer className="settings-footer"><span><span className="status-dot online" />Changes save automatically</span><button type="button" onClick={onClose}>Done</button></footer>
    </Dialog>
  );
}

export function DiagnosticsDialog({ open, onClose, health, catalog, loading, onRefresh }: { open: boolean; onClose: () => void; health: WorkerHealth | null; catalog: ModelCatalog | null; loading: boolean; onRefresh: () => void }) {
  const images = [...new Set([...(health?.imageModels ?? []), ...(catalog?.imageModels ?? [])])];
  return (
    <Dialog open={open} onClose={onClose} title="Connection gateway" eyebrow="Regieren · local diagnostics" className="diagnostics-dialog">
      <div className={`diagnostic-hero`}><div className={`diagnostic-signal ${health?.isOnline ? "online" : ""}`}><Activity size={28} /></div><div><span>{health?.isOnline ? "Regieren gateway operational" : health?.keyConfigured ? "Gateway needs attention" : "Connection key required"}</span><p>{health?.errorDetail || "Requests use the secure Regieren connection. Credentials and configuration stay on the server and are never returned to the browser."}</p></div><button type="button" onClick={onRefresh} disabled={loading}><RefreshCw size={15} className={loading ? "spin" : ""} />Run check</button></div>
      <div className="diagnostic-metrics"><div><span>Status</span><strong className={health?.isOnline ? "good" : "bad"}>{health?.statusText || "Checking"}</strong></div><div><span>Round trip</span><strong>{health ? `${health.latencyMs} ms` : "—"}</strong></div><div><span>Unified key</span><strong>{health?.keyConfigured ? "Set" : "Missing"}</strong></div><div><span>Available routes</span><strong>{catalog?.count ?? "—"}</strong></div></div>
      <section className="provider-health"><h3>Regieren routing policy</h3><div><span><Code2 size={15} />Regieren Code</span><strong>Regieren</strong><small>{health?.codeModel || "code"} · 100k max</small></div><div><span><Zap size={15} />Regieren Chat</span><strong>Auto</strong><small>{health?.chatModel || "auto"} · healthy models</small></div><div><span><Image size={15} />Regieren Image</span><strong>Auto</strong><small>{images.length} image routes found</small></div></section>
      <section className="image-model-list"><h3>Discovered image routes <span>{images.length}</span></h3>{images.length ? <div>{images.map((model) => <code key={model}>{model}</code>)}</div> : <p>Enable image models, then run a fresh scan. No image routes are currently reported.</p>}</section>
      <section className="gateway-note"><Server size={15} /><p>Regieren securely manages model routing and credentials. Connection availability depends on the configured models and provider quotas.</p></section>
      <footer className="diagnostic-footer"><span>Last checked {health ? new Date(health.checkedAt).toLocaleTimeString() : "not yet"}</span><span>Secure server-side connection</span></footer>
    </Dialog>
  );
}

export function HtmlPreviewDialog({ code, onClose }: { code: string | null; onClose: () => void }) {
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [copied, setCopied] = useState(false);
  const download = () => {
    if (!code) return;
    const url = URL.createObjectURL(new Blob([code], { type: "text/html" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "regieren-prototype.html"; anchor.click(); URL.revokeObjectURL(url);
  };
  return (
    <Dialog open={Boolean(code)} onClose={onClose} title="Live HTML preview" eyebrow="Sandboxed artifact" className="preview-dialog">
      <div className="preview-toolbar"><div><button type="button" className={device === "desktop" ? "active" : ""} onClick={() => setDevice("desktop")}><Monitor size={14} />Desktop</button><button type="button" className={device === "mobile" ? "active" : ""} onClick={() => setDevice("mobile")}><Smartphone size={14} />Mobile</button></div><span><ShieldCheck size={13} />Scripts allowed · same-origin isolated</span><div><button type="button" onClick={async () => { if (code) { await copyToClipboard(code); setCopied(true); window.setTimeout(() => setCopied(false), 1200); } }}>{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? "Copied" : "Copy"}</button><button type="button" onClick={download}><Download size={14} />Export HTML</button></div></div>
      <div className={`preview-stage ${device}`}><div className="preview-browser"><div className="browser-bar"><span /><span /><span /><code>regieren.local / preview</code><Maximize2 size={12} /></div>{code && <iframe title="Generated HTML preview" srcDoc={code} sandbox="allow-scripts allow-forms allow-modals" />}</div></div>
    </Dialog>
  );
}

export function AboutDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Intelligence, with intent." eyebrow="About Regieren" className="about-dialog">
      <div className="about-hero"><BrandMark size={68} /><p>Regieren is a focused workspace for thinking, engineering, and visual creation. Sessions and preferences stay in the workspace while AI credentials remain server-side.</p></div>
      <div className="about-grid"><div><MessageCircleIcon /><h3>Regieren Code</h3><p>Build, debug, and preview complete implementations with a 100k requested output ceiling.</p></div><div><Database size={19} /><h3>Durable by default</h3><p>Sessions, messages, generated images, and preferences are stored with your workspace.</p></div><div><ShieldCheck size={19} /><h3>Server-side key</h3><p>AI credentials and connection configuration are managed exclusively on the server and are never returned to browser code.</p></div><div><Sparkles size={19} /><h3>Automatic routing</h3><p>Regieren Chat and Regieren Image use available models with live connection states.</p></div></div>
      <div className="about-version"><span>Application</span><strong>Regieren</strong><span>Version</span><strong>3.0</strong></div>
      <a className="source-link" href="https://github.com/salennino/regieren-apps" target="_blank" rel="noreferrer"><GitBranch size={17} /><span><strong>View the original project</strong><small>github.com/salennino/regieren-apps</small></span><ArrowUpRight size={17} /></a>
    </Dialog>
  );
}

function MessageCircleIcon() {
  return <Code2 size={19} />;
}
