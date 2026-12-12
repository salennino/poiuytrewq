export type UsageMode = "chat" | "code" | "imagine";

export interface TokenUsage {
  weekKey: string;
  tier: number;
  chat: number;
  code: number;
  imagine: number;
  lastReachedAt?: number;
  permanentlyLimited: boolean;
}

export const TOKEN_TIERS: Record<UsageMode, number[]> = {
  chat: [100_000, 50_000, 10_000, 5_000, 1_000],
  imagine: [50_000, 10_000, 5_000, 1_000, 100],
  code: [450_000, 200_000, 50_000, 10_000, 2_000],
};

export const MODE_LIMIT_NAMES: Record<UsageMode, string> = {
  chat: "Regieren Chat",
  code: "Regieren Code",
  imagine: "Regieren Image",
};

export function getMondayWeekKey(date = new Date()) {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  const day = copy.getDay() || 7;
  copy.setDate(copy.getDate() - day + 1);
  return `${copy.getFullYear()}-${String(copy.getMonth() + 1).padStart(2, "0")}-${String(copy.getDate()).padStart(2, "0")}`;
}

export function estimateTokens(text: string) {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.trim().length / 4));
}

export function modeLimit(mode: UsageMode, tier: number) {
  const list = TOKEN_TIERS[mode];
  return list[Math.min(Math.max(tier, 0), list.length - 1)];
}

export function reachedPermanentLimit(usage: TokenUsage) {
  return usage.permanentlyLimited || usage.tier >= 4;
}

export function makeInitialUsage() {
  return { weekKey: getMondayWeekKey(), tier: 0, chat: 0, code: 0, imagine: 0, permanentlyLimited: false } satisfies TokenUsage;
}

export function normalizeUsage(saved: Partial<TokenUsage> | null): TokenUsage {
  const initial = makeInitialUsage();
  if (!saved) return initial;
  const tier = Number.isFinite(saved.tier) ? Math.min(4, Math.max(0, Number(saved.tier))) : 0;
  return {
    weekKey: typeof saved.weekKey === "string" ? saved.weekKey : initial.weekKey,
    tier,
    chat: Math.max(0, Number(saved.chat || 0)),
    code: Math.max(0, Number(saved.code || 0)),
    imagine: Math.max(0, Number(saved.imagine || 0)),
    lastReachedAt: typeof saved.lastReachedAt === "number" ? saved.lastReachedAt : undefined,
    permanentlyLimited: Boolean(saved.permanentlyLimited || tier >= 4),
  };
}

export function reconcileWeeklyUsage(saved: Partial<TokenUsage> | null) {
  const usage = normalizeUsage(saved);
  const currentWeek = getMondayWeekKey();
  if (usage.permanentlyLimited || usage.tier >= 4) return { ...usage, permanentlyLimited: true, tier: 4 };
  if (usage.weekKey === currentWeek) return usage;

  const limitsByMode = {
    chat: modeLimit("chat", usage.tier),
    code: modeLimit("code", usage.tier),
    imagine: modeLimit("imagine", usage.tier),
  };
  const reached = usage.chat >= limitsByMode.chat || usage.code >= limitsByMode.code || usage.imagine >= limitsByMode.imagine;
  const nextTier = reached ? Math.min(4, usage.tier + 1) : usage.tier;

  if (nextTier >= 4) {
    return { ...usage, weekKey: currentWeek, tier: 4, permanentlyLimited: true };
  }
  return { ...usage, weekKey: currentWeek, tier: nextTier, chat: 0, code: 0, imagine: 0, lastReachedAt: reached ? Date.now() : usage.lastReachedAt };
}

export function usageRemaining(usage: TokenUsage, mode: UsageMode) {
  const key = mode === "imagine" ? "imagine" : mode;
  return Math.max(0, modeLimit(mode, usage.tier) - usage[key]);
}

export function addUsage(usage: TokenUsage, mode: UsageMode, tokens: number): TokenUsage {
  const key = mode === "imagine" ? "imagine" : mode;
  const used = usage[key] + Math.max(0, tokens);
  const reached = used >= modeLimit(mode, usage.tier);
  return {
    ...usage,
    [key]: used,
    lastReachedAt: reached ? Date.now() : usage.lastReachedAt,
  };
}

export async function saveUsageToIndexedDb(usage: TokenUsage) {
  if (typeof window === "undefined" || !("indexedDB" in window)) return;
  await new Promise<void>((resolve) => {
    const request = indexedDB.open("regieren-v3-usage", 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("limits")) db.createObjectStore("limits");
    };
    request.onerror = () => resolve();
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction("limits", "readwrite");
      transaction.objectStore("limits").put(usage, "tokenUsage");
      transaction.oncomplete = () => { db.close(); resolve(); };
      transaction.onerror = () => { db.close(); resolve(); };
    };
  });
}

export async function loadUsageFromIndexedDb(): Promise<TokenUsage | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return null;
  return new Promise((resolve) => {
    const request = indexedDB.open("regieren-v3-usage", 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("limits")) db.createObjectStore("limits");
    };
    request.onerror = () => resolve(null);
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction("limits", "readonly");
      const get = transaction.objectStore("limits").get("tokenUsage");
      get.onsuccess = () => { db.close(); resolve(normalizeUsage(get.result as Partial<TokenUsage> | null)); };
      get.onerror = () => { db.close(); resolve(null); };
    };
  });
}
