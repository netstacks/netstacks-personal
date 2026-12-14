import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { copyToClipboard } from '../lib/clipboard'
import './AISidePanel.css'
import { useBinding } from '../hooks/useKeyboard'
import MarkdownViewer from './MarkdownViewer'
import ContextMenu from './ContextMenu'
import type { MenuItem } from './ContextMenu'
import { useContextMenu } from '../hooks/useContextMenu'
import { PromoteToTaskDialog } from './PromoteToTaskDialog'
import { showToast } from './Toast'
import { confirmDialog } from './ConfirmDialog'
import { getErrorMessage } from '../api/errors'
import { useAIAgent, type AgentSession, type AgentMessage, type AddSessionContextParams, type NeighborParseResult, type AddNeighborParams, type AddNeighborResult, type NetBoxImportParams, type NetBoxImportResult, type CreateMopParams, type CreateMopResult } from '../hooks/useAIAgent'
import type { TopologyAICallbacks } from '../lib/topologyAITools'
import type { LiveContextDeps } from '../lib/aiLiveContext'
import { useAgentTasks } from '../hooks/useAgentTasks'
import { listAiConversations, getAiConversation, createAiConversation, updateAiConversation, deleteAiConversation, type AiConversation, type AiConversationSummary } from '../api/aiConversations'
import { type AgentType, type PermissionMode, AGENT_TYPES, PERMISSION_MODES, PERMISSION_MODE_SETTING } from '../lib/aiModes'
import AIApprovalCard from './AIApprovalCard'
import { useModeNames } from '../hooks/useModeNames'
import type { TabProtocol } from '../api/sessions'
import type { CliFlavor } from '../api/sessions'
import type { Document, DocumentCategory } from '../api/docs'
import type { SessionContextEntry, AiProviderType } from '../api/ai'
import { hasAiApiKey, checkOllamaStatus, fetchOllamaModels, getAiStatus, getAiConfig, getAiProviderOverrides, getOllamaBaseUrl, aiNotConfiguredMessage } from '../api/ai'
import { getCurrentMode } from '../api/client'
import { useSettings } from '../hooks/useSettings'
import { loadPanelSettings, savePanelSettings } from '../api/panelSettings'
import { useMode } from '../hooks/useMode'
import { isOnboarded } from '../api/aiEngineerProfile'
import { useAssistantName } from '../stores/assistantName'
import { useQuickPrompts } from '../stores/quickPrompts'
import { NeighborParser } from '../lib/neighborParser'
import { createConnection } from '../api/topology'
import type { Device as TopologyDevice } from '../types/topology'
import type { NetBoxNeighbor } from '../api/netbox'

// Re-export for App.tsx
import { logger } from '../lib/logger'
import Tooltip from './Tooltip'
import AIActivityGroup from './AIActivityGroup'
import './AIChatMarkdown.css'
import { groupActivity } from '../lib/aiActivity'
import ModalFrame from './ModalFrame'
import { userScopedKey } from '../lib/userScope'
import { formatChatCapture, selectUncaptured } from '../lib/aiChatCapture'
export type { AgentMessage }

// localStorage pointer to the conversation to resume when the panel reopens.
const LAST_CONVO_KEY = 'netstacks.ai.panel.lastConversationId'

// The chat to resume is the signed-in user's (lib/userScope); none while
// nobody is signed in.
function readLastConversationId(): string | null {
  const key = userScopedKey(LAST_CONVO_KEY)
  return key ? localStorage.getItem(key) : null
}

function writeLastConversationId(id: string | null): void {
  const key = userScopedKey(LAST_CONVO_KEY)
  if (!key) return
  if (id) localStorage.setItem(key, id)
  else localStorage.removeItem(key)
}

// Quick Actions collapse/dismiss preferences (persist across sessions).
const QA_EXPANDED_KEY = 'netstacks.ai.quickActions.expanded'

/** Derive a short conversation title from the first user message. */
function deriveConversationTitle(messages: AgentMessage[]): string {
  const firstUser = messages.find(m => m.type === 'user')
  const c = firstUser?.content
  const text = (typeof c === 'string' ? c : '').trim().replace(/\s+/g, ' ')
  return text ? text.slice(0, 60) : 'New chat'
}

interface AISidePanelProps {
  isOpen: boolean
  /** Close the panel. When omitted (e.g. a chat tab or popout that owns its
   *  own close), the Close button is hidden rather than shown as a no-op. */
  onClose?: () => void
  /** Increment to trigger expand (for Cmd+I when collapsed) */
  expandTrigger?: number
  /** Available sessions for the AI agent - includes connection status */
  availableSessions?: Array<{
    id: string
    name: string
    connected?: boolean
    cliFlavor?: CliFlavor
    /** Saved session-definition id — the key device memory/context is stored under. */
    savedSessionId?: string
    /** `console` = OOB console tab */
    protocol?: TabProtocol
  }>
  /** Callback when command needs to be executed - runs in the terminal so user can see it */
  onExecuteCommand?: (sessionId: string, command: string) => Promise<string>
  /** Callback to get terminal output context */
  getTerminalContext?: (sessionId: string, lines?: number) => Promise<string>
  /** Live context dependencies for workspace state injection */
  liveContextDeps?: LiveContextDeps
  /** Callback to open a saved session (opens terminal tab and connects) */
  onOpenSession?: (sessionId: string) => Promise<void>
  /** Callback to open a saved session's OOB console tab */
  onOpenConsole?: (sessionId: string) => Promise<void>
  /** Callback to list documents by category */
  onListDocuments?: (category?: DocumentCategory) => Promise<Document[]>
  /** Callback to read document content by ID */
  onReadDocument?: (documentId: string, byName?: boolean) => Promise<Document | null>
  /** Callback to search documents by name/content */
  onSearchDocuments?: (query: string, category?: DocumentCategory) => Promise<Document[]>
  /** Callback to save/create a document */
  onSaveDocument?: (path: string, content: string, category?: DocumentCategory, mode?: 'overwrite' | 'append', sessionId?: string) => Promise<{ id: string; name: string }>
  /** Initial messages to continue a conversation from popup/floating chat */
  initialMessages?: AgentMessage[]
  /** Callback to add session context (tribal knowledge) */
  onAddSessionContext?: (sessionId: string, params: AddSessionContextParams) => Promise<{ id: string }>
  /** Callback to list session context entries */
  onListSessionContext?: (sessionId: string) => Promise<SessionContextEntry[]>
  /** Default pinned state from settings */
  defaultPinned?: boolean
  /** Topology context for neighbor discovery (Phase 22) */
  topologyContext?: {
    topologyId: string
    devices: TopologyDevice[]
    onRefresh: () => void
  }
  /** NetBox topology callbacks (Phase 22) */
  onNetBoxGetNeighbors?: (sourceId: string, deviceId: number) => Promise<NetBoxNeighbor[]>
  onNetBoxImportTopology?: (params: NetBoxImportParams) => Promise<NetBoxImportResult>
  /** Callback when AI updates a topology device - triggers refresh */
  onTopologyDeviceUpdated?: (topologyId: string) => void
  /** Topology AI tool callbacks for the active topology (query/analyze/modify). */
  topologyCallbacks?: TopologyAICallbacks
  /** MOP creation callback */
  onCreateMop?: (params: CreateMopParams) => Promise<CreateMopResult>
  /** External prompt to send (e.g., from AI Discover button) - increment counter to re-trigger same prompt */
  externalPrompt?: { prompt: string; counter: number }
  // Troubleshooting session capture (Phase 26)
  /** Callback to capture AI chat messages for troubleshooting session */
  onTroubleshootingCapture?: (type: 'ai-chat', content: string) => void
  /** Whether troubleshooting session is active */
  isTroubleshootingActive?: boolean
  /** Whether to capture AI conversations (from session settings) */
  captureAIConversations?: boolean
  /** Callback when collapsed state changes */
  onCollapsedChange?: (collapsed: boolean) => void
  /** Currently focused session ID (from active terminal tab) — auto-tracks active tab */
  focusedSessionId?: string
  /** Currently focused session name (for display/context) */
  focusedSessionName?: string
  /** Script overlord context - when a script tab is active */
  scriptContext?: {
    name: string
    getContent: () => string
    onApplyCode: (code: string) => void
  }
  /** UI navigation callbacks for AI tools */
  onNavigateToBackup?: (deviceId: string, deviceName: string, searchText?: string) => void
  onNavigateToDevice?: (deviceId: string, deviceName: string) => void
  onOpenTerminalSession?: (deviceName: string) => void
  onNavigateToMop?: (mopId: string, mopName: string) => void
  onNavigateToTopology?: (topologyName: string) => void
  onNavigateToSettings?: (tab?: string) => void
  /** Render surface: 'panel' (docked side panel) or 'tab' (full-window chat,
   *  no side-panel chrome — used by the chat-session tab). */
  variant?: 'panel' | 'tab'
  /** Maximize the side panel into a full chat-session tab. */
  onOpenAsTab?: () => void
  /** Pop the chat tab out into its own window (tab variant only). */
  onPopOut?: () => void
  /** Dock the chat tab back into the side panel (tab variant only). */
  onDockToPanel?: () => void
  /** Report this chat's first user prompt (for the tab's hover tooltip). */
  onPromptCapture?: (prompt: string) => void
  /** Open the Quick Prompts editor (Settings → Prompts). */
  onManagePrompts?: () => void
  /** Right-edge dock slot the collapsed panel's tab renders into (panel variant). */
  edgeTabTarget?: HTMLElement | null
}

type AgentState = 'idle' | 'thinking' | 'executing' | 'waiting_approval' | 'error'

interface DisplayMessage {
  id: string
  type: 'user' | 'agent' | 'reasoning' | 'command-request' | 'command-result' | 'error' | 'system'
  content: string
  timestamp: Date
  command?: string
  sessionId?: string
  sessionName?: string
  output?: string
  /** Non-zero = the tool call failed (NS-AI-37). */
  exitCode?: number
}

const PANEL_WIDTH_KEY = 'netstacks-ai-panel-width'
const PANEL_MIN_WIDTH = 320
/** The panel may take all but this much of the window (the terminal keeps the rest). */
const PANEL_MIN_REMAINDER = 360
const panelMaxWidth = () => Math.max(PANEL_MIN_WIDTH, window.innerWidth - PANEL_MIN_REMAINDER)

const STATE_LABELS: Record<AgentState, string> = {
  idle: 'Ready',
  thinking: 'Analyzing...',
  executing: 'Running...',
  waiting_approval: 'Needs Approval',
  error: 'Error',
}


const SCRIPT_QUICK_ACTIONS = [
  { id: 'explain', label: 'Explain Script', icon: 'info', prompt: 'Explain what this script does, step by step' },
  { id: 'improve', label: 'Improve Script', icon: 'star', prompt: 'Suggest improvements to this script for better reliability and readability' },
  { id: 'fix', label: 'Fix / Harden', icon: 'shield', prompt: 'Add proper error handling, input validation, and make this script production-ready' },
  { id: 'add-comments', label: 'Add Comments', icon: 'comment', prompt: 'Add clear, helpful comments to this script' },
]

const AISidePanel = ({
  isOpen,
  onClose,
  expandTrigger,
  availableSessions = [],
  onExecuteCommand,
  getTerminalContext,
  liveContextDeps,
  onOpenSession,
  onOpenConsole,
  onListDocuments,
  onReadDocument,
  onSearchDocuments,
  onSaveDocument,
  initialMessages,
  onAddSessionContext,
  onListSessionContext,
  defaultPinned = true,
  topologyContext,
  onNetBoxGetNeighbors,
  onNetBoxImportTopology,
  onTopologyDeviceUpdated,
  topologyCallbacks,
  onCreateMop,
  externalPrompt,
  onTroubleshootingCapture,
  isTroubleshootingActive,
  captureAIConversations,
  onCollapsedChange,
  focusedSessionId,
  focusedSessionName: _focusedSessionName,
  scriptContext,
  onNavigateToBackup,
  onNavigateToDevice,
  onOpenTerminalSession,
  onNavigateToMop,
  onNavigateToTopology,
  onNavigateToSettings,
  variant = 'panel',
  onOpenAsTab,
  onPopOut,
  onDockToPanel,
  onPromptCapture,
  onManagePrompts,
  edgeTabTarget,
}: AISidePanelProps) => {
  const aiChatBinding = useBinding('aiChat')
  // Full-window chat-session tab vs docked side panel.
  const isTab = variant === 'tab'
  const assistantName = useAssistantName()
  // Panel state
  const [width, setWidth] = useState(() => {
    const stored = Number(localStorage.getItem(PANEL_WIDTH_KEY))
    return stored >= PANEL_MIN_WIDTH ? stored : 380
  })
  useEffect(() => { localStorage.setItem(PANEL_WIDTH_KEY, String(width)) }, [width])
  const [isResizing, setIsResizing] = useState(false)
  const [isCollapsed, setIsCollapsed] = useState(false)
  const [isPinned, setIsPinned] = useState(defaultPinned)

  // Quick Actions: default to the compact inset chip; expand shows the grid,
  // collapse returns to the chip (persisted).
  const [quickActionsExpanded, setQuickActionsExpanded] = useState(() => {
    try { return localStorage.getItem(QA_EXPANDED_KEY) === '1' } catch { return false }
  })
  const toggleQuickActions = useCallback(() => {
    setQuickActionsExpanded(v => {
      const next = !v
      try { localStorage.setItem(QA_EXPANDED_KEY, next ? '1' : '0') } catch { /* ignore */ }
      return next
    })
  }, [])

  // Favorited Quick Prompts pinned to the chat top (shared, reactive store —
  // updates the moment you edit prompts in Settings). Only favorites show here.
  const favoritePrompts = useQuickPrompts().filter(p => p.is_favorite)

  // Notify parent of collapsed state changes (skip initial mount)
  const prevCollapsed = useRef(isCollapsed)
  useEffect(() => {
    if (prevCollapsed.current !== isCollapsed) {
      prevCollapsed.current = isCollapsed
      onCollapsedChange?.(isCollapsed)
    }
  }, [isCollapsed, onCollapsedChange])

  // Unified AI state
  const [input, setInput] = useState('')
  // Large-prompt editor (the expand icon opens it; a movable, resizable dialog).
  const [promptEditorOpen, setPromptEditorOpen] = useState(false)
  const openPromptEditor = () => setPromptEditorOpen(true)
  const [chosenSession, setSelectedSession] = useState<string>('')
  // Until a session is chosen (or focus picks one), default to the first.
  const selectedSession = chosenSession || availableSessions[0]?.id || ''
  const [agentType, setAgentType] = useState<AgentType>('autopilot')
  const modeNames = useModeNames()

  // Get default provider from settings
  const { settings: appSettings, updateSetting } = useSettings()
  // The picker shows and edits the agent type's permission-mode setting
  // (the same one Settings → AI edits); useAIAgent reads it from there.
  const permissionMode = appSettings[PERMISSION_MODE_SETTING[agentType]]

  // Provider/Model selection (two separate dropdowns)
  const [selectedProvider, setSelectedProvider] = useState<AiProviderType>('anthropic')
  const [availableModels, setAvailableModels] = useState<{ value: string; label: string }[]>([])
  // Per-chat model override. Empty (or no longer offered by the provider) =
  // the provider's first configured model, which is its default.
  const [modelOverride, setModelOverride] = useState('')
  const selectedModel = availableModels.some(m => m.value === modelOverride)
    ? modelOverride
    : (availableModels[0]?.value ?? '')
  const [providerConfigured, setProviderConfigured] = useState<Record<AiProviderType, boolean>>({
    anthropic: false,
    openai: false,
    openrouter: false,
    ollama: false,
    litellm: false,
    custom: false,
  })
  const anyProviderConfigured = Object.values(providerConfigured).some(Boolean)

  // AI Engineer onboarding detection (standalone mode only)
  const [onboardingNeeded, setOnboardingNeeded] = useState(false)
  const { isEnterprise } = useMode()

  // Re-check onboarding when panel becomes visible (catches profile changes from settings)
  useEffect(() => {
    if (isEnterprise) return
    isOnboarded().then(completed => {
      setOnboardingNeeded(!completed)
    })
  }, [isEnterprise, isOpen])

  // Promote to task dialog state
  const [showPromoteDialog, setShowPromoteDialog] = useState(false)
  const { createTask } = useAgentTasks()
  const msgContextMenu = useContextMenu()

  // Convert availableSessions to AgentSession format
  const agentSessions: AgentSession[] = useMemo(() =>
    availableSessions.map(s => ({
      id: s.id,
      name: s.name,
      connected: s.connected ?? true,
      cliFlavor: s.cliFlavor,
      savedSessionId: s.savedSessionId,
      protocol: s.protocol,
    })),
    [availableSessions]
  )

  // Neighbor discovery callback (Phase 22)
  // Runs CDP or LLDP command, parses output, returns neighbor info
  const handleDiscoverNeighbors = useCallback(async (
    sessionId: string,
    protocol: 'cdp' | 'lldp' | 'auto'
  ): Promise<NeighborParseResult> => {
    if (!onExecuteCommand) {
      throw new Error('Command execution not available')
    }

    // Look up session to get CLI flavor
    const session = availableSessions.find(s => s.id === sessionId)
    const cliFlavor = session?.cliFlavor || 'auto'

    // Disable paging based on device type
    // Different vendors use different commands to disable terminal paging
    // For 'auto' mode, we skip paging commands and rely on | no-more pipe instead
    // to avoid sending wrong commands that clutter the terminal
    if (cliFlavor !== 'auto') {
      try {
        switch (cliFlavor) {
          case 'cisco-ios':
          case 'cisco-ios-xr':
          case 'cisco-nxos':
          case 'arista':
            // Cisco IOS / IOS-XR / NX-OS and Arista EOS all use this command
            await onExecuteCommand(sessionId, 'terminal length 0')
            break
          case 'juniper':
            // Juniper uses screen-length in operational mode
            await onExecuteCommand(sessionId, 'set cli screen-length 0')
            break
          case 'paloalto':
            // Palo Alto PAN-OS
            await onExecuteCommand(sessionId, 'set cli pager off')
            break
          case 'fortinet':
            // Fortinet FortiOS - disable output paging
            await onExecuteCommand(sessionId, 'config system console')
            await onExecuteCommand(sessionId, 'set output standard')
            await onExecuteCommand(sessionId, 'end')
            break
        }
      } catch {
        // Ignore paging command errors - device may already have paging disabled
      }
    }

    // Helper to append no-more pipe for commands.
    // Junos uses `| no-more` to suppress paging. Cisco IOS / IOS-XR /
    // NX-OS / Arista treat that as a syntax error ("% Invalid input
    // detected at '^' marker"). So only append it when we *know* the
    // flavor is Juniper. For 'auto', do nothing — let the AI probe and
    // call set_session_cli_flavor first; sending Junos syntax to an
    // unknown device is worse than no-pager-disable.
    const addNoPager = (cmd: string): string => {
      if (cliFlavor === 'juniper') {
        return `${cmd} | no-more`
      }
      if (cliFlavor === 'fortinet') {
        return `${cmd} | grep -v "^--More--"`
      }
      return cmd
    }

    // Determine command based on protocol
    let output = ''
    let detectedProtocol: 'cdp' | 'lldp' = 'cdp'

    if (protocol === 'auto' || protocol === 'cdp') {
      try {
        output = await onExecuteCommand(sessionId, addNoPager('show cdp neighbors detail'))
        if (NeighborParser.isCdpOutput(output)) {
          detectedProtocol = 'cdp'
        } else if (protocol === 'auto') {
          // CDP didn't work, try LLDP
          output = await onExecuteCommand(sessionId, addNoPager('show lldp neighbors detail'))
          detectedProtocol = 'lldp'
        }
      } catch {
        if (protocol === 'auto') {
          // Try LLDP as fallback
          output = await onExecuteCommand(sessionId, addNoPager('show lldp neighbors detail'))
          detectedProtocol = 'lldp'
        } else {
          throw new Error('CDP command failed')
        }
      }
    } else if (protocol === 'lldp') {
      output = await onExecuteCommand(sessionId, addNoPager('show lldp neighbors detail'))
      detectedProtocol = 'lldp'
    }

    // Parse the output
    const parseResult = NeighborParser.parse(output)

    return {
      protocol: detectedProtocol,
      neighbors: parseResult.neighbors,
      deviceName: parseResult.deviceName,
    }
  }, [onExecuteCommand, availableSessions])

  // Add neighbor to topology callback (Phase 22)
  // NOTE: This only creates connections between existing devices on the map.
  // If a neighbor is discovered that's not on the map, we report it but don't add it.
  const handleAddNeighborToTopology = useCallback(async (
    params: AddNeighborParams
  ): Promise<AddNeighborResult> => {
    if (!topologyContext) {
      throw new Error('No topology context available')
    }

    // Check if neighbor device already exists on the map
    // Try to match by name (case-insensitive) or by IP
    const existingDevice = topologyContext.devices.find(d => {
      const nameMatch = d.name.toLowerCase() === params.neighbor_name.toLowerCase()
      const ipMatch = params.neighbor_ip && d.primaryIp === params.neighbor_ip
      return nameMatch || ipMatch
    })

    if (!existingDevice) {
      // Device not on the map - report this but don't add it
      throw new Error(
        `Neighbor "${params.neighbor_name}"${params.neighbor_ip ? ` (${params.neighbor_ip})` : ''} ` +
        `is not on this topology map. Only devices with active SSH sessions can be shown.`
      )
    }

    // Create connection between source and existing neighbor
    const connection = await createConnection(topologyContext.topologyId, {
      source_device_id: params.source_device_id,
      target_device_id: existingDevice.id,
      source_interface: params.local_interface,
      target_interface: params.remote_interface,
    })

    // Refresh topology to show new connection
    topologyContext.onRefresh()

    return {
      deviceId: existingDevice.id,
      connectionId: connection.id,
    }
  }, [topologyContext])

  // DB-backed chat history. `seed` drives the agent hook's initial messages;
  // `conversationId` is the row we save into (null = unsaved/new chat).
  const [seed, setSeed] = useState<AgentMessage[] | undefined>(
    initialMessages && initialMessages.length ? initialMessages : undefined
  )
  const [conversationId, setConversationIdState] = useState<string | null>(null)
  // Ref mirrors of the id + the in-flight create so the debounced save effect
  // (an async closure) always sees the CURRENT id and never issues a second
  // POST while the first is still pending — that produced duplicate DB rows.
  const conversationIdRef = useRef<string | null>(null)
  const createInFlightRef = useRef<Promise<AiConversation> | null>(null)
  // Bumped whenever the panel switches chats; a create that resolves for an
  // older generation must not adopt its id into the new chat.
  const chatGenRef = useRef(0)
  const setConversationId = useCallback((id: string | null) => {
    conversationIdRef.current = id
    setConversationIdState(id)
  }, [])
  const switchChat = useCallback((id: string | null) => {
    chatGenRef.current += 1
    createInFlightRef.current = null
    setConversationId(id)
  }, [setConversationId])
  const [showHistory, setShowHistory] = useState(false)
  const [conversations, setConversations] = useState<AiConversationSummary[]>([])
  const [historyError, setHistoryError] = useState<string | null>(null)
  // Autosave failures are reported once per outage, not on every debounce tick.
  const saveFailedRef = useRef(false)
  // Troubleshooting capture state (see the capture effect below), declared
  // here because the chat-switch handlers mark swapped-in history as seen.
  const capturedIdsRef = useRef<Set<string>>(new Set())
  const capturingRef = useRef(false)
  // The messages of a conversation swapped into the panel are history, not
  // new chat — never capture them.
  const markChatCaptured = useCallback((messages: AgentMessage[] | undefined) => {
    if (!capturingRef.current) return
    for (const m of messages ?? []) capturedIdsRef.current.add(m.id)
  }, [])


  // Use the unified AI agent hook
  const {
    messages: agentMessages,
    agentState,
    pendingCommands,
    sendMessage,
    approveCommands,
    rejectCommands,
    decideCommands,
    stopAgent,
    clearMessages,
    tokenUsage,
    resetTokenUsage,
    queueMessage,
    queuedMessage,
    clearQueuedMessage,
  } = useAIAgent({
    sessions: agentSessions,
    onExecuteCommand,
    getTerminalContext,
    liveContextDeps,
    onOpenSession,
    onOpenConsole,
    // Pass selected provider/model to the hook
    provider: selectedProvider,
    model: selectedModel,
    // Setup interview only while a profile is still missing (NS-AI-33)
    onboardingMode: onboardingNeeded && !isEnterprise,
    onListDocuments,
    onReadDocument,
    onSearchDocuments,
    onSaveDocument,
    initialMessages: seed,
    // Session context callbacks (Phase 14)
    onAddSessionContext,
    onListSessionContext,
    // Neighbor discovery callbacks (Phase 22)
    onDiscoverNeighbors: topologyContext ? handleDiscoverNeighbors : undefined,
    onAddNeighborToTopology: topologyContext ? handleAddNeighborToTopology : undefined,
    // NetBox topology callbacks (Phase 22)
    onNetBoxGetNeighbors,
    onNetBoxImportTopology,
    // NetStacksCrawler topology callbacks (Phase 22)
    // MOP creation callback
    onCreateMop,
    // Topology refresh callback
    onTopologyDeviceUpdated,
    // Topology AI tools for the active topology (Phase 27-07)
    topologyCallbacks,
    // Active session context — tells the AI which session is focused
    activeSessionId: selectedSession,
    activeSessionName: availableSessions.find(s => s.id === selectedSession)?.name,
    // Device memory/context are keyed on the SAVED session id, not the runtime
    // tab id used as activeSessionId here.
    activeMemorySessionId: availableSessions.find(s => s.id === selectedSession)?.savedSessionId,
    // Script overlord context
    scriptContext: scriptContext ? { name: scriptContext.name, getContent: scriptContext.getContent } : undefined,
    // Agent type for system prompt and tool filtering
    agentType,
    // UI navigation callbacks
    onNavigateToBackup,
    onNavigateToDevice,
    onOpenTerminalSession,
    onNavigateToMop,
    onNavigateToTopology,
    onNavigateToSettings,
    // Stream responses everywhere — side panel, tab, all surfaces. (Previously
    // gated to overlay-only for no good reason; streaming is the better default.)
    streaming: true,
  })

  // Resume the most recent conversation on first mount (unless a continue-in-
  // panel seed was provided). Loads its messages into the agent hook via `seed`.
  useEffect(() => {
    if (initialMessages && initialMessages.length) return
    const lastId = readLastConversationId()
    if (!lastId) return
    getAiConversation(lastId)
      .then(conv => { markChatCaptured(conv.messages); setSeed(conv.messages); switchChat(conv.id) })
      .catch(() => writeLastConversationId(null))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Continue-in-panel hand-off (after mount): seed from the prop as a new
  // convo. State is swapped during render; the chat-switch refs after commit.
  const [handedOffMessages, setHandedOffMessages] = useState(initialMessages)
  if (initialMessages !== handedOffMessages) {
    setHandedOffMessages(initialMessages)
    if (initialMessages && initialMessages.length) {
      setSeed(initialMessages)
      setConversationIdState(null)
    }
  }
  const continueHandledRef = useRef(false)
  useEffect(() => {
    if (!continueHandledRef.current) { continueHandledRef.current = true; return }
    if (initialMessages && initialMessages.length) {
      markChatCaptured(initialMessages)
      // switchChat(null) minus the id state, already cleared above.
      chatGenRef.current += 1
      createInFlightRef.current = null
      conversationIdRef.current = null
    }
  }, [initialMessages, markChatCaptured])

  // Save the conversation (create on first message, update thereafter).
  // Debounced so streaming token updates don't thrash the DB. Failures are
  // swallowed so persistence can never break the chat.
  useEffect(() => {
    if (agentMessages.length === 0) return
    const t = setTimeout(async () => {
      const title = deriveConversationTitle(agentMessages)
      const gen = chatGenRef.current
      try {
        if (!conversationIdRef.current && !createInFlightRef.current) {
          // First save of a new chat: exactly one POST. Later saves that fire
          // while it's pending await it below instead of creating again.
          const pending = createAiConversation({ messages: agentMessages, title, agent_type: agentType })
          createInFlightRef.current = pending
          try {
            const created = await pending
            if (chatGenRef.current !== gen) return // user switched chats meanwhile
            setConversationId(created.id)
            writeLastConversationId(created.id)
            saveFailedRef.current = false
          } finally {
            if (createInFlightRef.current === pending) createInFlightRef.current = null
          }
          return
        }
        if (!conversationIdRef.current && createInFlightRef.current) {
          await createInFlightRef.current
          if (chatGenRef.current !== gen) return
        }
        const id = conversationIdRef.current
        if (!id) return
        await updateAiConversation(id, { messages: agentMessages, title })
        saveFailedRef.current = false
      } catch (err) {
        // Persistence must never break the chat, but tell the user once.
        if (!saveFailedRef.current) {
          saveFailedRef.current = true
          showToast(`Chat not saved to history: ${getErrorMessage(err, 'save failed')}`, 'warning')
        }
      }
    }, 700)
    return () => clearTimeout(t)
  }, [agentMessages, agentType, setConversationId])

  const handleNewChat = useCallback(() => {
    // Abort any in-flight turn first so its reply can't land in (and be
    // saved under) the new chat.
    stopAgent()
    clearMessages()
    setSeed(undefined)
    setModelOverride('')
    switchChat(null)
    setShowHistory(false)
    writeLastConversationId(null)
  }, [clearMessages, stopAgent, switchChat, setModelOverride])

  const loadHistory = useCallback(async () => {
    try {
      setConversations(await listAiConversations())
      setHistoryError(null)
    } catch (err) {
      setConversations([])
      setHistoryError(getErrorMessage(err, 'Could not load chat history'))
    }
  }, [])

  const handleToggleHistory = useCallback(async () => {
    if (!showHistory) await loadHistory()
    setShowHistory(v => !v)
  }, [showHistory, loadHistory])

  const handleLoadConversation = useCallback(async (id: string) => {
    try {
      const conv = await getAiConversation(id)
      // Stop the in-flight turn BEFORE swapping ids, otherwise its streamed
      // reply is appended to the loaded conversation and saved under its id.
      stopAgent()
      markChatCaptured(conv.messages)
      setSeed(conv.messages)
      setModelOverride('')
      switchChat(conv.id)
      writeLastConversationId(conv.id)
      setShowHistory(false)
    } catch (err) {
      showToast(getErrorMessage(err, 'Failed to load conversation'), 'error')
    }
  }, [stopAgent, switchChat, markChatCaptured, setModelOverride])

  const handleDeleteConversation = useCallback(async (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    const target = conversations.find(c => c.id === id)
    const ok = await confirmDialog({
      title: 'Delete conversation?',
      body: `Delete "${target?.title || 'Untitled'}" from chat history? This cannot be undone.`,
      confirmLabel: 'Delete',
      destructive: true,
    })
    if (!ok) return
    try {
      await deleteAiConversation(id)
      setConversations(prev => prev.filter(c => c.id !== id))
      if (id === conversationId) handleNewChat()
    } catch (err) {
      showToast(getErrorMessage(err, 'Failed to delete conversation'), 'error')
    }
  }, [conversations, conversationId, handleNewChat])

  // Convert agent messages to DisplayMessage format for display
  const displayMessages: DisplayMessage[] = useMemo(() => {
    if (agentMessages.length === 0) {
      return [{
        id: 'system-welcome',
        type: 'system',
        content: !anyProviderConfigured
          ? (isEnterprise
            ? aiNotConfiguredMessage()
            : 'No AI provider is configured yet. Open Settings → AI (Ctrl+,) to add a provider and model, then come back here.')
          : onboardingNeeded
            ? 'Welcome! I\'d like to get to know how you work so I can be more helpful. Type "hi" or anything to start a quick setup conversation.'
            : `${assistantName} ready. Ask a question or use a quick action below.`,
        timestamp: new Date(),
      }]
    }

    return agentMessages.map((msg): DisplayMessage => {
      // Direct type mappings; all others become 'agent'
      const type: DisplayMessage['type'] =
        msg.type === 'user' ? 'user' :
        msg.type === 'command-result' ? 'command-result' :
        msg.type === 'reasoning' ? 'reasoning' :
        msg.type === 'error' ? 'error' :
        'agent'

      return {
        id: msg.id,
        type,
        content: msg.content,
        timestamp: msg.timestamp,
        command: msg.command,
        sessionId: msg.sessionId,
        sessionName: msg.sessionName,
        output: msg.output,
        exitCode: msg.exitCode,
      }
    })
  }, [agentMessages, onboardingNeeded, assistantName, anyProviderConfigured, isEnterprise])

  // Report the chat's first user prompt once, so the host can show it on the
  // tab's hover tooltip (helps tell many chat tabs apart).
  const promptReportedRef = useRef(false)
  useEffect(() => {
    if (promptReportedRef.current || !onPromptCapture) return
    const firstUser = agentMessages.find(m => m.type === 'user')
    const text = firstUser?.content?.trim()
    if (text) {
      promptReportedRef.current = true
      onPromptCapture(text)
    }
  }, [agentMessages, onPromptCapture])

  // Refs
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const messagesRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  // Auto-size the input to its content (within reason — caps at ~9 lines, then
  // scrolls). The panel stays mounted while closed/collapsed at zero width,
  // where the placeholder wraps into many lines and scrollHeight balloons —
  // so a hidden box is never measured, and the size is recomputed when the
  // panel becomes visible or its width changes, not only when the text does.
  const resizeInput = useCallback(() => {
    const el = inputRef.current
    if (!el || el.clientWidth === 0) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(180, el.scrollHeight)}px`
  }, [])
  const panelVisible = isOpen && !isCollapsed
  useEffect(() => {
    resizeInput()
  }, [input, panelVisible, resizeInput])
  useEffect(() => {
    const el = inputRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let lastWidth = el.clientWidth
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === lastWidth) return
      lastWidth = el.clientWidth
      resizeInput()
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [resizeInput])

  // Update isPinned when default setting changes
  const [prevDefaultPinned, setPrevDefaultPinned] = useState(defaultPinned)
  if (defaultPinned !== prevDefaultPinned) {
    setPrevDefaultPinned(defaultPinned)
    setIsPinned(defaultPinned)
  }

  // Auto-track focused tab — when user switches terminal tabs, select that
  // session (once it appears in the list).
  const [trackedFocusId, setTrackedFocusId] = useState<string | undefined>(undefined)
  if (focusedSessionId !== trackedFocusId && (!focusedSessionId || availableSessions.some(s => s.id === focusedSessionId))) {
    setTrackedFocusId(focusedSessionId)
    if (focusedSessionId) setSelectedSession(focusedSessionId)
  }

  // Load AI provider configuration on mount
  useEffect(() => {
    const loadProviderConfig = async () => {
      try {
        const enabledProviders: AiProviderType[] = appSettings['ai.enabledProviders'] || ['anthropic']
        const isEnabled = (type: AiProviderType) => enabledProviders.includes(type)

        let configured: Record<AiProviderType, boolean>

        if (getCurrentMode() === 'enterprise') {
          // Enterprise mode: query Controller for centrally configured providers
          const status = await getAiStatus()
          const providerTypes = new Set(status.providers.map(p => p.type))
          configured = {
            anthropic: providerTypes.has('anthropic'),
            openai: providerTypes.has('openai'),
            openrouter: providerTypes.has('openrouter'),
            ollama: providerTypes.has('ollama'),
            litellm: providerTypes.has('litellm'),
            custom: providerTypes.has('custom'),
          }
        } else {
          // Personal mode: check vault for API keys (only for enabled
          // providers). allSettled so one provider's vault error doesn't
          // hide the other's available key — treat any rejection as "no
          // key" rather than blanking both.
          const [anthropicRes, openaiRes] = await Promise.allSettled([
            isEnabled('anthropic') ? hasAiApiKey('anthropic') : Promise.resolve(false),
            isEnabled('openai') ? hasAiApiKey('openai') : Promise.resolve(false),
          ])
          const hasAnthropic = anthropicRes.status === 'fulfilled' ? anthropicRes.value : false
          const hasOpenAI = openaiRes.status === 'fulfilled' ? openaiRes.value : false

          // Check Ollama only if enabled
          let ollamaRunning = false
          if (isEnabled('ollama')) {
            try {
              // Use the configured endpoint (Settings → AI → Ollama base URL);
              // a remote Ollama must not be treated as unconfigured.
              const ollamaUrl = await getOllamaBaseUrl()
              const status = await checkOllamaStatus(ollamaUrl)
              ollamaRunning = status.running
            } catch {
              // Ollama not available
            }
          }

          // Check custom provider: has API key OR uses OAuth2 auth
          let customConfigured = false
          if (isEnabled('custom')) {
            const hasKey = await hasAiApiKey('custom')
            if (hasKey) {
              customConfigured = true
            } else {
              // No static key: OAuth2 and endpoint-only custom providers are
              // still configured. `ai.provider_config` only describes the
              // ACTIVE provider, so also read the custom provider's own
              // stored endpoint from ai.provider_overrides — otherwise a
              // non-default custom provider always read as unconfigured.
              const [cfgRes, overridesRes] = await Promise.allSettled([getAiConfig(), getAiProviderOverrides()])
              const cfg = cfgRes.status === 'fulfilled' ? cfgRes.value : null
              const overrides = overridesRes.status === 'fulfilled' ? overridesRes.value : null
              const activeOauth2 = cfg?.provider === 'custom' && cfg.auth_mode === 'oauth2'
              const hasOwnEndpoint = Boolean(overrides?.base_urls?.custom?.trim())
              customConfigured = activeOauth2 || hasOwnEndpoint
            }
          }

          configured = {
            anthropic: isEnabled('anthropic') && hasAnthropic,
            openai: isEnabled('openai') && hasOpenAI,
            openrouter: isEnabled('openrouter') && await hasAiApiKey('openrouter'),
            ollama: isEnabled('ollama') && ollamaRunning,
            litellm: isEnabled('litellm'), // LiteLLM doesn't need API key
            custom: customConfigured,
          }
        }
        setProviderConfigured(configured)

        // Use default provider from settings, or first configured provider
        const defaultProvider = appSettings['ai.defaultProvider']
        let initialProvider: AiProviderType = defaultProvider

        // If default provider isn't configured, fall back to first configured one
        if (!configured[defaultProvider]) {
          if (configured.anthropic) initialProvider = 'anthropic'
          else if (configured.openai) initialProvider = 'openai'
          else if (configured.openrouter) initialProvider = 'openrouter'
          else if (configured.ollama) initialProvider = 'ollama'
          else if (configured.litellm) initialProvider = 'litellm'
          else if (configured.custom) initialProvider = 'custom'
        }

        // Its model list is loaded by the effect below.
        setSelectedProvider(initialProvider)
      } catch (err) {
        console.error('Failed to load AI provider config:', err)
      }
    }
    loadProviderConfig()
  }, [appSettings])

  // Update available models when provider changes. The selected model is
  // derived from this list (selectedModel), so it always stays valid.
  useEffect(() => {
    let cancelled = false
    const updateModels = async () => {
      // Helper to get models from settings
      const getModelsFromSettings = (provider: AiProviderType): { value: string; label: string }[] => {
        const key = `ai.models.${provider}` as keyof typeof appSettings
        const modelList = (appSettings[key] as string[]) || []
        return modelList.map(m => ({ value: m, label: m }))
      }

      const enabledProviders: AiProviderType[] = appSettings['ai.enabledProviders'] || ['anthropic']
      let models: { value: string; label: string }[] = []
      if (selectedProvider === 'ollama' && enabledProviders.includes('ollama')) {
        try {
          const fetched = await fetchOllamaModels(await getOllamaBaseUrl())
          // For Ollama, use fetched models, fall back to configured models in settings
          models = fetched.length > 0 ? fetched : getModelsFromSettings('ollama')
        } catch {
          models = getModelsFromSettings('ollama')
        }
      } else if (selectedProvider === 'custom') {
        // Custom provider: get model from backend config
        try {
          const cfg = await getAiConfig()
          if (cfg?.provider === 'custom' && cfg.model) {
            models = [{ value: cfg.model, label: cfg.model }]
          }
        } catch { /* ignore */ }
      } else {
        models = getModelsFromSettings(selectedProvider)
      }

      if (!cancelled) setAvailableModels(models)
    }
    void updateModels()
    return () => { cancelled = true }
  }, [selectedProvider, appSettings]) // Re-run when provider or settings change

  // Focus input when opened
  useEffect(() => {
    if (isOpen && !isCollapsed) {
      setTimeout(() => {
        inputRef.current?.focus()
      }, 100)
    }
  }, [isOpen, isCollapsed])

  // Expand when trigger changes (Cmd+I pressed)
  const [handledExpandTrigger, setHandledExpandTrigger] = useState<number | undefined>(undefined)
  if (isOpen && expandTrigger && expandTrigger !== handledExpandTrigger) {
    setHandledExpandTrigger(expandTrigger)
    setIsCollapsed(false)
  }
  useEffect(() => {
    if (!isOpen || !expandTrigger) return
    const t = setTimeout(() => {
      inputRef.current?.focus()
    }, 100)
    return () => clearTimeout(t)
  }, [expandTrigger, isOpen])

  // ESC to collapse, click outside to auto-collapse when unpinned (docked only)
  useEffect(() => {
    if (!isOpen || isCollapsed || isTab) return

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsCollapsed(true)
      }
    }

    const handleClickOutside = (e: MouseEvent) => {
      if (!isPinned && panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setIsCollapsed(true)
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    document.addEventListener('mousedown', handleClickOutside)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [isOpen, isCollapsed, isPinned, isTab])

  // Scroll to bottom on new messages
  useEffect(() => {
    if (messagesRef.current) {
      // Defer scroll until after paint so scrollHeight reflects the new message
      requestAnimationFrame(() => {
        if (messagesRef.current) {
          messagesRef.current.scrollTop = messagesRef.current.scrollHeight
        }
      })
    }
  }, [displayMessages])

  // Capture AI chat messages for troubleshooting session (Phase 26).
  // Tracked by message id (lib/aiChatCapture): starting a recording marks the
  // existing transcript as already seen, and a replaced conversation (load /
  // new chat / continue-in-panel) marks its history seen via markChatCaptured.
  const capturing = !!(isTroubleshootingActive && captureAIConversations && onTroubleshootingCapture)
  const replyStreaming = agentState === 'thinking'
  useEffect(() => {
    if (!capturing || !onTroubleshootingCapture) {
      capturingRef.current = false
      capturedIdsRef.current = new Set()
      return
    }
    if (!capturingRef.current) {
      // Recording just started: only messages from now on belong to it.
      capturingRef.current = true
      capturedIdsRef.current = new Set(agentMessages.map(m => m.id))
      return
    }
    for (const msg of selectUncaptured(agentMessages, capturedIdsRef.current, replyStreaming)) {
      capturedIdsRef.current.add(msg.id)
      onTroubleshootingCapture('ai-chat', formatChatCapture(msg))
    }
  }, [agentMessages, capturing, replyStreaming, onTroubleshootingCapture])
  // Handle resize
  useEffect(() => {
    if (!isResizing) return

    const handleMouseMove = (e: MouseEvent) => {
      const newWidth = window.innerWidth - e.clientX
      setWidth(Math.max(PANEL_MIN_WIDTH, Math.min(panelMaxWidth(), newWidth)))
    }

    const handleMouseUp = () => setIsResizing(false)

    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)
    return () => {
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
    }
  }, [isResizing])

  // Message handlers
  const handleSubmit = useCallback(async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!input.trim() || agentState === 'thinking' || agentState === 'executing' || agentState === 'waiting_approval') return

    const userMessage = input.trim()
    setInput('')

    // Send message through the agent hook - it handles the agentic loop
    await sendMessage(userMessage)
  }, [input, agentState, sendMessage, setInput])

  const handleQuickAction = useCallback((prompt: string) => {
    setInput(prompt)
    setTimeout(() => inputRef.current?.focus(), 50)
  }, [setInput])

  // Handle promoting chat to background task
  const handlePromoteToTask = useCallback(async (prompt: string) => {
    const task = await createTask(prompt)
    logger.log('[AISidePanel] Created background task:', task.id)
  }, [createTask])

  const handlePopOut = useCallback(() => {
    // Maximize the side panel into a full chat-session tab.
    onOpenAsTab?.()
  }, [onOpenAsTab])

  // Handle external prompts (e.g., from AI Discover button). Sent now when
  // idle; while a turn runs the latest one is queued (shown above the input)
  // and sent when the turn finishes — never acknowledged without sending.
  const lastExternalPromptCounter = useRef(0)
  useEffect(() => {
    if (externalPrompt && externalPrompt.counter !== lastExternalPromptCounter.current) {
      lastExternalPromptCounter.current = externalPrompt.counter
      queueMessage(externalPrompt.prompt)
    }
  }, [externalPrompt, queueMessage])

  // Use hook functions directly - no need for wrapper callbacks

  // A turn is in progress (input/quick actions locked, Stop shown) — including
  // while the agent is parked on an approval prompt: sending then would start
  // a second agentic loop concurrently with the paused one.
  const isAgentWorking = agentState === 'thinking' || agentState === 'executing'
  const isAgentBusy = isAgentWorking || agentState === 'waiting_approval'
  // Re-check after each interview turn so the panel leaves onboarding mode as
  // soon as the agent has extracted [ONBOARDING_COMPLETE] (NS-AI-33).
  useEffect(() => {
    if (isEnterprise || !onboardingNeeded || isAgentBusy) return
    isOnboarded().then(completed => { if (completed) setOnboardingNeeded(false) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAgentBusy])

  // True once the agent's reply has actually started streaming text. Used to
  // show EITHER the thinking dots (pre-token) OR the streaming cursor (mid-text)
  // — never both, and never an empty bubble with a lone cursor.
  const lastDisplayMsg = displayMessages[displayMessages.length - 1]
  // Runs of tool calls / reasoning render as one activity card. An agent
  // bubble still empty (pre-first-token) is hidden — the working indicator
  // covers that moment instead of a blank bubble.
  const transcript = groupActivity(displayMessages.filter(m => !(m.type === 'agent' && !m.content?.trim())))
  const lastItem = transcript[transcript.length - 1]
  const liveActivity = isAgentWorking && lastItem?.kind === 'activity' ? lastItem : null
  const isStreamingText =
    isAgentWorking && lastDisplayMsg?.type === 'agent' && !!lastDisplayMsg.content?.trim()

  const showPanel = isOpen && !isCollapsed

  // Context menu for chat messages
  const handleMessageContextMenu = useCallback((e: React.MouseEvent, msg: DisplayMessage) => {
    const items: MenuItem[] = []
    const selection = window.getSelection()?.toString() || ''

    // Copy selected text first (most common action)
    if (selection) {
      items.push({
        id: 'copy-selection',
        label: 'Copy',
        shortcut: 'Cmd+C',
        action: () => { void copyToClipboard(selection, { source: 'ai' }) }
      })
    }

    // Message-type-specific actions
    if (msg.type === 'user') {
      items.push({ id: 'copy-message', label: 'Copy Message', action: () => { void copyToClipboard(msg.content, { source: 'ai' }) } })
    } else if (msg.type === 'agent') {
      items.push(
        { id: 'copy-message', label: 'Copy Message', action: () => { void copyToClipboard(msg.content, { source: 'ai' }) } },
        { id: 'copy-markdown', label: 'Copy as Markdown', action: () => { void copyToClipboard(msg.content, { source: 'ai' }) } },
      )
    } else if (msg.type === 'command-request') {
      items.push({ id: 'copy-command', label: 'Copy Command', action: () => { void copyToClipboard(msg.command || msg.content, { source: 'ai' }) } })
    } else if (msg.type === 'command-result') {
      items.push({ id: 'copy-output', label: 'Copy Output', action: () => { void copyToClipboard(msg.output || msg.content, { source: 'ai' }) } })
    } else if (msg.type === 'system' || msg.type === 'error') {
      items.push({ id: 'copy-message', label: 'Copy Message', action: () => { void copyToClipboard(msg.content, { source: 'ai' }) } })
    }

    if (items.length > 0) {
      msgContextMenu.open(e, items)
    }
  }, [msgContextMenu])

  return (
    <>
      {/* Collapsed panel: a tab in the right-edge dock (docked panel only) */}
      {isOpen && isCollapsed && !isTab && edgeTabTarget && createPortal(
        <button type="button" className="panel-tab" onClick={() => setIsCollapsed(false)} aria-label={`${assistantName} chat`}>
          <span className="panel-tab-label">{assistantName || 'AI'}</span>
          {agentState !== 'idle' && <span className={`panel-tab-status ${agentState}`} />}
          {displayMessages.length > 1 && (
            <span className="panel-tab-badge">{displayMessages.length - 1}</span>
          )}
        </button>,
        edgeTabTarget,
      )}

      <div
        ref={panelRef}
        data-testid="ai-panel"
        className={`ai-side-panel ${isTab ? 'tab-mode' : ''} ${isResizing ? 'resizing' : ''} ${!isTab && !isPinned ? 'floating' : ''} ${!isTab && !showPanel ? 'closed' : ''}`}
        style={isTab ? undefined : {
          // Re-clamped at render so a stored width never exceeds a smaller window.
          width: showPanel ? Math.min(width, panelMaxWidth()) : 0,
        }}
      >
      {/* Resize handle (docked panel only) */}
      {!isTab && (
        <div
          className="ai-side-panel-resize"
          onMouseDown={() => setIsResizing(true)}
        />
      )}

      {/* Header */}
      <div className="ai-side-panel-header">
        {showHistory && (
          <div className="ai-history-dropdown" onMouseDown={e => e.stopPropagation()}>
            <div className="ai-history-dropdown-header">
              <span>Chat history</span>
              <Tooltip label="Close"><button className="ns-btn ns-btn--ghost ns-icon-btn" onClick={() => setShowHistory(false)} aria-label="Close">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="12" height="12">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button></Tooltip>
            </div>
            {historyError ? (
              <div className="ai-history-empty" role="alert">
                {historyError}{' '}
                <button type="button" className="ns-btn ns-btn--small" onClick={() => void loadHistory()}>Retry</button>
              </div>
            ) : conversations.length === 0 ? (
              <div className="ai-history-empty">No saved conversations yet.</div>
            ) : (
              <div className="ai-history-list">
                {conversations.map(c => (
                  <div
                    key={c.id}
                    className={`ai-history-item${c.id === conversationId ? ' active' : ''}`}
                    onClick={() => handleLoadConversation(c.id)}
                  >
                    <div className="ai-history-item-main">
                      <span className="ai-history-item-title">{c.title || 'Untitled'}</span>
                      <span className="ai-history-item-time">{new Date(c.updated_at).toLocaleString()}</span>
                    </div>
                    <Tooltip label="Delete conversation"><button
                      className="ai-history-item-del"
                      onClick={(e) => handleDeleteConversation(c.id, e)}
                      aria-label="Delete conversation"
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="12" height="12">
                        <polyline points="3 6 5 6 21 6" />
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                      </svg>
                    </button></Tooltip>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        <div className="ai-side-panel-title">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="16" height="16">
            <path d="M12 2L2 7l10 5 10-5-10-5z" />
            <path d="M2 17l10 5 10-5" />
            <path d="M2 12l10 5 10-5" />
          </svg>
          <span>{assistantName}</span>
          {agentState !== 'idle' && (
            <div className="ai-side-panel-agent-status">
              <div className={`ai-side-panel-status-dot ${agentState}`} />
              <span>{STATE_LABELS[agentState]}</span>
            </div>
          )}
        </div>
        {/* Token Usage Display */}
        {tokenUsage.requestCount > 0 && (
          <Tooltip label={`In: ${tokenUsage.inputTokens.toLocaleString()} | Out: ${tokenUsage.outputTokens.toLocaleString()} | Requests: ${tokenUsage.requestCount}`}><div className="ai-side-panel-token-usage">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="12" height="12">
              <circle cx="12" cy="12" r="10" />
              <polyline points="12 6 12 12 16 14" />
            </svg>
            <span className="ai-token-count">{tokenUsage.totalTokens.toLocaleString()}</span>
            <Tooltip label="Reset token counter"><button
              className="ns-btn ns-btn--ghost ns-icon-btn"
              onClick={resetTokenUsage}
              aria-label="Reset token counter"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="10" height="10">
                <polyline points="23 4 23 10 17 10" />
                <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
              </svg>
            </button></Tooltip>
          </div></Tooltip>
        )}
        <div className="ai-side-panel-actions">
          {displayMessages.length > 1 && (
            <Tooltip label="Promote to background task"><button
              className="ns-btn ns-btn--ghost ns-icon-btn"
              onClick={() => setShowPromoteDialog(true)}
              aria-label="Promote to background task"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="14" height="14">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="17 8 12 3 7 8" />
                <line x1="12" y1="3" x2="12" y2="15" />
              </svg>
            </button></Tooltip>
          )}
          {/* Always available: after a restart the chat is empty but old conversations are resumable from history. */}
          <Tooltip label="Chat history"><button
            className="ns-btn ns-btn--ghost ns-icon-btn"
            onClick={handleToggleHistory}
            aria-label="Chat history"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="14" height="14">
              <circle cx="12" cy="12" r="9" />
              <polyline points="12 7 12 12 15 14" />
            </svg>
          </button></Tooltip>
          {displayMessages.length > 1 && (
            <Tooltip label="New chat"><button
              className="ns-btn ns-btn--ghost ns-icon-btn"
              onClick={handleNewChat}
              aria-label="New chat"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="14" height="14">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
            </button></Tooltip>
          )}
          {/* Dock the chat tab back into the side panel (tab variant only) */}
          {isTab && onDockToPanel && (
            <Tooltip label="Dock to side panel"><button className="ns-btn ns-btn--ghost ns-icon-btn" onClick={onDockToPanel} aria-label="Dock to side panel">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="14" height="14">
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <line x1="14" y1="4" x2="14" y2="20" />
              </svg>
            </button></Tooltip>
          )}
          {/* Pop the chat tab out into its own window (tab variant only) */}
          {isTab && onPopOut && (
            <Tooltip label="Pop out into its own window"><button className="ns-btn ns-btn--ghost ns-icon-btn" onClick={onPopOut} aria-label="Pop out into its own window">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="14" height="14">
                <path d="M14 4h6v6" />
                <path d="M20 4l-8 8" />
                <path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
              </svg>
            </button></Tooltip>
          )}
          {/* Open-as-tab button (docked panel only — tab mode is already full) */}
          {!isTab && (
            <Tooltip label="Open as a full chat tab"><button className="ns-btn ns-btn--ghost ns-icon-btn" onClick={handlePopOut} aria-label="Open as a full chat tab">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="14" height="14">
                <polyline points="15 3 21 3 21 9" />
                <polyline points="9 21 3 21 3 15" />
                <line x1="21" y1="3" x2="14" y2="10" />
                <line x1="3" y1="21" x2="10" y2="14" />
              </svg>
            </button></Tooltip>
          )}
          {!isTab && (
            <Tooltip label={isPinned ? 'Unpin (auto-collapse)' : 'Pin (stay open)'}><button
              className={`ns-btn ns-btn--ghost ns-icon-btn ${isPinned ? 'active' : ''}`}
              onClick={() => {
                // P1-2: persist via savePanelSettings so the value
                // survives reload. Previously only local state flipped.
                const next = !isPinned
                setIsPinned(next)
                savePanelSettings({ ...loadPanelSettings(), aiPanelPinned: next })
              }}
              aria-label={isPinned ? 'Unpin (auto-collapse)' : 'Pin (stay open)'}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="14" height="14">
                <path d="M12 17v5" />
                <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4.76z" />
              </svg>
            </button></Tooltip>
          )}
          {!isTab && (
            <Tooltip label="Collapse (Esc)"><button
              className="ns-btn ns-btn--ghost ns-icon-btn"
              onClick={() => setIsCollapsed(true)}
              aria-label="Collapse (Esc)"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="14" height="14">
                <polyline points="13 17 18 12 13 7" />
                <polyline points="6 17 11 12 6 7" />
              </svg>
            </button></Tooltip>
          )}
          {onClose && (
            <Tooltip label="Close" shortcut={aiChatBinding}><button
              className="ns-btn ns-btn--ghost ns-icon-btn"
              onClick={onClose}
              aria-label="Close"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="14" height="14">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button></Tooltip>
          )}
        </div>
      </div>

      {/* Quick Actions — compact inset chip by default; expand shows the grid,
          collapse returns to the chip. */}
      {!quickActionsExpanded ? (
        <Tooltip label="Show quick actions"><button
          className="ai-side-panel-quick-actions-restore"
          onClick={toggleQuickActions}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="12" height="12">
            <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
          </svg>
          {scriptContext ? 'Script Overlord' : 'Quick Actions'}
        </button></Tooltip>
      ) : (
      <div className="ai-side-panel-quick-actions" data-testid="ai-quick-actions">
        <div className="ai-side-panel-quick-actions-header">
          <Tooltip label="Collapse quick actions"><button
            className="ai-side-panel-quick-actions-label"
            onClick={toggleQuickActions}
          >
            <svg className="ai-qa-chevron open" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" width="11" height="11">
              <polyline points="6 9 12 15 18 9" />
            </svg>
            {scriptContext ? 'Script Overlord' : 'Quick Actions'}
          </button></Tooltip>
          {!scriptContext && onManagePrompts && (
            <Tooltip label="Edit quick prompts"><button
              className="ai-side-panel-quick-actions-manage"
              style={{ marginLeft: 'auto' }}
              onClick={onManagePrompts}
              aria-label="Edit quick prompts"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="12" height="12">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
              </svg>
            </button></Tooltip>
          )}
          <Tooltip label="Collapse quick actions"><button
            className="ai-side-panel-quick-actions-dismiss"
            onClick={toggleQuickActions}
            aria-label="Collapse quick actions"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="12" height="12">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button></Tooltip>
        </div>
        <div className="ai-side-panel-quick-actions-grid">
          {scriptContext ? (
            SCRIPT_QUICK_ACTIONS.map(action => (
            <button
              key={action.id}
              className="ai-side-panel-quick-action"
              onClick={() => handleQuickAction(action.prompt)}
              disabled={isAgentBusy}
            >
              {action.icon === 'wifi' && (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="14" height="14">
                  <path d="M5 12.55a11 11 0 0 1 14.08 0" />
                  <path d="M1.42 9a16 16 0 0 1 21.16 0" />
                  <path d="M8.53 16.11a6 6 0 0 1 6.95 0" />
                  <line x1="12" y1="20" x2="12.01" y2="20" />
                </svg>
              )}
              {action.icon === 'cpu' && (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="14" height="14">
                  <rect x="4" y="4" width="16" height="16" rx="2" ry="2" />
                  <rect x="9" y="9" width="6" height="6" />
                  <line x1="9" y1="1" x2="9" y2="4" />
                  <line x1="15" y1="1" x2="15" y2="4" />
                  <line x1="9" y1="20" x2="9" y2="23" />
                  <line x1="15" y1="20" x2="15" y2="23" />
                  <line x1="20" y1="9" x2="23" y2="9" />
                  <line x1="20" y1="14" x2="23" y2="14" />
                  <line x1="1" y1="9" x2="4" y2="9" />
                  <line x1="1" y1="14" x2="4" y2="14" />
                </svg>
              )}
              {action.icon === 'alert' && (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="14" height="14">
                  <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                  <line x1="12" y1="9" x2="12" y2="13" />
                  <line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
              )}
              {action.icon === 'server' && (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="14" height="14">
                  <rect x="2" y="2" width="20" height="8" rx="2" ry="2" />
                  <rect x="2" y="14" width="20" height="8" rx="2" ry="2" />
                  <line x1="6" y1="6" x2="6.01" y2="6" />
                  <line x1="6" y1="18" x2="6.01" y2="18" />
                </svg>
              )}
              {action.icon === 'info' && (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="14" height="14">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="16" x2="12" y2="12" />
                  <line x1="12" y1="8" x2="12.01" y2="8" />
                </svg>
              )}
              {action.icon === 'star' && (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="14" height="14">
                  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                </svg>
              )}
              {action.icon === 'shield' && (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="14" height="14">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                </svg>
              )}
              {action.icon === 'comment' && (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="14" height="14">
                  <path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z" />
                </svg>
              )}
              <span>{action.label}</span>
            </button>
            ))
          ) : favoritePrompts.length > 0 ? (
            favoritePrompts.slice(0, 8).map(p => (
              <Tooltip key={p.id} label={p.prompt}><button
                className="ai-side-panel-quick-action"
                onClick={() => handleQuickAction(p.prompt)}
                disabled={isAgentBusy}
              >
                <svg viewBox="0 0 24 24" fill={p.is_favorite ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" width="14" height="14">
                  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                </svg>
                <span>{p.name}</span>
              </button></Tooltip>
            ))
          ) : (
            <button
              className="ai-side-panel-quick-action ai-qa-add"
              onClick={() => onManagePrompts?.()}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="14" height="14">
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
              </svg>
              <span>Favorite prompts to pin them here</span>
            </button>
          )}
        </div>
      </div>
      )}

      {/* Messages */}
      <div className="ai-side-panel-messages" data-testid="ai-messages" ref={messagesRef}>
        {transcript.map(item => {
          if (item.kind === 'activity') {
            return (
              <div key={item.id} className="ai-side-panel-message message-activity">
                <AIActivityGroup msgs={item.msgs} live={item === liveActivity} />
              </div>
            )
          }
          const msg = item.msg
          return (
          <div key={msg.id} className={`ai-side-panel-message message-${msg.type}`} onContextMenu={(e) => handleMessageContextMenu(e, msg)}>
            {msg.type === 'system' && (
              <div className="ai-side-panel-system-message">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="14" height="14">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="16" x2="12" y2="12" />
                  <line x1="12" y1="8" x2="12.01" y2="8" />
                </svg>
                {msg.content}
              </div>
            )}
            {msg.type === 'user' && (
              <div className="ai-side-panel-message-content">{msg.content}</div>
            )}
            {msg.type === 'agent' && (
              <div className="ai-side-panel-message-content">
                <MarkdownViewer content={msg.content} />
                {/* Streaming cursor — only on the last agent message once text
                    is actually streaming (never on an empty bubble). */}
                {isStreamingText && msg.id === lastDisplayMsg?.id && (
                  <span className="ai-streaming-cursor" />
                )}
                {scriptContext && (() => {
                  // Extract python code blocks and show "Apply to Script" buttons
                  const codeBlockRegex = /```(?:python)?\n([\s\S]*?)```/g
                  const codeBlocks: string[] = []
                  let match
                  while ((match = codeBlockRegex.exec(msg.content)) !== null) {
                    codeBlocks.push(match[1].trim())
                  }
                  if (codeBlocks.length > 0) {
                    return (
                      <div className="ai-side-panel-script-actions">
                        {codeBlocks.map((code, i) => (
                          <button
                            key={i}
                            className="ns-btn ns-btn--small ns-btn--primary"
                            onClick={() => scriptContext.onApplyCode(code)}
                          >
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="12" height="12">
                              <polyline points="20 6 9 17 4 12" />
                            </svg>
                            {codeBlocks.length === 1 ? 'Apply to Script' : `Apply Block ${i + 1}`}
                          </button>
                        ))}
                      </div>
                    )
                  }
                  return null
                })()}
              </div>
            )}
            {msg.type === 'command-request' && (
              <div className="ai-side-panel-command-message">
                <div className="ai-side-panel-command-header warning">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="14" height="14">
                    <polyline points="4 17 10 11 4 5" />
                    <line x1="12" y1="19" x2="20" y2="19" />
                  </svg>
                  <span>Command Request</span>
                  {msg.sessionName && <span className="ai-side-panel-command-session">on {msg.sessionName}</span>}
                </div>
                <code className="ai-side-panel-code command">{msg.command}</code>
                {msg.content && <div className="ai-side-panel-command-note">{msg.content}</div>}
              </div>
            )}
            {msg.type === 'error' && (
              <div className="ai-side-panel-error">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="14" height="14">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
                {msg.content}
              </div>
            )}
          </div>
          )
        })}

        <AIApprovalCard pending={pendingCommands} onApprove={approveCommands} onReject={rejectCommands} onDecide={decideCommands} />

        {/* Thinking dots — only before the reply starts streaming (so it's
            never shown alongside the streaming cursor). */}
        {isAgentWorking && !isStreamingText && !liveActivity && (
          <div className="ai-side-panel-message assistant">
            <div className="ai-side-panel-loading">
              <span></span>
              <span></span>
              <span></span>
            </div>
          </div>
        )}
      </div>

      {queuedMessage && (
        <div className="ai-side-panel-queued" role="status">
          <span className="ai-side-panel-queued-label">Queued — sends when the current reply finishes:</span>
          <span className="ai-side-panel-queued-text" title={queuedMessage}>{queuedMessage}</span>
          <button type="button" className="ns-btn ns-btn--ghost ns-btn--small" onClick={clearQueuedMessage}>Discard</button>
        </div>
      )}

      {/* Input - Cursor Style */}
      <div className="ai-input-container">
        <form onSubmit={handleSubmit}>
          {/* Text Input */}
          <textarea data-ai-fill="off"
            ref={inputRef}
            className="ai-input-textarea" data-testid="ai-input"
            placeholder={isAgentBusy ? 'Agent is working...' : 'Describe what to troubleshoot…'}
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                handleSubmit()
              }
            }}
            disabled={isAgentBusy}
            rows={isTab ? 2 : 1}
          />
          <Tooltip label="Expand to edit a large prompt"><button
            type="button"
            className="ai-input-expand"
            onClick={openPromptEditor}
            aria-label="Expand to edit a large prompt"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="13" height="13">
              <polyline points="15 3 21 3 21 9" /><polyline points="9 21 3 21 3 15" />
              <line x1="21" y1="3" x2="14" y2="10" /><line x1="3" y1="21" x2="10" y2="14" />
            </svg>
          </button></Tooltip>

          {/* Bottom Bar */}
          <div className="ai-input-bottom-bar">
            {/* Left: Selectors */}
            <div className="ai-input-selectors">
              {/* Agent Type */}
              <div className="ai-text-selector">
                <Tooltip label={AGENT_TYPES[agentType].description}><select aria-label="Agent mode"
                  value={agentType}
                  onChange={e => setAgentType(e.target.value as AgentType)}
                  disabled={isAgentBusy}
                >
                  {Object.values(AGENT_TYPES).map(at => (
                    <option key={at.id} value={at.id}>{modeNames[at.id]}</option>
                  ))}
                </select></Tooltip>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="10" height="10">
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </div>

              {/* Provider */}
              <div className="ai-text-selector provider-selector">
                <select aria-label="AI provider"
                  value={selectedProvider}
                  onChange={e => {
                    setSelectedProvider(e.target.value as AiProviderType)
                    setModelOverride('')
                  }}
                  disabled={isAgentBusy}
                >
                  {providerConfigured.anthropic && (
                    <option value="anthropic">Anthropic</option>
                  )}
                  {providerConfigured.openai && (
                    <option value="openai">OpenAI</option>
                  )}
                  {providerConfigured.openrouter && (
                    <option value="openrouter">OpenRouter</option>
                  )}
                  {providerConfigured.ollama && (
                    <option value="ollama">Ollama</option>
                  )}
                  {providerConfigured.litellm && (
                    <option value="litellm">LiteLLM</option>
                  )}
                  {providerConfigured.custom && (
                    <option value="custom">Custom</option>
                  )}
                  {!providerConfigured.anthropic && !providerConfigured.openai && !providerConfigured.openrouter && !providerConfigured.ollama && !providerConfigured.litellm && !providerConfigured.custom && (
                    <option value="" disabled>No AI</option>
                  )}
                </select>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="10" height="10">
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </div>

              {/* Model (per chat) — defaults to the provider's first model */}
              {availableModels.length > 0 && (
                <div className="ai-text-selector model-selector">
                  <Tooltip label="Model for this chat"><select aria-label="AI model"
                    value={selectedModel}
                    onChange={e => setModelOverride(e.target.value)}
                    disabled={isAgentBusy || availableModels.length < 2}
                  >
                    {availableModels.map(m => (
                      <option key={m.value} value={m.value}>{m.label}</option>
                    ))}
                  </select></Tooltip>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="10" height="10">
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </div>
              )}

              {/* Permission Mode */}
              <div className={`ai-text-selector mode-selector${permissionMode === 'yolo' ? ' yolo-active' : ''}`}>
                <Tooltip label={PERMISSION_MODES[permissionMode].description}><select aria-label="Permission mode"
                  value={permissionMode}
                  onChange={e => updateSetting(PERMISSION_MODE_SETTING[agentType], e.target.value as PermissionMode)}
                  disabled={isAgentBusy}
                >
                  {(Object.entries(PERMISSION_MODES) as [PermissionMode, { label: string }][]).map(([key, pm]) => (
                    <option key={key} value={key}>{pm.label}</option>
                  ))}
                </select></Tooltip>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="10" height="10">
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </div>

              {/* Session */}
              <Tooltip label={availableSessions.find(s => s.id === selectedSession)?.name || 'Select session'}><div className="ai-icon-selector">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="14" height="14">
                  <rect x="2" y="3" width="20" height="14" rx="2" />
                  <path d="M8 21h8" />
                  <path d="M12 17v4" />
                </svg>
                <select aria-label="Target session"
                  value={selectedSession}
                  onChange={e => setSelectedSession(e.target.value)}
                  disabled={isAgentBusy}
                >
                  {availableSessions.length === 0 ? (
                    <option value="">No sessions</option>
                  ) : (
                    availableSessions.map(session => (
                      <option key={session.id} value={session.id}>
                        {session.name}
                      </option>
                    ))
                  )}
                </select>
              </div></Tooltip>
            </div>

            {/* Right: Send or Stop */}
            {isAgentBusy ? (
              <Tooltip label="Stop generating"><button
                type="button"
                className="ai-send-btn ai-stop-btn" data-testid="ai-send"
                onClick={stopAgent}
                aria-label="Stop generating"
              >
                <svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18">
                  <rect x="6" y="6" width="12" height="12" rx="2" />
                </svg>
              </button></Tooltip>
            ) : (
              <Tooltip label="Send (Enter)"><button
                type="submit"
                className="ai-send-btn"
                disabled={!input.trim()}
                aria-label="Send (Enter)"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="18" height="18">
                  <path d="M22 2L11 13" />
                  <path d="M22 2L15 22L11 13L2 9L22 2Z" />
                </svg>
              </button></Tooltip>
            )}
          </div>
        </form>
      </div>
    </div>

    {/* Large-prompt editor bubble */}
    {promptEditorOpen && (
      <ModalFrame id="ai-prompt-editor" onDismiss={() => setPromptEditorOpen(false)} className="ai-prompt-editor" label="Edit prompt">
        <div className="ai-prompt-editor-head">
          <span>Edit prompt</span>
          <Tooltip label="Close"><button
            className="ns-btn ns-btn--ghost ns-icon-btn"
            onClick={() => setPromptEditorOpen(false)}
            aria-label="Close"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="14" height="14">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button></Tooltip>
        </div>
        <textarea data-ai-fill="off"
          className="ai-prompt-editor-textarea"
          value={input}
          onChange={e => setInput(e.target.value)}
          placeholder="Write or paste a long prompt…"
          autoFocus
          onKeyDown={e => {
            if ((e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
              e.preventDefault()
              setPromptEditorOpen(false)
              handleSubmit()
            }
          }}
        />
        <div className="ai-prompt-editor-actions">
          <span className="ai-prompt-editor-hint">⌘/Ctrl+Enter to send</span>
          <button className="ns-btn" onClick={() => setPromptEditorOpen(false)}>Done</button>
          <button
            className="ns-btn ns-btn--primary"
            disabled={!input.trim() || isAgentBusy}
            onClick={() => { setPromptEditorOpen(false); handleSubmit() }}
          >
            Send
          </button>
        </div>
      </ModalFrame>
    )}

    {/* Promote to Background Task Dialog */}
    {showPromoteDialog && (
      <PromoteToTaskDialog
        messages={agentMessages}
        onClose={() => setShowPromoteDialog(false)}
        onPromote={handlePromoteToTask}
      />
    )}
    <ContextMenu position={msgContextMenu.position} items={msgContextMenu.items} onClose={msgContextMenu.close} />
    </>
  )
}

export default AISidePanel
