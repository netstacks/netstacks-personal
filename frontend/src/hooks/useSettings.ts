import { useState, useEffect, useCallback } from 'react';
import type { TransformPreset } from '../lib/clipTransforms';
import { DEFAULT_DISABLED_TOOLS } from '../lib/agentTools';
import type { PermissionMode } from '../lib/aiModes';
import { getPlatform } from '../utils/platform';
import { userScopedKey } from '../lib/userScope';

// AI provider type (matches api/ai.ts)
export type AiProviderType = 'anthropic' | 'openai' | 'ollama' | 'openrouter' | 'litellm' | 'custom';

export interface AppSettings {
  // Appearance
  fontSize: number;
  fontFamily: string;

  // Terminal
  // Terminal text size/face. Distinct from the UI `fontSize`/`fontFamily`
  // above: the terminal wants a monospace face and a larger default than
  // the 13 px chrome (NS-TERM-11). A per-session font still overrides these.
  'terminal.fontSize': number;
  // Monaco editors' text size.
  'editor.fontSize': number;
  // View → Zoom: steps added to the effective terminal and editor font sizes
  // (0 = Actual Size). See commands/zoom.ts.
  'view.zoomStep': number;
  'terminal.fontFamily': string;
  'terminal.defaultTheme': string;
  'terminal.copyOnSelect': boolean;
  // Middle-click pastes the clipboard (Linux/SecureCRT convention).
  'terminal.middleClickPaste': boolean;
  // Clipboard history (docs/clipboard-history-plan.md): record in-app copies
  // with provenance; unpinned clips expire after expiryHours / beyond maxClips.
  'clipboard.historyEnabled': boolean;
  // Cisco NSO integration (Settings → Integrations). Off hides the NSO
  // window, its menu entries and the AI's NSO tools.
  'integrations.nsoEnabled': boolean;
  'clipboard.expiryHours': number;
  'clipboard.maxClips': number;
  // Paste hygiene: apply the flavor's transform preset on paste; user-edited
  // preset list (empty = built-ins).
  'clipboard.autoTransform': boolean;
  'clipboard.presets': TransformPreset[];
  // SecureCRT-style confirm: pastes of at least confirmPasteLines lines open
  // the editable paste dialog instead of going straight to the terminal.
  'clipboard.confirmMultilinePaste': boolean;
  'clipboard.confirmPasteLines': number;
  // Master switch for paste hygiene + confirm dialog. Off = every paste chord
  // is a plain paste, exactly what the clipboard holds.
  'clipboard.advancedPaste': boolean;
  // Session Guard (see gaurd work.md). Standalone SSH sessions only in v1.
  // dry-run evaluates and writes trace records without ever holding a
  // command; enforce holds on WARN and asks before sending.
  'guard.enabled': boolean;
  'guard.mode': 'dry-run' | 'enforce';
  'terminal.fontWeight': string;
  // Translucent/blurred chrome, modals, popovers & AI panels (Windows/Linux;
  // macOS uses native vibrancy instead).
  'ui.glassEffects': boolean;
  // macOS: sidebar views as a source list instead of the icon activity bar.
  'ui.macSourceList': boolean;
  'terminal.lineNumbers': boolean;
  // GPU (WebGL) terminal rendering; off = xterm's DOM renderer.
  'terminal.gpuRendering': boolean;
  // Show a small popup with vendor info on hovered MAC addresses and
  // reverse-DNS results on hovered IP addresses. Same lookups the right-
  // click context menu items use.
  'terminal.hoverLookups': boolean;
  // Hover enrichment popover: master toggle, AI digest button, and the list of
  // source names the user has disabled. The popover also respects hoverLookups
  // as a master "hover info" switch.
  'terminal.enrichment.hoverEnabled': boolean;
  // ms the pointer must rest on a token before the popover opens (0 = instant).
  'terminal.enrichment.hoverDelayMs': number;
  'terminal.enrichment.aiDigestEnabled': boolean;
  'terminal.enrichment.disabledSources': string[];

  // AI Features
  'ai.inlineSuggestions': boolean;
  'ai.nextStepSuggestions': boolean;
  'ai.showThinking': boolean;
  'ai.defaultProvider': AiProviderType;
  'ai.enabledProviders': AiProviderType[];

  // AI Overlord provider/model override (null = use default)
  'ai.overlord.provider': AiProviderType | null;
  'ai.overlord.model': string | null;

  // AI Tools — per-agent-type disabled tool names. A disabled tool is neither
  // offered to nor executable by that agent type (lib/aiPermissions).
  'ai.disabledTools.autopilot': string[];
  'ai.disabledTools.overlord': string[];
  // Default-off tools already pushed into the per-mode lists above, so a
  // user's later re-enable is not undone on the next load
  'ai.disabledTools.seeded': string[];
  // Bash deny list — extra commands to block (added to built-in deny list)
  'ai.bash.deniedCommands': string[];
  // Per-agent-type permission mode: ask = approve every tool call, auto =
  // approve only calls that change state, yolo ("Go Nuts") = approve nothing.
  // Deny rules apply in every mode (lib/aiPermissions).
  'ai.permissionMode.autopilot': PermissionMode;
  'ai.permissionMode.overlord': PermissionMode;

  // AI Context Management - limit conversation history to prevent context overflow
  'ai.maxConversationMessages': number;

  // AI Live Workspace Context — proactively seed the AI with current terminal +
  // editor state each turn. Redaction is always applied by SanitizingProvider and
  // is intentionally NOT a toggle here.
  'ai.liveContext.enabled': boolean;
  'ai.liveContext.scrollbackLines': number;
  'ai.liveContext.includeEditor': boolean;

  // Per-provider model lists - user-configured models for each provider
  'ai.models.anthropic': string[];
  'ai.models.openai': string[];
  'ai.models.openrouter': string[];
  'ai.models.ollama': string[];
  'ai.models.litellm': string[];
  'ai.models.custom': string[];

  // Per-provider max tokens (0 = no limit / use provider default)
  'ai.maxTokens.anthropic': number;
  'ai.maxTokens.openai': number;
  'ai.maxTokens.openrouter': number;
  'ai.maxTokens.ollama': number;
  'ai.maxTokens.litellm': number;
  'ai.maxTokens.custom': number;
  // One-time marker: stored 4096 Anthropic caps (the old default) were raised
  // to the new default. Set so a deliberate 4096 afterwards sticks.
  'ai.maxTokens.anthropicRaised': boolean;

  // AI Agent settings
  'ai.agent.provider': AiProviderType | null; // null = use default provider
  'ai.agent.model': string | null; // null = use default model for provider
  'ai.agent.temperature': number; // 0.0 - 1.0
  'ai.agent.maxTokens': number; // Max tokens per response (0 = provider default)
  // One-time marker: the old 4096 default became 0 (provider default).
  'ai.agent.maxTokensRaised': boolean;
  'ai.agent.maxIterations': number; // Max ReAct loop iterations
  'ai.agent.systemPrompt': string; // Custom system prompt

  // Topology: allow the AI to structurally edit the active topology (add/remove/
  // move devices & connections). Off by default — the AI can always query,
  // analyze, highlight, and annotate.
  'ai.topology.allowStructuralEdits': boolean;

  // Documents: per-source auto-save targets (category + folder). Empty = use
  // the built-in defaults in lib/docSaveTargets.ts. See DocSaveSource.
  'documents.saveTargets': Partial<Record<string, { category: string; folder?: string }>>;

  // AI: show contextual "Ask AI" help buttons on confusing settings (API
  // Resources, enrichment, token matchers, integrations). Default on.
  'ai.contextualHelp.enabled': boolean;

  // Hostname display: strip domain suffixes for cleaner device labels
  'hostname.stripEnabled': boolean;
  'hostname.stripPatterns': string[];

  // App: first-run onboarding wizard completed/skipped. Default false.
  'app.setupComplete': boolean;

  // AI: user-customizable display names for the two agent modes. Consistent
  // across the UI + the mode-awareness prompt.
  'ai.modes.autopilot.name': string;
  'ai.modes.overlord.name': string;

  // AUDIT FIX (EXEC-002): `ai.allowConfigChanges` was removed in favour of
  // server-side state controlled via `enableAiConfigMode`/`disableAiConfigMode`
  // in `api/ai.ts`. Use the new `useAiConfigMode` hook instead of reading
  // this setting.

  // Detection (Phase 19)
  'detection.highlighting': boolean;

  // Command Safety (Phase 24)
  'commandSafety.enabled': boolean;

  // AUDIT FIX (REMOTE-002): `ssh.hostKeyChecking` removed. Strict host-key
  // checking is always on; per-session opt-in is the only escape hatch.
}


const ANTHROPIC_DEFAULT_MAX_TOKENS = 32000;
export const defaultSettings: AppSettings = {
  // Appearance
  // Fluent body text is 14px; macOS/Linux UI text is 13px.
  fontSize: getPlatform() === 'windows' ? 14 : 13,
  // '' = System Default: no override, the platform --font-family token applies.
  fontFamily: '',

  // Terminal
  'terminal.fontSize': 14,
  'editor.fontSize': getPlatform() === 'windows' ? 14 : 13,
  'view.zoomStep': 0,
  // '' = System Default: the platform monospace token (--font-family-mono).
  'terminal.fontFamily': '',
  'terminal.defaultTheme': 'default',
  'terminal.copyOnSelect': false,
  'terminal.middleClickPaste': true,
  'clipboard.historyEnabled': true,
  'integrations.nsoEnabled': false,
  'clipboard.expiryHours': 24,
  'clipboard.maxClips': 500,
  'clipboard.autoTransform': true,
  'clipboard.presets': [],
  'clipboard.confirmMultilinePaste': true,
  'clipboard.confirmPasteLines': 2,
  'clipboard.advancedPaste': true,
  'guard.enabled': false,
  'guard.mode': 'dry-run',
  'terminal.fontWeight': 'normal',
  'ui.glassEffects': true,
  'ui.macSourceList': true,
  'terminal.lineNumbers': false,
  'terminal.gpuRendering': true,
  'terminal.hoverLookups': true,
  'terminal.enrichment.hoverEnabled': true,
  'terminal.enrichment.hoverDelayMs': 500,
  'terminal.enrichment.aiDigestEnabled': false,
  'terminal.enrichment.disabledSources': [],

  // AI Features
  'ai.inlineSuggestions': true,
  'ai.nextStepSuggestions': true,
  'ai.showThinking': false,
  'ai.defaultProvider': 'anthropic',
  'ai.enabledProviders': ['anthropic'],

  // AI Overlord provider/model (null = use default provider)
  'ai.overlord.provider': null,
  'ai.overlord.model': null,

  // AI Tools - enabled by default except the registry's default-off tools
  'ai.disabledTools.autopilot': [...DEFAULT_DISABLED_TOOLS],
  'ai.disabledTools.overlord': ['run_bash', ...DEFAULT_DISABLED_TOOLS],
  'ai.disabledTools.seeded': [...DEFAULT_DISABLED_TOOLS],
  'ai.bash.deniedCommands': [],
  'ai.permissionMode.autopilot': 'auto',
  'ai.permissionMode.overlord': 'ask',

  // AI Context Management - 0 means unlimited
  'ai.maxConversationMessages': 20,

  // AI Live Workspace Context
  'ai.liveContext.enabled': true,
  'ai.liveContext.scrollbackLines': 200,
  'ai.liveContext.includeEditor': true,

  // Per-provider model lists - start empty, user adds their own
  'ai.models.anthropic': [],
  'ai.models.openai': [],
  'ai.models.openrouter': [],
  'ai.models.ollama': [],
  'ai.models.litellm': [],
  'ai.models.custom': [],

  // Per-provider max tokens (0 = no limit / use provider default)
  // Claude models think on every turn and that thinking counts against the
  // cap; 4096 ran out before large tool calls (create_mop) were emitted.
  'ai.maxTokens.anthropic': ANTHROPIC_DEFAULT_MAX_TOKENS,
  'ai.maxTokens.openai': 4096,
  'ai.maxTokens.openrouter': 4096,
  'ai.maxTokens.ollama': 0,
  'ai.maxTokens.litellm': 4096,
  'ai.maxTokens.custom': 4096,
  'ai.maxTokens.anthropicRaised': true,

  // AI Agent settings
  'ai.agent.provider': null,
  'ai.agent.model': null,
  'ai.agent.temperature': 0.7,
  'ai.agent.maxTokens': 0,
  'ai.agent.maxTokensRaised': true,
  'ai.agent.maxIterations': 15,
  'ai.agent.systemPrompt': 'You are a network automation assistant. You help users gather information from network devices using SSH commands. You have access to tools for querying devices and executing read-only commands. Be concise and focus on the task at hand.',
  'ai.topology.allowStructuralEdits': false,
  'documents.saveTargets': {},
  'ai.contextualHelp.enabled': true,
  'app.setupComplete': false,
  'ai.modes.autopilot.name': 'Auto Pilot',
  'ai.modes.overlord.name': 'Overlord',

  // (AUDIT FIX EXEC-002) ai.allowConfigChanges removed — see above.

  // Detection (Phase 19)
  'detection.highlighting': true,

  // Command Safety (Phase 24)
  'commandSafety.enabled': true,

  // Hostname display
  'hostname.stripEnabled': false,
  'hostname.stripPatterns': [],

  // (AUDIT FIX REMOTE-002) ssh.hostKeyChecking removed — see above.
};

/**
 * localStorage key of the settings blob. In enterprise it is a per-user cache
 * (lib/userScope) of the copy lib/userPreferences keeps on the Controller.
 */
export const STORAGE_KEY = 'netstacks-settings';

// Custom event for cross-component settings sync
export const SETTINGS_CHANGED_EVENT = 'netstacks:settingsChanged';

/** Migrate old settings keys to their renamed equivalents (Copilot -> Overlord). */
function migrateSettings(stored: Record<string, unknown>): Record<string, unknown> {
  const renames: [string, string][] = [
    ['ai.copilot.provider', 'ai.overlord.provider'],
    ['ai.copilot.model', 'ai.overlord.model'],
    ['ai.disabledTools.copilot', 'ai.disabledTools.overlord'],
  ];
  for (const [oldKey, newKey] of renames) {
    if (oldKey in stored && !(newKey in stored)) {
      stored[newKey] = stored[oldKey];
      delete stored[oldKey];
    }
  }
  // The per-toolset PROVIDER override was removed — there is one provider (the
  // default). Drop any legacy agent provider pin (and its provider-scoped model)
  // so the agent inherits the default instead of a possibly keyless provider.
  if ('ai.agent.provider' in stored && stored['ai.agent.provider']) {
    delete stored['ai.agent.provider'];
    delete stored['ai.agent.model'];
  }
  // The Anthropic output cap default went 4096 → 32000; carry users still on
  // the old default along once.
  if (stored['ai.maxTokens.anthropicRaised'] !== true) {
    if (stored['ai.maxTokens.anthropic'] === 4096) stored['ai.maxTokens.anthropic'] = ANTHROPIC_DEFAULT_MAX_TOKENS;
    stored['ai.maxTokens.anthropicRaised'] = true;
  }
  if (stored['ai.agent.maxTokensRaised'] !== true) {
    if (stored['ai.agent.maxTokens'] === 4096) stored['ai.agent.maxTokens'] = 0;
    stored['ai.agent.maxTokensRaised'] = true;
  }
  // "System Default" used to be stored as a literal font stack; it is now ''
  // so the platform --font-family token applies.
  if (stored.fontFamily === "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, sans-serif") {
    stored.fontFamily = '';
  }
  return stored;
}

/**
 * Numeric settings must never be NaN/null/Infinity — `--font-size: NaNpx`
 * breaks xterm's metrics and JSON turns NaN into `null` on the way to disk
 * (NS-SET-4). Any numeric key that isn't a finite number falls back to its
 * default. Exported for the hook's tests.
 */
export function coerceNumericSettings(settings: Record<string, unknown>): AppSettings {
  const out: Record<string, unknown> = { ...settings };
  for (const [key, def] of Object.entries(defaultSettings)) {
    if (typeof def !== 'number') continue;
    const v = out[key];
    if (typeof v !== 'number' || !Number.isFinite(v)) out[key] = def;
  }
  return out as unknown as AppSettings;
}

/**
 * Tools flagged `defaultDisabled` in the registry start off in every mode
 * (they are in the defaults above). Settings load as `{...defaults, ...stored}`,
 * so a new default-off tool would never reach users who already have a stored
 * list — seed it once per tool and remember that in `ai.disabledTools.seeded`
 * so re-enabling sticks. Exported for the hook's tests.
 */
export function seedDefaultDisabledTools(settings: AppSettings): AppSettings {
  const seeded = new Set(settings['ai.disabledTools.seeded']);
  const fresh = DEFAULT_DISABLED_TOOLS.filter((name) => !seeded.has(name));
  if (fresh.length === 0) return settings;
  const withFresh = (list: string[]) => [...list, ...fresh.filter((n) => !list.includes(n))];
  return {
    ...settings,
    'ai.disabledTools.autopilot': withFresh(settings['ai.disabledTools.autopilot']),
    'ai.disabledTools.overlord': withFresh(settings['ai.disabledTools.overlord']),
    'ai.disabledTools.seeded': [...seeded, ...fresh],
  };
}

/** A stored settings object (any age, possibly partial) as current AppSettings. */
export function normalizeSettings(stored: Record<string, unknown>): AppSettings {
  return seedDefaultDisabledTools(coerceNumericSettings({ ...defaultSettings, ...migrateSettings(stored) }));
}

/** The signed-in user's stored settings; defaults when there are none (or no user yet in enterprise). */
function loadSettings(): AppSettings {
  const key = userScopedKey(STORAGE_KEY);
  if (!key) return defaultSettings;
  try {
    const stored = localStorage.getItem(key);
    if (stored) return normalizeSettings(JSON.parse(stored));
  } catch (e) {
    console.warn('Failed to load settings:', e);
  }
  return defaultSettings;
}

function saveSettings(settings: AppSettings): void {
  try {
    globalSettings = settings; // Keep singleton in sync for getSettings() callers
    const key = userScopedKey(STORAGE_KEY);
    if (key) localStorage.setItem(key, JSON.stringify(settings));
    // Notify other hook instances. Deferred to a microtask because saveSettings
    // is called from inside a setState updater — dispatching synchronously makes
    // listeners setState during another component's render (React warns and the
    // render can break, e.g. "rendered fewer hooks").
    queueMicrotask(() =>
      window.dispatchEvent(new CustomEvent(SETTINGS_CHANGED_EVENT, { detail: settings }))
    );
  } catch (e) {
    console.warn('Failed to save settings:', e);
  }
}

export function useSettings() {
  const [settings, setSettings] = useState<AppSettings>(loadSettings);

  // Listen for settings changes from other hook instances (same window).
  useEffect(() => {
    const handleSettingsChanged = (e: Event) => {
      const customEvent = e as CustomEvent<AppSettings>;
      setSettings(customEvent.detail);
    };
    window.addEventListener(SETTINGS_CHANGED_EVENT, handleSettingsChanged);
    return () => window.removeEventListener(SETTINGS_CHANGED_EVENT, handleSettingsChanged);
  }, []);

  // Listen for storage events from OTHER windows (popouts share the
  // same WebView origin → same localStorage). Without this, editing a
  // setting in a popout left the main window showing stale state until
  // reload. The custom event above only fires within the window that
  // wrote — the browser storage event fires in every OTHER window.
  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === null || e.key !== userScopedKey(STORAGE_KEY)) return;
      if (e.newValue === null) {
        setSettings(defaultSettings);
        globalSettings = defaultSettings;
        return;
      }
      try {
        const merged = coerceNumericSettings({ ...defaultSettings, ...JSON.parse(e.newValue) });
        setSettings(merged);
        // Keep the singleton in sync for non-hook callers in this window.
        globalSettings = merged;
      } catch {
        // Corrupt incoming value — leave state alone.
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  // Save to localStorage when settings change (but don't trigger event recursively)
  const updateSetting = useCallback(<K extends keyof AppSettings>(
    key: K,
    value: AppSettings[K]
  ) => {
    setSettings(prev => {
      const newSettings = coerceNumericSettings({ ...prev, [key]: value });
      saveSettings(newSettings);
      return newSettings;
    });
  }, []);

  const resetSettings = useCallback(() => {
    setSettings(defaultSettings);
    saveSettings(defaultSettings);
  }, []);

  return {
    settings,
    updateSetting,
    resetSettings,
  };
}

// Singleton for non-hook access. Loaded on first use, not at import: which
// stored copy applies depends on the app mode and, in enterprise, the user.
let globalSettings: AppSettings | null = null;

export function getSettings(): AppSettings {
  globalSettings ??= loadSettings();
  return globalSettings;
}

export function setGlobalSettings(settings: AppSettings): void {
  globalSettings = settings;
  saveSettings(settings);
}

/** Re-read the stored settings after the signed-in user changed, and tell every hook instance. */
export function reloadSettings(): void {
  setGlobalSettings(loadSettings());
}
