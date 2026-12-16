import { localFeatureOn, useFeatures, useFeatureStore, useLocalFeature } from './features/store'
import { tabFeature, tabsToClose, viewAvailable, type TabType } from './features/tabFeatures'
import { featureName, type FeatureId } from './features/registry'
import { guardShortcut } from './commands/commandFeatures'
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { copyToClipboard, readClipboardText } from './lib/clipboard'
import { useClipStore } from './stores/clipStore'
import ClipHistoryPalette from './components/clip/ClipHistoryPalette'
import PastePreview from './components/clip/PastePreview'
import type { Clip } from './types/clip'
import { createPortal } from 'react-dom'
import './App.css'
import './components/ContextMenu.css'
import { getClient } from './api/client'
import { isRemoteAgentWindow } from './lib/remoteWindow'
import CommandPalette, { type Command } from './components/CommandPalette'
import Terminal, { type ConnectionStatus, type TerminalHandle } from './components/Terminal'
import type { CliFlavor } from './types/enrichment'
import SettingsPanel, { type SettingsTab } from './components/SettingsPanel'
import AboutModal from './components/AboutModal'
import Scratchpad from './components/Scratchpad'
import ScratchpadTab from './components/ScratchpadTab'
import AISidePanel, { type AgentMessage } from './components/AISidePanel'
import AIInlinePopup from './components/AIInlinePopup'
import ForceTouchPopover, { type ForceTouchContext, type ForceTouchOption } from './components/ForceTouchPopover'
import { forceTouchOptions } from './lib/forceTouchActions'
import AIFloatingChat from './components/AIFloatingChat'
import SessionPanel from './components/SessionPanel'
import EnterpriseDevicePanel from './components/EnterpriseDevicePanel'
import EnterpriseConnectDialog from './components/EnterpriseConnectDialog'
import DocsPanel, { DOCS_SELECT_CATEGORY_EVENT } from './components/DocsPanel'
import TopologyPanel from './components/TopologyPanel'
import ChangesPanel from './components/ChangesPanel'
import AgentsPanel from './components/AgentsPanel'
import AgentRunTab from './components/AgentRunTab'
import { useAgentTasksStore } from './hooks/useAgentTasks'
import { useAssistantName, useAssistantNameStore } from './stores/assistantName'
import ApiResponseTab from './components/ApiResponseTab'
import { PluginPanel } from './components/PluginPanel'
import { IncidentsPanel } from './components/IncidentsPanel'
import { AlertsPanel } from './components/AlertsPanel'
import { ProfilingAgentsPanel } from './components/ProfilingAgentsPanel'
import { ProfilingAgentChat } from './components/ProfilingAgentChat'
import IncidentDetailTab from './components/IncidentDetailTab'
import AlertDetailTab from './components/AlertDetailTab'
import BackupHistoryTab from './components/BackupHistoryTab'
// Note: TopologyCanvas and TopologyCanvas3D are used in TopologyTabEditor
import DocumentTabEditor from './components/DocumentTabEditor'
import UnsavedDocumentTab from './components/UnsavedDocumentTab'
import TopologyTabEditor from './components/TopologyTabEditor'
import DeviceDetailTab from './components/DeviceDetailTab'
import LinkDetailTab from './components/LinkDetailTab'
import MopWorkspace from './components/mop/MopWorkspace'
import SftpPanel from './components/SftpPanel'
import SftpEditorTab from './components/SftpEditorTab'
import { useSftpStore } from './stores/sftpStore'
import { useTunnelStore } from './stores/tunnelStore'
import { useActiveTopologyStore } from './stores/activeTopologyStore'
import { isTabDirtyById } from './stores/dirtyTabsStore'
import { useTopologyAICallbacks } from './hooks/useTopologyAICallbacks'
import { buildTopologySeed } from './lib/aiTopologySeed'
import { resolveDocSaveTarget } from './lib/docSaveTargets'
import { ASK_AI_HELP_EVENT } from './components/AskAiHelp'
import OnboardingWizard from './components/OnboardingWizard'
import SidebarSections, { type SidebarNavItem } from './components/SidebarSections'
import PanelTabRail from './components/PanelTabRail'
import ScriptEditor, { type ScriptEditorHandle } from './components/ScriptEditor'
import AIScriptGenerator from './components/AIScriptGenerator'
import QuickConnectDialog from './components/QuickConnectDialog'
import { quickConnectTabFields, type QuickConnectInfo } from './lib/terminalTarget'
import { popoutTerminalParams, popoutSnapshotTabFields, type PopoutTerminalSnapshot } from './lib/popoutTerminal'
import TabContextMenu, { type TabGroup } from './components/TabContextMenu'
import LaunchDialog, { type LaunchChoice } from './components/LaunchDialog'
import NamePromptModal from './components/NamePromptModal'
import DiscoveryModal, { type DiscoveryResult } from './components/DiscoveryModal'
import DiscoveryToast from './components/DiscoveryToast'
import AIProgressPanel, { type AIProgressLog } from './components/AIProgressPanel'
import SessionSettingsDialog, { type SessionSettingsTab } from './components/SessionSettingsDialog'
import EdgeDock from './components/EdgeDock'
import TeamKnowledge from './components/TeamKnowledge'
import EnterpriseContextDialog from './components/EnterpriseContextDialog'
import type { SessionContext } from './types/sessionContext'
import { sessionContextKey } from './api/sessionContext'
import ShareSessionDialog from './components/ShareSessionDialog'
import StatusBar from './components/StatusBar'
import QuickCallVariablesDialog, { extractCallVariables } from './components/QuickCallVariablesDialog'
import type { QuickPrompt } from './api/quickPrompts'
import type { QuickAction } from './api/quickActions'
import { executeQuickAction } from './api/quickActions'
import type { QuickActionResult, ApiResource } from './types/quickAction'
import ApiResourceDialog from './components/ApiResourceDialog'
import ApiRequestTab from './components/api/ApiRequestTab'
import { revealApiClient } from './components/api/apiClientEvents'
import type { ApiRequestTabInit } from './types/apiRequest'
import type { GlobalSnippet } from './api/snippets'
import { useMultiSend } from './hooks/useMultiSend'
import { useKeyboard, formatShortcut, loadKeybindingsFromBackend } from './hooks/useKeyboard'
import { defaultAccelerator } from './commands/keybindingLinks'
import { OVERLORD_OPEN_AI_POPUP_EVENT, type OverlordOpenAIPopupDetail } from './hooks/useMonacoOverlord'
import { TabSelectionProvider, useTabSelection } from './hooks/useTabSelection'
import { useEnrichment } from './hooks/useEnrichment'
import { listSessions, getSession, hasConsoleAccess, sessionTerminalSettings, type Session, type SessionTerminalSettings, type TabProtocol } from './api/sessions'
import { ConsoleIcon } from './components/icons/ConsoleIcon'
import { type EnterpriseSession, getSessionDefinition } from './api/enterpriseSessions'
import { type DeviceSummary } from './api/enterpriseDevices'
import { listProfiles, type CredentialProfile } from './api/profiles'
import { createLayout, type Layout, type LayoutTab } from './api/layouts'
import {
  createGroup,
  updateGroup as apiUpdateGroup,
  type Group,
  type GroupTab,
} from './api/groups'
import { useLiveGroupAutoClear } from './hooks/useLiveGroup'
import type { Script } from './api/scripts'
import { getScript } from './api/scripts'
import { updateDocument, listDocuments, getDocument, createDocument, type Document, type DocumentCategory, type ContentType } from './api/docs'
import type { SearchHit } from './api/search'
import { createChange, updateChange } from './api/changes'
import { createMopStep, type MopStep, type MopVariable } from './types/change'
import type { AiContext } from './api/ai'
import { getDiscoveryPrompt, getWorkspaceInitPrompt, DEFAULT_WORKSPACE_INIT_PROMPT, DEFAULT_AI_DISCOVERY_PROMPT } from './api/ai'
import { registerFormAiContext } from './lib/aiFormContext'
import { getMopTabSummary } from './lib/mopAiContext'
import type { LiveEditorState } from './lib/aiLiveContext'
import { CLI_FLAVOR_META } from './lib/cliFlavorMeta'
import { aiToolInitFilename } from './lib/aiToolInitFile'
import { LocalFileOps } from './lib/fileOps'
import { createTopology, addNeighborDevice, createConnection as createTopologyConnection, getTopology, deleteDevice, updateDevice } from './api/topology'
// Note: Session topology API moved to TopologyTabEditor in Phase 20.1
import type { Topology, Device } from './types/topology'
import { TracerouteParser } from './lib/tracerouteParser'
import { parseSysDescr } from './lib/sysDescrParser'
import { resolveSnmpHost } from './lib/sessionHostResolver'
import { saveDeviceEnrichmentToDoc, saveLinkEnrichmentToDoc } from './lib/enrichmentExport'
import DeviceDetailsOverlay from './components/DeviceDetailsOverlay'
import ConnectionDetailsOverlay from './components/ConnectionDetailsOverlay'
import ContextMenu, { getDeviceMenuItems, type MenuItem } from './components/ContextMenu'
import { ToastContainer, showToast } from './components/Toast'
import { ConfirmDialogHost, confirmDialog } from './components/ConfirmDialog'
import NsoWorkspace, { type NsoFocus } from './components/nso/workspace/NsoWorkspace'
import NsoServicesPanel from './components/nso/NsoServicesPanel'
import { listNsoSources } from './api/nso'
import { openNso, NSO_OPEN_EVENT, NSO_SOURCES_CHANGED_EVENT, OPEN_CONSOLE_EVENT, OPEN_SESSION_SETTINGS_EVENT, type NsoOpenRequest } from './components/nso/nsoEvents'
import { useNsoStatusStore } from './stores/nsoStatusStore'
import { loadStatusBarSettings } from './api/statusBarSettings'
import UpdateChecker from './components/UpdateChecker'
import type { Connection } from './types/topology'
import { loadPanelSettings, savePanelSettings, PANEL_SETTINGS_CHANGED, type PanelSettings } from './api/panelSettings'
import { useSettings, getSettings } from './hooks/useSettings'
import { nextZoomStep } from './commands/zoom'
import { useMode } from './hooks/useMode'
import { useCapabilitiesStore } from './stores/capabilitiesStore'
import { whenSettingsTab } from './lib/settingsTabs'
import { desktopChrome } from './lib/nativeWindow'
import type { WebviewWindow } from '@tauri-apps/api/webviewWindow'
import {
  createTabSnapshot,
  popoutWindowBounds,
  readTabSnapshot,
  resolveTabSnapshot,
  snapshotTerminal,
  writeTabSnapshot,
  type PopoutBounds,
  type ResolvedPopout,
  type ResolvedTab,
  type SnapshotPopout,
} from './lib/tabRestore'
import { EnrichmentProvider } from './contexts/EnrichmentContext'
import TroubleshootingDialog from './components/TroubleshootingDialog'
import DeviceEditDialog from './components/DeviceEditDialog'
import WorkspaceTab from './components/workspace/WorkspaceTab'
import WorkspaceNewDialog from './components/workspace/WorkspaceNewDialog'
import WorkspacesPanel, { addSavedWorkspace } from './components/workspace/WorkspacesPanel'
import { MenuBridge } from './commands/menuBridge'
import { dispatchMopCommand } from './hooks/useMopCommandBridge'
import { useActiveContextStore, useCommand, dispatchCommand, getActiveContext, type ActiveContext } from './commands'
import { getPlatform } from './utils/platform'
import TopBar from './components/TopBar'
import MenuBar from './components/MenuBar'
import type { WorkspaceConfig } from './types/workspace'
import { useTroubleshootingSession, type OnTimeoutCallback } from './hooks/useTroubleshootingSession'
import type { TroubleshootingSession } from './types/troubleshooting'
import { getTroubleshootingSettings } from './api/troubleshootingSettings'
import {
  summarizeTroubleshootingSession,
  saveTroubleshootingSummary,
  callAIChat,
  generateFallbackSummary,
} from './lib/troubleshootingAI'
// Integration APIs for AI Discovery (Phase 22)
import { listNetBoxSources } from './api/netboxSources'
import type { NetBoxNeighbor } from './api/netbox'

// Check if running in Tauri environment
import { getErrorMessage } from './api/errors'
import { logger } from './lib/logger'
import Tooltip from './components/Tooltip'
import ModalFrame from './components/ModalFrame'
const isTauri = '__TAURI_INTERNALS__' in window

// Tab type discriminator

// Status for document tabs
type DocumentStatus = 'saved' | 'modified' | 'new'

// Status for topology tabs
type TopologyStatus = 'loading' | 'ready' | 'error'

// Status for detail tabs
type DetailStatus = 'loading' | 'ready'

// Unified tab interface supporting terminals, documents, topologies, and detail views
interface Tab {
  id: string
  type: TabType
  title: string
  // Agent-run-specific (an agent task opened as a tab)
  agentTaskId?: string
  // AI-chat-specific: seed conversation (e.g. continuing a finished agent run)
  aiChatSeed?: AgentMessage[]
  // The first user prompt of this chat — shown on hover so many chat tabs are
  // distinguishable.
  chatPrompt?: string
  // Terminal-specific
  sessionId?: string
  /** Standalone quick connect (no saved session): the agent connects to this
   *  host/port with this credential profile. Never a local shell. */
  quickConnectHost?: string
  quickConnectPort?: number
  quickConnectProfileId?: string
  /** `console` = OOB console tab riding the session's terminal server. */
  protocol?: TabProtocol
  cliFlavor?: CliFlavor
  terminalTheme?: string | null
  fontSize?: number | null
  fontFamily?: string | null
  /** Session terminal settings (NS-SET-1): resolved at tab creation so the
   *  Terminal honours them without a session lookup at render time. */
  scrollbackLines?: number | null
  autoReconnect?: boolean
  reconnectDelay?: number
  status: ConnectionStatus | DocumentStatus | TopologyStatus | DetailStatus
  /** Terminal tabs: set once the session has connected at least once, so a
   *  tab closed before it ever connected doesn't land in "Reopen Closed Tab". */
  everConnected?: boolean
  /** Terminal tabs restored from the last run: mounted disconnected until the
   *  user connects. Cleared once the terminal starts connecting. */
  awaitingConnect?: boolean
  profileId?: string
  // Jumpbox (enterprise Local Terminal)
  isJumpbox?: boolean
  // Enterprise SSH terminal-specific
  enterpriseProfileId?: string
  enterpriseSessionDefinitionId?: string
  enterpriseTargetHost?: string
  enterpriseTargetPort?: number
  // Document-specific
  documentId?: string
  documentCategory?: DocumentCategory
  /** Unsaved document content (not yet persisted to backend) */
  unsavedDoc?: { name: string; content: string; contentType: ContentType; category: DocumentCategory }
  // Topology-specific
  topologyId?: string
  topologyName?: string
  /** In-memory topology data (for traceroute visualizations) */
  temporaryTopology?: Topology
  isTemporaryTopology?: boolean
  // Device-detail-specific
  deviceName?: string
  deviceSessionId?: string
  deviceHost?: string
  deviceProfileId?: string
  deviceId?: string  // Enterprise mode: controller device UUID for SNMP polling
  deviceData?: Device
  // Backup-history-specific
  backupDeviceId?: string
  // Link-detail-specific
  connectionId?: string
  sourceDeviceName?: string
  targetDeviceName?: string
  sourceHost?: string
  targetHost?: string
  sourceInterfaceName?: string
  targetInterfaceName?: string
  // Cisco NSO tab (one per NSO server)
  nsoSourceId?: string
  nsoFocus?: NsoFocus
  // MOP workspace-specific
  mopPlanId?: string
  mopExecutionId?: string
  // SFTP editor fields
  sftpConnectionId?: string
  sftpFilePath?: string
  sftpFileName?: string
  sftpDeviceName?: string
  sftpDirty?: boolean
  // Script editor fields
  scriptId?: string
  scriptData?: Script
  // API response tab fields
  apiResponseTitle?: string
  apiResponseData?: string
  apiResponseStatus?: number
  apiResponseDurationMs?: number
  // API request tab (Postman-style editor over a saved or draft request)
  apiRequestInit?: ApiRequestTabInit
  /** Saved request id; null while the tab is an unsaved draft. */
  apiRequestActionId?: string | null
  apiRequestDirty?: boolean
  // Incident/Alert detail
  incidentId?: string
  alertId?: string
  // Workspace tab
  workspaceConfig?: WorkspaceConfig
  // Scratchpad tab — content is owned by the tab itself; passed once
  // on creation, then internally state-managed by ScratchpadTab.
  scratchpadInitialContent?: string
  // Shared
  color?: string
}

/** A terminal tab for a saved session; `isConsole` targets its OOB console. */
function sessionTerminalTab(session: Session, isConsole: boolean, id: string, settings: SessionTerminalSettings): Tab {
  return {
    id,
    type: 'terminal',
    title: isConsole ? `${session.name} — console` : session.name,
    sessionId: session.id,
    profileId: isConsole ? (session.console_profile_id || session.profile_id) : session.profile_id,
    protocol: isConsole ? 'console' : (session.protocol || 'ssh'),
    cliFlavor: session.cli_flavor,
    ...settings,
    color: session.color || undefined,
    status: 'connecting',
  }
}

/** The temporary tab for a Quick Connect that was not saved as a session. */
function quickConnectTab(info: QuickConnectInfo, isEnterprise: boolean, id: string): Tab {
  return {
    id,
    type: 'terminal',
    ...quickConnectTabFields(info, isEnterprise, id),
    fontSize: null,
    fontFamily: null,
    status: 'connecting',
  }
}

/** The tab for an entry restored from the last run. Terminals come back
 *  disconnected, waiting for the user to connect. */
function restoredTab(r: ResolvedTab): Tab {
  switch (r.type) {
    case 'terminal':
      return { ...sessionTerminalTab(r.session, r.console, r.id, r.settings), status: 'disconnected', awaitingConnect: true }
    case 'enterprise-terminal':
      return {
        id: r.id,
        type: 'terminal',
        title: r.title,
        protocol: 'ssh',
        cliFlavor: r.cliFlavor,
        status: 'disconnected',
        awaitingConnect: true,
        enterpriseProfileId: r.profileId,
        enterpriseSessionDefinitionId: r.definitionId,
        enterpriseTargetHost: r.host,
        enterpriseTargetPort: r.port,
      }
    case 'document':
      return { id: r.id, type: 'document', title: r.document.name, status: 'saved', documentId: r.document.id, documentCategory: r.document.category }
    case 'topology':
      return { id: r.id, type: 'topology', title: r.topology.name, status: 'ready', topologyId: r.topology.id }
    case 'script':
      return { id: r.id, type: 'script', title: r.script.name || 'Untitled Script', status: 'ready', scriptId: r.script.id, scriptData: r.script }
    case 'settings':
      return { id: r.id, type: 'settings', title: 'Settings', status: 'ready' }
  }
}

/** Snapshot writes are debounced; pagehide flushes the pending one. */
const TAB_PERSIST_DEBOUNCE_MS = 300

const TERMINAL_POPOUT_SIZE = { width: 800, height: 600, minWidth: 400, minHeight: 300 }
const CHAT_POPOUT_SIZE = { width: 480, height: 720, minWidth: 360, minHeight: 420 }
/** Browser build: how often an open popout window is checked for being closed. */
const BROWSER_POPOUT_POLL_MS = 1000

/** Opens a Tauri popout window; `bounds` reapplies a restored position/size. */
async function createPopoutWindow(
  label: string,
  params: URLSearchParams,
  title: string,
  size: typeof TERMINAL_POPOUT_SIZE,
  bounds: Partial<PopoutBounds> = {},
): Promise<WebviewWindow> {
  const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow')
  return new WebviewWindow(label, {
    url: `index.html?${params.toString()}`,
    title,
    ...size,
    ...bounds,
    decorations: true,
  })
}

/** Browser build: the URL a popout window loads (the web client may be served under /terminal/). */
function browserPopoutUrl(params: URLSearchParams): string {
  const basePath = window.location.pathname.startsWith('/terminal') ? '/terminal/' : '/'
  return `${window.location.origin}${basePath}?${params.toString()}`
}

/** Browser build: window.open features for a popout of this size. */
function browserPopoutFeatures(size: typeof TERMINAL_POPOUT_SIZE): string {
  return `width=${size.width},height=${size.height}`
}

// Type guard helpers
function isTerminalTab(tab: Tab): boolean {
  return tab.type === 'terminal'
}

/** A terminal tab attached to a session's OOB console rather than the device itself. */
function isConsoleTab(tab: Tab): boolean {
  return tab.type === 'terminal' && tab.protocol === 'console'
}

function isDocumentTab(tab: Tab): boolean {
  return tab.type === 'document'
}

function isTopologyTab(tab: Tab): boolean {
  return tab.type === 'topology'
}

function isMopTab(tab: Tab): boolean {
  return tab.type === 'mop'
}

function isNsoTab(tab: Tab): boolean {
  return tab.type === 'nso'
}

function isScriptTab(tab: Tab): boolean {
  return tab.type === 'script'
}

function isSettingsTab(tab: Tab): boolean {
  return tab.type === 'settings'
}

// Get icon for document based on category
function getDocumentIcon(category?: DocumentCategory): React.ReactNode {
  switch (category) {
    case 'notes':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="14" height="14">
          <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
          <polyline points="10 9 9 9 8 9" />
        </svg>
      )
    case 'templates':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="14" height="14">
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <line x1="3" y1="9" x2="21" y2="9" />
          <line x1="9" y1="21" x2="9" y2="9" />
        </svg>
      )
    case 'outputs':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="14" height="14">
          <polyline points="4 17 10 11 4 5" />
          <line x1="12" y1="19" x2="20" y2="19" />
        </svg>
      )
    case 'backups':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="14" height="14">
          <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" />
          <polyline points="17 8 12 3 7 8" />
          <line x1="12" y1="3" x2="12" y2="15" />
        </svg>
      )
    case 'history':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="14" height="14">
          <circle cx="12" cy="12" r="10" />
          <polyline points="12 6 12 12 16 14" />
        </svg>
      )
    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="14" height="14">
          <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
          <polyline points="14 2 14 8 20 8" />
        </svg>
      )
  }
}

// SVG Icons (inline for simplicity)
const Icons = {
  sessions: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M3 9h18" />
      <path d="M9 21V9" />
    </svg>
  ),
  topology: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <circle cx="12" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="18" cy="18" r="3" />
      <path d="M12 9v3M9.5 16.5L12 12M14.5 16.5L12 12" />
    </svg>
  ),
  settings: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <circle cx="12" cy="12" r="3" />
      <path d="M12 1v4M12 19v4M4.22 4.22l2.83 2.83M16.95 16.95l2.83 2.83M1 12h4M19 12h4M4.22 19.78l2.83-2.83M16.95 7.05l2.83-2.83" />
    </svg>
  ),
  terminal: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <polyline points="4 17 10 11 4 5" />
      <line x1="12" y1="19" x2="20" y2="19" />
    </svg>
  ),
  pin: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M12 2L12 12" />
      <path d="M18 8L18 12L6 12L6 8" />
      <path d="M12 12L12 22" />
      <circle cx="12" cy="6" r="2" />
    </svg>
  ),
  pinOff: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M12 2L12 12" />
      <path d="M18 8L18 12L6 12L6 8" />
      <path d="M12 12L12 22" />
      <circle cx="12" cy="6" r="2" />
      <path d="M3 3L21 21" strokeWidth="2" />
    </svg>
  ),
  docs: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z" />
    </svg>
  ),
  changes: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M14.7 6.3a1 1 0 000 1.4l1.6 1.6a1 1 0 001.4 0l3.77-3.77a6 6 0 01-7.94 7.94l-6.91 6.91a2.12 2.12 0 01-3-3l6.91-6.91a6 6 0 017.94-7.94l-3.76 3.76z" />
    </svg>
  ),
  topologyTab: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="14" height="14">
      <circle cx="12" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="18" cy="18" r="3" />
      <path d="M12 9v3M9.5 16.5L12 12M14.5 16.5L12 12" />
    </svg>
  ),
  agents: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <circle cx="9" cy="10" r="1.5" fill="currentColor" />
      <circle cx="15" cy="10" r="1.5" fill="currentColor" />
      <path d="M9 15h6" />
      <path d="M12 2v2" />
      <path d="M8 2h8" />
    </svg>
  ),
  scripts: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M14.5 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V7.5L14.5 2z" />
      <polyline points="14 2 14 8 20 8" />
      <path d="M10 12l-2 2 2 2" />
      <path d="M14 12l2 2-2 2" />
    </svg>
  ),
  quickActions: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
    </svg>
  ),
}

// Icon map for plugin manifest icon names → SVG elements
const pluginIconMap: Record<string, React.ReactNode> = {
  Bell: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 01-3.46 0" />
    </svg>
  ),
  Filter: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
    </svg>
  ),
  FileCode: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M14.5 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V7.5L14.5 2z" />
      <polyline points="14 2 14 8 20 8" />
      <path d="M10 12l-2 2 2 2" />
      <path d="M14 12l2 2-2 2" />
    </svg>
  ),
  Rocket: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 00-2.91-.09z" />
      <path d="M12 15l-3-3a22 22 0 012-3.95A12.88 12.88 0 0122 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 01-4 2z" />
      <path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0" />
      <path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5" />
    </svg>
  ),
  AlertTriangle: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
  ),
  Activity: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
    </svg>
  ),
  pulse: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
    </svg>
  ),
}

// Default plugin icon (puzzle piece)
const defaultPluginIcon = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <path d="M20 7h-4V3a1 1 0 00-1-1h-6a1 1 0 00-1 1v4H4a1 1 0 00-1 1v5h4a2 2 0 010 4H3v5a1 1 0 001 1h5v-4a2 2 0 014 0v4h5a1 1 0 001-1v-5h-4a2 2 0 010-4h4V8a1 1 0 00-1-1z" />
  </svg>
)

type ViewType = 'sessions' | 'topology' | 'docs' | 'changes' | 'agents' | 'workspaces' | string

function AppContent() {
  const [activeView, setActiveView] = useState<ViewType>('sessions')
  const [sidebarOpen, setSidebarOpen] = useState(() => localStorage.getItem('netstacks-sidebar-open') !== 'false')
  // Category the Docs panel should focus (Quick Look Notes / Templates / Outputs).
  const [docsFocusCategory, setDocsFocusCategory] = useState<DocumentCategory | null>(null)
  const [sidebarPinned, setSidebarPinned] = useState(() => loadPanelSettings().leftSidebarPinned)
  const [aiPanelPinned, setAiPanelPinned] = useState(() => loadPanelSettings().aiPanelPinned)
  const [sidebarOverlay, setSidebarOverlay] = useState(() => loadPanelSettings().sidebarOverlay)
  const [hotEdgesEnabled, setHotEdgesEnabled] = useState(() => loadPanelSettings().hotEdgesEnabled)

  // Mode detection (for conditional feature gating)
  const { isEnterprise } = useMode()

  // Feature availability — driven by capabilities. In Personal Mode all
  // local features are always enabled. In Enterprise Mode the Controller
  // dictates which features are licensed.
  const hasFeature = useCapabilitiesStore((s) => s.hasFeature)
  const hasPermission = useCapabilitiesStore((s) => s.hasPermission)
  const isStandalone = useCapabilitiesStore((s) => s.isStandalone)
  const featureIsOn = useFeatures()
  const canTopology = featureIsOn('topology', 'local_topology')
  const canDocs = featureIsOn('docs', 'local_docs')
  const canAgents = featureIsOn('ai', 'local_ai_tools')
  const featureValues = useFeatureStore(s => s.values)
  // The switches are the local agent's; enterprise has nothing to wait for.
  const featuresLoaded = isEnterprise || featureValues !== null
  const getPluginPanels = useCapabilitiesStore((s) => s.getPluginPanels)
  // MOPs is a core feature (not a plugin) — show Changes tab when feature is enabled
  // MOPs no longer needs Documents locally; enterprise keeps its existing rule.
  const canChanges = featureIsOn('mops', 'mops') && (!isEnterprise || canDocs)

  // RBAC permission gating (enterprise only — standalone always shows all tabs)
  const showSessionsTab = isStandalone() || hasPermission('sessions.connect')
  const showDevicesTab = isStandalone() || hasPermission('devices.access')
  const showAgentsTab = isStandalone() || hasPermission('agents.manage')
  const showChangesTab = isStandalone() || hasPermission('mops.manage')

  // Set initial view to first permitted tab after permissions load
  const capabilitiesLoaded = useCapabilitiesStore((s) => s.capabilities !== null)
  const [initialViewSet, setInitialViewSet] = useState(false)
  useEffect(() => {
    if (!capabilitiesLoaded || initialViewSet) return
    setInitialViewSet(true)
    if (showSessionsTab) { setActiveView('sessions'); return }
    if (showDevicesTab) { setActiveView('devices'); return }
    if (canTopology) { setActiveView('topology'); return }
    if (canDocs) { setActiveView('docs'); return }
  }, [capabilitiesLoaded, initialViewSet, showSessionsTab, showDevicesTab, canTopology, canDocs])

  // Filter out admin-only panels like pipeline-rules
  // Incidents and alerts have dedicated panels but still need activity bar icons
  const allPluginPanels = getPluginPanels().filter(pp =>
    pp.panel.id !== 'pipeline-rules'
  )
  const pluginPanels = allPluginPanels.filter(pp =>
    pp.pluginName !== 'incidents' && pp.pluginName !== 'alerts' && pp.pluginName !== 'profiling-agents'
  )
  const canSftp = featureIsOn('sftp', 'local_sftp') || hasFeature('central_sftp')

  // SFTP store subscriptions
  const sftpConnectionCount = useSftpStore(s => s.connections.length)

  // Tunnel store: initialize polling and auto-start tunnels
  const startTunnelPolling = useTunnelStore(state => state.startPolling)
  const stopTunnelPolling = useTunnelStore(state => state.stopPolling)
  const autoStartAll = useTunnelStore(state => state.autoStartAll)

  // Mode logged once at startup (see main.tsx)

  // Global app settings (font, etc.)
  const { settings: appSettings, updateSetting: updateAppSetting } = useSettings()

  // First-run onboarding wizard (SP2)
  const [wizardOpen, setWizardOpen] = useState(false)

  // AI-proposed API Resource prefill (SP5-C): the AI assembles a config and the
  // user enters the secret + saves in this dialog.
  const [prefillApiResource, setPrefillApiResource] = useState<ApiResource | null>(null)

  // Active topology (published by TopologyTabEditor) → AI topology tools.
  // Individual selectors avoid re-rendering App on unrelated store writes.
  const atTopology = useActiveTopologyStore(s => s.topology)
  const atTopologyId = useActiveTopologyStore(s => s.topologyId)
  const atIsTemporary = useActiveTopologyStore(s => s.isTemporary)
  const atSetTopology = useActiveTopologyStore(s => s.setTopology)
  const atPushAction = useActiveTopologyStore(s => s.pushAction)
  const atShowAIActionToast = useActiveTopologyStore(s => s.showAIActionToast)
  const atDeviceStats = useActiveTopologyStore(s => s.deviceStats)
  const atLinkEnrichment = useActiveTopologyStore(s => s.linkEnrichment)
  const atLiveStats = useActiveTopologyStore(s => s.liveStats)
  const topologyAICallbacks = useTopologyAICallbacks({
    topology: atTopology,
    topologyId: atTopologyId,
    isTemporary: atIsTemporary,
    setTopology: atSetTopology ?? (() => {}),
    pushAction: atPushAction ?? ((a) => ({ id: crypto.randomUUID(), timestamp: new Date(), ...a })),
    showAIActionToast: atShowAIActionToast,
    deviceStats: atDeviceStats ?? null,
    linkEnrichment: atLinkEnrichment ?? null,
    liveStats: atLiveStats ?? null,
  }) ?? undefined

  // Seed the docked AI panel with a message and reveal it. Shared by the
  // topology "Ask AI" entry points (free space, device, link).
  const handleAskAISeed = useCallback((content: string) => {
    setAiChatOpen(true)
    setAiPanelCollapsed(false)
    setAiPanelInitialMessages([{ id: `msg_${Date.now()}`, type: 'user', content, timestamp: new Date() }])
  }, [])
  // Team Knowledge: the last terminal (re)connect, announced once when its tab is active.
  const [knowledgeAnnounce, setKnowledgeAnnounce] = useState<{ tabId: string; at: number } | null>(null)
  // Enterprise: the Team Knowledge entry opened from the dock (see EnterpriseContextDialog).
  const [enterpriseContextEntry, setEnterpriseContextEntry] = useState<{ context: SessionContext; sessionKey: string; sessionName: string } | null>(null)
  const [edgeDockSlot, setEdgeDockSlot] = useState<HTMLDivElement | null>(null)
  const handleAskAIAboutContext = useCallback((ctx: SessionContext, deviceName: string) => {
    handleAskAISeed(
      `This device (${deviceName}) has a recorded incident${ctx.ticket_ref ? ` (${ctx.ticket_ref})` : ''}: ${ctx.issue}`
      + (ctx.root_cause ? `\nRoot cause: ${ctx.root_cause}` : '')
      + (ctx.resolution ? `\nResolution: ${ctx.resolution}` : '')
      + `\n\nIs what I'm seeing in this session related, and what should I check first?`,
    )
  }, [handleAskAISeed])
  const handleDiscussTopologyWithAI = useCallback(() => {
    handleAskAISeed(buildTopologySeed('map'))
  }, [handleAskAISeed])
  const handleAskAIAboutElement = useCallback((kind: 'device' | 'link', id: string) => {
    handleAskAISeed(buildTopologySeed(kind, id))
  }, [handleAskAISeed])

  // Apply font settings to CSS custom properties so all components inherit them
  useEffect(() => {
    if (appSettings.fontFamily) {
      document.documentElement.style.setProperty('--font-family', appSettings.fontFamily)
    } else {
      document.documentElement.style.removeProperty('--font-family')
    }
    document.documentElement.style.setProperty('--font-size-base', `${appSettings.fontSize}px`)
    // Small font size is ~85% of base (e.g., 17px base -> 14px small)
    const smallFontSize = Math.round(appSettings.fontSize * 0.85)
    document.documentElement.style.setProperty('--font-size-small', `${smallFontSize}px`)
  }, [appSettings.fontFamily, appSettings.fontSize])

  // Window decorations come from the per-platform tauri.*.conf.json: macOS
  // overlays the traffic lights on the TopBar, Windows draws its caption
  // buttons in the TopBar, Linux keeps the native frame (and its buttons).
  const platform = getPlatform()

  // Toggle liquid-glass effects app-wide. `data-glass="off"` flips the --glass-*
  // tokens to opaque (see index.css), turning glass off everywhere at once.
  useEffect(() => {
    // macOS chrome uses native vibrancy, so the CSS glass look is never used there.
    const glass = platform !== 'macos' && appSettings['ui.glassEffects'] !== false
    document.documentElement.setAttribute('data-glass', glass ? 'on' : 'off')
  }, [platform, appSettings['ui.glassEffects']])


  // Suppress native context menu globally — React onContextMenu handlers
  // show custom menus while this prevents the OS/webview default menu from appearing.
  useEffect(() => {
    const suppress = (e: MouseEvent) => e.preventDefault()
    document.addEventListener('contextmenu', suppress, true)
    return () => document.removeEventListener('contextmenu', suppress, true)
  }, [])

  // Initialize tunnel polling and auto-start saved tunnels (standalone mode only)
  // In enterprise mode, tunnels are managed by the controller admin — don't auto-start
  const tunnelsOn = useLocalFeature('tunnels')
  useEffect(() => {
    // Nothing polls or auto-starts while the Tunnels feature is off.
    if (isEnterprise || !tunnelsOn) return
    startTunnelPolling()
    autoStartAll()
    return () => {
      stopTunnelPolling()
    }
  }, [isEnterprise, tunnelsOn])

  // Auto-switch to SFTP sidebar when first connection opens
  const prevSftpCountRef = useRef(0)
  useEffect(() => {
    if (sftpConnectionCount > prevSftpCountRef.current && sftpConnectionCount > 0) {
      // New connection added — switch to SFTP view
      setActiveView('sftp')
      setSidebarOpen(true)
    }
    if (sftpConnectionCount === 0 && activeView === 'sftp') {
      setActiveView('sessions')
    }
    prevSftpCountRef.current = sftpConnectionCount
  }, [sftpConnectionCount])

  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const stored = Number(localStorage.getItem('netstacks-sidebar-width'))
    return stored >= 280 && stored <= 800 ? stored : 280
  })
  useEffect(() => { localStorage.setItem('netstacks-sidebar-open', String(sidebarOpen)) }, [sidebarOpen])
  useEffect(() => { localStorage.setItem('netstacks-sidebar-width', String(sidebarWidth)) }, [sidebarWidth])
  const [isResizing, setIsResizing] = useState(false)
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false)
  const [clipHistoryOpen, setClipHistoryOpen] = useState(false)
  // Editable paste dialog target: which terminal tab receives the paste, and
  // whether the user asked for a raw (untransformed) paste.
  const [pastePreview, setPastePreview] = useState<{ text: string; tabId: string; raw: boolean } | null>(null)
  const [aiChatOpen, setAiChatOpen] = useState(false)
  const [aiPanelCollapsed, setAiPanelCollapsed] = useState(false)
  const [aiExpandTrigger, setAiExpandTrigger] = useState(0)
  const [aiOverlordActive, setAiOverlordActive] = useState(false)
  const toggleAiPanel = useCallback(() => {
    if (!aiPanelCollapsed && aiChatOpen) {
      setAiChatOpen(false)
    } else {
      setAiChatOpen(true)
      setAiPanelCollapsed(false)
    }
  }, [aiPanelCollapsed, aiChatOpen])
  const [aiPanelInitialMessages, setAiPanelInitialMessages] = useState<AgentMessage[] | undefined>(undefined)
  const [aiExternalPrompt, setAiExternalPrompt] = useState<{ prompt: string; counter: number } | undefined>(undefined)
  const [aiTopologyContext, setAiTopologyContext] = useState<{ topologyId: string; devices: Device[]; refreshCounter: number } | null>(null)
  // Track topology refresh keys to trigger reloads after AI updates
  const [topologyRefreshKeys, setTopologyRefreshKeys] = useState<Record<string, number>>({})

  // AI progress panel state (for background topology enrichment)
  const [aiProgressRunning, setAiProgressRunning] = useState(false)
  const [aiProgressTask, setAiProgressTask] = useState('')
  const [aiProgressLogs, setAiProgressLogs] = useState<AIProgressLog[]>([])
  const [aiProgressPercent, setAiProgressPercent] = useState(0)
  // Store enrichment messages for transfer to AI panel
  const [aiEnrichmentMessages, setAiEnrichmentMessages] = useState<AgentMessage[]>([])
  const [aiEnrichmentComplete, setAiEnrichmentComplete] = useState(false)
  const [aiPopup, setAiPopup] = useState<{
    isOpen: boolean
    position: { x: number; y: number }
    action: 'explain' | 'fix' | 'suggest'
    selectedText: string
    sessionId?: string
    sessionName?: string
  }>({ isOpen: false, position: { x: 0, y: 0 }, action: 'explain', selectedText: '' })
  const [aiFloatingChat, setAiFloatingChat] = useState<{
    isOpen: boolean
    position: { x: number; y: number }
    sessionId?: string
    sessionName?: string
    selectedText?: string
    /** When set, the pop-over auto-sends this prompt on open (contextual Ask-AI help). */
    initialPrompt?: string
  }>({ isOpen: false, position: { x: 0, y: 0 } })
  // macOS Force Touch action popover (force-click on terminal selection)
  const [forcePopover, setForcePopover] = useState<{
    isOpen: boolean
    position: { x: number; y: number }
    context: ForceTouchContext
    options: ForceTouchOption[]
  }>({ isOpen: false, position: { x: 0, y: 0 }, context: { text: '' }, options: [] })
  const [aiScriptGeneratorOpen, setAiScriptGeneratorOpen] = useState(false)
  const [quickConnectOpen, setQuickConnectOpen] = useState(false)
  const [quickConnectInitialHost, setQuickConnectInitialHost] = useState<string | undefined>(undefined)
  const [quickConnectInitialPort, setQuickConnectInitialPort] = useState<number | undefined>(undefined)
  const [showAbout, setShowAbout] = useState(false)
  // Scratchpad: `exists` mounts the floating panel and stays true across
  // minimize/restore (the panel keeps its own buffer while mounted) until
  // the user closes it or pops it to a tab, which unmounts and discards.
  const [scratchpadExists, setScratchpadExists] = useState(false)
  const [scratchpadMinimized, setScratchpadMinimized] = useState(false)
  const [scratchpadMaximized, setScratchpadMaximized] = useState(false)
  const [showNewWorkspace, setShowNewWorkspace] = useState(false)
  const [deployAgentDialogOpen, setDeployAgentDialogOpen] = useState(false)
  const [remoteWindowDeploying, setRemoteWindowDeploying] = useState(false)
  const [profilingChatAgent, setProfilingChatAgent] = useState<{id: string, name: string} | null>(null)
  // Unified tabs state (terminals and documents)
  const [tabs, setTabs] = useState<Tab[]>([])
  const [activeTabId, setActiveTabId] = useState<string | null>(null)
  // The AI Engineer profile name (e.g. "NetBot") used in place of "AI Assistant".
  const assistantName = useAssistantName()

  // Detect if active workspace uses NetStacks Agent — portal AI panel to Zone 3
  const activeWsConfig = useMemo(() => {
    const t = tabs.find(tab => tab.id === activeTabId && tab.type === 'workspace')
    return t?.workspaceConfig ?? null
  }, [tabs, activeTabId])
  const isNetstacksAgentActive = activeWsConfig?.aiTool?.tool === 'netstacks-agent'
  const [aiPortalTarget, setAiPortalTarget] = useState<HTMLElement | null>(null)
  const aiPortalObserverRef = useRef<MutationObserver | null>(null)

  useEffect(() => {
    if (aiPortalObserverRef.current) {
      aiPortalObserverRef.current.disconnect()
      aiPortalObserverRef.current = null
    }

    if (!isNetstacksAgentActive) {
      setAiPortalTarget(null)
      return
    }

    const findTarget = () => {
      const el = document.getElementById('workspace-ai-panel-target')
      const visible = el && el.style.display !== 'none'
      setAiPortalTarget(visible ? el : null)
    }

    findTarget()

    const observer = new MutationObserver(findTarget)
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] })
    aiPortalObserverRef.current = observer

    return () => observer.disconnect()
  }, [isNetstacksAgentActive, activeTabId])

  // Document data cache for document tabs (documentId -> Document)
  const [documentCache, setDocumentCache] = useState<Record<string, Document>>({})

  // Terminal refs for AI agent access (tabId -> TerminalHandle)
  const terminalRefs = useRef<Map<string, TerminalHandle>>(new Map())

  // Script editor refs for AI overlord access (tabId -> ScriptEditorHandle)
  const scriptEditorRefs = useRef<Map<string, ScriptEditorHandle>>(new Map())

  // Tabs ref for stable access in callbacks without causing re-renders
  const tabsRef = useRef(tabs)
  tabsRef.current = tabs

  // Open-tab restore (lib/tabRestore): the open tabs, their order, the active
  // tab and popout windows persist across relaunches. Writing starts only once
  // the restore has run, so the empty initial state never overwrites the
  // saved snapshot.
  const activeTabIdRef = useRef(activeTabId)
  const popoutsRef = useRef(new Map<string, SnapshotPopout>())
  const tabRestoreStartedRef = useRef(false)
  const tabsRestoredRef = useRef(false)
  const persistTimerRef = useRef<number | null>(null)

  const persistTabs = useCallback(() => {
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current)
      persistTimerRef.current = null
    }
    if (!tabsRestoredRef.current) return
    writeTabSnapshot(createTabSnapshot(tabsRef.current, activeTabIdRef.current, [...popoutsRef.current.values()]))
  }, [])

  const schedulePersistTabs = useCallback(() => {
    if (persistTimerRef.current !== null) window.clearTimeout(persistTimerRef.current)
    persistTimerRef.current = window.setTimeout(persistTabs, TAB_PERSIST_DEBOUNCE_MS)
  }, [persistTabs])

  useEffect(() => {
    activeTabIdRef.current = activeTabId
    schedulePersistTabs()
  }, [tabs, activeTabId, schedulePersistTabs])

  useEffect(() => {
    window.addEventListener('pagehide', persistTabs)
    return () => window.removeEventListener('pagehide', persistTabs)
  }, [persistTabs])

  // Keep a popout window in the snapshot: its geometry follows moves and
  // resizes, and it leaves the snapshot when the window is destroyed while the
  // app runs (closed by the user, or popped back in). Quitting ends the
  // process without a later write, so popouts open at quit are reopened.
  const trackPopout = useCallback((win: WebviewWindow, entry: SnapshotPopout) => {
    popoutsRef.current.set(win.label, entry)
    schedulePersistTabs()
    const recordBounds = () => {
      Promise.all([win.outerPosition(), win.innerSize(), win.scaleFactor()])
        .then(([position, size, scale]) => {
          const current = popoutsRef.current.get(win.label)
          if (!current) return
          const { x, y } = position.toLogical(scale)
          const { width, height } = size.toLogical(scale)
          popoutsRef.current.set(win.label, { ...current, bounds: { x, y, width, height } })
          schedulePersistTabs()
        })
        .catch((err) => console.error('[popout] Could not read window geometry:', err))
    }
    recordBounds()
    const unlisteners = [win.onMoved(recordBounds), win.onResized(recordBounds)]
    void win.once('tauri://destroyed', () => {
      popoutsRef.current.delete(win.label)
      schedulePersistTabs()
      unlisteners.forEach(unlisten => void unlisten.then(fn => fn()))
    })
  }, [schedulePersistTabs])

  const reopenPopout = useCallback(async (p: ResolvedPopout) => {
    const bounds = await popoutWindowBounds(p.bounds)
    let popout: WebviewWindow
    let entry: SnapshotPopout
    if (p.kind === 'chat') {
      popout = await createPopoutWindow(p.label, new URLSearchParams({ popout: 'chat', title: p.title }), p.title, CHAT_POPOUT_SIZE, bounds)
      entry = p
    } else {
      const tab = restoredTab(p.terminal)
      popout = await createPopoutWindow(p.label, popoutTerminalParams(tab), tab.title, TERMINAL_POPOUT_SIZE, bounds)
      entry = { kind: 'terminal', label: p.label, tab: p.tab, bounds: p.bounds }
    }
    popout.once('tauri://created', () => trackPopout(popout, entry))
    popout.once('tauri://error', (e) => console.error('[popout] Failed to reopen window:', e))
  }, [trackPopout])

  // Browser build: a popout is a plain window. It stays in the snapshot while
  // open and leaves it once closed — polled, since a closing window fires
  // nothing its opener can rely on.
  const browserPopupsRef = useRef(new Map<string, Window>())
  const trackBrowserPopout = useCallback((popup: Window, entry: SnapshotPopout) => {
    popoutsRef.current.set(entry.label, entry)
    browserPopupsRef.current.set(entry.label, popup)
    schedulePersistTabs()
    const timer = window.setInterval(() => {
      if (!popup.closed) return
      window.clearInterval(timer)
      popoutsRef.current.delete(entry.label)
      browserPopupsRef.current.delete(entry.label)
      schedulePersistTabs()
    }, BROWSER_POPOUT_POLL_MS)
  }, [schedulePersistTabs])

  // The app unmounts when an enterprise user signs out (it mounts per signed-in
  // user): save their open tabs for their next sign-in, then close their popout
  // windows so none of their sessions stay on screen.
  useEffect(() => {
    const popouts = popoutsRef.current
    const browserPopups = browserPopupsRef.current
    return () => {
      persistTabs()
      tabsRestoredRef.current = false
      const labels = [...popouts.keys()]
      if (isTauri && labels.length > 0) {
        void import('@tauri-apps/api/webviewWindow').then(({ WebviewWindow }) => {
          for (const label of labels) void WebviewWindow.getByLabel(label).then(win => win?.close())
        })
      }
      for (const popup of browserPopups.values()) popup.close()
    }
  }, [persistTabs])

  // Browser build: a popout still open from before a reload is adopted as-is
  // (loading it again would drop its session); otherwise a new window opens.
  // Returns false when the browser blocks the window (no user gesture).
  const reopenBrowserPopout = useCallback((p: ResolvedPopout): boolean => {
    const chat = p.kind === 'chat'
    const popup = window.open('', p.label, browserPopoutFeatures(chat ? CHAT_POPOUT_SIZE : TERMINAL_POPOUT_SIZE))
    if (!popup) return false
    if (popup.location.href === 'about:blank') {
      const params = chat ? new URLSearchParams({ popout: 'chat', title: p.title }) : popoutTerminalParams(restoredTab(p.terminal))
      popup.location.href = browserPopoutUrl(params)
    }
    trackBrowserPopout(popup, chat ? p : { kind: 'terminal', label: p.label, tab: p.tab })
    return true
  }, [trackBrowserPopout])

  // Standalone split view state (Phase 25: fluid split - independent of groups)
  const [splitTabs, setSplitTabs] = useState<string[]>([])

  useEffect(() => {
    // Restore once the app can resolve what the snapshot references. (In
    // enterprise the app mounts only once a user is signed in, so the
    // snapshot read is that user's.)
    // …and, locally, once the feature switches are known: a saved tab of a
    // feature that is off is not restored.
    if (!capabilitiesLoaded || !featuresLoaded || tabRestoreStartedRef.current) return
    tabRestoreStartedRef.current = true
    const snapshot = readTabSnapshot()
    if (!snapshot) {
      tabsRestoredRef.current = true
      return
    }
    resolveTabSnapshot(snapshot, { isEnterprise, canDocs, canTopology, canScripts: featureIsOn('scripts'), canAi: canAgents })
      .then((resolved) => {
        const restored = resolved.tabs.map(restoredTab)
        if (isTauri) {
          for (const popout of resolved.popouts) {
            reopenPopout(popout).catch((err) => console.error('[popout] Failed to reopen window:', err))
          }
        } else {
          // A browser may refuse to open windows outside a user gesture: a
          // popped-out terminal it refuses comes back as a tab instead. (A
          // popped-out chat's conversation stays reachable from the AI panel.)
          for (const popout of resolved.popouts) {
            if (!reopenBrowserPopout(popout) && popout.kind === 'terminal') restored.push(restoredTab(popout.terminal))
          }
        }
        const documents = resolved.tabs.flatMap(t => t.type === 'document' ? [[t.document.id, t.document] as const] : [])
        setDocumentCache(prev => ({ ...prev, ...Object.fromEntries(documents) }))
        // Tabs opened while the restore was in flight stay, after the restored ones.
        setTabs(prev => [...restored.filter(t => !prev.some(p => p.id === t.id)), ...prev])
        setActiveTabId(prev => prev ?? resolved.activeTabId)
      })
      .catch((err) => console.error('[tabRestore] Failed to restore tabs:', err))
      .finally(() => {
        tabsRestoredRef.current = true
        schedulePersistTabs()
      })
  }, [capabilitiesLoaded, featuresLoaded, isEnterprise, canDocs, canTopology, canAgents, featureIsOn, reopenPopout, reopenBrowserPopout, schedulePersistTabs])

  // Tab context menu state
  const [contextMenuPosition, setContextMenuPosition] = useState<{ x: number; y: number } | null>(null)
  const [contextMenuTabId, setContextMenuTabId] = useState<string | null>(null)
  const [tabGroups, setTabGroups] = useState<TabGroup[]>([])

  // Split pane resize state (Phase 25: resizable split views)
  const [splitPaneSizes, setSplitPaneSizes] = useState<Record<string, number[]>>({})
  const [isResizingSplit, setIsResizingSplit] = useState(false)
  const [resizingSplitIndex, setResizingSplitIndex] = useState<number | null>(null)
  const splitContainerRef = useRef<HTMLDivElement>(null)
  const sidebarHeaderExtrasRef = useRef<HTMLSpanElement>(null)
  const restoringLayoutRef = useRef(false) // Guard against multiple rapid clicks
  const hotEdgeTimerRef = useRef<number | null>(null)

  // Split pane drag state (Phase 25: drag to reorder/remove)
  const [draggingSplitTabId, setDraggingSplitTabId] = useState<string | null>(null)
  const [splitDropTargetId, setSplitDropTargetId] = useState<string | null>(null)

  // Tab-to-edge drag state (Phase 25: SecureCRT-style drag to create splits)
  const [draggingTabId, setDraggingTabId] = useState<string | null>(null)
  const [edgeDropZone, setEdgeDropZone] = useState<'left' | 'right' | 'top' | 'bottom' | null>(null)

  // Saved groups state (Plan 1: Tab Groups Redesign)
  const [liveGroupId, setLiveGroupId] = useState<string | null>(null)
  const [groupsRefreshKey, setGroupsRefreshKey] = useState(0)
  const [pendingLaunch, setPendingLaunch] = useState<Group | null>(null)
  const [defaultLaunchAction, setDefaultLaunchAction] = useState<LaunchChoice | null>(() => {
    const v = localStorage.getItem('defaultLaunchAction');
    return v === 'alongside' || v === 'replace' || v === 'new_window' ? v : null;
  })
  const [namePrompt, setNamePrompt] = useState<{ title: string; onConfirm: (name: string) => void } | null>(null)

  // Tab bar reorder drop target
  const [tabReorderDropTarget, setTabReorderDropTarget] = useState<{ tabId: string; side: 'before' | 'after' } | null>(null)

  // Layout types: horizontal (side-by-side), vertical (stacked),
  // '2-top-1-bottom' (2 on top row, 1 spanning bottom), '1-top-2-bottom' (1 spanning top, 2 on bottom)
  const [splitLayout, setSplitLayout] = useState<'horizontal' | 'vertical' | '2-top-1-bottom' | '1-top-2-bottom'>('horizontal')
  // Pane sizes are stored per layout × pane count. A single shared entry
  // meant a 2-pane [70,30] leaked into a freshly added third pane and pushed
  // it off-screen.
  const splitSizeKey = `${splitLayout}:${Math.min(splitTabs.length, 4)}`

  // Split pane context menu state (Phase 25)
  const [splitContextMenuPosition, setSplitContextMenuPosition] = useState<{ x: number; y: number } | null>(null)
  const [splitContextMenuTabId, setSplitContextMenuTabId] = useState<string | null>(null)

  // Discovery modal state
  const [discoveryModalOpen, setDiscoveryModalOpen] = useState(false)
  const [discoveryGroupName, setDiscoveryGroupName] = useState('')
  const [discoveryDevices, setDiscoveryDevices] = useState<{ name: string; tabId: string; sessionId?: string; ip?: string; profileId?: string; snmpProfileId?: string; cliFlavor?: string; credentialId?: string; snmpCredentialId?: string }[]>([])
  const [discoveryTargetTopologyId, setDiscoveryTargetTopologyId] = useState<string | null>(null)

  // Discovery toast state
  const [discoveryToast, setDiscoveryToast] = useState<{
    isVisible: boolean;
    deviceName: string;
    groupName: string;
    tabId: string;
  } | null>(null)

  // Selected sessions state (for keyboard shortcut)
  const [selectedSessionIds, setSelectedSessionIds] = useState<string[]>([])

  // Session settings dialog state (for tab/terminal context menu)
  const [sessionSettingsSession, setSessionSettingsSession] = useState<Session | null>(null)
  // Where the dialog opens. 'console' = opened via "Open Console" on a tab whose
  // session has no console access yet (adds Save & Open Console); 'context' +
  // contextId = a Team Knowledge entry to show expanded.
  const [sessionSettingsTarget, setSessionSettingsTarget] = useState<{ tab: SessionSettingsTab; contextId?: string } | null>(null)
  // Track session updates from terminal context menu to sync with SessionPanel
  const [externalSessionUpdate, setExternalSessionUpdate] = useState<Session | null>(null)

  // Share session dialog state
  const [shareSessionTabId, setShareSessionTabId] = useState<string | null>(null)
  // Track which sessions are actively shared: sessionId -> { token, viewerCount }
  const [sharedSessions, setSharedSessions] = useState<Map<string, { token: string; viewerCount: number }>>(new Map())

  // Enterprise connect dialog state (for credential selection before SSH connection)
  const [enterpriseConnectSession, setEnterpriseConnectSession] = useState<EnterpriseSession | null>(null)
  // The device's assigned profile id (device-anchored default) for the connect
  // dialog, so it can label which profile the "Device default" option resolves to.
  const [enterpriseConnectDeviceProfileId, setEnterpriseConnectDeviceProfileId] = useState<string | null>(null)

  // Profiles state (for looking up profile defaults like font size)
  const [profiles, setProfiles] = useState<CredentialProfile[]>([])

  // Load profiles on mount and refresh when profiles change
  useEffect(() => {
    if (!isEnterprise) {
      listProfiles().then(setProfiles).catch(console.error)
    }
    const handleProfilesChanged = () => {
      listProfiles().then(setProfiles).catch(console.error)
    }
    window.addEventListener('profiles-changed', handleProfilesChanged)
    return () => window.removeEventListener('profiles-changed', handleProfilesChanged)
  }, [isEnterprise])

  // Troubleshooting session state (Phase 26)
  const [troubleshootingDialogOpen, setTroubleshootingDialogOpen] = useState(false)
  // Honor the user's troubleshooting setting at boot — the panel's
  // checkbox feeds the same flag, so hardcoding `true` here made the
  // setting silently no-op for the app-level quick-start flow.
  const [captureAIConversations, setCaptureAIConversations] = useState(
    () => getTroubleshootingSettings().captureAIConversations
  )


  // Selected device for the device overlays (topologies themselves live in tabs)
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null)

  // Device details overlay state
  const [deviceOverlay, setDeviceOverlay] = useState<{
    device: Device | null;
    position: { x: number; y: number } | null;
  }>({ device: null, position: null })

  // Connection details overlay state
  const [connectionOverlay, setConnectionOverlay] = useState<{
    connection: Connection | null;
    position: { x: number; y: number } | null;
  }>({ connection: null, position: null })

  // Default context menu state (right-click in non-custom areas)
  const [defaultContextMenuPosition, setDefaultContextMenuPosition] = useState<{ x: number; y: number } | null>(null)
  const [defaultContextMenuItems, setDefaultContextMenuItems] = useState<MenuItem[]>([])

  // Device context menu state (right-click)
  const [deviceContextMenu, setDeviceContextMenu] = useState<{
    device: Device | null;
    topologyId: string | null;
    position: { x: number; y: number } | null;
  }>({ device: null, topologyId: null, position: null })

  // Multi-send hook
  const {
    toggleMultiSend,
    isMultiSendEnabled,
    selectAllTerminals,
    registerListener,
    broadcast
  } = useMultiSend()

  // Keyboard shortcuts hook (shared store — Settings edits apply live)
  const keyboard = useKeyboard()
  // The agent copy is the profile's source of truth for custom bindings.
  // Enterprise loads the signed-in user's bindings on sign-in (hooks/useKeyboard).
  useEffect(() => { if (!isEnterprise) void loadKeybindingsFromBackend() }, [isEnterprise])

  // Tab multi-selection (Phase 25)
  const {
    selectedTabIds,
    toggleSelection: toggleTabSelection,
    rangeSelect: rangeSelectTab,
    isSelected: isTabSelected,
    clearSelection: clearTabSelection,
    selectionCount: tabSelectionCount
  } = useTabSelection()

  // Enrichment context for storing device/link data
  const { deviceEnrichments, getLinkEnrichment, setDeviceEnrichment } = useEnrichment()

  // Troubleshooting session hook (Phase 26)
  const {
    session: troubleshootingSession,
    isActive: isTroubleshootingActive,
    startSession: startTroubleshootingSession,
    addEntry: addTroubleshootingEntry,
    attachTopology: attachTroubleshootingTopology,
    endSession: endTroubleshootingSession,
    isCapturing: isTroubleshootingCapturing,
    setOnTimeout: setTroubleshootingTimeout,
  } = useTroubleshootingSession()

  // (`useCertRenewal()` used to be called here. The hook was always a
  // no-op — its body returned early because the cert renewal flow it
  // implemented required the sidecar's /cert/* endpoints to be alive
  // in enterprise mode, but the sidecar exits in enterprise mode by
  // design. See authStore.ts for the one-time-at-login cert flow that
  // actually runs today. Removed in S-8a.)

  // Computed values for StatusBar
  const connectedCount = useMemo(() => {
    return tabs.filter(tab => tab.status === 'connected').length
  }, [tabs])

  // Track which settings tab to open (for deep-linking from popovers)
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTab | undefined>(undefined)
  // Bumped on every openSettingsTab call so a repeated request (same or
  // different section) re-navigates an already-open Settings tab.
  const [settingsTabRequest, setSettingsTabRequest] = useState(0)

  // Open settings as a tab (VS Code style) - deduplicates to single settings tab
  // Derived from tab state (not the ref map) so render stays pure; the handle
  // itself is only read inside event handlers.
  const activeTabIsTerminal = tabs.some(t => t.id === activeTabId && t.type === 'terminal')

  // Paste a history clip into the active terminal tab through xterm's paste path.
  // App-level pastes (clipboard history) use the terminal's own smart paste,
  // so the confirm-dialog / preset decision lives in exactly one place.
  // NS-APP-30: the palette / clipboard history / paste preview are raw overlays,
  // so closing them leaves focus on <body>. Hand it back to the active terminal
  // once the overlay has unmounted — but only if nothing else (a dialog a
  // command just opened, an input) has claimed focus in the meantime.
  const restoreTerminalFocus = useCallback(() => {
    setTimeout(() => {
      const active = document.activeElement
      if (active && active !== document.body) return
      const id = activeTabIdRef.current
      if (!id || !terminalRefs.current.has(id)) return
      document.querySelector<HTMLElement>(`[data-terminal-id="${CSS.escape(id)}"] .xterm-helper-textarea`)?.focus()
    }, 50)
  }, [])

  // Give the terminal the keyboard whenever its tab becomes the active one
  // (opened or switched to by shortcut, or exposed by closing another tab).
  // Without this, focus sits on <body> and typed keys go nowhere until the
  // user clicks into the terminal.
  useEffect(() => {
    restoreTerminalFocus()
  }, [activeTabId, restoreTerminalFocus])

  const pasteClipIntoActiveTerminal = (clip: Clip) => {
    const handle = activeTabId ? terminalRefs.current.get(activeTabId) : undefined
    if (!handle) {
      showToast('No active terminal to paste into', 'warning')
      return
    }
    handle.pasteSmart(clip.text)
  }

  // API resources + saved requests moved out of Settings into the API
  // section of the Workspaces sidebar. Kept as a helper so the old deep
  // links (AI tool, command palette, status-bar "Manage…") land there.
  const openApiClient = useCallback(() => {
    // M1: these deep links (AI tool, command palette, status-bar "Manage…")
    // would otherwise navigate to a panel that is gated off in enterprise,
    // leaving an empty sidebar. The API section is not shown in enterprise
    // mode, so there is nothing to show there either way.
    if (isEnterprise) return
    setActiveView('workspaces')
    setSidebarOpen(true)
    revealApiClient()
  }, [isEnterprise])

  const openSettingsTab = useCallback((tab?: SettingsTab) => {
    if (tab === 'apiResources' || tab === 'quickCalls') {
      openApiClient()
      return
    }
    setSettingsInitialTab(tab)
    setSettingsTabRequest(n => n + 1)
    const existing = tabs.find(t => isSettingsTab(t))
    if (existing) {
      setActiveTabId(existing.id)
    } else {
      const newTab: Tab = {
        id: 'settings',
        type: 'settings',
        title: 'Settings',
        status: 'ready' as DetailStatus,
      }
      setTabs(prev => [...prev, newTab])
      setActiveTabId('settings')
    }
  }, [tabs, openApiClient])

  const openWorkspaceTab = useCallback(async (config: WorkspaceConfig) => {
    const existingTab = tabs.find(t => t.type === 'workspace' && t.workspaceConfig?.id === config.id)
    if (existingTab) {
      setActiveTabId(existingTab.id)
      setShowNewWorkspace(false)
      return
    }

    const isNewWorkspace = !existingTab
    await addSavedWorkspace(config)

    // Write AI tool init file if this is a new workspace and the tool expects one
    if (isNewWorkspace && config.mode === 'local') {
      const filename = aiToolInitFilename(config.aiTool.tool)
      if (filename) {
        try {
          const fileOps = new LocalFileOps()
          const fullPath = `${config.rootPath}/${filename}`
          const exists = await fileOps.exists(fullPath)
          if (!exists) {
            const prompt = await getWorkspaceInitPrompt() || DEFAULT_WORKSPACE_INIT_PROMPT
            await fileOps.writeFile(fullPath, prompt)
            logger.log(`Created workspace init file: ${filename}`)
          }
        } catch (err) {
          console.error('Failed to write workspace init file:', err)
          // Don't fail workspace creation if seed write fails
        }
      }
    }

    const newTab: Tab = {
      id: `workspace-${config.id}`,
      type: 'workspace',
      title: config.name,
      status: 'ready' as DetailStatus,
      workspaceConfig: config,
    }
    setTabs(prev => [...prev, newTab])
    setActiveTabId(newTab.id)
    setShowNewWorkspace(false)
  }, [tabs])

  const openBackupHistoryTab = useCallback((deviceId: string, deviceName: string) => {
    // Backup history is enterprise-only (Controller /config/* routes). Callers
    // include AI-panel navigation callbacks that fire in any mode, so gate here.
    if (!isEnterprise) return
    const existing = tabs.find(t => t.type === 'backup-history' && t.backupDeviceId === deviceId)
    if (existing) {
      setActiveTabId(existing.id)
      return
    }
    const newTab: Tab = {
      id: `backup-${deviceId}-${Date.now()}`,
      type: 'backup-history',
      title: `Backups: ${deviceName}`,
      status: 'ready' as DetailStatus,
      deviceName,
      backupDeviceId: deviceId,
    }
    setTabs(prev => [...prev, newTab])
    setActiveTabId(newTab.id)
  }, [tabs, isEnterprise])

  const activeSessionName = useMemo(() => {
    if (!activeTabId) return undefined
    const activeTab = tabs.find(t => t.id === activeTabId)
    return activeTab?.title
  }, [activeTabId, tabs])

  // SFTP status bar: is active tab an SSH terminal?
  const isTerminalFocused = useMemo(() => {
    const tab = tabs.find(t => t.id === activeTabId)
    return tab?.type === 'terminal' && tab?.protocol === 'ssh'
  }, [tabs, activeTabId])

  // Session ID of the active SSH tab (passed to pre-fill WorkspaceNewDialog)
  const activeTabSessionId = useMemo(() => {
    const tab = tabs.find(t => t.id === activeTabId)
    return tab?.type === 'terminal' ? tab.sessionId : undefined
  }, [tabs, activeTabId])

  // Open SFTP for a given session (reusable helper)
  const openSftpForSession = useCallback(async (sessionId: string) => {
    const sftpState = useSftpStore.getState()
    if (sftpState.getConnectionForSession(sessionId)) {
      // Already connected — just show panel
      sftpState.showPanel()
      setActiveView('sftp')
      setSidebarOpen(true)
      return
    }

    try {
      // Find the tab for this session to get enterprise fields
      const tab = tabs.find(t => t.sessionId === sessionId)

      if (isEnterprise) {
        // Enterprise mode: use tab data directly (no local session list)
        if (!tab) return
        await sftpState.openConnection({
          sessionId,
          deviceName: tab.title,
          cliFlavor: tab.cliFlavor || 'auto',
          sftpStartPath: null,
          enterpriseProfileId: tab.enterpriseProfileId,
          enterpriseTargetHost: tab.enterpriseTargetHost,
          enterpriseTargetPort: tab.enterpriseTargetPort,
        })
      } else {
        // Standalone mode: fetch session details from local agent
        const allSessions = await listSessions()
        const session = allSessions.find((s: any) => s.id === sessionId)
        if (!session) return

        await sftpState.openConnection({
          sessionId: session.id,
          deviceName: session.name,
          cliFlavor: session.cli_flavor,
          sftpStartPath: session.sftp_start_path || null,
        })
      }
      setActiveView('sftp')
      setSidebarOpen(true)
    } catch (err) {
      console.error('Failed to open SFTP:', err)
      showToast(`Failed to open SFTP: ${getErrorMessage(err, 'unknown error')}`, 'error')
    }
  }, [tabs, isEnterprise])

  // SFTP toggle handler for status bar
  const handleStatusBarSftp = useCallback(async () => {
    const tab = tabs.find(t => t.id === activeTabId)
    if (!tab || tab.type !== 'terminal' || !tab.sessionId) return

    const sftpState = useSftpStore.getState()
    const existing = sftpState.getConnectionForSession(tab.sessionId)

    if (existing) {
      const wasVisible = sftpState.panelVisible
      sftpState.togglePanel()
      if (wasVisible) {
        // Toggling off — switch away from SFTP view
        setActiveView('sessions')
      } else {
        // Toggling on — switch to SFTP view
        setActiveView('sftp')
        setSidebarOpen(true)
      }
    } else {
      await openSftpForSession(tab.sessionId)
    }
  }, [tabs, activeTabId, openSftpForSession])

  // Get tabs to render in split view (standalone split - independent of groups)
  // Limited to 4 tabs max for clean layouts (side-by-side or 2x2 grid)
  const splitViewTabs = useMemo(() => {
    // Use standalone splitTabs if we have 2+ tabs in split
    if (splitTabs.length >= 2) {
      return splitTabs
        .slice(0, 4) // Limit to 4 tabs max
        .map(tabId => tabs.find(t => t.id === tabId))
        .filter((t): t is Tab => t !== undefined)
    }
    return null
  }, [splitTabs, tabs])

  // Stable identity per tab-set so consumers (NewTopologyDialog effect deps)
  // don't re-run on every App render.
  const connectedSessionIds = useMemo(
    () => tabs
      .filter(tab => isTerminalTab(tab) && tab.status === 'connected' && tab.sessionId)
      .map(tab => tab.sessionId!),
    [tabs],
  )

  // Check if active tab is part of the split view (for showing split vs single view)
  const isActiveTabInSplit = useMemo(() => {
    return splitViewTabs?.some(t => t.id === activeTabId) ?? false
  }, [splitViewTabs, activeTabId])

  // Memoize available sessions for AI panels to prevent infinite re-render loops.
  // Uses tab.id (unique per tab) so duplicate tabs to the same device are distinguishable.
  const availableSessions = useMemo(() => {
    return tabs
      .filter(tab => tab.type === 'terminal' && (tab.sessionId || tab.enterpriseSessionDefinitionId))
      .map(tab => ({
        id: tab.id,
        name: tab.title,
        connected: tab.status === 'connected',
        cliFlavor: tab.cliFlavor,
        // Saved session-definition id — what device memory + tribal context are
        // keyed on. tab.id is a runtime id (ssh-<uuid>-<ts>); memory is stored
        // under the saved id, so the AI side panel must look it up by this.
        savedSessionId: tab.sessionId || tab.enterpriseSessionDefinitionId,
        // Console tabs are addressed by run_console_command, never run_command.
        protocol: tab.protocol,
      }))
  }, [tabs])

  // Sidebar resize handlers
  const startResizing = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    setIsResizing(true)
  }, [])

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing) return
      // Account for activity bar width (48px)
      const newWidth = e.clientX - 48
      // Clamp between 280 and 800 (280px minimum to fit toolbar buttons in one row)
      setSidebarWidth(Math.max(280, Math.min(800, newWidth)))
    }

    const handleMouseUp = () => {
      setIsResizing(false)
    }

    if (isResizing) {
      document.addEventListener('mousemove', handleMouseMove)
      document.addEventListener('mouseup', handleMouseUp)
      document.body.style.cursor = 'col-resize'
      document.body.style.userSelect = 'none'
    }

    return () => {
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
  }, [isResizing])

  // Listen for panel settings changes
  useEffect(() => {
    const handleSettingsChanged = (e: Event) => {
      const customEvent = e as CustomEvent<PanelSettings>
      setSidebarPinned(customEvent.detail.leftSidebarPinned)
      setAiPanelPinned(customEvent.detail.aiPanelPinned)
      setSidebarOverlay(customEvent.detail.sidebarOverlay)
      setHotEdgesEnabled(customEvent.detail.hotEdgesEnabled)
    }
    window.addEventListener(PANEL_SETTINGS_CHANGED, handleSettingsChanged)
    return () => window.removeEventListener(PANEL_SETTINGS_CHANGED, handleSettingsChanged)
  }, [])

  const handleActivityClick = (view: ViewType) => {
    if (activeView === view) {
      setSidebarOpen(!sidebarOpen)
    } else {
      setActiveView(view)
      setSidebarOpen(true)
    }
    // Reset profiling chat state when switching away from profiling-agents
    if (view !== 'plugin:profiling-agents:profiling-agents-list') {
      setProfilingChatAgent(null)
    }
  }

  // When a workspace tab becomes active, switch the sidebar to the workspaces
  // view so the file explorer shows. The sidebar's pinned/open state is left
  // alone — it honors the user's panel settings like every other tab.
  const isWorkspaceTabActive = useMemo(() => {
    const t = tabs.find(tab => tab.id === activeTabId)
    return t?.type === 'workspace'
  }, [tabs, activeTabId])

  useEffect(() => {
    // M1: the other entry points are gated, but PERSISTED tab state can still
    // restore a workspace tab in enterprise. Without this guard that would set
    // activeView='workspaces' against a now-gated panel render — an empty
    // sidebar, i.e. a regression introduced by the gating itself.
    if (isWorkspaceTabActive && !isEnterprise) {
      setActiveView('workspaces')
    }
  }, [isWorkspaceTabActive, isEnterprise])

  // Auto-collapse sidebar when unpinned and clicking main area.
  // React events bubble through portal trees, so a click on a file in the
  // workspace file explorer (portaled INTO the sidebar DOM but still a
  // React child of the workspace tab inside main-area) would close the
  // sidebar. Check the DOM target — if it's inside .sidebar or
  // .activity-bar, leave the sidebar open.
  const handleMainAreaClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (!sidebarPinned && sidebarOpen) {
      const target = e.target as HTMLElement
      if (target.closest('.sidebar') || target.closest('.activity-bar')) {
        return
      }
      setSidebarOpen(false)
    }
  }, [sidebarPinned, sidebarOpen])

  const getSidebarTitle = () => {
    switch (activeView) {
      case 'sessions': return isEnterprise ? 'Devices' : 'Sessions'
      case 'topology': return 'Topology'
      case 'docs': return 'Documents'
      case 'changes': return 'Changes'
      case 'agents': return 'Agents'
      case 'sftp': return 'SFTP Browser'
      case 'workspaces': return 'Workspaces'
      case 'nso-services': return 'NSO Services'
      default: {
        // Check for plugin panel
        const pluginPanel = pluginPanels.find(
          p => `plugin:${p.pluginName}:${p.panel.id}` === activeView
        )
        return pluginPanel?.panel.label ?? 'Panel'
      }
    }
  }

  // Note: Old Phase 20 session topology loading removed in Phase 20.1
  // Topologies now open as tabs via TopologyTabEditor

  // Note: Device position changes now handled by TopologyTabEditor

  // Handle device selection from panel or canvas (with optional screen position for overlay)
  const handleTopologyDeviceSelect = useCallback((device: Device, screenPosition?: { x: number; y: number }) => {
    setSelectedDeviceId(device.id)
    // Show device details overlay if screen position provided
    if (screenPosition) {
      setDeviceOverlay({ device, position: screenPosition })
    }
  }, [])

  // Close device details overlay
  const handleDeviceOverlayClose = useCallback(() => {
    setDeviceOverlay({ device: null, position: null })
  }, [])

  // Focus terminal for device (if it has an active session)
  const handleFocusTerminal = useCallback((device: Device) => {
    // Find tab with matching sessionId
    const tab = tabs.find(t => t.sessionId === device.sessionId)
    if (tab) {
      setActiveTabId(tab.id)
    }
    handleDeviceOverlayClose()
  }, [tabs])

  // Open AI chat with device context
  const handleOpenAIChat = useCallback((device: Device) => {
    logger.log('Opening AI Chat for device:', device.name)
    setAiChatOpen(true)
    handleDeviceOverlayClose()
  }, [])

  // Open AI chat from terminal with session context
  // Terminal context reaches the AI via the getTerminalContext callback.
  const handleOpenAIChatFromTerminal = useCallback(() => {
    setAiChatOpen(true)
    setAiExpandTrigger(t => t + 1) // Expand if collapsed
  }, [])

  // Handle AI action from terminal context menu (inline popup)
  const handleTerminalAIAction = useCallback((action: string, text: string, position: { x: number; y: number }, sessionId?: string, sessionName?: string) => {
    setAiPopup({
      isOpen: true,
      position,
      action: action as 'explain' | 'fix' | 'suggest',
      selectedText: text,
      sessionId,
      sessionName,
    })
  }, [])

  // Cmd+I inside a prose Monaco editor (markdown / plaintext / log /
  // text / rst) dispatches a window event instead of opening the
  // inline-edit overlord — code rewrites in prose docs are useless.
  // Listen here and route to the same AIInlinePopup the terminal
  // "Ask AI" context menu uses, with full agent capability.
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<OverlordOpenAIPopupDetail>).detail
      if (!detail) return
      setAiPopup({
        isOpen: true,
        position: detail.position,
        action: 'explain',
        selectedText: detail.selectedText,
      })
    }
    window.addEventListener(OVERLORD_OPEN_AI_POPUP_EVENT, handler as EventListener)
    return () => window.removeEventListener(OVERLORD_OPEN_AI_POPUP_EVENT, handler as EventListener)
  }, [])

  // Handle floating AI chat from terminal context menu
  const handleTerminalAIFloatingChat = useCallback((position: { x: number; y: number }, sessionId?: string, sessionName?: string, selectedText?: string) => {
    setAiFloatingChat({
      isOpen: true,
      position,
      sessionId,
      sessionName,
      selectedText,
    })
  }, [])

  // Contextual "Ask AI" help (AskAiHelp buttons in settings) → open the floating
  // pop-over anchored near the click and auto-send the help question.
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<import('./components/AskAiHelp').AskAiHelpDetail>).detail
      if (!detail) return
      // Keep the pop-over on-screen for clicks near the right/bottom edges.
      const x = Math.min(detail.position.x, window.innerWidth - 380)
      const y = Math.min(detail.position.y, window.innerHeight - 420)
      setAiFloatingChat({
        isOpen: true,
        position: { x: Math.max(12, x), y: Math.max(12, y) },
        initialPrompt: detail.prompt,
      })
    }
    window.addEventListener(ASK_AI_HELP_EVENT, handler as EventListener)
    return () => window.removeEventListener(ASK_AI_HELP_EVENT, handler as EventListener)
  }, [])

  // First-run onboarding wizard: show once on first launch (standalone only —
  // enterprise AI/integrations are controller-managed). Skipping/finishing sets
  // app.setupComplete; reopen via the command palette.
  useEffect(() => {
    if (!capabilitiesLoaded) return
    if (isStandalone() && !appSettings['app.setupComplete']) {
      setWizardOpen(true)
    }
    // Run once after capabilities resolve.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capabilitiesLoaded])

  const handleWizardClose = useCallback(() => {
    setWizardOpen(false)
    updateAppSetting('app.setupComplete', true)
  }, [updateAppSetting])

  // Re-open the setup wizard from Settings → General → Onboarding.
  useEffect(() => {
    const handler = () => setWizardOpen(true)
    window.addEventListener('netstacks:open-setup-wizard', handler)
    return () => window.removeEventListener('netstacks:open-setup-wizard', handler)
  }, [])

  const handleWizardOpenIntegrations = useCallback(() => {
    handleWizardClose()
    openSettingsTab('integrations')
  }, [handleWizardClose, openSettingsTab])

  // AI proposes an API Resource → open the dialog pre-filled (SP5-C).
  useEffect(() => {
    const handler = (e: Event) => {
      const d = (e as CustomEvent<Partial<ApiResource>>).detail
      if (!d) return
      setPrefillApiResource({
        id: '',
        name: d.name || '',
        base_url: d.base_url || '',
        auth_type: (d.auth_type as ApiResource['auth_type']) || 'none',
        auth_header_name: d.auth_header_name,
        test_path: d.test_path,
        verify_ssl: true,
        timeout_secs: 30,
      } as ApiResource)
    }
    window.addEventListener('netstacks:prefill-api-resource', handler as EventListener)
    return () => window.removeEventListener('netstacks:prefill-api-resource', handler as EventListener)
  }, [])

  // macOS Force Touch (force click) on a terminal → open the action popover.
  // Built-in actions (Search Web, Copy) plus the user's custom commands flagged
  // for Force Touch (already bound to the selection by the terminal).
  const handleTerminalForceClick = useCallback((text: string, position: { x: number; y: number }, sessionId?: string, sessionName?: string, customActions: { id: string; label: string; run: () => void }[] = []) => {
    const options: ForceTouchOption[] = [
      ...forceTouchOptions,
      ...customActions.map(a => ({ id: a.id, label: a.label, run: () => a.run() })),
    ]
    setForcePopover({ isOpen: true, position, context: { text, sessionId, sessionName }, options })
  }, [])


  // AI Discover - enriches topology with device details using external integrations
  // Opens AI side panel so user can see the work happening
  const handleAIDiscover = useCallback(async (topology: Topology) => {
    // Check for custom AI Discovery prompt from Settings > Prompts (stored in backend)
    const customDiscoveryPrompt = await getDiscoveryPrompt()

    // Set topology context for AI
    setAiTopologyContext({
      topologyId: topology.id,
      devices: topology.devices,
      refreshCounter: Date.now()
    })

    // Fetch available integration sources
    const [netboxSourcesResult] = await Promise.allSettled([
      listNetBoxSources()
    ])

    const netboxSourcesList = netboxSourcesResult.status === 'fulfilled' ? netboxSourcesResult.value : []

    // Build connection list
    const connectionList = topology.connections.map(c => {
      const source = topology.devices.find(d => d.id === c.sourceDeviceId)?.name || 'Unknown'
      const target = topology.devices.find(d => d.id === c.targetDeviceId)?.name || 'Unknown'
      const srcInt = c.sourceInterface || '?'
      const tgtInt = c.targetInterface || '?'
      return `${source} (${srcInt}) ↔ ${target} (${tgtInt})`
    }).join('\n')

    // Build detailed device info showing what's already collected
    const deviceInfoList = topology.devices.map(d => {
      const lines = [`  - **${d.name}** (Device ID: ${d.id})`]
      if (d.sessionId) lines.push(`    Session ID: ${d.sessionId}`)
      if (d.primaryIp) lines.push(`    IP: ${d.primaryIp}`)

      // Show already-collected info
      const collectedInfo: string[] = []
      if (d.vendor) collectedInfo.push(`Vendor: ${d.vendor}`)
      if (d.platform) collectedInfo.push(`Platform: ${d.platform}`)
      if (d.version) collectedInfo.push(`Version: ${d.version}`)
      if (d.model) collectedInfo.push(`Model: ${d.model}`)
      if (d.serial) collectedInfo.push(`Serial: ${d.serial}`)
      if (d.uptime) collectedInfo.push(`Uptime: ${d.uptime}`)
      if (d.type && d.type !== 'unknown') collectedInfo.push(`Type: ${d.type}`)

      if (collectedInfo.length > 0) {
        lines.push(`    Already collected: ${collectedInfo.join(', ')}`)
      } else {
        lines.push(`    Already collected: (none - discovery may have failed)`)
      }

      return lines.join('\n')
    }).join('\n')

    // Build available sources section
    const availableSourcesSection = []

    if (netboxSourcesList.length > 0) {
      availableSourcesSection.push(`**NetBox Sources:**`)
      for (const src of netboxSourcesList) {
        availableSourcesSection.push(`  - netbox_source_id: \`${src.id}\` (${src.name})`)
      }
      availableSourcesSection.push('')
    }

    // Count devices with sessions
    const devicesWithSessions = topology.devices.filter(d => d.sessionId).length

    // Build the prompt: editable instructions (custom OR the default) + the live
    // topology context. The default instructions live in DEFAULT_AI_DISCOVERY_PROMPT
    // (editable in Settings → Prompts), so the editor matches what actually runs.
    const discoveryContext = `

--- Topology Context ---
Topology: "${topology.name}" (${topology.devices.length} devices, ${topology.connections.length} connections, ${devicesWithSessions} with open sessions)
Topology ID: ${topology.id}

### Devices (Session IDs shown where available — use run_command with them):
${deviceInfoList || '(No devices)'}

### Connections:
${connectionList || '(No connections)'}
${netboxSourcesList.length > 0 ? `\n### NetBox Sources:\n${netboxSourcesList.map(s => `- netbox_source_id: \`${s.id}\` (${s.name})`).join('\n')}` : ''}
`
    const prompt = (customDiscoveryPrompt || DEFAULT_AI_DISCOVERY_PROMPT) + discoveryContext

    // Open AI side panel and send the prompt
    setAiChatOpen(true)
    setAiExternalPrompt(prev => ({
      prompt,
      counter: (prev?.counter || 0) + 1
    }))
  }, [])

  // Handle saving temporary topology - converts tab from temporary to saved
  const handleSaveTopology = useCallback((tabId: string, savedTopology: Topology) => {
    setTabs(prev => prev.map(tab => {
      if (tab.id === tabId) {
        return {
          ...tab,
          topologyId: savedTopology.id,
          topologyName: savedTopology.name,
          title: savedTopology.name,
          temporaryTopology: undefined,
          isTemporaryTopology: false,
        }
      }
      return tab
    }))
  }, [])

  // Handle quick prompt selection from status bar
  const handleQuickPromptSelect = useCallback((prompt: QuickPrompt) => {
    // Build context similar to AI Discovery
    const activeTab = tabs.find(t => t.id === activeTabId)

    const contextLines: string[] = []

    // Add active session info if on terminal tab
    if (activeTab && isTerminalTab(activeTab) && activeTab.sessionId) {
      contextLines.push(`Active Session: ${activeTab.title}`)
    }

    // Add connected sessions (from tabs with connected status)
    const connectedTabs = tabs.filter(t => isTerminalTab(t) && t.status === 'connected')
    if (connectedTabs.length > 0) {
      const names = connectedTabs.map(t => t.title).join(', ')
      contextLines.push(`Connected Sessions: ${names}`)
    }

    // Add topology info if on topology tab
    if (activeTab && isTopologyTab(activeTab) && activeTab.topologyId) {
      contextLines.push(`Active Topology ID: ${activeTab.topologyId}`)
    }

    // Build final prompt
    const contextSection = contextLines.length > 0
      ? `\n\n--- Current Context ---\n${contextLines.join('\n')}`
      : ''

    const fullPrompt = prompt.prompt + contextSection

    // Open AI panel and send prompt
    setAiChatOpen(true)
    setAiExternalPrompt({ prompt: fullPrompt, counter: Date.now() })
  }, [tabs, activeTabId])

  // Handle manage prompts - opens settings to prompts tab
  const handleManagePrompts = useCallback(() => {
    openSettingsTab('prompts')
  }, [openSettingsTab])

  // Handle snippet selection from status bar - paste into active terminal
  const handleSnippetSelect = useCallback((snippet: GlobalSnippet) => {
    const activeTab = tabs.find(t => t.id === activeTabId)
    if (activeTab && isTerminalTab(activeTab)) {
      const handle = terminalRefs.current.get(activeTab.id)
      if (handle) {
        handle.writeText(snippet.command)
      }
    }
  }, [tabs, activeTabId])

  // Handle manage snippets - opens settings to snippets tab
  const handleManageSnippets = useCallback(() => {
    openSettingsTab('snippets')
  }, [openSettingsTab])

  // Pending Quick Call awaiting variable input (null when no prompt active)
  const [pendingQuickCall, setPendingQuickCall] = useState<{
    call: QuickAction
    variables: string[]
  } | null>(null)

  // Open a QuickActionResult as a new "API: <name>" document tab. Restored
  // from before commit 5e7e18d which moved Quick Actions into Settings and
  // dropped this handler — toasts no longer had a tab to open into.
  const handleOpenApiResponseTab = useCallback((title: string, result: QuickActionResult) => {
    const data = result.raw_body !== undefined && result.raw_body !== null
      ? JSON.stringify(result.raw_body, null, 2)
      : JSON.stringify(result, null, 2)
    const newTabId = `api-response-${Date.now()}`
    const newTab: Tab = {
      id: newTabId,
      type: 'api-response',
      title: `API: ${title}`,
      status: 'ready' as const,
      apiResponseTitle: title,
      apiResponseData: data,
      apiResponseStatus: result.status_code,
      apiResponseDurationMs: result.duration_ms,
    }
    setTabs(prev => [...prev, newTab])
    setActiveTabId(newTabId)
  }, [])

  // Open a saved request (or a blank draft against a resource) in an API
  // request tab. A saved request that is already open is focused instead.
  const handleOpenApiRequestTab = useCallback((init: ApiRequestTabInit) => {
    if (init.action) {
      const existing = tabsRef.current.find(t => t.type === 'api-request' && t.apiRequestActionId === init.action!.id)
      if (existing) {
        setActiveTabId(existing.id)
        return
      }
    }
    const newTabId = `api-request-${Date.now()}`
    const newTab: Tab = {
      id: newTabId,
      type: 'api-request',
      title: init.action?.name ?? 'New Request',
      status: 'ready' as const,
      apiRequestInit: init,
      apiRequestActionId: init.action?.id ?? null,
    }
    setTabs(prev => [...prev, newTab])
    setActiveTabId(newTabId)
  }, [])

  // Actually run the call with the given variables (extracted into its own
  // closure so the variable-prompt dialog can call it on submit).
  const runQuickCall = useCallback(async (call: QuickAction, vars: Record<string, string>) => {
    try {
      const result = await executeQuickAction(call.id, vars)
      logger.debug('[quick-call]', result)

      // Build action buttons for the toast. Each becomes a small button.
      const actions: { label: string; onClick: () => void }[] = []

      // Action 1: open the full response in a new tab (when there's a body).
      if (result.raw_body !== undefined && result.raw_body !== null) {
        actions.push({
          label: 'Open in tab',
          onClick: () => handleOpenApiResponseTab(call.name, result),
        })
      }

      // Action 2: if the extracted value matches a known session by name or
      // host, offer a one-click "Connect to <name>" that opens its terminal.
      // Fire-and-forget; we add the action after sessions resolve (toast
      // rendering reads the actions array by reference but we send it to
      // showToast below; so we need sessions resolved BEFORE showToast).
      const ev = result.extracted_value
      if (ev !== undefined && ev !== null) {
        const candidates: string[] = typeof ev === 'string'
          ? [ev]
          : Array.isArray(ev) && ev.every(v => typeof v === 'string')
            ? (ev as string[]).slice(0, 1)  // only match first if array of strings
            : []
        if (candidates.length > 0) {
          try {
            const allSessions = await listSessions()
            const needle = candidates[0].trim().toLowerCase()
            const matched = allSessions.find((s) =>
              s.name.toLowerCase() === needle
              || s.host.toLowerCase() === needle
              || s.name.toLowerCase().includes(needle)
              || s.host.toLowerCase().includes(needle)
            )
            if (matched) {
              // Truncate long hostnames in the button label so the toast
              // message stays readable. Full session name lives in the
              // button's title tooltip via the rendered text being clipped
              // by CSS max-width if needed.
              const shortName = matched.name.length > 20
                ? `${matched.name.slice(0, 18)}…`
                : matched.name
              actions.push({
                label: `Connect to ${shortName}`,
                onClick: () => {
                  window.dispatchEvent(
                    new CustomEvent('netstacks:open-session', { detail: { sessionId: matched.id } })
                  )
                },
              })
            }
          } catch (e) {
            logger.debug('[quick-call] session match failed:', e)
          }
        }
      }

      // Build a toast message that actually reflects what came back.
      if (!result.success) {
        const detail = result.error
          ? `: ${result.error}`
          : result.status_code
            ? ` (HTTP ${result.status_code})`
            : ''
        showToast(`"${call.name}" failed${detail}`, 'error', undefined, actions)
        return
      }

      if (ev !== undefined && ev !== null) {
        const display = typeof ev === 'string' ? ev : JSON.stringify(ev)
        const truncated = display.length > 120 ? `${display.slice(0, 117)}…` : display
        showToast(`${call.name}: ${truncated}`, 'success', undefined, actions)
      } else if (call.json_extract_path) {
        showToast(
          `"${call.name}" ran (HTTP ${result.status_code}) but extract path "${call.json_extract_path}" had no match`,
          'warning',
          undefined,
          actions,
        )
      } else {
        showToast(`Executed "${call.name}" (HTTP ${result.status_code})`, 'success', undefined, actions)
      }
    } catch (e) {
      showToast(`"${call.name}" failed: ${getErrorMessage(e, String(e))}`, 'error')
    }
  }, [handleOpenApiResponseTab])

  // Handle quick call selection from status bar — if the call has any
  // {{variables}}, prompt the user to fill them in before firing. Built-in
  // vars (username/password/token) and multi-step extracted vars are
  // supplied by the backend and don't need user input.
  const handleQuickCallSelect = useCallback(async (call: QuickAction) => {
    const needed = extractCallVariables(call)
    if (needed.length === 0) {
      await runQuickCall(call, {})
      return
    }
    setPendingQuickCall({ call, variables: needed })
  }, [runQuickCall])

  // Handle manage quick calls - opens settings to quick calls tab
  const handleManageQuickCalls = useCallback(() => {
    openApiClient()
  }, [openApiClient])

  // Handle manage tunnels - opens settings to tunnels tab
  const handleManageTunnels = useCallback(() => {
    openSettingsTab('tunnels')
  }, [openSettingsTab])

  // Handle opening device detail in a dedicated tab
  const handleOpenDeviceDetailTab = useCallback((device: Device) => {
    // Check if tab already exists for this device
    const existingTab = tabs.find(
      t => t.type === 'device-detail' && t.deviceName === device.name
    )
    if (existingTab) {
      setActiveTabId(existingTab.id)
      return
    }

    // Use profile_id from the device (set during discovery or session link)
    const profileId = device.profileId

    // Create new device-detail tab
    const newTabId = `device-detail-${device.id || device.name}-${Date.now()}`
    const newTab: Tab = {
      id: newTabId,
      type: 'device-detail',
      title: `${device.name}`,
      status: 'ready' as const,
      deviceName: device.name,
      deviceSessionId: device.sessionId,
      deviceHost: device.primaryIp,
      deviceProfileId: profileId,
      deviceId: device.netboxId?.toString() || device.id,  // Enterprise: controller device UUID
      deviceData: device,
    }
    setTabs(prev => [...prev, newTab])
    setActiveTabId(newTabId)
  }, [tabs])

  // Handle opening link detail in a dedicated tab
  const handleOpenLinkDetailTab = useCallback((connection: Connection, sourceDevice: Device, targetDevice: Device) => {
    // Check if tab already exists for this connection
    const existingTab = tabs.find(
      t => t.type === 'link-detail' && t.connectionId === connection.id
    )
    if (existingTab) {
      setActiveTabId(existingTab.id)
      return
    }

    // For SNMP polling, prefer the SNMP profile (has communities) over the SSH profile
    const snmpProfileId = sourceDevice.snmpProfileId || sourceDevice.profileId

    // Create new link-detail tab
    const newTabId = `link-detail-${connection.id}-${Date.now()}`
    const newTab: Tab = {
      id: newTabId,
      type: 'link-detail',
      title: `${sourceDevice.name} - ${targetDevice.name}`,
      status: 'ready' as const,
      connectionId: connection.id,
      sourceDeviceName: sourceDevice.name,
      targetDeviceName: targetDevice.name,
      sourceHost: sourceDevice.primaryIp,
      targetHost: targetDevice.primaryIp,
      sourceInterfaceName: connection.sourceInterface,
      targetInterfaceName: connection.targetInterface,
      deviceProfileId: snmpProfileId,
    }
    setTabs(prev => [...prev, newTab])
    setActiveTabId(newTabId)
  }, [tabs])

  // Handle opening MOP workspace in a dedicated tab
  const handleOpenMopTab = useCallback((planId?: string, planName?: string, executionId?: string) => {
    // Check for existing tab with same plan
    if (planId) {
      const existingTab = tabs.find(t => t.type === 'mop' && t.mopPlanId === planId)
      if (existingTab) {
        setActiveTabId(existingTab.id)
        return
      }
    }

    const newTabId = `mop-${planId || 'new'}-${Date.now()}`
    const newTab: Tab = {
      id: newTabId,
      type: 'mop',
      title: planName || 'New MOP',
      mopPlanId: planId,
      mopExecutionId: executionId,
      status: 'ready' as DetailStatus,
    }
    setTabs(prev => [...prev, newTab])
    setActiveTabId(newTabId)
  }, [tabs])

  // Open (or focus) the Cisco NSO tab for one NSO server, optionally focused
  // on a section, device or service. One tab per server.
  const handleOpenNsoTab = useCallback(async (sourceId: string | undefined, focus?: Omit<NsoFocus, 'focusSeq'>) => {
    let id = sourceId
    let title = 'Cisco NSO'
    try {
      const sources = await listNsoSources()
      const src = (id ? sources.find(s => s.id === id) : undefined) ?? (id ? undefined : sources[0])
      if (!src) {
        showToast('Add an NSO server in Settings → Integrations → Cisco NSO', 'warning')
        openSettingsTab('integrations')
        return
      }
      id = src.id
      title = `NSO: ${src.name}`
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not load NSO servers'), 'error')
      return
    }
    const nsoFocus: NsoFocus | undefined = focus ? { ...focus, focusSeq: Date.now() } : undefined
    const tabId = `nso-${id}`
    setTabs(prev => prev.some(t => t.id === tabId)
      ? prev.map(t => t.id === tabId && nsoFocus ? { ...t, nsoFocus } : t)
      : [...prev, { id: tabId, type: 'nso', title, nsoSourceId: id, nsoFocus, status: 'ready' as DetailStatus }])
    setActiveTabId(tabId)
  }, [openSettingsTab])

  // Status bar: NSO servers and their state. One test per server at startup
  // (and when NSO is turned on); no polling.
  const nsoOn = useLocalFeature('nso')
  useEffect(() => {
    if (!nsoOn) return
    const store = useNsoStatusStore.getState()
    if (loadStatusBarSettings().showNso) void store.checkAll()
    else void store.loadSources().catch(() => {})
    const onSourcesChanged = async () => {
      const before = new Set(useNsoStatusStore.getState().sources.map(s => s.id))
      try {
        const sources = await useNsoStatusStore.getState().loadSources()
        for (const s of sources) if (!before.has(s.id)) await useNsoStatusStore.getState().check(s.id)
      } catch { /* the status bar keeps what it had */ }
    }
    window.addEventListener(NSO_SOURCES_CHANGED_EVENT, onSourcesChanged)
    return () => window.removeEventListener(NSO_SOURCES_CHANGED_EVENT, onSourcesChanged)
  }, [nsoOn])

  // Side panels (NSO Services) follow the server of the NSO tab in front.
  useEffect(() => {
    const t = tabs.find(x => x.id === activeTabId)
    if (t && isNsoTab(t) && t.nsoSourceId) useNsoStatusStore.getState().setActiveSource(t.nsoSourceId)
  }, [tabs, activeTabId])

  // openNso() from anywhere lands in the NSO tab.
  useEffect(() => {
    const onOpen = (e: Event) => {
      if (!localFeatureOn('nso')) return
      const req = (e as CustomEvent<NsoOpenRequest>).detail ?? {}
      const wantsFocus = req.view || req.device || req.deviceName || req.servicePath
      void handleOpenNsoTab(req.sourceId, wantsFocus ? {
        section: req.view ?? (req.servicePath ? 'services' : 'devices'),
        device: req.deviceName,
        deviceHint: req.device,
        servicePath: req.servicePath,
        serviceMode: req.serviceMode,
      } : undefined)
    }
    window.addEventListener(NSO_OPEN_EVENT, onOpen)
    return () => window.removeEventListener(NSO_OPEN_EVENT, onOpen)
  }, [handleOpenNsoTab])

  // Open (or focus) an agent run as a full main-window tab. The run lives on
  // the backend + the useAgentTasks store, so closing the tab doesn't stop it.
  const handleOpenAgentRunTab = useCallback((taskId: string, title: string) => {
    const existing = tabs.find(t => t.type === 'agent-run' && t.agentTaskId === taskId)
    if (existing) { setActiveTabId(existing.id); return }
    const newTabId = `agent-${taskId}`
    const newTab: Tab = {
      id: newTabId,
      type: 'agent-run',
      title: title || 'Agent Run',
      agentTaskId: taskId,
      status: 'ready' as DetailStatus,
    }
    setTabs(prev => [...prev, newTab])
    setActiveTabId(newTabId)
  }, [tabs])

  // Pop the AI chat tab out into its own window (the floating chat). NOTE: a
  // separate window can't reach the MAIN window's open terminals, so a popped
  // chat does backend-driven work (SSH to devices, docs) but not run_command on
  // a main-window terminal — an inherent multi-window limitation.
  const handlePopoutAIChat = useCallback(async (tabId: string) => {
    const tab = tabs.find(t => t.id === tabId)
    if (!tab || tab.type !== 'ai-chat') return
    const params = new URLSearchParams({ popout: 'chat', title: tab.title })
    const dropTab = () => {
      setTabs(prev => prev.filter(t => t.id !== tabId))
      if (activeTabId === tabId) {
        const remaining = tabs.filter(t => t.id !== tabId)
        setActiveTabId(remaining.length > 0 ? remaining[remaining.length - 1].id : null)
      }
    }
    try {
      const popout = await createPopoutWindow(`popout-${tab.id}`, params, tab.title, CHAT_POPOUT_SIZE)
      popout.once('tauri://created', () => {
        dropTab()
        trackPopout(popout, { kind: 'chat', label: popout.label, title: tab.title })
      })
      popout.once('tauri://error', (e) => {
        console.error('[popout] chat failed:', e)
        showToast('Failed to pop out chat', 'error')
      })
    } catch {
      const label = `popout-${tab.id}`
      const popup = window.open(browserPopoutUrl(params), label, browserPopoutFeatures(CHAT_POPOUT_SIZE))
      if (popup) {
        dropTab()
        trackBrowserPopout(popup, { kind: 'chat', label, title: tab.title })
      } else {
        showToast('Pop-up blocked — please allow pop-ups for this site', 'warning')
      }
    }
  }, [tabs, activeTabId, trackPopout, trackBrowserPopout])

  // Continue a finished agent run as a chat — IN THE SAME TAB. Converts the
  // static agent-run tab into a live chat session (reusing the AI chat engine),
  // seeded with the run's conversation so the user can keep talking to it.
  const handleContinueAgentInChat = useCallback((tabId: string, seed: AgentMessage[]) => {
    setTabs(prev => prev.map(t =>
      t.id === tabId && t.type === 'agent-run'
        ? { ...t, type: 'ai-chat', aiChatSeed: seed, agentTaskId: undefined }
        : t
    ))
  }, [])

  // Open (or focus) the full AI chat-session tab — the maximize action from the
  // AI side panel. One chat tab at a time (focus if already open).
  const handleOpenAIChatTab = useCallback(() => {
    const existing = tabs.find(t => t.type === 'ai-chat')
    if (existing) { setActiveTabId(existing.id); return }
    const id = `ai-chat-${Date.now()}`
    const newTab: Tab = { id, type: 'ai-chat', title: useAssistantNameStore.getState().name, status: 'ready' as DetailStatus }
    setTabs(prev => [...prev, newTab])
    setActiveTabId(id)
  }, [tabs])

  // Dock a chat tab back into the side panel (the reverse of "open as tab").
  // The conversation resumes via the shared lastConversationId, so the side
  // panel picks up exactly where the tab left off.
  const handleDockChatToPanel = useCallback((tabId: string) => {
    setAiChatOpen(true)
    setAiPanelCollapsed(false)
    setTabs(prev => prev.filter(t => t.id !== tabId))
    if (activeTabId === tabId) {
      const remaining = tabs.filter(t => t.id !== tabId)
      setActiveTabId(remaining.length > 0 ? remaining[remaining.length - 1].id : null)
    }
  }, [tabs, activeTabId])

  const handleOpenIncidentTab = useCallback((id?: string) => {
    if (id) {
      const existing = tabs.find(t => t.type === 'incident-detail' && t.incidentId === id)
      if (existing) { setActiveTabId(existing.id); return }
    } else {
      const existing = tabs.find(t => t.type === 'incident-detail' && !t.incidentId)
      if (existing) { setActiveTabId(existing.id); return }
    }
    const tab: Tab = {
      id: `incident-${id || 'new'}-${Date.now()}`,
      type: 'incident-detail',
      title: id ? 'Incident...' : 'New Incident',
      status: 'loading' as DetailStatus,
      incidentId: id,
    }
    setTabs(prev => [...prev, tab])
    setActiveTabId(tab.id)
  }, [tabs])

  const handleOpenAlertTab = useCallback((id: string) => {
    const existing = tabs.find(t => t.type === 'alert-detail' && t.alertId === id)
    if (existing) { setActiveTabId(existing.id); return }
    const tab: Tab = {
      id: `alert-${id}-${Date.now()}`,
      type: 'alert-detail',
      title: 'Alert...',
      status: 'loading' as DetailStatus,
      alertId: id,
    }
    setTabs(prev => [...prev, tab])
    setActiveTabId(tab.id)
  }, [tabs])

  // Handle opening an SFTP file in an editor tab
  const handleSftpOpenFile = useCallback((connectionId: string, filePath: string, fileName: string, deviceName: string) => {
    // Check if already open
    const existing = tabs.find(t =>
      t.type === 'sftp-editor' &&
      t.sftpConnectionId === connectionId &&
      t.sftpFilePath === filePath
    )
    if (existing) {
      setActiveTabId(existing.id)
      return
    }

    const newTab: Tab = {
      id: `sftp-${connectionId}-${Date.now()}`,
      type: 'sftp-editor',
      title: `SFTP: ${deviceName}:${fileName}`,
      status: 'ready' as DetailStatus,
      sftpConnectionId: connectionId,
      sftpFilePath: filePath,
      sftpFileName: fileName,
      sftpDeviceName: deviceName,
      sftpDirty: false,
    }
    setTabs(prev => [...prev, newTab])
    setActiveTabId(newTab.id)
  }, [tabs])

  // Handle saving device enrichment to docs
  const handleSaveDeviceToDocs = useCallback(async (device: Device) => {
    // Get enrichment from context (via useEnrichment)
    const result = await saveDeviceEnrichmentToDoc(device, undefined, [])
    if (result.success) {
      showToast(`Device "${device.name}" saved to docs`, 'success')
    } else {
      showToast(`Failed to save device: ${result.error}`, 'error')
    }
  }, [])

  // Handle saving link enrichment to docs
  const handleSaveLinkToDocs = useCallback(async (connection: Connection, sourceDevice: Device, targetDevice: Device) => {
    // Create link enrichment from connection data
    if (connection.sourceInterface && connection.targetInterface) {
      const linkEnrichment = {
        connectionId: connection.id,
        collectedAt: new Date().toISOString(),
        sourceInterface: {
          name: connection.sourceInterface,
          status: connection.status === 'active' ? 'up' as const : 'down' as const,
        },
        destInterface: {
          name: connection.targetInterface,
          status: connection.status === 'active' ? 'up' as const : 'down' as const,
        },
      }
      const result = await saveLinkEnrichmentToDoc(
        sourceDevice,
        targetDevice,
        linkEnrichment,
        sourceDevice.name,
        targetDevice.name
      )
      if (result.success) {
        showToast(`Link ${sourceDevice.name} ↔ ${targetDevice.name} saved to docs`, 'success')
      } else {
        showToast(`Failed to save link: ${result.error}`, 'error')
      }
    } else {
      showToast('Cannot save link: missing interface names', 'warning')
    }
  }, [])

  // Note: Connection click now handled within TopologyTabEditor

  // Close connection details overlay
  const handleConnectionOverlayClose = useCallback(() => {
    setConnectionOverlay({ connection: null, position: null })
  }, [])

  // Handle device right-click context menu
  const handleDeviceContextMenu = useCallback((device: Device, screenPosition: { x: number; y: number }, topologyId?: string) => {
    // Close overlays
    setDeviceOverlay({ device: null, position: null })
    setConnectionOverlay({ connection: null, position: null })
    // Show context menu
    setDeviceContextMenu({ device, topologyId: topologyId || null, position: screenPosition })
  }, [])

  // Close device context menu
  const closeDeviceContextMenu = useCallback(() => {
    setDeviceContextMenu({ device: null, topologyId: null, position: null })
  }, [])

  // Device edit dialog state
  const [editingDevice, setEditingDevice] = useState<{
    device: Device | null;
    topologyId: string | null;
  }>({ device: null, topologyId: null })

  // Handle device edit (opens edit dialog)
  const handleDeviceEdit = useCallback(() => {
    if (deviceContextMenu.device && deviceContextMenu.topologyId) {
      setEditingDevice({
        device: { ...deviceContextMenu.device },
        topologyId: deviceContextMenu.topologyId
      })
    }
    closeDeviceContextMenu()
  }, [deviceContextMenu, closeDeviceContextMenu])

  // Handle device delete
  const handleDeviceDelete = useCallback(async () => {
    const { device, topologyId } = deviceContextMenu
    if (!device || !topologyId) return

    try {
      await deleteDevice(topologyId, device.id)
      // Trigger topology refresh by incrementing refresh key
      setTopologyRefreshKeys(prev => ({
        ...prev,
        [topologyId]: (prev[topologyId] || 0) + 1
      }))
      showToast(`Device "${device.name}" deleted`, 'success')
    } catch (err) {
      console.error('Failed to delete device:', err)
      showToast(`Failed to delete device: ${getErrorMessage(err)}`, 'error')
    }
    closeDeviceContextMenu()
  }, [deviceContextMenu, closeDeviceContextMenu])

  // Save device edits
  const handleSaveDeviceEdit = useCallback(async (updates: Partial<Device>) => {
    const { device, topologyId } = editingDevice
    if (!device || !topologyId) return

    try {
      await updateDevice(topologyId, device.id, {
        name: updates.name,
        device_type: updates.type,
        status: updates.status,
        site: updates.site,
        role: updates.role,
      })
      // Trigger topology refresh
      setTopologyRefreshKeys(prev => ({
        ...prev,
        [topologyId]: (prev[topologyId] || 0) + 1
      }))
      showToast(`Device "${updates.name || device.name}" updated`, 'success')
      setEditingDevice({ device: null, topologyId: null })
    } catch (err) {
      console.error('Failed to update device:', err)
      showToast(`Failed to update device: ${getErrorMessage(err)}`, 'error')
    }
  }, [editingDevice])

  // Profile lookup map for resolving profile defaults
  const profileMap = useMemo(() => {
    const map = new Map<string, CredentialProfile>()
    for (const p of profiles) map.set(p.id, p)
    return map
  }, [profiles])

  const activeProfileName = useMemo(() => {
    if (!activeTabId) return undefined
    const activeTab = tabs.find(t => t.id === activeTabId)
    if (!activeTab?.profileId) return undefined
    return profileMap.get(activeTab.profileId)?.name
  }, [activeTabId, tabs, profileMap])

  // Helper to get effective font settings from session, falling back to profile defaults
  const getEffectiveFontSettings = useCallback(
    (session: Session) => sessionTerminalSettings(session, profileMap.get(session.profile_id)),
    [profileMap],
  )

  // Listen for "open session by ID" events (from toast actions, etc.)
  useEffect(() => {
    const handleOpenSession = async (e: Event) => {
      const { sessionId } = (e as CustomEvent<{ sessionId: string }>).detail
      const existingTab = tabsRef.current.find(t =>
        t.sessionId === sessionId && t.type === 'terminal'
      )
      if (existingTab) {
        if (existingTab.status === 'disconnected' || existingTab.status === 'error') {
          const handle = terminalRefs.current.get(existingTab.id)
          if (handle) handle.reconnect()
        }
        setActiveTabId(existingTab.id)
        return
      }
      try {
        const session = await getSession(sessionId)
        const { fontSize, fontFamily, terminalTheme, scrollbackLines, autoReconnect, reconnectDelay } = getEffectiveFontSettings(session)
        const newId = `ssh-${session.id}-${Date.now()}`
        const newTab: Tab = {
          id: newId,
          type: 'terminal',
          title: session.name,
          sessionId: session.id,
          profileId: session.profile_id,
          protocol: session.protocol || 'ssh',
          cliFlavor: session.cli_flavor,
          terminalTheme,
          fontSize,
          fontFamily,
          scrollbackLines,
          autoReconnect,
          reconnectDelay,
          color: session.color || undefined,
          status: 'connecting'
        }
        setTabs(prev => [...prev, newTab])
        setActiveTabId(newId)
      } catch (err) {
        console.error('Failed to open session:', err)
        showToast(`Failed to open session: ${getErrorMessage(err, 'unknown error')}`, 'error')
      }
    }
    window.addEventListener('netstacks:open-session', handleOpenSession)
    return () => window.removeEventListener('netstacks:open-session', handleOpenSession)
  }, [getEffectiveFontSettings])

  // SSH to a bare host:port (e.g. the NSO server's own CLI): straight to a
  // tab when a credential profile is given, else Quick Connect pre-filled.
  useEffect(() => {
    const handleQuickConnect = (e: Event) => {
      const d = (e as CustomEvent<{ host: string; port: number; profileId?: string | null; title?: string }>).detail
      if (!d?.host) return
      if (d.profileId) {
        const tab = quickConnectTab({ host: d.host, port: d.port, profile_id: d.profileId }, isEnterprise, `quick-${Date.now()}`)
        const newTab = d.title ? { ...tab, title: d.title } : tab
        setTabs(prev => [...prev, newTab])
        setActiveTabId(newTab.id)
      } else {
        setQuickConnectInitialHost(d.host)
        setQuickConnectInitialPort(d.port)
        setQuickConnectOpen(true)
      }
    }
    window.addEventListener('netstacks:quick-connect', handleQuickConnect)
    return () => window.removeEventListener('netstacks:quick-connect', handleQuickConnect)
  }, [isEnterprise])

  // Pop a popped-out terminal window back in as a tab. The popout emits the
  // Tauri 'pop-back-in' event (or postMessage in browser mode) with the same
  // params handlePopoutTab sent it, then closes itself.
  useEffect(() => {
    type PopBackInPayload = PopoutTerminalSnapshot

    const restoreTab = (p: PopBackInPayload) => {
      const newId = `popin-${p.sessionId || p.quickConnectHost || 'local'}-${Date.now()}`
      const fields = popoutSnapshotTabFields(p)
      const newTab: Tab = {
        id: newId,
        type: 'terminal',
        ...fields,
        cliFlavor: fields.cliFlavor as CliFlavor,
        status: p.awaitingConnect ? 'disconnected' : 'connecting',
      }
      setTabs(prev => [...prev, newTab])
      setActiveTabId(newId)
    }

    // Tauri path
    let unlisten: (() => void) | undefined
    import('@tauri-apps/api/event')
      .then(({ listen }) =>
        listen<PopBackInPayload>('pop-back-in', (event) => {
          restoreTab(event.payload)
          // Bring the main window forward so the restored tab is visible.
          import('@tauri-apps/api/window')
            .then(({ getCurrentWindow }) => getCurrentWindow().setFocus())
            .catch(() => {})
        })
      )
      .then((fn) => { unlisten = fn })
      .catch(() => { /* not in Tauri */ })

    // Browser-popout path (window.open fallback posts to its opener)
    const handleMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return
      if (e.data?.type === 'netstacks:pop-back-in') restoreTab(e.data.payload as PopBackInPayload)
    }
    window.addEventListener('message', handleMessage)

    return () => {
      unlisten?.()
      window.removeEventListener('message', handleMessage)
    }
  }, [])

  // Handle "Open script output in doc tab" (unsaved until user explicitly saves)
  useEffect(() => {
    const handleOpenScriptOutput = (e: Event) => {
      const { title, content, contentType } = (e as CustomEvent).detail as { title: string; content: string; contentType?: ContentType }
      const ct = contentType || 'text'
      const newId = `unsaved-doc-${Date.now()}`
      const scriptTarget = resolveDocSaveTarget('scriptOutput')
      const newTab: Tab = {
        id: newId,
        type: 'document',
        title,
        status: 'new',
        documentCategory: scriptTarget.category,
        unsavedDoc: { name: title, content, contentType: ct, category: scriptTarget.category },
      }
      setTabs(prev => [...prev, newTab])
      setActiveTabId(newId)
    }
    window.addEventListener('netstacks:open-script-output', handleOpenScriptOutput)
    return () => window.removeEventListener('netstacks:open-script-output', handleOpenScriptOutput)
  }, [])

  // Handle "Open in Terminal" - connects directly if session exists, otherwise opens Quick Connect
  // Used by DeviceDetailsOverlay, DeviceDetailCard, and TopologyPanel
  const handleOpenDeviceTerminal = useCallback(async (device: Device) => {
    try {
      const allSessions = await listSessions()

      // First, try to find session by linked sessionId
      if (device.sessionId) {
        const session = allSessions.find(s => s.id === device.sessionId)
        if (session) {
          // Create terminal tab for this session
          const newId = `ssh-${session.id}-${Date.now()}`
          const { fontSize, fontFamily, terminalTheme, scrollbackLines, autoReconnect, reconnectDelay } = getEffectiveFontSettings(session)
          const newTab: Tab = {
            id: newId,
            type: 'terminal',
            title: session.name,
            sessionId: session.id,
            profileId: session.profile_id,
            protocol: session.protocol || 'ssh',
            cliFlavor: session.cli_flavor,
            terminalTheme,
            fontSize,
            fontFamily,
            scrollbackLines,
            autoReconnect,
            reconnectDelay,
            color: session.color || undefined,
            status: 'connecting'
          }
          setTabs(prev => [...prev, newTab])
          setActiveTabId(newId)
          logger.log('Connecting to linked session:', session.name, session.host)
          return
        }
      }

      // Second, try to find session by matching host IP
      if (device.primaryIp) {
        const sessionByIp = allSessions.find(s => s.host === device.primaryIp)
        if (sessionByIp) {
          // Create terminal tab for this session
          const newId = `ssh-${sessionByIp.id}-${Date.now()}`
          const { fontSize, fontFamily, terminalTheme, scrollbackLines, autoReconnect, reconnectDelay } = getEffectiveFontSettings(sessionByIp)
          const newTab: Tab = {
            id: newId,
            type: 'terminal',
            title: sessionByIp.name,
            sessionId: sessionByIp.id,
            profileId: sessionByIp.profile_id,
            protocol: sessionByIp.protocol || 'ssh',
            cliFlavor: sessionByIp.cli_flavor,
            terminalTheme,
            fontSize,
            fontFamily,
            scrollbackLines,
            autoReconnect,
            reconnectDelay,
            color: sessionByIp.color || undefined,
            status: 'connecting'
          }
          setTabs(prev => [...prev, newTab])
          setActiveTabId(newId)
          logger.log('Connecting to session by IP:', sessionByIp.name, sessionByIp.host)
          return
        }
      }
    } catch (err) {
      console.error('Failed to fetch sessions:', err)
    }

    // Fall back to Quick Connect with device IP pre-filled
    if (device.primaryIp) {
      setQuickConnectInitialHost(device.primaryIp)
      setQuickConnectOpen(true)
      logger.log('Opening Quick Connect for device:', device.name, device.primaryIp)
    } else {
      logger.log('No primary IP for device:', device.name)
    }
  }, [getEffectiveFontSettings])

  // Handle device double-click (open/focus terminal)
  const handleTopologyDeviceDoubleClick = useCallback((device: Device, _screenPosition: { x: number; y: number }) => {
    // Close any open overlays
    setDeviceOverlay({ device: null, position: null })
    setConnectionOverlay({ connection: null, position: null })
    // Directly open/focus terminal for device
    handleOpenDeviceTerminal(device)
  }, [handleOpenDeviceTerminal])

  // Handle creating a new script
  const handleOpenScript = useCallback((script: Script) => {
    // If script has an ID, check if it's already open
    if (script.id) {
      const existingTab = tabs.find(t => isScriptTab(t) && t.scriptId === script.id)
      if (existingTab) {
        setActiveTabId(existingTab.id)
        return
      }
    }

    const newId = `script-${script.id || 'new'}-${Date.now()}`
    const newTab: Tab = {
      id: newId,
      type: 'script',
      title: script.name || 'Untitled Script',
      status: 'ready',
      scriptId: script.id || undefined,
      scriptData: script,
    }
    setTabs(prev => [...prev, newTab])
    setActiveTabId(newId)
  }, [tabs])

  const handleNewScript = useCallback(() => {
    // Create a new empty script and open it as a tab
    const newScript: Script = {
      id: '', // Will be assigned on save
      name: 'Untitled Script',
      content: `# NetStacks Script
#
# EXECUTION MODEL:
#   Select devices in the toolbar → your script runs ONCE PER DEVICE.
#   Select 5 devices → 5 parallel runs, each with that device's credentials.
#   Select 0 devices → runs once standalone (no device context).
#
# DEVICE CONTEXT — injected per run via environment variables:
#
#   NETSTACKS_DEVICE      Full device JSON (host, port, username, password, etc.)
#   NETSTACKS_DEVICE_HOST IP address, e.g. "10.1.1.1"
#   NETSTACKS_DEVICE_NAME Display name, e.g. "PE1-NYC"
#   NETSTACKS_DEVICE_TYPE Netmiko type, e.g. "arista_eos", "cisco_ios"
#
#   The device JSON looks like:
#   {
#     "host": "10.1.1.1",
#     "port": 22,
#     "device_type": "arista_eos",
#     "username": "admin",
#     "password": "decrypted-password",
#     "name": "PE1-NYC"
#   }
#
# PARAMETERS — define main() with typed args and NetStacks shows a form:
#   def main(command: str = "show version", timeout: int = 30):
#
# DEPENDENCIES — just import, auto-installed on first run:
#   import netmiko, requests, jinja2, yaml, etc.
#
# EXECUTION MODES (set in toolbar):
#   Parallel  — all devices run at the same time (default)
#   Sequential — one device at a time, in order
#
# CUSTOM INPUT — JSON passed via NETSTACKS_INPUT env var

import os
import json
from netmiko import ConnectHandler

def main(command: str = "show version"):
    """Run a command on the selected device(s) and return the output."""

    device_json = os.environ.get("NETSTACKS_DEVICE")
    if not device_json:
        print("No devices selected.")
        print("Click the devices icon in the toolbar to select devices.")
        return

    device = json.loads(device_json)
    name = device.get("name", device["host"])

    # Connect using the injected credentials
    conn = ConnectHandler(
        device_type=device["device_type"],
        host=device["host"],
        username=device["username"],
        password=device.get("password", ""),
        port=device.get("port", 22),
    )

    output = conn.send_command(command)
    conn.disconnect()

    # Print results (collected per-device in the output panel)
    print(f"=== {name} ({device['host']}) ===")
    print(output)
`,
      last_run_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }
    handleOpenScript(newScript)
  }, [handleOpenScript])

  // Handle opening a document as a tab
  const handleOpenDocument = useCallback((doc: Document) => {
    // Check if this is a topology backup that should open as a topology
    if (doc.category === 'backups' && doc.content_type === 'json') {
      try {
        const parsed = JSON.parse(doc.content)
        // Check if it's a topology snapshot (has version and topology fields)
        if (parsed.version && parsed.topology && parsed.topology.devices) {
          // Check if already open as topology
          const existingTopologyTab = tabs.find(t =>
            isTopologyTab(t) && t.temporaryTopology?.id === `backup-${doc.id}`
          )
          if (existingTopologyTab) {
            setActiveTabId(existingTopologyTab.id)
            return
          }

          // Create temporary topology from backup data
          const temporaryTopology: Topology = {
            id: `backup-${doc.id}`,
            name: parsed.topology.name || doc.name,
            source: parsed.topology.source || 'backup',
            createdAt: parsed.topology.createdAt || parsed.exportedAt || new Date().toISOString(),
            updatedAt: parsed.topology.updatedAt || parsed.exportedAt || new Date().toISOString(),
            devices: parsed.topology.devices || [],
            connections: parsed.topology.connections || [],
          }

          // Open as topology tab
          const newId = `topology-backup-${doc.id}-${Date.now()}`
          const newTab: Tab = {
            id: newId,
            type: 'topology',
            title: `${doc.name} (Backup)`,
            status: 'ready' as TopologyStatus,
            temporaryTopology,
            isTemporaryTopology: true,
          }
          setTabs(prev => [...prev, newTab])
          setActiveTabId(newId)
          return
        }
      } catch {
        // Not valid JSON or not a topology snapshot - open as regular document
        logger.log('[handleOpenDocument] Could not parse as topology backup, opening as document')
      }
    }

    // Check if document is already open as a tab
    const existingTab = tabs.find(t => isDocumentTab(t) && t.documentId === doc.id)
    if (existingTab) {
      // Focus existing tab
      setActiveTabId(existingTab.id)
      return
    }

    // Cache document data
    setDocumentCache(prev => ({ ...prev, [doc.id]: doc }))

    // Create new document tab
    const newId = `doc-${doc.id}-${Date.now()}`
    const newTab: Tab = {
      id: newId,
      type: 'document',
      title: doc.name,
      status: 'saved',
      documentId: doc.id,
      documentCategory: doc.category,
    }
    setTabs(prev => [...prev, newTab])
    setActiveTabId(newId)
  }, [tabs])

  // Open an artifact the agent saved (by document id) as a document tab — the
  // user can then split it beside the agent run.
  const handleOpenAgentArtifact = useCallback(async (docId: string) => {
    try {
      const doc = await getDocument(docId)
      if (doc) handleOpenDocument(doc)
    } catch (e) {
      console.error('[App] Failed to open agent artifact:', e)
    }
  }, [handleOpenDocument])

  // Handle opening a topology as a tab
  const handleOpenTopology = useCallback((topologyId: string, topologyName: string) => {
    // Check if already open
    const existingTab = tabs.find(t => t.type === 'topology' && t.topologyId === topologyId)
    if (existingTab) {
      setActiveTabId(existingTab.id)
      return
    }

    // Create new tab
    const newTab: Tab = {
      id: `topology-${topologyId}`,
      type: 'topology',
      title: topologyName,
      status: 'ready' as TopologyStatus,
      topologyId,
      topologyName,
    }
    setTabs(prev => [...prev, newTab])
    setActiveTabId(newTab.id)
  }, [tabs])

  // Route Command Center search selections to entity openers
  const handleNavigateHit = useCallback(async (hit: SearchHit) => {
    switch (hit.type) {
      case 'session':
      case 'device':
        window.dispatchEvent(new CustomEvent('netstacks:open-session', { detail: { sessionId: hit.id } }))
        return
      case 'topology':
        handleOpenTopology(hit.id, hit.title)
        return
      case 'mop':
        // /search returns MOP templates; planId opens a template for editing
        handleOpenMopTab(hit.id, hit.title, undefined)
        return
      case 'doc':
        // Bundled documentation hits (slug ids) have no in-app reader and would
        // 404 against the user-documents API; the palette no longer lists them
        // (NS-APP-25), but never swallow a failure if one gets through.
        try {
          handleOpenDocument(await getDocument(hit.id))
        } catch (err) {
          showToast(`Could not open document: ${getErrorMessage(err, 'unknown error')}`, 'error')
        }
        return
      case 'script':
        try {
          handleOpenScript(await getScript(hit.id))
        } catch (err) {
          showToast(`Could not open script: ${getErrorMessage(err, 'unknown error')}`, 'error')
        }
        return
      // quick-action / snippet / workspace: no first-class tab opener yet — deferred.
      default:
        return
    }
  }, [handleOpenTopology, handleOpenMopTab, handleOpenDocument, handleOpenScript])

  // Handle opening a traceroute topology as a new tab (in-memory, not saved)
  const handleOpenTracerouteTopology = useCallback((topology: Topology) => {
    const newId = `topology-traceroute-${Date.now()}`
    const newTab: Tab = {
      id: newId,
      type: 'topology',
      title: topology.name,
      status: 'ready' as TopologyStatus,
      topologyName: topology.name,
      temporaryTopology: topology,
      isTemporaryTopology: true,
    }
    setTabs(prev => [...prev, newTab])
    setActiveTabId(newId)
  }, [])

  // Handle visualizing traceroute output from terminal
  const handleVisualizeTraceroute = useCallback((output: string) => {
    const result = TracerouteParser.parse(output)
    if (!result) {
      console.error('Failed to parse traceroute output')
      showToast('Could not parse traceroute output', 'warning')
      return
    }
    const topology = TracerouteParser.generateTopology(result)
    handleOpenTracerouteTopology(topology)
  }, [handleOpenTracerouteTopology])

  // Handle creating a new document: persist an empty doc in the category and
  // open it in the editor (was a logger.log no-op).
  const handleNewDocument = useCallback(async (category: DocumentCategory) => {
    try {
      const doc = await createDocument({
        name: `Untitled ${new Date().toLocaleString()}`,
        category,
        content_type: category === 'templates' ? 'jinja' : 'markdown',
        content: '',
      })
      handleOpenDocument(doc)
    } catch (err) {
      console.error('Failed to create document:', err)
      showToast(`Failed to create document: ${getErrorMessage(err, 'unknown error')}`, 'error')
    }
  }, [handleOpenDocument])

  // Update document tab status (saved/modified)
  const updateDocumentTabStatus = useCallback((tabId: string, status: 'saved' | 'modified') => {
    setTabs(prev => prev.map(tab =>
      tab.id === tabId ? { ...tab, status } : tab
    ))
  }, [])

  // Handle document save from tab editor
  const handleDocumentSave = useCallback(async (tabId: string, documentId: string, content: string) => {
    // Set status to saving (we'll use 'saved' during the save, status will update after)
    try {
      const updatedDoc = await updateDocument(documentId, { content })
      // Update document cache with new content
      setDocumentCache(prev => ({ ...prev, [documentId]: updatedDoc }))
      // Set status to saved
      updateDocumentTabStatus(tabId, 'saved')
    } catch (err) {
      console.error('Failed to save document:', err)
      // Keep modified status on error. DocumentTabEditor catches this rethrow
      // and shows the toast with the real error (single toast, NS-FEAT-32).
      throw err
    }
  }, [updateDocumentTabStatus])

  // Save an unsaved document tab (persist to backend, convert to normal doc tab)
  const handleUnsavedDocSave = useCallback(async (
    tabId: string,
    name: string,
    category: DocumentCategory,
    contentType: ContentType,
    content: string,
  ) => {
    try {
      const doc = await createDocument({ name, category, content_type: contentType, content })
      setDocumentCache(prev => ({ ...prev, [doc.id]: doc }))
      setTabs(prev => prev.map(tab =>
        tab.id === tabId
          ? { ...tab, title: doc.name, status: 'saved' as DocumentStatus, documentId: doc.id, documentCategory: doc.category, unsavedDoc: undefined }
          : tab
      ))
      showToast(`Saved to ${category}`, 'success')
    } catch (err) {
      console.error('Failed to save document:', err)
      showToast(`Failed to save document: ${getErrorMessage(err, 'unknown error')}`, 'error')
    }
  }, [])

  // Handle document modified state change
  const handleDocumentModified = useCallback((tabId: string, isModified: boolean) => {
    updateDocumentTabStatus(tabId, isModified ? 'modified' : 'saved')
  }, [updateDocumentTabStatus])

  // Create a new terminal tab
  const createTerminal = useCallback(() => {
    const newId = `terminal-${Date.now()}`
    const localCount = tabs.filter(t => isTerminalTab(t) && !t.sessionId && !t.quickConnectHost).length
    const newTab: Tab = {
      id: newId,
      type: 'terminal',
      title: localCount === 0 ? 'Local Shell' : `Local Shell ${localCount + 1}`,
      status: 'connecting',
      isJumpbox: isEnterprise,
    }
    setTabs(prev => [...prev, newTab])
    setActiveTabId(newId)
  }, [tabs, isEnterprise])

  // Update terminal connection status
  const updateTerminalStatus = useCallback((id: string, status: ConnectionStatus) => {
    setTabs(prev => prev.map(tab =>
      tab.id === id
        ? {
            ...tab,
            status,
            everConnected: tab.everConnected || status === 'connected',
            awaitingConnect: tab.awaitingConnect && status !== 'connecting' && status !== 'connected',
          }
        : tab
    ))
  }, [])

  // Update tab sessionId when enterprise SSH connects (controller assigns the session ID)
  const updateTabSessionId = useCallback((tabId: string, sessionId: string) => {
    setTabs(prev => prev.map(tab =>
      tab.id === tabId ? { ...tab, sessionId } : tab
    ))
  }, [])

  const updateTabFields = useCallback((tabId: string, fields: Partial<Tab>) => {
    setTabs(prev => prev.map(t => t.id === tabId ? { ...t, ...fields } : t))
  }, [])

  // True when closing `tab` would discard user edits. Script tabs have no
  // dirty flag — compare the live editor buffer against the last-saved Script.
  // Tabs whose editor state lives in their own component (MopWorkspace)
  // publish to dirtyTabsStore via setTabDirty(tabId, dirty).
  const isTabDirty = useCallback((tab: Tab): boolean => {
    if (tab.type === 'sftp-editor') return !!tab.sftpDirty
    if (tab.type === 'document') return tab.status === 'modified' || tab.status === 'new' || !!tab.unsavedDoc
    if (tab.type === 'script' && tab.scriptData) {
      const handle = scriptEditorRefs.current.get(tab.id)
      if (!handle) return false
      return handle.getContent() !== tab.scriptData.content || handle.getName() !== tab.scriptData.name
    }
    return isTabDirtyById(tab.id)
  }, [])

  // Single unsaved-changes prompt shared by closeTab and every bulk closer
  // (Close Others / All / Right, group "replace" launch). Resolves true when
  // nothing is dirty or the user opts to discard.
  // `warnConnected` (bulk closers only, NS-APP-29) also counts live terminal
  // sessions, like the quit-window prompt. Single closes stay unprompted for
  // connected tabs: they are recoverable via "Reopen Closed Tab".
  const confirmCloseTabs = useCallback(async (toClose: Tab[], warnConnected = false): Promise<boolean> => {
    const dirty = toClose.filter(isTabDirty)
    const connected = warnConnected ? toClose.filter(t => isTerminalTab(t) && t.status === 'connected') : []
    if (dirty.length === 0 && connected.length === 0) return true
    if (connected.length === 0) {
      const body = dirty.length === 1
        ? `${dirty[0].title} has unsaved changes. Close anyway?`
        : <>{dirty.length} tabs have unsaved changes: <strong>{dirty.map(t => t.title).join(', ')}</strong>. Close anyway?</>
      return confirmDialog({
        title: 'Unsaved changes',
        body,
        confirmLabel: 'Close without saving',
        destructive: true,
      })
    }
    const parts: string[] = [`${connected.length} connected session${connected.length === 1 ? '' : 's'}`]
    if (dirty.length > 0) parts.push(`${dirty.length} tab${dirty.length === 1 ? '' : 's'} with unsaved changes`)
    return confirmDialog({
      title: 'Close tabs?',
      body: `You have ${parts.join(' and ')}. Close anyway?`,
      confirmLabel: 'Close tabs',
      destructive: true,
    })
  }, [isTabDirty])

  // Close a tab (terminal or document). `force` skips the unsaved-changes
  // prompt — set by the confirm-resolved branch below when the user opts to
  // close anyway.
  // Ring buffer of recently-closed terminal tabs so the user can recover
  // from an accidental Cmd+W. Capped to MAX_CLOSED_TABS — older entries
  // drop off the back. Only terminal tabs with a sessionId are recoverable
  // today (open via handleSSHConnect); other tab types are simply ignored.
  const MAX_CLOSED_TABS = 10
  const [closedTabs, setClosedTabs] = useState<Array<{ sessionId: string; title: string; closedAt: number }>>([])

  const recordClosedTab = useCallback((tab: Tab | undefined) => {
    if (!tab || tab.type !== 'terminal' || !tab.sessionId) return
    const sid = tab.sessionId
    setClosedTabs(prev => {
      // Drop duplicate of the same session — keep only the latest.
      const filtered = prev.filter(c => c.sessionId !== sid)
      return [{ sessionId: sid, title: tab.title, closedAt: Date.now() }, ...filtered].slice(0, MAX_CLOSED_TABS)
    })
  }, [])

  const closeTab = useCallback((id: string, force = false) => {
    const tab = tabs.find(t => t.id === id)
    if (!tab) return

    if (!force && isTabDirty(tab)) {
      confirmCloseTabs([tab]).then((ok) => {
        if (ok) closeTab(id, true)
      })
      return
    }

    // NS-APP-18: single closes are recoverable via "Reopen Closed Tab" like
    // the bulk closers. Skip tabs that never connected — nothing to reopen.
    if (tab.everConnected) recordClosedTab(tab)

    setTabs(prev => {
      const filtered = prev.filter(t => t.id !== id)
      if (activeTabId === id && filtered.length > 0) {
        setActiveTabId(filtered[filtered.length - 1].id)
      } else if (filtered.length === 0) {
        setActiveTabId(null)
      }
      return filtered
    })

    // Also drop it from the split view, else a split-open tab (e.g. an artifact
    // opened beside an agent run) stays rendered with no tab to close it.
    setSplitTabs(prev => prev.filter(sid => sid !== id))

    // Clean up document cache if closing a document tab
    if (isDocumentTab(tab) && tab.documentId) {
      // Check if any other tab is using this document
      const otherTabsWithDoc = tabs.filter(t => t.id !== id && t.documentId === tab.documentId)
      if (otherTabsWithDoc.length === 0) {
        setDocumentCache(prev => {
          const next = { ...prev }
          delete next[tab.documentId!]
          return next
        })
      }
    }
  }, [activeTabId, tabs, isTabDirty, confirmCloseTabs, recordClosedTab])

  // Backwards compatibility alias
  const closeTerminal = closeTab

  // A feature that is off has no open tabs: when a switch goes off (here, or
  // in another window) its tabs close and a sidebar view it owned falls back
  // to Sessions. The Features page asks about unsaved changes first.
  useEffect(() => {
    const closing = tabsToClose(tabs)
    if (closing.length > 0) {
      const ids = new Set(closing.map(t => t.id))
      // eslint-disable-next-line react-hooks/set-state-in-effect -- follows the feature switches (an external store)
      setTabs(prev => prev.filter(t => !ids.has(t.id)))
      setSplitTabs(prev => prev.filter(id => !ids.has(id)))
      setActiveTabId(prev => (prev && ids.has(prev) ? (tabs.filter(t => !ids.has(t.id)).at(-1)?.id ?? null) : prev))
    }
  }, [featureValues, tabs])
  useEffect(() => {
    if (!isEnterprise && featureValues !== null && !viewAvailable(activeView, id => featureValues[id] === true)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- follows the feature switches (an external store)
      setActiveView('sessions')
    }
  }, [featureValues, activeView, isEnterprise])
  // AI off: nothing AI stays open or active (the panel, the generator, AI Highlights).
  useEffect(() => {
    if (!featuresLoaded || canAgents) return
    setAiChatOpen(false)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- follows the feature switches (an external store)
    setAiScriptGeneratorOpen(false)
    setAiOverlordActive(false)
  }, [featuresLoaded, canAgents])
  const featureTabs = useMemo(() => ({
    unsavedTabsFor: (id: FeatureId) => tabs.filter(t => tabFeature(t.type) === id && isTabDirty(t)).map(t => t.title || featureName(id)),
    onFeatureOff: () => { /* the effect above closes the tabs when the switch changes */ },
    // Recordings and session logs running in this window: named in the
    // confirmation, then finished and kept before Recording goes off.
    activeWorkFor: (id: FeatureId) => id !== 'recording' ? [] : tabs.flatMap(t => {
      const handle = terminalRefs.current.get(t.id)
      return [
        ...(handle?.isRecording() ? [`Recording of ${t.title}`] : []),
        ...(handle?.isLogging() ? [`Session log of ${t.title}`] : []),
      ]
    }),
    stopWorkFor: async (id: FeatureId) => {
      if (id !== 'recording') return
      await Promise.all(Array.from(terminalRefs.current.values()).flatMap(handle => [
        ...(handle.isRecording() ? [handle.stopRecording().catch(() => null)] : []),
        ...(handle.isLogging() ? [handle.stopLogging().catch(() => undefined)] : []),
      ]))
    },
  }), [tabs, isTabDirty])

  // Documents deleted from the Docs sidebar: close their (now stale) tabs.
  const handleDocumentsDeleted = useCallback((ids: string[]) => {
    const gone = new Set(ids)
    for (const t of tabs) {
      if (isDocumentTab(t) && t.documentId && gone.has(t.documentId)) closeTab(t.id, true)
    }
  }, [tabs, closeTab])

  // Document renamed from the Docs sidebar: retitle any open tab for it.
  const handleDocumentRenamed = useCallback((doc: Document) => {
    setTabs(prev => prev.map(t => (isDocumentTab(t) && t.documentId === doc.id ? { ...t, title: doc.name } : t)))
    setDocumentCache(prev => (prev[doc.id] ? { ...prev, [doc.id]: { ...prev[doc.id], name: doc.name } } : prev))
  }, [])

  // NS-APP-12: closing the window kills every live session and unsaved edit —
  // ask first. No-op outside Tauri (browser dev). preventDefault must run
  // before the first await; Tauri destroys the window once the handler
  // resolves unless it was called.
  useEffect(() => {
    if (!isTauri) return
    let cancelled = false
    let unlisten: (() => void) | undefined
    import('@tauri-apps/api/window')
      .then(async ({ getCurrentWindow }) => {
        const win = getCurrentWindow()
        const un = await win.onCloseRequested(async (event) => {
          const open = tabsRef.current
          const dirty = open.filter(isTabDirty)
          const connected = open.filter(t => isTerminalTab(t) && t.status === 'connected')
          if (dirty.length === 0 && connected.length === 0) return
          event.preventDefault()
          const parts: string[] = []
          if (connected.length > 0) parts.push(`${connected.length} connected session${connected.length === 1 ? '' : 's'}`)
          if (dirty.length > 0) parts.push(`${dirty.length} tab${dirty.length === 1 ? '' : 's'} with unsaved changes`)
          const ok = await confirmDialog({
            title: 'Quit NetStacks?',
            body: `You have ${parts.join(' and ')}. Quit anyway?`,
            confirmLabel: 'Quit',
            destructive: true,
          })
          if (ok) await win.destroy()
        })
        if (cancelled) un()
        else unlisten = un
      })
      .catch(() => { /* not running under Tauri */ })
    return () => {
      cancelled = true
      unlisten?.()
    }
  }, [isTabDirty])

  // Tab context menu handlers
  const handleTabContextMenu = useCallback((e: React.MouseEvent, tabId: string) => {
    e.preventDefault()
    e.stopPropagation()
    setContextMenuPosition({ x: e.clientX, y: e.clientY })
    setContextMenuTabId(tabId)
  }, [])

  const closeContextMenu = useCallback(() => {
    setContextMenuPosition(null)
    setContextMenuTabId(null)
  }, [])

  // Split pane context menu handlers (Phase 25)
  const handleSplitPaneContextMenu = useCallback((e: React.MouseEvent, tabId: string) => {
    e.preventDefault()
    e.stopPropagation()
    setSplitContextMenuPosition({ x: e.clientX, y: e.clientY })
    setSplitContextMenuTabId(tabId)
  }, [])

  const closeSplitContextMenu = useCallback(() => {
    setSplitContextMenuPosition(null)
    setSplitContextMenuTabId(null)
  }, [])

  // Create a group from all tabs currently in split view
  const handleCreateGroupFromSplit = useCallback((groupName?: string) => {
    if (splitTabs.length < 2) return

    const name = groupName || `Split Group ${tabGroups.length + 1}`
    const newGroup: TabGroup = {
      id: `group-${Date.now()}`,
      name,
      tabIds: [...splitTabs],
      orientation: splitLayout === 'vertical' ? 'vertical' : 'horizontal'
    }

    setTabGroups(prev => [...prev, newGroup])
    closeSplitContextMenu()
  }, [splitTabs, splitLayout, tabGroups.length, closeSplitContextMenu])

  // Create a group from split tabs and run topology discovery
  const handleCreateGroupAndDiscover = useCallback(async () => {
    if (splitTabs.length < 2) return

    const connectedTabs = splitTabs
      .map(id => tabs.find(t => t.id === id))
      .filter((t): t is Tab => t !== undefined && t.type === 'terminal' && t.status === 'connected')

    if (connectedTabs.length === 0) {
      showToast('No connected terminals in split view. Make sure your sessions are connected (green dot in tab).', 'warning')
      closeSplitContextMenu()
      return
    }

    const groupName = `Discovery ${tabGroups.length + 1}`
    handleCreateGroupFromSplit(groupName)

    const allSessions = await listSessions()

    setDiscoveryGroupName(groupName)
    setDiscoveryDevices(connectedTabs.map(t => {
      const session = allSessions.find(s => s.id === t.sessionId)
      return {
        name: t.title,
        tabId: t.id,
        sessionId: t.sessionId,
        ip: session?.host,
        profileId: session?.profile_id,
        snmpProfileId: session?.profile_id,
        cliFlavor: session?.cli_flavor,
      }
    }))
    setDiscoveryTargetTopologyId(null)
    setDiscoveryModalOpen(true)
  }, [splitTabs, tabs, tabGroups.length, handleCreateGroupFromSplit, closeSplitContextMenu])

  // Save split view directly as a layout
  const handleSaveSplitAsLayout = useCallback(async () => {
    if (splitTabs.length < 2) {
      showToast('Need at least 2 tabs in split view to save', 'error')
      return
    }

    // Build mixed-type tabs array from split view
    const layoutTabs: LayoutTab[] = []
    const sessionIds: string[] = []

    for (const tabId of splitTabs) {
      const tab = tabs.find(t => t.id === tabId)
      if (!tab) continue

      if (isTerminalTab(tab) && tab.sessionId) {
        layoutTabs.push({ type: 'terminal', sessionId: tab.sessionId })
        sessionIds.push(tab.sessionId)
      } else if (isTopologyTab(tab) && tab.topologyId) {
        layoutTabs.push({ type: 'topology', topologyId: tab.topologyId })
      } else if (isDocumentTab(tab) && tab.documentId) {
        layoutTabs.push({ type: 'document', documentId: tab.documentId, documentName: tab.title })
      }
    }

    if (layoutTabs.length < 2) {
      showToast('Need at least 2 saved sessions to create layout', 'error')
      closeSplitContextMenu()
      return
    }

    // Generate layout name from tab titles
    const tabTitles = splitTabs
      .map(id => tabs.find(t => t.id === id)?.title)
      .filter(Boolean)
      .slice(0, 2)
      .join(' + ')
    const layoutName = tabTitles || `Split Layout ${Date.now() % 1000}`

    try {
      await createLayout({
        name: layoutName.trim(),
        sessionIds,
        tabs: layoutTabs,
        orientation: splitLayout,
      })
      showToast(`Layout "${layoutName.trim()}" saved`, 'success')
      closeSplitContextMenu()
    } catch {
      showToast('Failed to save layout', 'error')
      closeSplitContextMenu()
    }
  }, [splitTabs, tabs, splitLayout, closeSplitContextMenu, showToast])

  // Open session settings for a tab
  const handleOpenSessionSettings = useCallback(async (tabId: string) => {
    const tab = tabs.find(t => t.id === tabId)
    if (tab?.sessionId) {
      try {
        const allSessions = await listSessions()
        const session = allSessions.find(s => s.id === tab.sessionId)
        if (session) {
          setSessionSettingsSession(session)
        }
      } catch (err) {
        console.error('Failed to fetch session for settings:', err)
        showToast(`Could not open session settings: ${getErrorMessage(err, 'unknown error')}`, 'error')
      }
    }
    closeContextMenu()
  }, [tabs, closeContextMenu])

  // Open device details tab from a terminal session tab
  const handleOpenDeviceDetailsFromTab = useCallback(async (tabId: string) => {
    const tab = tabs.find(t => t.id === tabId)
    if (!tab?.sessionId) return
    try {
      const allSessions = await listSessions()
      const session = allSessions.find(s => s.id === tab.sessionId)
      if (!session) return
      // Use the session name as the device name (hostname)
      const deviceName = session.name || session.host
      // Check if tab already exists for this device
      const existingTab = tabs.find(
        t => t.type === 'device-detail' && t.deviceName === deviceName
      )
      if (existingTab) {
        setActiveTabId(existingTab.id)
        return
      }
      // Create new device-detail tab
      const newTabId = `device-detail-${deviceName}-${Date.now()}`
      const newTab: Tab = {
        id: newTabId,
        type: 'device-detail',
        title: deviceName,
        status: 'ready' as const,
        deviceName,
        deviceSessionId: session.id,
        deviceHost: session.host,
        deviceProfileId: session.profile_id,
        deviceId: session.netbox_device_id != null ? String(session.netbox_device_id) : undefined,
      }
      setTabs(prev => [...prev, newTab])
      setActiveTabId(newTabId)
    } catch (err) {
      console.error('Failed to open device details:', err)
      showToast(`Failed to open device details: ${getErrorMessage(err, 'unknown error')}`, 'error')
    }
    closeContextMenu()
  }, [tabs, closeContextMenu])

  // Pop out a terminal tab into its own Tauri window
  const handlePopoutTab = useCallback(async (tabId: string) => {
    const tab = tabs.find(t => t.id === tabId)
    if (!tab || !isTerminalTab(tab)) return

    const params = popoutTerminalParams(tab)

    try {
      const popout = await createPopoutWindow(`popout-${tab.id}`, params, tab.title, TERMINAL_POPOUT_SIZE)

      popout.once('tauri://created', () => {
        // Remove tab from main window
        setTabs(prev => prev.filter(t => t.id !== tabId))
        if (activeTabId === tabId) {
          const remaining = tabs.filter(t => t.id !== tabId)
          setActiveTabId(remaining.length > 0 ? remaining[remaining.length - 1].id : null)
        }
        const snapshot = snapshotTerminal(tab)
        if (snapshot) trackPopout(popout, { kind: 'terminal', label: popout.label, tab: snapshot })
      })

      popout.once('tauri://error', (e) => {
        console.error('[popout] Failed to create window:', e)
        showToast('Failed to pop out terminal', 'error')
      })
    } catch {
      // Browser fallback — open in new tab/window
      const label = `popout-${tab.id}`
      const popup = window.open(browserPopoutUrl(params), label, browserPopoutFeatures(TERMINAL_POPOUT_SIZE))
      if (popup) {
        setTabs(prev => prev.filter(t => t.id !== tabId))
        if (activeTabId === tabId) {
          const remaining = tabs.filter(t => t.id !== tabId)
          setActiveTabId(remaining.length > 0 ? remaining[remaining.length - 1].id : null)
        }
        const snapshot = snapshotTerminal(tab)
        if (snapshot) trackBrowserPopout(popup, { kind: 'terminal', label, tab: snapshot })
      } else {
        showToast('Pop-up blocked — please allow pop-ups for this site', 'warning')
      }
    }
    closeContextMenu()
  }, [tabs, activeTabId, closeContextMenu, trackPopout, trackBrowserPopout])

  const duplicateTab = useCallback((id: string) => {
    const tab = tabs.find(t => t.id === id)
    if (!tab) return

    if (isTerminalTab(tab)) {
      const newId = `terminal-${Date.now()}`
      const newTab: Tab = {
        id: newId,
        type: 'terminal',
        title: `${tab.title} (copy)`,
        sessionId: tab.sessionId,
        quickConnectHost: tab.quickConnectHost,
        quickConnectPort: tab.quickConnectPort,
        quickConnectProfileId: tab.quickConnectProfileId,
        profileId: tab.profileId,
        protocol: tab.protocol,
        cliFlavor: tab.cliFlavor,
        terminalTheme: tab.terminalTheme,
        fontSize: tab.fontSize,
        fontFamily: tab.fontFamily,
        scrollbackLines: tab.scrollbackLines,
        autoReconnect: tab.autoReconnect,
        reconnectDelay: tab.reconnectDelay,
        color: tab.color,
        isJumpbox: tab.isJumpbox,
        enterpriseProfileId: tab.enterpriseProfileId,
        enterpriseSessionDefinitionId: tab.enterpriseSessionDefinitionId,
        enterpriseTargetHost: tab.enterpriseTargetHost,
        enterpriseTargetPort: tab.enterpriseTargetPort,
        status: 'connecting'
      }
      setTabs(prev => [...prev, newTab])
      setActiveTabId(newId)
    } else if (isDocumentTab(tab)) {
      // Document tabs can be duplicated too
      const newId = `doc-${tab.documentId}-${Date.now()}`
      const newTab: Tab = {
        id: newId,
        type: 'document',
        title: `${tab.title} (copy)`,
        status: 'saved',
        documentId: tab.documentId,
        documentCategory: tab.documentCategory,
      }
      setTabs(prev => [...prev, newTab])
      setActiveTabId(newId)
    }
  }, [tabs])

  const closeOtherTabs = useCallback(async (keepId: string) => {
    if (!(await confirmCloseTabs(tabsRef.current.filter(t => t.id !== keepId), true))) return
    setTabs(prev => {
      const kept = prev.filter(t => t.id === keepId)
      prev.filter(t => t.id !== keepId).forEach(t => recordClosedTab(t))
      if (kept.length > 0) {
        setActiveTabId(keepId)
      }
      return kept
    })
    setSplitTabs(prev => prev.filter(id => id === keepId))
  }, [confirmCloseTabs, recordClosedTab])

  const closeAllTabs = useCallback(async () => {
    if (!(await confirmCloseTabs(tabsRef.current, true))) return
    setTabs(prev => {
      prev.forEach(t => recordClosedTab(t))
      return []
    })
    setActiveTabId(null)
    setSplitTabs([])
  }, [recordClosedTab, confirmCloseTabs])

  // Safety net: prune any split-view id whose tab no longer exists, no matter
  // how it was closed — so a split-open tab can never stay rendered with no tab.
  useEffect(() => {
    setSplitTabs(prev => {
      const valid = prev.filter(id => tabs.some(t => t.id === id))
      return valid.length === prev.length ? prev : valid
    })
  }, [tabs])

  // Keep AI chat tab titles in sync with the assistant (profile) name.
  useEffect(() => {
    setTabs(prev => {
      if (!prev.some(t => t.type === 'ai-chat' && t.title !== assistantName)) return prev
      return prev.map(t => (t.type === 'ai-chat' ? { ...t, title: assistantName } : t))
    })
  }, [assistantName])

  const closeTabsToRight = useCallback(async (anchorId: string) => {
    const idx = tabsRef.current.findIndex(t => t.id === anchorId)
    if (idx < 0 || !(await confirmCloseTabs(tabsRef.current.slice(idx + 1), true))) return
    setTabs(prev => {
      const anchorIdx = prev.findIndex(t => t.id === anchorId)
      if (anchorIdx < 0) return prev
      const toClose = prev.slice(anchorIdx + 1)
      toClose.forEach(t => recordClosedTab(t))
      const remaining = prev.slice(0, anchorIdx + 1)
      // If active tab was in the closed set, move focus to the anchor.
      setActiveTabId(curr => (curr && remaining.some(t => t.id === curr)) ? curr : anchorId)
      return remaining
    })
  }, [recordClosedTab, confirmCloseTabs])

  const reopenLastClosedTab = useCallback(async () => {
    let head: { sessionId: string; title: string } | undefined
    setClosedTabs(prev => {
      if (prev.length === 0) return prev
      head = prev[0]
      return prev.slice(1)
    })
    if (!head) return
    try {
      const session = (await listSessions()).find(s => s.id === head!.sessionId)
      if (session) {
        handleSSHConnect(session)
      } else {
        showToast(`Cannot reopen "${head.title}" — session no longer exists`, 'warning')
      }
    } catch {
      showToast('Failed to reopen closed tab', 'error')
    }
  }, [])

  const createTabGroup = useCallback((name: string) => {
    const newGroup: TabGroup = {
      id: `group-${Date.now()}`,
      name,
      tabIds: contextMenuTabId ? [contextMenuTabId] : [],
      orientation: 'horizontal'
    }
    setTabGroups(prev => [...prev, newGroup])
  }, [contextMenuTabId])

  const moveToGroup = useCallback((groupId: string) => {
    if (!contextMenuTabId) return
    setTabGroups(prev => prev.map(g =>
      g.id === groupId
        ? { ...g, tabIds: [...g.tabIds.filter(id => id !== contextMenuTabId), contextMenuTabId] }
        : { ...g, tabIds: g.tabIds.filter(id => id !== contextMenuTabId) }
    ))
  }, [contextMenuTabId])

  const removeFromGroup = useCallback(() => {
    if (!contextMenuTabId) return
    setTabGroups(prev => prev.map(g => ({
      ...g,
      tabIds: g.tabIds.filter(id => id !== contextMenuTabId)
    })).filter(g => g.tabIds.length > 0))
  }, [contextMenuTabId])

  // Create group from selected tabs (Phase 25: Tab Multi-Select)
  const handleGroupSelectedTabs = useCallback(() => {
    if (selectedTabIds.size < 2) return

    const selectedIds = Array.from(selectedTabIds)
    setNamePrompt({
      title: 'Name this group',
      onConfirm: (name) => {
        const newGroup: TabGroup = {
          id: `group-${Date.now()}`,
          name,
          tabIds: selectedIds,
          orientation: 'horizontal',
        }

        setTabGroups(prev => [...prev, newGroup])
        clearTabSelection()

        // Set first tab in group as active
        if (selectedIds.length > 0) {
          setActiveTabId(selectedIds[0])
        }
      },
    })
  }, [selectedTabIds, tabGroups, clearTabSelection])

  // Handle "Restore Layout" from GroupsPanel (Phase 25)
  const handleRestoreLayout = useCallback(async (layout: Layout, opts?: { ignoreOpenTabs?: boolean }) => {
    // Guard against multiple rapid clicks
    if (restoringLayoutRef.current) return
    restoringLayoutRef.current = true

    const newTabIds: string[] = []
    // `ignoreOpenTabs`: the caller has just closed everything (group launch
    // "replace"), so the `tabs` closure is stale — don't reuse its ids.
    const openTabs = opts?.ignoreOpenTabs ? [] : tabs
    try {

      // Use new tabs field if present, otherwise fall back to legacy sessionIds
      if (layout.tabs && layout.tabs.length > 0) {
        // New: restore mixed tab types (terminal, topology, document)
        const allSessions = await listSessions()
        const allDocuments = await listDocuments()

        for (const layoutTab of layout.tabs) {
          if (layoutTab.type === 'terminal' && layoutTab.sessionId) {
            // Check if session is already open
            const existingTab = openTabs.find(t => t.sessionId === layoutTab.sessionId)
            if (existingTab) {
              newTabIds.push(existingTab.id)
            } else {
              // Open new terminal tab
              const session = allSessions.find(s => s.id === layoutTab.sessionId)
              if (session) {
                const newId = `ssh-${session.id}-${Date.now()}`
                const { fontSize, fontFamily, terminalTheme, scrollbackLines, autoReconnect, reconnectDelay } = getEffectiveFontSettings(session)
                const newTab: Tab = {
                  id: newId,
                  type: 'terminal',
                  title: session.name,
                  sessionId: session.id,
                  profileId: session.profile_id,
                  cliFlavor: session.cli_flavor,
                  terminalTheme,
                  fontSize,
                  fontFamily,
                  scrollbackLines,
                  autoReconnect,
                  reconnectDelay,
                  color: session.color || undefined,
                  status: 'connecting'
                }
                setTabs(prev => [...prev, newTab])
                newTabIds.push(newId)
              }
            }
          } else if (layoutTab.type === 'topology' && layoutTab.topologyId) {
            // Check if topology is already open
            const existingTab = openTabs.find(t => isTopologyTab(t) && t.topologyId === layoutTab.topologyId)
            if (existingTab) {
              newTabIds.push(existingTab.id)
            } else {
              // Open new topology tab
              try {
                const topology = await getTopology(layoutTab.topologyId)
                const newId = `topology-${layoutTab.topologyId}-${Date.now()}`
                const newTab: Tab = {
                  id: newId,
                  type: 'topology',
                  title: topology.name,
                  topologyId: layoutTab.topologyId,
                  status: 'ready'
                }
                setTabs(prev => [...prev, newTab])
                newTabIds.push(newId)
              } catch (err) {
                console.error('Failed to restore topology:', err)
              }
            }
          } else if (layoutTab.type === 'document' && layoutTab.documentId) {
            // Check if document is already open
            const existingTab = openTabs.find(t => isDocumentTab(t) && t.documentId === layoutTab.documentId)
            if (existingTab) {
              newTabIds.push(existingTab.id)
            } else {
              // Open new document tab
              const doc = allDocuments.find(d => d.id === layoutTab.documentId)
              if (doc) {
                const newId = `doc-${layoutTab.documentId}-${Date.now()}`
                const newTab: Tab = {
                  id: newId,
                  type: 'document',
                  title: doc.name,
                  documentId: layoutTab.documentId,
                  status: 'ready'
                }
                setTabs(prev => [...prev, newTab])
                newTabIds.push(newId)
                // Load document into cache
                const fullDoc = await getDocument(layoutTab.documentId)
                setDocumentCache(prev => ({ ...prev, [layoutTab.documentId!]: fullDoc }))
              }
            }
          }
        }
      } else {
        // Legacy: restore terminal tabs only using sessionIds
        const existingSessionIds = new Set(openTabs.filter(t => t.sessionId).map(t => t.sessionId))
        const sessionsToOpen = layout.sessionIds.filter(id => !existingSessionIds.has(id))
        const allSessions = await listSessions()

        for (const sessionId of sessionsToOpen) {
          const session = allSessions.find(s => s.id === sessionId)
          if (session) {
            const newId = `ssh-${session.id}-${Date.now()}`
            const { fontSize, fontFamily, terminalTheme, scrollbackLines, autoReconnect, reconnectDelay } = getEffectiveFontSettings(session)
            const newTab: Tab = {
              id: newId,
              type: 'terminal',
              title: session.name,
              sessionId: session.id,
              profileId: session.profile_id,
              cliFlavor: session.cli_flavor,
              terminalTheme,
              fontSize,
              fontFamily,
              scrollbackLines,
              autoReconnect,
              reconnectDelay,
              color: session.color || undefined,
              status: 'connecting'
            }
            setTabs(prev => [...prev, newTab])
            newTabIds.push(newId)
          }
        }

        // Collect existing tab IDs for sessions that are already open
        for (const sessionId of layout.sessionIds) {
          if (existingSessionIds.has(sessionId)) {
            const existingTab = openTabs.find(t => t.sessionId === sessionId)
            if (existingTab) {
              newTabIds.push(existingTab.id)
            }
          }
        }
      }
    } catch (err) {
      // Reset the guard below regardless — a stuck restoringLayoutRef
      // made every later layout/group launch a silent no-op.
      console.error('Failed to restore layout:', err)
      showToast(`Failed to restore layout: ${getErrorMessage(err, 'unknown error')}`, 'error')
    }

    // Activate split view with restored tabs (after a small delay to let tabs render)
    setTimeout(() => {
      if (newTabIds.length > 0) {
        // Set up the split view with the exact layout
        setSplitTabs(newTabIds)
        // Restore the exact layout type (horizontal, vertical, 2-top-1-bottom, 1-top-2-bottom)
        const validLayouts = ['horizontal', 'vertical', '2-top-1-bottom', '1-top-2-bottom'] as const
        const layoutType = validLayouts.includes(layout.orientation as typeof validLayouts[number])
          ? (layout.orientation as typeof validLayouts[number])
          : 'horizontal'
        setSplitLayout(layoutType)
        // Set first tab as active
        setActiveTabId(newTabIds[0])
      }
      // Reset guard after restore completes
      restoringLayoutRef.current = false
    }, 100)
  }, [tabs, documentCache, getEffectiveFontSettings])

  // === Saved Groups Handlers (Plan 1: Tab Groups Redesign) ===

  const bumpGroupsRefresh = useCallback(() => {
    setGroupsRefreshKey((k) => k + 1);
  }, []);

  const handleSaveCurrentAsGroup = useCallback(async () => {
    const groupTabs: GroupTab[] = tabs
      .filter((t) => t.type === 'terminal' || t.type === 'topology' || t.type === 'document')
      .map((t) => ({
        type: t.type as 'terminal' | 'topology' | 'document',
        sessionId: t.type === 'terminal' ? t.sessionId : undefined,
        topologyId: t.type === 'topology' ? (t.topologyId || t.id) : undefined,
        documentId: t.type === 'document' ? t.documentId : undefined,
        documentName: t.type === 'document' ? (t.unsavedDoc?.name || t.title) : undefined,
      }));

    if (groupTabs.length === 0) {
      showToast('No saveable tabs are open.', 'warning');
      return;
    }

    setNamePrompt({
      title: 'Name this group',
      onConfirm: async (name) => {
        try {
          await createGroup({ name, tabs: groupTabs });
          bumpGroupsRefresh();
        } catch (err) {
          console.error('Failed to save group:', err);
          showToast(`Failed to save group: ${getErrorMessage(err, 'unknown error')}`, 'error');
        }
      },
    })
  }, [tabs, bumpGroupsRefresh]);

  const performLaunch = useCallback(
    async (group: Group, action: LaunchChoice) => {
      // Reuse the existing handleRestoreLayout machinery for the actual tab-creation work.
      // It already handles reuse-existing-session and mixed types.
      // We synthesize a Layout-shaped object from the Group for compatibility.
      const layoutShape = {
        id: group.id,
        name: group.name,
        sessionIds: group.tabs.filter((t) => t.sessionId).map((t) => t.sessionId!),
        tabs: group.tabs.map((t) => ({
          type: t.type,
          sessionId: t.sessionId,
          topologyId: t.topologyId,
          documentId: t.documentId,
          documentName: t.documentName,
        })),
        orientation: 'horizontal' as const,
        sizes: [],
        createdAt: group.createdAt,
        updatedAt: group.updatedAt,
      };

      const touchLastUsed = () =>
        apiUpdateGroup(group.id, { lastUsedAt: new Date().toISOString() }).catch(console.error);

      if (action === 'new_window') {
        // Spawn a fresh app window; it launches the group itself at boot via
        // the `launchGroup` URL param (see the effect below allGroups).
        if (isTauri) {
          try {
            const { invoke } = await import('@tauri-apps/api/core');
            await invoke('open_new_window', { urlParams: `launchGroup=${encodeURIComponent(group.id)}` });
            touchLastUsed();
            return;
          } catch (err) {
            console.error('Failed to open group in new window:', err);
            showToast('Could not open a new window — opening alongside instead', 'warning');
          }
        } else {
          showToast('New windows need the desktop app — opening alongside instead', 'warning');
        }
      }

      if (action === 'replace') {
        // Close all current tabs first — through the same unsaved-changes
        // prompt as Close All.
        if (!(await confirmCloseTabs(tabsRef.current))) return;
        setTabs([]);
        setSplitTabs([]);
        setActiveTabId(null);
      }

      await handleRestoreLayout(
        layoutShape as Parameters<typeof handleRestoreLayout>[0],
        { ignoreOpenTabs: action === 'replace' },
      );
      setLiveGroupId(group.id);
      touchLastUsed();
    },
    [handleRestoreLayout, confirmCloseTabs]
  );

  const handleLaunchGroup = useCallback(
    (group: Group) => {
      const groupDefault = group.defaultLaunchAction;
      const effectiveAction: LaunchChoice | null =
        groupDefault && groupDefault !== 'ask'
          ? (groupDefault as LaunchChoice)
          : defaultLaunchAction;

      if (effectiveAction) {
        performLaunch(group, effectiveAction);
      } else {
        setPendingLaunch(group);
      }
    },
    [defaultLaunchAction, performLaunch]
  );

  const handleLaunchDialogConfirm = useCallback(
    (action: LaunchChoice, dontAskAgain: boolean) => {
      if (!pendingLaunch) return;
      if (dontAskAgain) {
        localStorage.setItem('defaultLaunchAction', action);
        setDefaultLaunchAction(action);
      }
      performLaunch(pendingLaunch, action);
      setPendingLaunch(null);
    },
    [pendingLaunch, performLaunch]
  );

  const handleTabDroppedOnGroup = useCallback(
    async (groupId: string, droppedTabId: string) => {
      const tab = tabs.find((t) => t.id === droppedTabId);
      if (!tab) return;
      try {
        // Fetch group, append, update.
        const groupsList = await import('./api/groups').then((m) => m.listGroups());
        const group = groupsList.find((g) => g.id === groupId);
        if (!group) return;
        const newTab: GroupTab = {
          type: tab.type as 'terminal' | 'topology' | 'document',
          sessionId: tab.type === 'terminal' ? tab.sessionId : undefined,
          topologyId: tab.type === 'topology' ? (tab.topologyId || tab.id) : undefined,
          documentId: tab.type === 'document' ? tab.documentId : undefined,
          documentName: tab.type === 'document' ? (tab.unsavedDoc?.name || tab.title) : undefined,
        };
        // Idempotent: don't add duplicates.
        const isDup = group.tabs.some((t) =>
          (t.sessionId && t.sessionId === newTab.sessionId) ||
          (t.topologyId && t.topologyId === newTab.topologyId) ||
          (t.documentId && t.documentId === newTab.documentId)
        );
        if (isDup) return;
        await apiUpdateGroup(groupId, { tabs: [...group.tabs, newTab] });
        bumpGroupsRefresh();
      } catch (err) {
        console.error('Failed to add tab to group:', err);
        showToast(`Failed to add tab to group: ${getErrorMessage(err, 'unknown error')}`, 'error');
      }
    },
    [tabs, bumpGroupsRefresh]
  );

  const handleDiscoverTopologyForSavedGroup = useCallback(
    async (group: Group) => {
      // Mimic the body of the existing handleDiscoverTopologyFromGroup at lines 3455-3492,
      // but adapted to take a Group instead of using contextMenuTabId.

      // Get all terminal tabs from this group
      const groupTabIds = group.tabs
        .filter((t) => t.type === 'terminal' && t.sessionId)
        .map((t) => t.sessionId!);

      // Find matching tabs in the current open tabs that are connected
      const groupTabs = tabs.filter(t =>
        groupTabIds.includes(t.sessionId || '') &&
        t.type === 'terminal' &&
        t.status === 'connected'
      );

      if (groupTabs.length === 0) {
        showToast('No connected terminals in this group. Make sure your sessions are connected (green dot in tab).', 'warning');
        return;
      }

      // Fetch sessions to get host IPs and profile IDs for discovery
      const allSessions = await listSessions();

      // Set up and open the discovery modal.
      // snmpProfileId MUST come from the session's own profile, not the
      // first profile in the user's list. The previous `profiles[0]?.id`
      // was a copy-paste bug that pinned every discovery target to the
      // alphabetically-first profile, silently inheriting THAT profile's
      // jump_host_id even though the session itself used a different
      // profile with no jump.
      setDiscoveryGroupName(group.name);
      setDiscoveryDevices(groupTabs.map(t => {
        const session = allSessions.find(s => s.id === t.sessionId);
        return {
          name: t.title,
          tabId: t.id,
          sessionId: t.sessionId,
          ip: session?.host,
          profileId: session?.profile_id,
          snmpProfileId: session?.profile_id,
          cliFlavor: session?.cli_flavor,
        };
      }));
      setDiscoveryTargetTopologyId(null);
      setDiscoveryModalOpen(true);
    },
    [tabs]
  );

  const handleOpenTopologyTab = useCallback(
    (topologyId: string) => {
      // Use existing handleOpenTopology (line 2203)
      handleOpenTopology(topologyId, 'Topology');
    },
    [handleOpenTopology]
  );

  const [chipSessionsById, setChipSessionsById] = useState<Map<string, Session>>(new Map());

  useEffect(() => {
    // Saved groups (and their chips) are standalone-only.
    if (isEnterprise) return;
    let cancelled = false;
    listSessions()
      .then((all) => {
        if (cancelled) return;
        const map = new Map<string, Session>();
        for (const s of all) map.set(s.id, s);
        setChipSessionsById(map);
      })
      .catch((err) => console.error('Failed to load sessions for chip lookup:', err));
    return () => {
      cancelled = true;
    };
  }, [groupsRefreshKey, isEnterprise]);

  const getTabTitleForChip = useCallback(
    (idOrSessionId: string) => {
      const tab = tabs.find((t) => t.id === idOrSessionId || t.sessionId === idOrSessionId);
      if (tab?.title) return tab.title;
      const session = chipSessionsById.get(idOrSessionId);
      if (session) return session.name || session.host || idOrSessionId;
      return idOrSessionId;
    },
    [tabs, chipSessionsById]
  );

  // === End Saved Groups Handlers ===

  // Group-tab shortcuts are registered with useKeyboard (groupSelectedTabs /
  // saveTabsAsGroup) — a raw window listener here fired inside text inputs
  // and lost Cmd+Shift+G to aiGenerateScript.

  // === Saved Groups Live Tracking (Plan 1: Tab Groups Redesign) ===

  const [allGroups, setAllGroups] = useState<Group[]>([]);

  useEffect(() => {
    // The Controller has no /groups.
    if (isEnterprise) return;
    let cancelled = false;
    import('./api/groups').then((m) =>
      m
        .listGroups()
        .then((g) => {
          if (!cancelled) setAllGroups(g);
        })
        .catch((err) => console.error('Failed to load groups for live tracking:', err))
    );
    return () => {
      cancelled = true;
    };
  }, [groupsRefreshKey, isEnterprise]);

  const openTabRefs = useMemo(
    () =>
      tabs.map((t) => ({
        id: t.id,
        type: t.type,
        sessionId: t.sessionId,
        topologyId: t.topologyId,
        documentId: t.documentId,
      })),
    [tabs]
  );

  // A window spawned by "Open in new window" carries ?launchGroup=<id> —
  // launch that group once the saved groups have loaded.
  const launchGroupParamRef = useRef(new URLSearchParams(window.location.search).get('launchGroup'));
  useEffect(() => {
    const id = launchGroupParamRef.current;
    if (!id || allGroups.length === 0) return;
    launchGroupParamRef.current = null;
    const group = allGroups.find((g) => g.id === id);
    if (group) void performLaunch(group, 'alongside');
    else showToast('Saved group not found', 'warning');
  }, [allGroups, performLaunch]);

  const clearLiveGroupId = useCallback(() => setLiveGroupId(null), []);
  useLiveGroupAutoClear(liveGroupId, allGroups, openTabRefs, clearLiveGroupId);

  // === End Saved Groups Live Tracking ===

  // Split pane resize handlers (Phase 25: resizable split views)
  const handleSplitResizeStart = useCallback((e: React.MouseEvent, index: number) => {
    e.preventDefault()
    setIsResizingSplit(true)
    setResizingSplitIndex(index)
  }, [])

  useEffect(() => {
    if (!isResizingSplit || resizingSplitIndex === null || splitTabs.length < 2) return

    const handleMouseMove = (e: MouseEvent) => {
      if (!splitContainerRef.current) return

      const container = splitContainerRef.current
      const rect = container.getBoundingClientRect()
      const tabCount = Math.min(splitTabs.length, 4)
      const minSize = 15 // Minimum 15% per pane

      // Get current sizes
      const currentSizes = splitPaneSizes[splitSizeKey] || []

      // Handle different layouts
      if (tabCount === 2) {
        // Simple 2-pane layout
        const isHorizontal = splitLayout === 'horizontal'
        const totalSize = isHorizontal ? rect.width : rect.height
        const position = isHorizontal ? e.clientX - rect.left : e.clientY - rect.top
        const percentage = Math.max(minSize, Math.min(100 - minSize, (position / totalSize) * 100))

        setSplitPaneSizes(prev => ({
          ...prev,
          [splitSizeKey]: [percentage, 100 - percentage]
        }))
      } else if (tabCount === 3) {
        if (splitLayout === '2-top-1-bottom') {
          // 2-top-1-bottom: index 0 = vertical divider (between top panes), index 1 = horizontal divider (top/bottom row)
          if (resizingSplitIndex === 0) {
            const percentage = Math.max(minSize, Math.min(100 - minSize, ((e.clientX - rect.left) / rect.width) * 100))
            setSplitPaneSizes(prev => ({
              ...prev,
              [splitSizeKey]: [percentage, currentSizes[1] || 50, currentSizes[2] || 50]
            }))
          } else {
            const percentage = Math.max(minSize, Math.min(100 - minSize, ((e.clientY - rect.top) / rect.height) * 100))
            setSplitPaneSizes(prev => ({
              ...prev,
              [splitSizeKey]: [currentSizes[0] || 50, percentage, 100 - percentage]
            }))
          }
        } else if (splitLayout === '1-top-2-bottom') {
          // 1-top-2-bottom: index 0 = horizontal divider (top/bottom row), index 1 = vertical divider (between bottom panes)
          if (resizingSplitIndex === 0) {
            const percentage = Math.max(minSize, Math.min(100 - minSize, ((e.clientY - rect.top) / rect.height) * 100))
            setSplitPaneSizes(prev => ({
              ...prev,
              [splitSizeKey]: [currentSizes[0] || 50, percentage, 100 - percentage]
            }))
          } else {
            const percentage = Math.max(minSize, Math.min(100 - minSize, ((e.clientX - rect.left) / rect.width) * 100))
            setSplitPaneSizes(prev => ({
              ...prev,
              [splitSizeKey]: [percentage, currentSizes[1] || 50, currentSizes[2] || 50]
            }))
          }
        } else {
          // Linear 3-pane layout — horizontal splits along X, vertical along Y
          const isHorizontal = splitLayout === 'horizontal'
          const totalSize = isHorizontal ? rect.width : rect.height
          const position = isHorizontal ? e.clientX - rect.left : e.clientY - rect.top
          const percentage = (position / totalSize) * 100

          const newSizes = [...(currentSizes.length >= 3 ? currentSizes : [33.33, 33.33, 33.34])]

          if (resizingSplitIndex === 0) {
            // First divider
            const newFirst = Math.max(minSize, Math.min(100 - 2 * minSize, percentage))
            const diff = newFirst - newSizes[0]
            newSizes[0] = newFirst
            newSizes[1] = Math.max(minSize, newSizes[1] - diff)
          } else {
            // Second divider
            const newSecond = Math.max(minSize, Math.min(100 - newSizes[0] - minSize, percentage - newSizes[0]))
            newSizes[1] = newSecond
            newSizes[2] = 100 - newSizes[0] - newSecond
          }

          setSplitPaneSizes(prev => ({ ...prev, [splitSizeKey]: newSizes }))
        }
      } else if (tabCount === 4) {
        // 2x2 grid - index 0 is vertical center, index 1 is horizontal center
        if (resizingSplitIndex === 0) {
          const percentage = Math.max(minSize, Math.min(100 - minSize, ((e.clientX - rect.left) / rect.width) * 100))
          setSplitPaneSizes(prev => ({
            ...prev,
            [splitSizeKey]: [percentage, currentSizes[1] || 50]
          }))
        } else {
          const percentage = Math.max(minSize, Math.min(100 - minSize, ((e.clientY - rect.top) / rect.height) * 100))
          setSplitPaneSizes(prev => ({
            ...prev,
            [splitSizeKey]: [currentSizes[0] || 50, percentage]
          }))
        }
      }
    }

    const handleMouseUp = () => {
      setIsResizingSplit(false)
      setResizingSplitIndex(null)
    }

    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)

    return () => {
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
    }
  }, [isResizingSplit, resizingSplitIndex, splitTabs, splitLayout, splitPaneSizes, splitSizeKey])

  // Split pane drag handlers (Phase 25: drag to reorder/remove) - using pointer events for Tauri compatibility
  const handleSplitPanePointerDown = useCallback((e: React.PointerEvent, tabId: string) => {
    if (e.button !== 0) return // Only left button
    e.preventDefault()
    setDraggingSplitTabId(tabId)
  }, [])

  // Refs for split pane drag (to avoid stale closures)
  const splitDropTargetIdRef = useRef(splitDropTargetId)
  splitDropTargetIdRef.current = splitDropTargetId
  const draggingSplitTabIdRef = useRef(draggingSplitTabId)
  draggingSplitTabIdRef.current = draggingSplitTabId

  // Track pointer movement for split pane reordering
  useEffect(() => {
    if (!draggingSplitTabId) {
      document.body.removeAttribute('data-split-dragging')
      return
    }

    document.body.setAttribute('data-split-dragging', 'true')

    const handlePointerMove = (e: PointerEvent) => {
      // Find which split pane the pointer is over
      const paneElements = document.querySelectorAll('.terminal-instance.split-pane-tab')
      let targetId: string | null = null

      paneElements.forEach((pane) => {
        const rect = pane.getBoundingClientRect()
        if (e.clientX >= rect.left && e.clientX <= rect.right &&
            e.clientY >= rect.top && e.clientY <= rect.bottom) {
          // Get the tab id from the pane's data attribute
          const paneTabId = pane.getAttribute('data-tab-id')
          if (paneTabId && paneTabId !== draggingSplitTabIdRef.current) {
            targetId = paneTabId
          }
        }
      })

      setSplitDropTargetId(targetId)
    }

    const handlePointerUp = (e: PointerEvent) => {
      const draggedId = draggingSplitTabIdRef.current
      const targetId = splitDropTargetIdRef.current

      if (draggedId && targetId && draggedId !== targetId) {
        // Reorder tabs within the split view
        setSplitTabs(prev => {
          const newSplitTabs = [...prev]
          const fromIndex = newSplitTabs.indexOf(draggedId)
          const toIndex = newSplitTabs.indexOf(targetId)
          if (fromIndex === -1 || toIndex === -1) return prev

          newSplitTabs.splice(fromIndex, 1)
          newSplitTabs.splice(toIndex, 0, draggedId)
          return newSplitTabs
        })
      } else if (draggedId) {
        // Check if dropped outside split area (remove from split)
        const container = splitContainerRef.current
        if (container) {
          const rect = container.getBoundingClientRect()
          const isOutside = e.clientX < rect.left || e.clientX > rect.right ||
                           e.clientY < rect.top || e.clientY > rect.bottom

          if (isOutside) {
            setSplitTabs(prev => prev.filter(id => id !== draggedId))
          }
        }
      }

      setDraggingSplitTabId(null)
      setSplitDropTargetId(null)
    }

    document.addEventListener('pointermove', handlePointerMove)
    document.addEventListener('pointerup', handlePointerUp)

    return () => {
      document.removeEventListener('pointermove', handlePointerMove)
      document.removeEventListener('pointerup', handlePointerUp)
      document.body.removeAttribute('data-split-dragging')
    }
  }, [draggingSplitTabId])

  // Tab-to-edge drag handlers for creating split views (using pointer events for Tauri compatibility)
  const handleTabPointerDown = useCallback((e: React.PointerEvent, tabId: string) => {
    // Only start drag on left mouse button
    if (e.button !== 0) return
    setDraggingTabId(tabId)
  }, [])

  // Handle the actual split creation (defined before useEffect that uses it)
  const handleSplitDrop = useCallback(() => {
    if (!draggingTabId || !edgeDropZone) return

    // If already in split view, add the dragged tab to the split (max 4)
    if (splitTabs.length >= 2 && !splitTabs.includes(draggingTabId)) {
      if (splitTabs.length < 4) {
        // Add to split based on edge dropped
        let newSplitTabs: string[]
        if (edgeDropZone === 'left' || edgeDropZone === 'top') {
          newSplitTabs = [draggingTabId, ...splitTabs]
        } else {
          newSplitTabs = [...splitTabs, draggingTabId]
        }

        // Limit to 4 tabs
        newSplitTabs = newSplitTabs.slice(0, 4)

        // Update layout for new tab count
        const tabCount = newSplitTabs.length
        let newLayout = splitLayout
        if (tabCount === 3 && (splitLayout === 'horizontal' || splitLayout === 'vertical')) {
          // Switch to asymmetric layout when adding 3rd tab
          newLayout = (edgeDropZone === 'top' || edgeDropZone === 'bottom')
            ? (edgeDropZone === 'bottom' ? '2-top-1-bottom' : '1-top-2-bottom')
            : splitLayout
        }

        setSplitTabs(newSplitTabs)
        setSplitLayout(newLayout)
        setActiveTabId(draggingTabId)
      }
      setDraggingTabId(null)
      setEdgeDropZone(null)
      return
    }

    // Create new split with dragged tab and partner
    const layout = (edgeDropZone === 'left' || edgeDropZone === 'right') ? 'horizontal' : 'vertical'

    // Find the next available tab to split with
    // Priority: 1) active tab if different, 2) next terminal tab in sequence
    let partnerTabId: string | null = null

    if (activeTabId && activeTabId !== draggingTabId) {
      partnerTabId = activeTabId
    } else {
      // Find the next terminal tab that isn't the dragged one
      const terminalTabs = tabs.filter(t => t.type === 'terminal' && t.id !== draggingTabId)
      if (terminalTabs.length > 0) {
        // Get the tab that comes after the dragged tab, or the first one
        const draggedIndex = tabs.findIndex(t => t.id === draggingTabId)
        const nextTab = terminalTabs.find(t => tabs.indexOf(t) > draggedIndex) || terminalTabs[0]
        partnerTabId = nextTab.id
      }
    }

    if (!partnerTabId) {
      // No other tab to split with
      setDraggingTabId(null)
      setEdgeDropZone(null)
      return
    }

    // Determine tab order based on edge: dragged tab goes to the dropped edge
    // left/top = dragged first, right/bottom = dragged second
    let newSplitTabs: string[]
    if (edgeDropZone === 'left' || edgeDropZone === 'top') {
      newSplitTabs = [draggingTabId, partnerTabId]
    } else {
      newSplitTabs = [partnerTabId, draggingTabId]
    }

    // Set standalone split state
    setSplitTabs(newSplitTabs)
    setSplitLayout(layout)
    // Make the dragged tab active
    setActiveTabId(draggingTabId)
    setDraggingTabId(null)
    setEdgeDropZone(null)
  }, [draggingTabId, edgeDropZone, activeTabId, tabs, splitTabs, splitLayout])

  // Use ref to track edge zone for the effect (avoids stale closure)
  const edgeDropZoneRef = useRef(edgeDropZone)
  edgeDropZoneRef.current = edgeDropZone
  const tabReorderDropTargetRef = useRef(tabReorderDropTarget)
  tabReorderDropTargetRef.current = tabReorderDropTarget

  // Track pointer movement and detect edge zones or tab bar reorder targets
  useEffect(() => {
    if (!draggingTabId) {
      document.body.removeAttribute('data-tab-dragging')
      return
    }

    // Set global cursor during drag
    document.body.setAttribute('data-tab-dragging', 'true')

    const handlePointerMove = (e: PointerEvent) => {
      // Check if pointer is over the tab bar (reorder mode)
      const tabBar = document.querySelector('.tab-bar') as HTMLElement | null
      if (tabBar) {
        const tabBarRect = tabBar.getBoundingClientRect()
        if (e.clientX >= tabBarRect.left && e.clientX <= tabBarRect.right &&
            e.clientY >= tabBarRect.top && e.clientY <= tabBarRect.bottom) {
          // Pointer is over tab bar — find which tab it's over
          const tabElements = tabBar.querySelectorAll('.tab:not(.split-tab-indicator)')
          let found = false
          tabElements.forEach((tabEl) => {
            const rect = tabEl.getBoundingClientRect()
            if (e.clientX >= rect.left && e.clientX <= rect.right) {
              const tabId = tabEl.getAttribute('data-tab-id')
              if (tabId && tabId !== draggingTabId) {
                const midX = rect.left + rect.width / 2
                const side: 'before' | 'after' = e.clientX < midX ? 'before' : 'after'
                setTabReorderDropTarget({ tabId, side })
                found = true
              }
            }
          })
          if (!found) setTabReorderDropTarget(null)
          // Clear edge drop zone while over tab bar
          setEdgeDropZone(null)
          return
        }
      }

      // Not over tab bar — clear reorder target, check edge zones
      setTabReorderDropTarget(null)

      const terminalArea = splitContainerRef.current
      if (!terminalArea) return

      const rect = terminalArea.getBoundingClientRect()
      const x = e.clientX - rect.left
      const y = e.clientY - rect.top
      const threshold = 60

      // Check if pointer is over the terminal area
      if (e.clientX >= rect.left && e.clientX <= rect.right &&
          e.clientY >= rect.top && e.clientY <= rect.bottom) {
        let zone: 'left' | 'right' | 'top' | 'bottom' | null = null
        if (x < threshold) zone = 'left'
        else if (x > rect.width - threshold) zone = 'right'
        else if (y < threshold) zone = 'top'
        else if (y > rect.height - threshold) zone = 'bottom'
        setEdgeDropZone(zone)
      } else {
        setEdgeDropZone(null)
      }
    }

    const handlePointerUp = () => {
      const reorderTarget = tabReorderDropTargetRef.current
      if (reorderTarget) {
        // Reorder tabs in the tab bar
        const draggedId = draggingTabId
        setTabs(prev => {
          const newTabs = [...prev]
          const fromIndex = newTabs.findIndex(t => t.id === draggedId)
          const toIndex = newTabs.findIndex(t => t.id === reorderTarget.tabId)
          if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) return prev
          const [removed] = newTabs.splice(fromIndex, 1)
          const insertIndex = reorderTarget.side === 'before' ? toIndex : toIndex + 1
          const adjustedIndex = fromIndex < toIndex ? insertIndex - 1 : insertIndex
          newTabs.splice(adjustedIndex, 0, removed)
          return newTabs
        })
      } else if (edgeDropZoneRef.current) {
        // Check if we have a valid drop zone using ref (avoids stale closure)
        handleSplitDrop()
      }
      setDraggingTabId(null)
      setEdgeDropZone(null)
      setTabReorderDropTarget(null)
    }

    document.addEventListener('pointermove', handlePointerMove)
    document.addEventListener('pointerup', handlePointerUp)

    return () => {
      document.removeEventListener('pointermove', handlePointerMove)
      document.removeEventListener('pointerup', handlePointerUp)
      document.body.removeAttribute('data-tab-dragging')
    }
  }, [draggingTabId, handleSplitDrop])

  // Handle split from context menu
  const handleSplitFromContextMenu = useCallback((orientation: 'horizontal' | 'vertical') => {
    if (!contextMenuTabId) return

    // Find another terminal tab to split with (prefer active tab if different)
    let partnerTabId: string | null = null
    if (activeTabId && activeTabId !== contextMenuTabId) {
      const activeTab = tabs.find(t => t.id === activeTabId)
      if (activeTab?.type === 'terminal') {
        partnerTabId = activeTabId
      }
    }

    // If no partner, find another terminal tab
    if (!partnerTabId) {
      const otherTerminal = tabs.find(t => t.type === 'terminal' && t.id !== contextMenuTabId)
      partnerTabId = otherTerminal?.id || null
    }

    // If still no partner, create a new local terminal
    if (!partnerTabId) {
      const newId = `terminal-${Date.now()}`
      const localCount = tabs.filter(t => isTerminalTab(t) && !t.sessionId && !t.quickConnectHost).length
      const newTab: Tab = {
        id: newId,
        title: localCount === 0 ? 'Local Shell' : `Local Shell ${localCount + 1}`,
        type: 'terminal',
        status: 'connecting',
        isJumpbox: isEnterprise,
      }
      setTabs(prev => [...prev, newTab])
      partnerTabId = newId
    }

    // Set up the split view
    setSplitTabs([contextMenuTabId, partnerTabId])
    setSplitLayout(orientation)
    setActiveTabId(contextMenuTabId)
    closeContextMenu()
  }, [contextMenuTabId, activeTabId, tabs, closeContextMenu, isEnterprise])

  // Handle "Discover Topology" from tab context menu
  const handleDiscoverTopologyFromGroup = useCallback(async () => {
    if (!contextMenuTabId) return

    // Find the group this tab belongs to
    const group = tabGroups.find(g => g.tabIds.includes(contextMenuTabId))
    if (!group) return

    // Get all tabs in this group that are connected terminals
    const groupTabs = tabs.filter(t =>
      group.tabIds.includes(t.id) &&
      t.type === 'terminal' &&
      t.status === 'connected'
    )

    if (groupTabs.length === 0) {
      showToast('No connected terminals in this group. Make sure your sessions are connected (green dot in tab).', 'warning')
      return
    }

    // Fetch sessions to get host IPs and profile IDs for discovery
    const allSessions = await listSessions()

    // Set up and open the discovery modal — see note in handleStartDiscovery
    // above re: using session.profile_id, not profiles[0].
    setDiscoveryGroupName(group.name)
    setDiscoveryDevices(groupTabs.map(t => {
      const session = allSessions.find(s => s.id === t.sessionId)
      return {
        name: t.title,
        tabId: t.id,
        sessionId: t.sessionId,
        ip: session?.host,
        profileId: session?.profile_id,
        snmpProfileId: session?.profile_id,
        cliFlavor: session?.cli_flavor,
      }
    }))
    setDiscoveryTargetTopologyId(null)
    setDiscoveryModalOpen(true)
    closeContextMenu()
  }, [contextMenuTabId, tabGroups, tabs, closeContextMenu])

  // Handle discovery complete - save topology to database with neighbor persistence
  const handleDiscoveryComplete = useCallback(async (
    results: DiscoveryResult[]
  ) => {
    if (results.length === 0) {
      return
    }

    // Hydrate the live EnrichmentContext for each discovered device so
    // DeviceDetailTab (read path) shows vendor/model/OS the moment the
    // user clicks a device — without waiting for the topology DB round-trip.
    // The persisted topology write below is the durable copy; this is the
    // in-memory cache the UI actually reads on render.
    //
    // IMPORTANT: key enrichments by the database session UUID (Tab.sessionId),
    // not the Tab.id (`r.tabId`). chipSessionsById is keyed by session UUID,
    // and the runtime SNMP-host resolver in App.tsx looks sessions up there
    // — using Tab.id would silently make every override miss.
    for (const r of results) {
      if (!r.tabId) continue;
      const tab = tabs.find(t => t.id === r.tabId);
      const sessionUuid = tab?.sessionId;
      if (!sessionUuid) continue;
      const parsed = parseSysDescr(r.sysDescr);
      setDeviceEnrichment(sessionUuid, {
        sessionId: sessionUuid,
        collectedAt: new Date().toISOString(),
        hostname: r.sysName || undefined,
        vendor: parsed.vendor,
        model: parsed.model,
        osVersion: parsed.osVersion,
      });
    }

    // When a tab's name is just an IPv4 (placeholder until we know better),
    // prefer the SNMP-discovered sysName for the topology display. User-set
    // names like "Core-Router" still win.
    const looksLikeIp = (name: string | undefined | null): boolean =>
      !!name && /^\d{1,3}(\.\d{1,3}){3}$/.test(name.trim())
    const displayNameFor = (r: DiscoveryResult): string => {
      if (looksLikeIp(r.device) && r.sysName) return r.sysName
      return r.device
    }

    try {
      // Step 1: Create or reuse topology
      let savedTopology: Topology
      const isAddToExisting = !!discoveryTargetTopologyId
      if (discoveryTargetTopologyId) {
        savedTopology = await getTopology(discoveryTargetTopologyId)
      } else {
        const topologyName = `${discoveryGroupName} Topology`
        savedTopology = await createTopology(topologyName, [])
      }

      // Step 2: Add primary devices from discovery results
      const deviceIdMap = new Map<string, string>() // Map device name to new backend ID

      for (const result of results) {
        // Determine device type from name patterns, then refine with sysDescr
        let deviceType = 'unknown'
        const deviceName = result.device.toLowerCase()

        // Name-based inference (common network device naming conventions)
        if (deviceName.startsWith('pe') || deviceName.startsWith('p-') || deviceName.includes('-pe') ||
            deviceName.startsWith('rtr') || deviceName.startsWith('rr') || deviceName.includes('router') ||
            /^p\d/.test(deviceName)) {
          deviceType = 'router'
        } else if (deviceName.startsWith('sw') || deviceName.includes('switch')) {
          deviceType = 'switch'
        } else if (deviceName.startsWith('fw') || deviceName.includes('firewall') || deviceName.startsWith('asa')) {
          deviceType = 'firewall'
        }

        // Refine with sysDescr if name-based inference was inconclusive
        if (deviceType === 'unknown' && result.sysDescr) {
          const descLower = result.sysDescr.toLowerCase()
          if (descLower.includes('router') || descLower.includes('ios xr') || descLower.includes('junos')) {
            deviceType = 'router'
          } else if (descLower.includes('switch') || descLower.includes('catalyst') || descLower.includes('nexus') ||
                     descLower.includes('eos') || descLower.includes('arista')) {
            deviceType = 'switch'
          } else if (descLower.includes('firewall') || descLower.includes('fortigate') || descLower.includes('palo alto') ||
                     descLower.includes('asa') || descLower.includes('pan-os')) {
            deviceType = 'firewall'
          } else if (descLower.includes('ios') || descLower.includes('cisco')) {
            deviceType = 'router'  // Default Cisco IOS to router
          }
        }

        // When adding to existing topology, check if device is already present
        // (e.g. a neighbor stub being promoted to a fully discovered device)
        const existingDevice = isAddToExisting
          ? savedTopology.devices.find(d =>
              d.name.toLowerCase() === result.device.toLowerCase() ||
              (result.ip && d.primaryIp === result.ip))
          : undefined

        let deviceResult: { id: string }
        if (existingDevice) {
          // Promote the existing neighbor stub — update its type, set profile, clear neighbor status
          await updateDevice(savedTopology.id, existingDevice.id, {
            device_type: deviceType !== 'unknown' ? deviceType : undefined,
            notes: '',
            profile_id: result.profileId,
            snmp_profile_id: result.snmpProfileId,
          })
          deviceResult = existingDevice
        } else {
          deviceResult = await addNeighborDevice(savedTopology.id, {
            name: displayNameFor(result),
            host: result.ip,
            device_type: deviceType,
            x: 300 + (deviceIdMap.size % 3) * 200,
            y: 200 + Math.floor(deviceIdMap.size / 3) * 150,
            profile_id: result.profileId,
            snmp_profile_id: result.snmpProfileId,
          })
        }

        // Store enrichment data from SNMP sysDescr (platform, vendor, version)
        const enrichment: Record<string, string> = {}
        if (result.ip) enrichment.primary_ip = result.ip
        if (result.sysDescr) {
          enrichment.platform = result.sysDescr.split('\n')[0]
          // Parse vendor from sysDescr
          const descLower = result.sysDescr.toLowerCase()
          if (descLower.includes('cisco')) enrichment.vendor = 'Cisco'
          else if (descLower.includes('juniper') || descLower.includes('junos')) enrichment.vendor = 'Juniper'
          else if (descLower.includes('arista')) enrichment.vendor = 'Arista'
          else if (descLower.includes('nokia') || descLower.includes('alcatel')) enrichment.vendor = 'Nokia'
          else if (descLower.includes('huawei')) enrichment.vendor = 'Huawei'
          else if (descLower.includes('paloalto') || descLower.includes('palo alto')) enrichment.vendor = 'Palo Alto'
          else if (descLower.includes('fortinet') || descLower.includes('fortigate')) enrichment.vendor = 'Fortinet'
          else if (descLower.includes('mikrotik')) enrichment.vendor = 'MikroTik'
          else if (descLower.includes('ubiquiti')) enrichment.vendor = 'Ubiquiti'
          else if (descLower.includes('linux')) enrichment.vendor = 'Linux'
          // Parse version from common sysDescr patterns
          const versionMatch = result.sysDescr.match(/(?:Version|version|ver\.?)\s+([\d.]+\S*)/i)
          if (versionMatch) enrichment.version = versionMatch[1]
        }
        if (Object.keys(enrichment).length > 0) {
          logger.log(`[discovery] Enriching device "${result.device}":`, enrichment)
          try {
            await updateDevice(savedTopology.id, deviceResult.id, enrichment)
          } catch (err) {
            console.error(`[discovery] Failed to enrich device "${result.device}":`, err)
          }
        }

        deviceIdMap.set(result.device, deviceResult.id)
      }

      // Identity index: lowercase alias (sysName | IP | tab name) → canonical
      // device ID. Lets us detect "this neighbor is the same device we already
      // added under a different name" — fixes the common case where one tab
      // is named by IP (e.g. 172.30.0.200) but appears in another device's
      // CDP/LLDP table by hostname (e.g. RR1-NYC) or vice-versa.
      const aliasToDeviceId = new Map<string, string>()
      const registerAlias = (alias: string | undefined | null, deviceId: string) => {
        if (!alias) return
        const key = alias.toLowerCase().trim()
        if (key && !aliasToDeviceId.has(key)) {
          aliasToDeviceId.set(key, deviceId)
        }
      }

      // When adding to an existing topology, register all existing devices
      // so neighbor resolution links to them instead of creating duplicates.
      if (isAddToExisting) {
        for (const d of savedTopology.devices) {
          registerAlias(d.name, d.id)
          registerAlias(d.primaryIp, d.id)
        }
      }

      // Sessions are authoritative for SNMP IPs. When CDP returns a neighbor
      // by hostname (e.g. "P2-CHI") with a loopback IP (e.g. 10.255.0.11)
      // that's NOT actually SNMP-reachable, we want to use the management IP
      // of the matching session tab instead.
      //
      // Two sources of "I know this hostname's real management IP":
      //  1. Primaries in this discovery run that returned sysName via SNMP.
      //  2. Any session whose DeviceDetailTab previously cached a hostname
      //     (EnrichmentContext) — even if that session wasn't part of *this*
      //     discovery group, we still know what device it is.
      const sessionIpBySysName = new Map<string, string>()
      for (const r of results) {
        if (r.sysName && r.ip) {
          sessionIpBySysName.set(r.sysName.toLowerCase().trim(), r.ip)
        }
      }
      // Fold in EnrichmentContext: hostname → session.host for any session
      // whose DeviceDetailTab previously cached a hostname. Look the
      // session up in chipSessionsById (Tab itself has no `host` field —
      // the host lives on the linked Session record). Doesn't overwrite
      // primary results' entries; those are already authoritative matches.
      deviceEnrichments.forEach((enr) => {
        if (!enr.hostname) return
        const key = enr.hostname.toLowerCase().trim()
        if (!key || sessionIpBySysName.has(key)) return
        const session = chipSessionsById.get(enr.sessionId)
        if (session?.host) sessionIpBySysName.set(key, session.host)
      })

      // Register aliases for every primary device we just created so neighbor
      // resolution below can find them under any of (tab name, sysName, IP).
      for (const result of results) {
        const id = deviceIdMap.get(result.device)
        if (!id) continue
        registerAlias(result.device, id)
        registerAlias(result.sysName, id)
        registerAlias(result.ip, id)
      }

      const createdConnections = new Set<string>()
      let neighborIndex = 0

      // Single pass: for each primary's neighbors, either link to an existing
      // node (when alias resolves) or add as a new neighbor node and register
      // its aliases for the rest of the pass.
      for (const result of results) {
        const sourceId = deviceIdMap.get(result.device)
        if (!sourceId) continue

        const resultIndex = results.indexOf(result)
        const sourceX = 300 + (resultIndex % 3) * 200
        const sourceY = 200 + Math.floor(resultIndex / 3) * 150

        for (const neighbor of result.neighbors) {
          const nameKey = neighbor.neighborName?.toLowerCase().trim() ?? ''
          const ipKey = neighbor.neighborIp?.toLowerCase().trim() ?? ''
          // Resolve identity: try name first, then IP — first hit wins.
          const existingId =
            (nameKey && aliasToDeviceId.get(nameKey)) ||
            (ipKey && aliasToDeviceId.get(ipKey))

          if (existingId) {
            // Same device already on the canvas (either as a primary or a
            // previously-added neighbor). Just draw the link.
            if (existingId === sourceId) continue
            const connKey = [sourceId, existingId].sort().join('-')
            if (createdConnections.has(connKey)) continue
            createdConnections.add(connKey)
            try {
              await createTopologyConnection(savedTopology.id, {
                source_device_id: sourceId,
                target_device_id: existingId,
                source_interface: neighbor.localInterface,
                target_interface: neighbor.neighborInterface || undefined,
              })
            } catch (err) {
              console.error('Failed to create connection:', err)
            }
            continue
          }

          // Net-new neighbor — add it to the topology + register its aliases.
          // Multi-ring spiral so neighbors never collide:
          //   ring 0 (0-7):  radius 220, 8 slots × 45°
          //   ring 1 (8-15): radius 380, 8 slots × 45° (offset 22.5° so it nests between ring-0 nodes)
          //   ring 2 (16+):  radius 540, 8 slots × 45° (offset 0°)
          const SLOTS = 8
          const ring = Math.floor(neighborIndex / SLOTS)
          const slot = neighborIndex % SLOTS
          const baseRadius = 220
          const ringSpacing = 160
          const radius = baseRadius + ring * ringSpacing
          const angleOffset = ring % 2 === 1 ? 22.5 : 0
          const angle = ((slot * (360 / SLOTS)) + angleOffset) * (Math.PI / 180)
          const nx = sourceX + Math.cos(angle) * radius
          const ny = sourceY + Math.sin(angle) * radius

          // Infer device type from neighbor name, then platform description
          let neighborDeviceType = 'unknown'
          const nName = neighbor.neighborName.toLowerCase()
          if (nName.startsWith('pe') || nName.startsWith('p-') || nName.includes('-pe') ||
              nName.startsWith('rtr') || nName.startsWith('rr') || nName.includes('router') ||
              /^p\d/.test(nName)) {
            neighborDeviceType = 'router'
          } else if (nName.startsWith('sw') || nName.includes('switch')) {
            neighborDeviceType = 'switch'
          } else if (nName.startsWith('fw') || nName.includes('firewall') || nName.startsWith('asa')) {
            neighborDeviceType = 'firewall'
          }
          if (neighborDeviceType === 'unknown' && neighbor.neighborPlatform) {
            const platLower = neighbor.neighborPlatform.toLowerCase()
            if (platLower.includes('router') || platLower.includes('ios xr') || platLower.includes('junos')) {
              neighborDeviceType = 'router'
            } else if (platLower.includes('switch') || platLower.includes('catalyst') || platLower.includes('nexus') ||
                       platLower.includes('eos') || platLower.includes('arista')) {
              neighborDeviceType = 'switch'
            } else if (platLower.includes('firewall') || platLower.includes('fortigate') || platLower.includes('asa')) {
              neighborDeviceType = 'firewall'
            } else if (platLower.includes('ios') || platLower.includes('cisco')) {
              neighborDeviceType = 'router'
            }
          }

          // Session-IP override: if CDP gave us a loopback IP for a neighbor
          // whose name matches one of our session tabs, the session's IP is
          // the real SNMP-reachable management IP — never store the loopback.
          const sessionMatchedIp = nameKey ? sessionIpBySysName.get(nameKey) : undefined
          const neighborSnmpIp = sessionMatchedIp || neighbor.neighborIp || ''

          try {
            const neighborResult = await addNeighborDevice(savedTopology.id, {
              name: neighbor.neighborName,
              host: neighborSnmpIp,
              device_type: neighborDeviceType,
              x: nx,
              y: ny,
              profile_id: result.profileId,
              snmp_profile_id: result.snmpProfileId,
            })
            neighborIndex++
            registerAlias(neighbor.neighborName, neighborResult.id)
            registerAlias(neighbor.neighborIp, neighborResult.id)
            // Also register the session-matched IP so further CDP refs by
            // either alias resolve to the same node.
            if (sessionMatchedIp) registerAlias(sessionMatchedIp, neighborResult.id)

            await updateDevice(savedTopology.id, neighborResult.id, {
              notes: 'discovery:neighbor',
              ...(neighbor.neighborPlatform ? { platform: neighbor.neighborPlatform } : {}),
              ...(neighborSnmpIp ? { primary_ip: neighborSnmpIp } : {}),
            })

            await createTopologyConnection(savedTopology.id, {
              source_device_id: sourceId,
              target_device_id: neighborResult.id,
              source_interface: neighbor.localInterface,
              target_interface: neighbor.neighborInterface || undefined,
            })
          } catch (err) {
            console.error('Failed to add neighbor device:', err)
          }
        }
      }

      // Step 5: Fetch the complete saved topology and re-apply isNeighbor
      const completeTopology = await getTopology(savedTopology.id)
      for (const device of completeTopology.devices) {
        if (device.notes === 'discovery:neighbor') {
          device.isNeighbor = true
        }
      }

      // Step 6: Open or refresh topology tab
      if (isAddToExisting) {
        // Refresh existing topology tab
        setTopologyRefreshKeys(prev => ({
          ...prev,
          [savedTopology.id]: (prev[savedTopology.id] || 0) + 1
        }))
        // Switch to the existing topology tab
        const existingTab = tabs.find(t => t.type === 'topology' && t.topologyId === savedTopology.id)
        if (existingTab) setActiveTabId(existingTab.id)
      } else {
        const newTabId = `topology-${completeTopology.id}-${Date.now()}`
        const newTab: Tab = {
          id: newTabId,
          type: 'topology',
          title: completeTopology.name,
          topologyId: completeTopology.id,
          topologyName: completeTopology.name,
          status: 'ready',
        }
        setTabs(prev => [...prev, newTab])
        setActiveTabId(newTabId)
      }
      setDiscoveryTargetTopologyId(null)
      setDiscoveryModalOpen(false)
      // Discovery may have created a topology — refresh the sidebar list.
      window.dispatchEvent(new Event('topologies-changed'))
    } catch (err) {
      console.error('Failed to save topology:', err)
      showToast(`Failed to save topology: ${getErrorMessage(err)}`, 'error')
    }
  }, [discoveryGroupName, discoveryDevices, discoveryTargetTopologyId, tabs, chipSessionsById, deviceEnrichments, setDeviceEnrichment])

  // Discovery toast handlers
  const handleToastRunDiscovery = useCallback(() => {
    if (!discoveryToast) return
    setDiscoveryToast(null)
    setDiscoveryTargetTopologyId(null)
    setDiscoveryModalOpen(true)
  }, [discoveryToast])

  const handleToastDismiss = useCallback(() => {
    setDiscoveryToast(null)
  }, [])

  // Handle "New Topology" from TopologyPanel — picks sessions then opens discovery modal
  const handleStartDiscoveryFromPanel = useCallback((name: string, selectedSessions: { id: string; name: string; host?: string; profileId?: string; cliFlavor?: string; credentialId?: string; snmpCredentialId?: string }[]) => {
    // Map selected sessions to discovery devices, finding the tab ID for each
    const devices = selectedSessions.map(s => {
      const tab = tabs.find(t => t.sessionId === s.id && t.type === 'terminal' && t.status === 'connected')
      return {
        name: s.name,
        tabId: tab?.id || s.id,
        sessionId: s.id,
        ip: s.host,
        profileId: s.profileId,
        snmpProfileId: s.profileId,
        cliFlavor: s.cliFlavor,
        // Enterprise mode: pass SSH + SNMP credential IDs separately for controller vault resolution
        credentialId: s.credentialId,
        snmpCredentialId: s.snmpCredentialId,
      }
    })

    setDiscoveryGroupName(name)
    setDiscoveryDevices(devices)
    setDiscoveryTargetTopologyId(null)
    setDiscoveryModalOpen(true)
  }, [tabs])

  // Open (or reconnect) a terminal tab for a saved session. `console` opens
  // the session's OOB console instead of the device itself; console and SSH
  // tabs are independent, so each kind only reuses a disconnected tab of its
  // own kind.
  const openSessionTab = useCallback((session: Session, console: boolean) => {
    const existingTab = tabsRef.current.find(t =>
      t.sessionId === session.id &&
      t.type === 'terminal' &&
      (t.protocol === 'console') === console &&
      (t.status === 'disconnected' || t.status === 'error')
    )
    if (existingTab) {
      // Reconnect the existing tab
      const handle = terminalRefs.current.get(existingTab.id)
      if (handle) {
        handle.reconnect()
        setActiveTabId(existingTab.id)
        return
      }
    }

    const newId = `${console ? 'console' : 'ssh'}-${session.id}-${Date.now()}`
    setTabs(prev => [...prev, sessionTerminalTab(session, console, newId, getEffectiveFontSettings(session))])
    setActiveTabId(newId)
    // Session info is passed through tab.sessionId - Terminal handles the connection via WebSocket
  }, [getEffectiveFontSettings, setActiveTabId, setTabs])

  // Handle SSH session connection
  const handleSSHConnect = useCallback((session: Session) => openSessionTab(session, false), [openSessionTab])

  // Open an OOB console tab for a session (always separate from the SSH tab —
  // console and SSH side by side is the point during an incident).
  const handleOpenConsole = useCallback((session: Session) => {
    if (!hasConsoleAccess(session)) {
      showToast(`No console access configured for ${session.name}`, 'error')
      return
    }
    openSessionTab(session, true)
  }, [openSessionTab])

  // "Open Console" from a tab: open the console if configured, else the
  // settings dialog on the Console tab.
  // Open the console if configured, else the settings dialog on the Console tab.
  const openConsoleOrSettings = useCallback(async (sessionId: string) => {
    try {
      const session = await getSession(sessionId)
      if (hasConsoleAccess(session)) {
        handleOpenConsole(session)
      } else {
        setSessionSettingsTarget({ tab: 'console' })
        setSessionSettingsSession(session)
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Failed to load session for console'), 'error')
    }
  }, [handleOpenConsole, setSessionSettingsTarget, setSessionSettingsSession])

  const handleOpenConsoleFromTab = useCallback(async (tabId: string) => {
    const tab = tabs.find(t => t.id === tabId)
    closeContextMenu()
    if (!tab?.sessionId) return
    await openConsoleOrSettings(tab.sessionId)
  }, [tabs, closeContextMenu, openConsoleOrSettings])

  // Console / session settings requests from anywhere (e.g. the NSO tab).
  useEffect(() => {
    const onConsole = (e: Event) => {
      const id = (e as CustomEvent<{ sessionId?: string }>).detail?.sessionId
      if (id) void openConsoleOrSettings(id)
    }
    const onSettings = async (e: Event) => {
      const detail = (e as CustomEvent<{ sessionId?: string; tab?: SessionSettingsTab }>).detail
      if (!detail?.sessionId) return
      try {
        const session = await getSession(detail.sessionId)
        setSessionSettingsTarget(detail.tab ? { tab: detail.tab } : null)
        setSessionSettingsSession(session)
      } catch (err) {
        showToast(getErrorMessage(err, 'Failed to load session'), 'error')
      }
    }
    window.addEventListener(OPEN_CONSOLE_EVENT, onConsole)
    window.addEventListener(OPEN_SESSION_SETTINGS_EVENT, onSettings)
    return () => {
      window.removeEventListener(OPEN_CONSOLE_EVENT, onConsole)
      window.removeEventListener(OPEN_SESSION_SETTINGS_EVENT, onSettings)
    }
  }, [openConsoleOrSettings, setSessionSettingsTarget, setSessionSettingsSession])


  // Handle bulk connect for multiple sessions
  const handleBulkConnect = useCallback(async (sessionIds: string[]): Promise<void> => {
    if (sessionIds.length === 0) return

    try {
      // Fetch all sessions to get their full data
      const allSessions = await listSessions()
      const sessionsToConnect = allSessions.filter(s => sessionIds.includes(s.id))

      if (sessionsToConnect.length === 0) {
        console.warn('No matching sessions found for bulk connect')
        return
      }

      // Open terminals with a small stagger to avoid overwhelming connections
      const STAGGER_DELAY = 100 // ms between each connection

      for (let i = 0; i < sessionsToConnect.length; i++) {
        const session = sessionsToConnect[i]
        const { fontSize, fontFamily, terminalTheme, scrollbackLines, autoReconnect, reconnectDelay } = getEffectiveFontSettings(session)

        // Create terminal tab for this session
        const newId = `ssh-${session.id}-${Date.now()}-${i}`
        const newTab: Tab = {
          id: newId,
          type: 'terminal',
          title: session.name,
          sessionId: session.id,
          protocol: session.protocol || 'ssh',
          profileId: session.profile_id,
          cliFlavor: session.cli_flavor,
          terminalTheme,
          fontSize,
          fontFamily,
          scrollbackLines,
          autoReconnect,
          reconnectDelay,
          color: session.color || undefined,
          status: 'connecting'
        }

        setTabs(prev => [...prev, newTab])

        // Set the last one as active
        if (i === sessionsToConnect.length - 1) {
          setActiveTabId(newId)
        }

        logger.log('Bulk connecting to SSH session:', session.host, session.port, 'profile:', session.profile_id)

        // Stagger the connections
        if (i < sessionsToConnect.length - 1) {
          await new Promise(resolve => setTimeout(resolve, STAGGER_DELAY))
        }
      }

      logger.log(`Bulk connect: opened ${sessionsToConnect.length} sessions`)
    } catch (err) {
      console.error('Bulk connect failed:', err)
      showToast(`Bulk connect failed: ${getErrorMessage(err, 'unknown error')}`, 'error')
    }
  }, [getEffectiveFontSettings])

  // Handle device connect (Phase 42.2-03: Device browser to connect dialog)
  const handleDeviceConnect = useCallback((device: DeviceSummary) => {
    // Create a temporary session-like object for the connect dialog
    // The dialog will show device host/port and credential selection
    const tempSession: EnterpriseSession = {
      id: `device-${device.id}`,
      org_id: device.org_id,
      name: device.name,
      host: device.host,
      port: device.port,
      device_id: device.id,
      description: `Device: ${device.device_type}${device.site ? ` (${device.site})` : ''}`,
      cli_flavor: 'auto',
      tags: [],
      profile_override_id: null,
      created_by: null,
      active_connections: 0,
      created_at: device.created_at,
      updated_at: device.updated_at,
    }
    // profile_override_id stays null (means "use device/user default"); the
    // device's own assigned profile is threaded separately for dialog labeling.
    setEnterpriseConnectDeviceProfileId(device.profile_id ?? null)
    setEnterpriseConnectSession(tempSession)
  }, [])

  // Quick connect to a device (no dialog). Send NO profile_id so the controller
  // device-anchors: explicit override → device's assigned profile → user default
  // → error. Passing the user-default here would defeat device-anchoring.
  const handleDeviceQuickConnect = useCallback(async (device: DeviceSummary) => {
    const newId = `enterprise-ssh-device-${device.id}-${Date.now()}`
    const newTab: Tab = {
      id: newId,
      type: 'terminal',
      title: device.name,
      protocol: 'ssh',
      cliFlavor: 'auto',
      status: 'connecting',
      enterpriseProfileId: '', // empty → hook omits profile_id → device-anchored
      enterpriseSessionDefinitionId: `device-${device.id}`,
      enterpriseTargetHost: device.host,
      enterpriseTargetPort: device.port,
    } as Tab
    setTabs(prev => [...prev, newTab])
    setActiveTabId(newId)
  }, [])

  // Handle profile selection from dialog - create enterprise terminal tab.
  // The chosen profile_id is carried on the in-memory Tab and threaded to the
  // /ws/ssh connect URL. The session definition's persisted override field is
  // now profile_override_id (FK to profiles); the connect-time selection here
  // is per-tab and not persisted onto the definition.
  const handleEnterpriseProfileSelected = useCallback((profileId: string) => {
    if (!enterpriseConnectSession) return

    // Create enterprise terminal tab
    const newId = `enterprise-ssh-${enterpriseConnectSession.id}-${Date.now()}`
    const newTab: Tab = {
      id: newId,
      type: 'terminal',
      title: enterpriseConnectSession.name,
      protocol: 'ssh',
      cliFlavor: enterpriseConnectSession.cli_flavor,
      status: 'connecting',
      enterpriseProfileId: profileId,
      enterpriseSessionDefinitionId: enterpriseConnectSession.id,
      enterpriseTargetHost: enterpriseConnectSession.host,
      enterpriseTargetPort: enterpriseConnectSession.port,
    } as Tab

    setTabs(prev => [...prev, newTab])
    setActiveTabId(newId)

    setEnterpriseConnectSession(null) // Close dialog
  }, [enterpriseConnectSession])

  // Handle selection changes from SessionPanel
  const handleSelectionChange = useCallback((ids: string[]) => {
    setSelectedSessionIds(ids)
  }, [])

  // Handle session updates from SessionPanel (updates open tabs)
  const handleSessionUpdated = useCallback((updatedSession: Session) => {
    const { fontSize, fontFamily, terminalTheme, scrollbackLines, autoReconnect, reconnectDelay } = getEffectiveFontSettings(updatedSession)
    setTabs(prev => prev.map(tab =>
      tab.sessionId === updatedSession.id
        ? {
            ...tab,
            title: updatedSession.name,
            terminalTheme,
            fontSize,
            fontFamily,
            scrollbackLines,
            autoReconnect,
            reconnectDelay,
            color: updatedSession.color || undefined,
            cliFlavor: updatedSession.cli_flavor,
          }
        : tab
    ))
  }, [getEffectiveFontSettings])


  // === Troubleshooting Session Handlers (Phase 26) ===

  // Handle starting a new troubleshooting session from dialog
  const handleStartTroubleshootingSession = useCallback((
    name: string,
    terminalIds: string[],
    includeAI: boolean
  ) => {
    setCaptureAIConversations(includeAI)
    startTroubleshootingSession(name, terminalIds)
    setTroubleshootingDialogOpen(false)
  }, [startTroubleshootingSession])

  // Handle ending troubleshooting session (from StatusBar indicator)
  const handleEndTroubleshootingSession = useCallback(async () => {
    const session = endTroubleshootingSession()
    if (!session) return

    // Check if session has enough entries to summarize
    if (session.entries.length === 0) {
      showToast('Session ended with no captured entries', 'info')
      return
    }

    // Start summarization
    showToast('Generating troubleshooting summary...', 'info', 5000)

    // Always generate fallback first so we have something to save even if AI fails
    const fallback = generateFallbackSummary(session)

    try {
      // Try AI summarization first
      let summary
      try {
        summary = await summarizeTroubleshootingSession(session, callAIChat)
      } catch (aiError) {
        console.warn('[Troubleshooting] AI summarization failed, using fallback:', aiError)
        summary = fallback
      }

      // Save the summary as a document
      const result = await saveTroubleshootingSummary(summary, session.topologyId)

      showToast(
        `Summary saved: ${result.documentName}`,
        'success',
        4000
      )
      logger.log('[Troubleshooting] Document created:', result.documentId)

    } catch (err) {
      console.error('[Troubleshooting] Failed to save summary, attempting fallback save:', err)

      // Retry with fallback summary if AI summary save failed
      try {
        const result = await saveTroubleshootingSummary(fallback, session.topologyId)
        showToast(
          `Summary saved (basic): ${result.documentName}`,
          'success',
          4000
        )
      } catch (retryErr) {
        console.error('[Troubleshooting] Fallback save also failed:', retryErr)
        showToast(
          `Failed to save summary: ${getErrorMessage(retryErr)}`,
          'error',
          5000
        )
      }
    }
  }, [endTroubleshootingSession])

  // Handle troubleshooting session timeout (auto-save on inactivity)
  const handleTroubleshootingTimeout: OnTimeoutCallback = useCallback(async (session: TroubleshootingSession) => {
    if (session.entries.length === 0) {
      showToast('Session timed out with no entries', 'info')
      return
    }

    showToast('Session timed out - generating summary...', 'info', 5000)

    const fallback = generateFallbackSummary(session)

    try {
      let summary
      try {
        summary = await summarizeTroubleshootingSession(session, callAIChat)
      } catch (aiError) {
        console.warn('[Troubleshooting] AI summarization failed on timeout, using fallback:', aiError)
        summary = fallback
      }

      const result = await saveTroubleshootingSummary(summary, session.topologyId)
      showToast(`Auto-saved summary: ${result.documentName}`, 'success', 4000)
      logger.log('[Troubleshooting] Timeout document created:', result.documentId)
    } catch (err) {
      console.error('[Troubleshooting] Failed to save timeout summary, attempting fallback:', err)
      try {
        const result = await saveTroubleshootingSummary(fallback, session.topologyId)
        showToast(`Auto-saved summary (basic): ${result.documentName}`, 'success', 4000)
      } catch (retryErr) {
        console.error('[Troubleshooting] Fallback save also failed:', retryErr)
        showToast(
          `Failed to auto-save summary: ${getErrorMessage(retryErr)}`,
          'error',
          5000
        )
      }
    }
  }, [])

  // Set up timeout callback for troubleshooting session
  useEffect(() => {
    setTroubleshootingTimeout(handleTroubleshootingTimeout)
  }, [setTroubleshootingTimeout, handleTroubleshootingTimeout])

  // Handle attaching topology to troubleshooting session
  const handleAttachTroubleshootingTopology = useCallback(() => {
    // Find the active topology tab
    const activeTab = tabs.find(t => t.id === activeTabId && t.type === 'topology')
    if (activeTab?.topologyId) {
      attachTroubleshootingTopology(activeTab.topologyId)
    } else {
      // Find any open topology tab
      const topoTab = tabs.find(t => t.type === 'topology' && t.topologyId)
      if (topoTab?.topologyId) {
        attachTroubleshootingTopology(topoTab.topologyId)
      }
    }
  }, [tabs, activeTabId, attachTroubleshootingTopology])

  // Callback for terminal components to capture commands/output.
  // The caller (Terminal) already gates on the isTroubleshootingActive prop
  // which was pre-evaluated with isTroubleshootingCapturing(tab.id). We only
  // re-check isTroubleshootingActive here as a safety guard — we must NOT
  // re-check isCapturing because Terminal passes its backend sessionId which
  // differs from the tab.id stored in session.terminalIds.
  const handleTroubleshootingCapture = useCallback((
    terminalId: string,
    terminalName: string,
    type: 'command' | 'output',
    content: string
  ) => {
    if (isTroubleshootingActive) {
      addTroubleshootingEntry(terminalId, terminalName, type, content)
    }
  }, [isTroubleshootingActive, addTroubleshootingEntry])

  // Callback for AI panel to capture chat messages
  const handleTroubleshootingAICapture = useCallback((
    type: 'ai-chat',
    content: string
  ) => {
    if (isTroubleshootingActive && captureAIConversations) {
      addTroubleshootingEntry('ai-panel', 'AI Assistant', type, content)
    }
  }, [isTroubleshootingActive, captureAIConversations, addTroubleshootingEntry])

  // Get connected sessions for the dialog (Phase 26)
  const connectedSessionsForTroubleshooting = useMemo(() => {
    return tabs
      .filter(tab => tab.type === 'terminal' && tab.status === 'connected')
      .map(tab => ({
        id: tab.id,
        name: tab.title,
      }))
  }, [tabs])

  // Define available commands. Anything registered via useCommand() below
  // (New Terminal, Settings, Quick Connect…) must NOT be repeated here — the
  // palette merges both lists and showed duplicates (NS-APP-24).
  const commands: Command[] = [
    {
      id: 'view-sessions',
      label: 'View: Show Sessions',
      category: 'View',
      action: () => {
        setActiveView('sessions')
        setSidebarOpen(true)
      }
    },
    {
      id: 'view-topology',
      label: 'View: Show Topology',
      category: 'View',
      action: () => {
        setActiveView('topology')
        setSidebarOpen(true)
      }
    },
    {
      id: 'about',
      label: 'About NetStacks',
      category: 'Help',
      action: () => setShowAbout(true)
    },
    {
      id: 'toggle-sidebar',
      label: 'View: Toggle Sidebar',
      category: 'View',
      shortcut: formatShortcut(keyboard.getBinding('toggleSidebar')),
      action: () => setSidebarOpen(prev => !prev)
    },
    {
      id: 'ai-chat',
      label: 'AI: Open Chat',
      category: 'AI',
      shortcut: formatShortcut(keyboard.getBinding('aiChat')),
      action: () => setAiChatOpen(true)
    },
    // The wizard configures the local agent's AI + integrations; in
    // enterprise those are managed on the Controller.
    ...(isEnterprise ? [] : [{
      id: 'setup-wizard',
      label: 'Setup Wizard',
      category: 'General',
      action: () => setWizardOpen(true)
    }]),
    {
      id: 'ai-overlay',
      label: 'AI: Open Chat Tab',
      category: 'AI',
      shortcut: formatShortcut(keyboard.getBinding('aiOverlay')),
      action: () => {
        // Open the full chat-session tab (replaces the old floating overlay).
        handleOpenAIChatTab()
      }
    },
    {
      id: 'view-docs',
      label: 'View: Show Documents',
      category: 'View',
      action: () => {
        setActiveView('docs')
        setSidebarOpen(true)
      }
    },
    {
      id: 'ai-generate-script',
      label: 'AI: Generate Script',
      category: 'AI',
      shortcut: formatShortcut(keyboard.getBinding('aiGenerateScript')),
      action: () => setAiScriptGeneratorOpen(true)
    },
    {
      id: 'new-script',
      label: 'New Script',
      category: 'Scripts',
      action: handleNewScript
    },
    // Troubleshooting (Phase 26)
    {
      id: 'start-troubleshooting',
      label: 'Start Troubleshooting Session',
      category: 'Sessions',
      shortcut: formatShortcut(keyboard.getBinding('startTroubleshooting')),
      action: () => {
        if (!isTroubleshootingActive) {
          setTroubleshootingDialogOpen(true)
        }
      }
    },
    {
      id: 'end-troubleshooting',
      label: 'End Troubleshooting Session',
      category: 'Sessions',
      action: () => {
        if (isTroubleshootingActive) {
          handleEndTroubleshootingSession()
        }
      }
    },
  ]

  // ── Scratchpad handlers ──────────────────────────────────────────
  // Clicking the status-bar / menu / keyboard binding restores the
  // existing in-memory buffer if there is one (minimized or not), or
  // creates a fresh empty one otherwise.
  const handleOpenScratchpad = useCallback(() => {
    setScratchpadExists(true)
    setScratchpadMinimized(false)
  }, [])
  const handleCloseScratchpad = useCallback(() => {
    setScratchpadExists(false)
    setScratchpadMinimized(false)
    setScratchpadMaximized(false)
  }, [])
  const handleMinimizeScratchpad = useCallback(() => {
    setScratchpadMinimized(true)
  }, [])
  const handleToggleScratchpadMax = useCallback(() => {
    setScratchpadMaximized(m => !m)
  }, [])
  const handlePopScratchpadToTab = useCallback((initialContent: string) => {
    const newTab: Tab = {
      id: `scratchpad-${Date.now()}`,
      type: 'scratchpad',
      title: 'Scratchpad',
      status: 'ready' as DetailStatus,
      scratchpadInitialContent: initialContent,
    }
    setTabs(prev => [...prev, newTab])
    setActiveTabId(newTab.id)
    // Floating panel is done — unmount it so a future open starts fresh.
    // The tab owns its own buffer from here.
    setScratchpadExists(false)
    setScratchpadMinimized(false)
    setScratchpadMaximized(false)
  }, [])

  // Handle File → Save / Cmd+S for the active tab. Dispatches
  // `netstacks:save-document` with the tab id; the tab's component
  // (DocumentTabEditor / UnsavedDocumentTab / ScriptEditor / SftpEditorTab /
  // MopWorkspace) listens and saves when `detail.tabId` matches. This is the
  // single save path — the components have no Cmd+S listeners of their own.
  // Returns false for tab types that can't be saved so the keydown passes
  // through untouched.
  const handleSaveActiveDocument = useCallback((): boolean => {
    if (!activeTabId) return false
    const activeTab = tabs.find(t => t.id === activeTabId)
    if (!activeTab) return false
    const savable = isDocumentTab(activeTab) || isScriptTab(activeTab) || isMopTab(activeTab)
      || activeTab.type === 'sftp-editor' || activeTab.type === 'workspace'
    if (!savable) return false

    const event = new CustomEvent('netstacks:save-document', { detail: { tabId: activeTabId } })
    window.dispatchEvent(event)
    return true
  }, [activeTabId, tabs])

  // Quick Look Notes / Templates / Outputs: show the Docs panel with the
  // category expanded. The prop covers a panel that mounts on this change;
  // the event covers one that is already mounted.
  const showDocsCategory = useCallback((category: DocumentCategory) => {
    setActiveView('docs')
    setSidebarOpen(true)
    setDocsFocusCategory(category)
    window.dispatchEvent(new CustomEvent(DOCS_SELECT_CATEGORY_EVENT, { detail: { category } }))
  }, [])

  // Reconnect the active terminal through its handle (the old
  // `menu://reconnect` / `terminal-reconnect` events had no listener).
  const reconnectActiveTerminal = useCallback(() => {
    if (!activeTabId) return
    terminalRefs.current.get(activeTabId)?.reconnect()
  }, [activeTabId])

  // Open the active terminal's find bar. TerminalHandle doesn't expose the
  // find bar yet; this calls `openSearch()` once Terminal.tsx adds it and is
  // a no-op until then (the old `terminal-find` event had no listener).
  const openTerminalFind = useCallback(() => {
    if (!activeTabId) return
    const handle = terminalRefs.current.get(activeTabId)
    if (handle && 'openSearch' in handle && typeof handle.openSearch === 'function') {
      handle.openSearch()
    }
  }, [activeTabId])

  // AI Agent: Execute command on a terminal session
  // This finds the terminal by sessionId and sends the command
  const handleAgentExecuteCommand = useCallback(async (sessionId: string, command: string): Promise<string> => {
    // Look up by tab.id first (AI context uses tab IDs), fall back to sessionId for backwards compat
    const tab = tabs.find(t => t.id === sessionId) ||
      tabs.find(t => t.type === 'terminal' && (t.sessionId === sessionId || t.enterpriseSessionDefinitionId === sessionId))
    if (!tab) {
      throw new Error(`No terminal found for session ${sessionId}`)
    }

    // Get the terminal handle
    const handle = terminalRefs.current.get(tab.id)
    if (!handle) {
      throw new Error(`Terminal handle not available for session ${sessionId}`)
    }

    if (!handle.isConnected()) {
      throw new Error(`Terminal for session ${sessionId} is not connected`)
    }

    // Execute command and return output
    return handle.sendCommand(command)
  }, [tabs])

  // AI Agent: Get terminal context (recent output)
  const handleAgentGetTerminalContext = useCallback(async (sessionId: string, lines?: number, sinceOffset?: number): Promise<string> => {
    // Look up by tab.id first (AI context uses tab IDs), fall back to sessionId for backwards compat
    const tab = tabs.find(t => t.id === sessionId) ||
      tabs.find(t => t.type === 'terminal' && (t.sessionId === sessionId || t.enterpriseSessionDefinitionId === sessionId))
    if (!tab) {
      throw new Error(`No terminal found for session ${sessionId}`)
    }

    // Get the terminal handle
    const handle = terminalRefs.current.get(tab.id)
    if (!handle) {
      throw new Error(`Terminal handle not available for session ${sessionId}`)
    }

    return handle.getBuffer(lines, sinceOffset)
  }, [tabs])

  // AI live-context deps: provide terminal buffer + session metadata for live workspace envelope
  const liveContextDeps = useMemo(() => ({
    getBuffer: (sessionId: string, lines: number): string | null => {
      const tab = tabs.find(t => t.id === sessionId) ||
        tabs.find(t => t.type === 'terminal' && (t.sessionId === sessionId || t.enterpriseSessionDefinitionId === sessionId))
      if (!tab) return null
      const handle = terminalRefs.current.get(tab.id)
      return handle ? handle.getBuffer(lines) : null
    },
    getSession: (sessionId: string) => {
      const tab = tabs.find(t => t.id === sessionId) ||
        tabs.find(t => t.type === 'terminal' && (t.sessionId === sessionId || t.enterpriseSessionDefinitionId === sessionId))
      if (!tab) return null
      return { name: tab.title, cliFlavor: tab.cliFlavor }
    },
    getEditorState: (): LiveEditorState | null => {
      const activeTab = tabs.find(t => t.id === activeTabId)
      if (!activeTab) return null
      if (isMopTab(activeTab)) {
        // MopWorkspace publishes its summary keyed by tab id
        const mop = getMopTabSummary(activeTab.id)
        return mop ? { path: activeTab.title, dirty: mop.dirty, mop } : null
      }
      if (!isDocumentTab(activeTab)) return null
      return {
        path: activeTab.title,
        dirty: activeTab.status === 'modified',
      }
    },
  }), [tabs, activeTabId])

  // Register the compact workspace AiContext used by form-field Tab-autofill
  // (AITabInput). Gives leaf inputs "where you are" context — active tab/session
  // name plus device vendor/platform — without prop-drilling to every call site.
  useEffect(() => {
    registerFormAiContext(() => {
      const tab = tabs.find(t => t.id === activeTabId)
      if (!tab) return undefined
      const ctx: AiContext = { sessionName: tab.title }
      let flavor = tab.type === 'terminal' ? tab.cliFlavor : undefined
      if (isMopTab(tab)) {
        // Dominant CLI flavor of the MOP's selected devices (set when they all agree)
        const mop = getMopTabSummary(tab.id)
        flavor = mop?.cliFlavor
        if (mop) ctx.sessionName = `MOP: ${mop.name}`
      }
      if (flavor && flavor !== 'auto') {
        const meta = CLI_FLAVOR_META[flavor]
        ctx.cliFlavor = flavor
        if (meta) ctx.terminal = { detectedVendor: meta.vendor, detectedPlatform: meta.platform }
      }
      return ctx
    })
    return () => registerFormAiContext(null)
  }, [tabs, activeTabId])

  // AI Agent: Open a saved session (create terminal tab and connect)
  // AI Agent: open a saved session's OOB console (open_console tool). The AI
  // cannot configure console access — an unconfigured session is an error it
  // relays to the user.
  const handleAgentOpenConsole = useCallback(async (sessionId: string): Promise<void> => {
    if (isEnterprise) {
      throw new Error('Console access is not available for controller-managed sessions')
    }
    const session = await getSession(sessionId)
    if (!hasConsoleAccess(session)) {
      throw new Error(`No console access configured for ${session.name}. The user can set it up: right-click the session → Open Console.`)
    }
    handleOpenConsole(session)
  }, [isEnterprise, handleOpenConsole])

  const handleAgentOpenSession = useCallback(async (sessionId: string): Promise<void> => {
    // Check if session is already open (a console tab for the same session
    // does not count — open_session means the device's own SSH/Telnet)
    const existingTab = tabs.find(t => t.sessionId === sessionId && t.type === 'terminal' && !isConsoleTab(t))
    if (existingTab) {
      // Just switch to it
      setActiveTabId(existingTab.id)
      return
    }

    if (isEnterprise) {
      // Enterprise mode: fetch session definition from Controller
      const session = await getSessionDefinition(sessionId)
      if (!session) {
        throw new Error(`Session ${sessionId} not found`)
      }

      // Agent-open intentionally connects device-anchored (no profile_id) so the
      // controller resolves the device's default profile. We do NOT auto-apply a
      // session definition's persisted profile_override_id here — profile choice
      // for agent-launched sessions stays device-default unless the user picks one.
      const newId = `enterprise-ssh-${session.id}-${Date.now()}`
      const newTab: Tab = {
        id: newId,
        type: 'terminal',
        title: session.name,
        protocol: 'ssh',
        cliFlavor: session.cli_flavor,
        status: 'connecting',
        sessionId: session.id,
        enterpriseSessionDefinitionId: session.id,
        enterpriseTargetHost: session.host,
        enterpriseTargetPort: session.port,
      } as Tab
      setTabs(prev => [...prev, newTab])
      setActiveTabId(newId)
    } else {
      // Personal mode: fetch from local sidecar
      const allSessions = await listSessions()
      const session = allSessions.find(s => s.id === sessionId)
      if (!session) {
        throw new Error(`Session ${sessionId} not found`)
      }

      const newId = `ssh-${session.id}-${Date.now()}`
      const { fontSize, fontFamily, terminalTheme, scrollbackLines, autoReconnect, reconnectDelay } = getEffectiveFontSettings(session)
      const newTab: Tab = {
        id: newId,
        type: 'terminal',
        title: session.name,
        sessionId: session.id,
        profileId: session.profile_id,
        cliFlavor: session.cli_flavor,
        terminalTheme,
        fontSize,
        fontFamily,
        scrollbackLines,
        autoReconnect,
        reconnectDelay,
        color: session.color || undefined,
        status: 'connecting'
      }
      setTabs(prev => [...prev, newTab])
      setActiveTabId(newId)
    }
  }, [tabs, isEnterprise, getEffectiveFontSettings])

  // AI Agent: List documents by category
  const handleAgentListDocuments = useCallback(async (category?: DocumentCategory): Promise<Document[]> => {
    const docs = await listDocuments(category)
    return docs
  }, [])

  // AI Agent: Read a document by ID, or by name when byName is set (newest match)
  const handleAgentReadDocument = useCallback(async (documentId: string, byName?: boolean): Promise<Document | null> => {
    try {
      if (byName) {
        const all = await listDocuments()
        const lower = documentId.toLowerCase()
        const match =
          all.filter(d => d.name.toLowerCase() === lower)
             .sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''))[0]
          || all.find(d => d.name.toLowerCase().includes(lower))
        if (!match) return null
        return await getDocument(match.id)
      }
      return await getDocument(documentId)
    } catch {
      return null
    }
  }, [])

  // AI Agent: Search documents by name/content
  const handleAgentSearchDocuments = useCallback(async (query: string, category?: DocumentCategory): Promise<Document[]> => {
    const docs = await listDocuments(category)
    const lowerQuery = query.toLowerCase()
    return docs.filter(d =>
      d.name.toLowerCase().includes(lowerQuery) ||
      d.content.toLowerCase().includes(lowerQuery)
    )
  }, [])

  // AI Agent: Save document (create or update)
  const handleAgentSaveDocument = useCallback(async (
    path: string,
    content: string,
    category: DocumentCategory = 'outputs',
    mode: 'overwrite' | 'append' = 'overwrite',
    sessionId?: string
  ): Promise<{ id: string; name: string }> => {
    // Determine content type from path extension
    const getContentType = (name: string): ContentType => {
      if (name.endsWith('.json')) return 'json'
      if (name.endsWith('.csv')) return 'csv'
      if (name.endsWith('.j2') || name.endsWith('.jinja') || name.endsWith('.jinja2')) return 'jinja'
      if (name.endsWith('.md')) return 'markdown'
      if (name.endsWith('.conf') || name.endsWith('.cfg') || name.endsWith('.config')) return 'config'
      return 'text'
    }

    // Parse path for folder structure; when the AI gives no folder, use the
    // user-configured default folder for AI saves.
    const parts = path.split('/')
    const name = parts.pop() || path
    const parentFolder = parts.length > 0
      ? parts.join('/')
      : (resolveDocSaveTarget('aiAgentDefault').folder ?? null)

    // Check if document already exists with same name in category
    const existingDocs = await listDocuments(category, parentFolder || undefined)
    const existingDoc = existingDocs.find(d => d.name === name)

    if (existingDoc) {
      // Update existing document
      const newContent = mode === 'append'
        ? existingDoc.content + '\n' + content
        : content
      const updated = await updateDocument(existingDoc.id, { content: newContent })
      return { id: updated.id, name: updated.name }
    } else {
      // Create new document
      const doc = await createDocument({
        name,
        category,
        content_type: getContentType(name),
        content,
        parent_folder: parentFolder,
        session_id: sessionId,
      })
      return { id: doc.id, name: doc.name }
    }
  }, [])

  // AI Agent: Create MOP (Method of Procedure)
  const handleCreateMop = useCallback(async (params: {
    mop_id?: string;
    name: string;
    description?: string;
    session_ids: string[];
    pre_checks: Array<{ command: string; description?: string; expected_output?: string }>;
    changes: Array<{ command: string; description?: string }>;
    post_checks: Array<{ command: string; description?: string; expected_output?: string }>;
    rollback?: Array<{ command: string; description?: string }>;
    variables?: MopVariable[];
  }): Promise<{ changeId: string; changeName: string }> => {
    // Build MOP steps array
    const mopSteps: MopStep[] = []
    let order = 0

    // Add pre-check steps
    for (const step of params.pre_checks) {
      const mopStep = createMopStep('pre_check', step.command, order++, step.description)
      if (step.expected_output) {
        mopStep.expected_output = step.expected_output
      }
      mopSteps.push(mopStep)
    }

    // Add change steps
    for (const step of params.changes) {
      mopSteps.push(createMopStep('change', step.command, order++, step.description))
    }

    // Add post-check steps
    for (const step of params.post_checks) {
      const mopStep = createMopStep('post_check', step.command, order++, step.description)
      if (step.expected_output) {
        mopStep.expected_output = step.expected_output
      }
      mopSteps.push(mopStep)
    }

    // Add rollback steps if provided
    if (params.rollback) {
      for (const step of params.rollback) {
        mopSteps.push(createMopStep('rollback', step.command, order++, step.description))
      }
    }

    // `session_id` stays the primary/legacy target; `session_ids` carries
    // every device so the Devices tab preselects all of them.
    const primarySessionId = params.session_ids[0]

    if (params.mop_id) {
      // Edit the existing Change in place (the open MOP from the live
      // context) instead of creating a second one.
      const change = await updateChange(params.mop_id, {
        session_id: primarySessionId,
        session_ids: params.session_ids,
        name: params.name,
        description: params.description ?? undefined,
        mop_steps: mopSteps,
        // Only replace the declared variables when the tool sent some;
        // per-device overrides are left untouched.
        ...(params.variables ? { variables: params.variables } : {}),
      })
      showToast(`MOP "${change.name}" updated`, 'success')
      return { changeId: change.id, changeName: change.name }
    }

    const change = await createChange({
      session_id: primarySessionId,
      session_ids: params.session_ids,
      name: params.name,
      description: params.description || `MOP for ${params.session_ids.length} device(s): ${params.name}`,
      mop_steps: mopSteps,
      variables: params.variables ?? [],
      created_by: 'AI Assistant',
    })

    // Show toast notification
    showToast(`MOP "${change.name}" created`, 'success')

    return {
      changeId: change.id,
      changeName: change.name,
    }
  }, [])

  // ============================================
  // Integration Handlers for AI Discovery (Phase 22)
  // ============================================

  // NetBox: Get neighbors for a device
  const handleNetBoxGetNeighbors = useCallback(async (sourceId: string, deviceId: number): Promise<NetBoxNeighbor[]> => {
    // Call through backend proxy endpoint (backend handles auth)
    const { data } = await getClient().http.get(`/netbox-sources/${sourceId}/devices/${deviceId}/neighbors`)
    return data.neighbors || []
  }, [])

  // Callback when AI updates a topology device - triggers refresh of TopologyTabEditor
  const handleTopologyDeviceUpdated = useCallback((topologyId: string) => {
    logger.log('[App] handleTopologyDeviceUpdated called with topologyId:', topologyId)
    setTopologyRefreshKeys(prev => {
      const newKey = (prev[topologyId] || 0) + 1
      logger.log('[App] Updating topologyRefreshKeys:', topologyId, '→', newKey)
      return {
        ...prev,
        [topologyId]: newKey
      }
    })
  }, [])

  // Register keyboard shortcut handlers
  useEffect(() => {
    // A shortcut of a feature that is off does nothing.
    const registerShortcut: typeof keyboard.registerAction = (action, handler) =>
      keyboard.registerAction(action, guardShortcut(action, handler))
    registerShortcut('newTerminal', createTerminal)
    registerShortcut('closeTab', () => {
      if (activeTabId) closeTerminal(activeTabId)
    })
    registerShortcut('commandPalette', () => setCommandPaletteOpen(true))
    registerShortcut('toggleSidebar', () => setSidebarOpen(prev => !prev))
    registerShortcut('settings', () => openSettingsTab())
    registerShortcut('aiChat', () => {
      // If there's an active terminal tab, pass its name as context
      if (activeTabId) {
        const activeTab = tabs.find(t => t.id === activeTabId)
        if (activeTab && isTerminalTab(activeTab)) {
          handleOpenAIChatFromTerminal()
          return
        }
      }
      // Otherwise just open without context
      setAiChatOpen(true)
      setAiExpandTrigger(t => t + 1) // Expand if collapsed
    })
    registerShortcut('aiGenerateScript', () => setAiScriptGeneratorOpen(true))
    registerShortcut('quickConnect', () => setQuickConnectOpen(true))
    registerShortcut('connectSelectedSessions', () => {
      if (selectedSessionIds.length > 0) {
        handleBulkConnect(selectedSessionIds)
      }
    })
    // Save document shortcut
    registerShortcut('saveDocument', handleSaveActiveDocument)
    // Troubleshooting session shortcut (Phase 26)
    registerShortcut('startTroubleshooting', () => {
      if (isTroubleshootingActive) return
      setTroubleshootingDialogOpen(true)
    })
    // Tab navigation
    registerShortcut('nextTab', () => {
      if (tabs.length < 2) return
      const currentIndex = tabs.findIndex(t => t.id === activeTabId)
      const nextIndex = (currentIndex + 1) % tabs.length
      setActiveTabId(tabs[nextIndex].id)
    })
    registerShortcut('previousTab', () => {
      if (tabs.length < 2) return
      const currentIndex = tabs.findIndex(t => t.id === activeTabId)
      const prevIndex = (currentIndex - 1 + tabs.length) % tabs.length
      setActiveTabId(tabs[prevIndex].id)
    })
    // Terminal-specific shortcuts
    registerShortcut('toggleMultiSend', () => {
      if (activeTabId) toggleMultiSend(activeTabId)
    })
    registerShortcut('reconnect', reconnectActiveTerminal)
    registerShortcut('findInTerminal', openTerminalFind)
    registerShortcut('aiOverlay', handleOpenAIChatTab)
    registerShortcut('groupSelectedTabs', handleGroupSelectedTabs)
    // Saved groups live in the local agent; the Controller has no /groups.
    if (!isEnterprise) registerShortcut('saveTabsAsGroup', () => { void handleSaveCurrentAsGroup() })
    // Quick Look shortcuts
    registerShortcut('quickLookNotes', () => showDocsCategory('notes'))
    registerShortcut('quickLookTemplates', () => showDocsCategory('templates'))
    registerShortcut('quickLookOutputs', () => showDocsCategory('outputs'))
    registerShortcut('scratchpadOpen', () => handleOpenScratchpad())
    registerShortcut('clipboardHistory', () => setClipHistoryOpen(true))
    // Menu-backed actions: on macOS the native accelerator fires these; on
    // Windows/Linux (HTML menu bar) this is the only key path they have.
    registerShortcut('newSession', () => { void dispatchCommand('file.new-session', getActiveContext()) })
    registerShortcut('newDocument', () => { void dispatchCommand('file.new-document', getActiveContext()) })
    registerShortcut('zoomIn', () => { void dispatchCommand('view.zoom-in', getActiveContext()) })
    registerShortcut('zoomOut', () => { void dispatchCommand('view.zoom-out', getActiveContext()) })
    registerShortcut('zoomReset', () => { void dispatchCommand('view.zoom-reset', getActiveContext()) })
    registerShortcut('toggleAiChatPanel', () => { void dispatchCommand('ai.toggle-chat', getActiveContext()) })
    registerShortcut('closeAllTabs', () => { void dispatchCommand('window.close-all-tabs', getActiveContext()) })
    registerShortcut('reopenClosedTab', () => { void dispatchCommand('window.reopen-closed-tab', getActiveContext()) })
    // Terminal: Save Output to Docs for the active terminal tab
    registerShortcut('saveTerminalOutput', () => {
      const handle = activeTabId ? terminalRefs.current.get(activeTabId) : undefined
      if (!handle) return false
      handle.openSaveToDocs()
    })
    // Scripts: Run the active script tab; any other tab passes the chord through
    registerShortcut('runScript', () => {
      const activeTab = tabs.find(t => t.id === activeTabId)
      if (!activeTab || !isScriptTab(activeTab)) return false
      window.dispatchEvent(new CustomEvent('netstacks:run-script', { detail: { tabId: activeTab.id } }))
    })

    return () => {
      keyboard.unregisterAction('newTerminal')
      keyboard.unregisterAction('closeTab')
      keyboard.unregisterAction('commandPalette')
      keyboard.unregisterAction('toggleSidebar')
      keyboard.unregisterAction('settings')
      keyboard.unregisterAction('aiChat')
      keyboard.unregisterAction('aiGenerateScript')
      keyboard.unregisterAction('quickConnect')
      keyboard.unregisterAction('connectSelectedSessions')
      keyboard.unregisterAction('saveDocument')
      keyboard.unregisterAction('startTroubleshooting')
      keyboard.unregisterAction('nextTab')
      keyboard.unregisterAction('previousTab')
      keyboard.unregisterAction('quickLookNotes')
      keyboard.unregisterAction('quickLookTemplates')
      keyboard.unregisterAction('quickLookOutputs')
      keyboard.unregisterAction('toggleMultiSend')
      keyboard.unregisterAction('reconnect')
      keyboard.unregisterAction('findInTerminal')
      keyboard.unregisterAction('aiOverlay')
      keyboard.unregisterAction('groupSelectedTabs')
      keyboard.unregisterAction('saveTabsAsGroup')
      keyboard.unregisterAction('scratchpadOpen')
      keyboard.unregisterAction('clipboardHistory')
      keyboard.unregisterAction('newSession')
      keyboard.unregisterAction('newDocument')
      keyboard.unregisterAction('zoomIn')
      keyboard.unregisterAction('zoomOut')
      keyboard.unregisterAction('zoomReset')
      keyboard.unregisterAction('toggleAiChatPanel')
      keyboard.unregisterAction('closeAllTabs')
      keyboard.unregisterAction('reopenClosedTab')
      keyboard.unregisterAction('saveTerminalOutput')
      keyboard.unregisterAction('runScript')
    }
  }, [keyboard, createTerminal, closeTerminal, activeTabId, tabs, selectedSessionIds, handleBulkConnect, handleSaveActiveDocument, handleOpenAIChatFromTerminal, isTroubleshootingActive, reconnectActiveTerminal, openTerminalFind, handleOpenAIChatTab, handleGroupSelectedTabs, handleSaveCurrentAsGroup, showDocsCategory, isEnterprise])

  // ── Native menu commands ──────────────────────────────────────────
  // Every native-menu item is registered here as a Command so the
  // MenuBridge can dispatch it AND keep the menu item enabled/disabled
  // based on the ActiveContext. Right-click context menus and the
  // forthcoming Command Palette read from the same registry, so each
  // entry only needs to be defined once.

  // File ----------------------------------------------------------
  useCommand({
    id: 'file.new-session', label: 'New Session', category: 'file',
    accelerator: defaultAccelerator('newSession'),
    run: () => setQuickConnectOpen(true),
  })
  useCommand({
    id: 'file.new-terminal', label: 'New Terminal Tab', category: 'file',
    accelerator: defaultAccelerator('newTerminal'),
    run: () => createTerminal(),
  })
  useCommand({
    id: 'file.new-document', label: 'New Document', category: 'file',
    accelerator: defaultAccelerator('newDocument'),
    run: () => handleNewDocument('notes'),
  })
  useCommand({
    id: 'file.quick-connect', label: 'Quick Connect…', category: 'file',
    accelerator: defaultAccelerator('quickConnect'),
    run: () => setQuickConnectOpen(true),
  })
  useCommand({
    id: 'workspace.deployRemoteAgent',
    label: 'Deploy Remote Agent…',
    category: 'workspace',
    description: 'Deploy a remote agent to the active SSH server and open it as a workspace tab',
    // Enterprise mode is a thin shell — it must never deploy an agent.
    when: (ctx) => !ctx.isEnterprise && ctx.activeSshSession,
    run: () => setDeployAgentDialogOpen(true),
  })
  useCommand({
    id: 'workspace.openRemoteWindow',
    label: 'Open Remote Window…',
    category: 'workspace',
    description: 'Open a full NetStacks window running on the active SSH server (over an SSH tunnel)',
    // Enterprise mode is a thin shell — it must never deploy an agent.
    when: (ctx) => !ctx.isEnterprise && ctx.activeSshSession,
    run: async () => {
      const sessionId = activeTabSessionId
      if (!sessionId) return
      // First run uploads + starts the agent on the server (several seconds).
      showToast('Starting NetStacks on the server…', 'info')
      try {
        const { deployRemoteAgent, ensureRemoteCertTrusted, remoteWindowParams } = await import('./api/remoteAgent')
        const result = await deployRemoteAgent(sessionId)
        await ensureRemoteCertTrusted(result)
        const { invoke } = await import('@tauri-apps/api/core')
        await invoke('open_new_window', { urlParams: remoteWindowParams(result) })
      } catch (err) {
        console.error('[App] Failed to open remote window:', err)
        showToast('Failed to open remote window: ' + (getErrorMessage(err, String(err))), 'error')
      }
    },
  })
  useCommand({
    id: 'file.save', label: 'Save', category: 'file',
    accelerator: defaultAccelerator('saveDocument'),
    // Enabled only when an editable tab is active. handleSaveActiveDocument
    // is itself a no-op for non-editable tab types, but greying out the
    // menu communicates that intentionally.
    when: (ctx) =>
      ctx.activeTabType === 'document' ||
      ctx.activeTabType === 'script' ||
      ctx.activeTabType === 'sftp-editor' ||
      ctx.activeTabType === 'mop',
    run: () => { handleSaveActiveDocument() },
  })
  useCommand({
    id: 'file.close-tab', label: 'Close Tab', category: 'file',
    accelerator: defaultAccelerator('closeTab'),
    when: (ctx) => ctx.activeTabId !== null,
    run: () => {
      if (activeTabId) closeTerminal(activeTabId)
    },
  })

  // App / global -------------------------------------------------
  useCommand({
    id: 'app.settings', label: 'Settings…', category: 'view',
    accelerator: defaultAccelerator('settings'),
    run: () => openSettingsTab(),
  })

  // Edit ----------------------------------------------------------
  useCommand({
    id: 'edit.find', label: 'Find…', category: 'edit',
    accelerator: defaultAccelerator('findInTerminal'),
    // Find targets the active terminal's handle, so only makes sense
    // when one is focused.
    when: (ctx) => ctx.activeTabType === 'terminal',
    run: () => openTerminalFind(),
  })
  // Clipboard history (docs/clipboard-history-plan.md) ------------
  useCommand({
    id: 'edit.clipboard-history', label: 'Clipboard: History…', category: 'edit',
    description: 'Search everything copied inside NetStacks; Enter pastes into the active terminal.',
    accelerator: defaultAccelerator('clipboardHistory'),
    run: () => setClipHistoryOpen(true),
  })
  useCommand({
    id: 'edit.paste-preview', label: 'Clipboard: Paste with preview…', category: 'edit',
    description: 'Show the OS clipboard next to what the paste-hygiene preset will send, then paste into the active terminal.',
    when: (ctx) => ctx.activeTabType === 'terminal',
    run: async () => {
      const text = await readClipboardText()
      if (!text) {
        showToast('OS clipboard is empty or unreadable', 'warning')
        return
      }
      if (activeTabId && terminalRefs.current.has(activeTabId)) setPastePreview({ text, tabId: activeTabId, raw: false })
    },
  })
  useCommand({
    id: 'edit.clipboard-import', label: 'Clipboard: Import from OS clipboard', category: 'edit',
    description: 'Record the current OS clipboard contents in clipboard history (the only way external text enters history).',
    run: async () => {
      const text = await readClipboardText()
      if (!text) {
        showToast('OS clipboard is empty or unreadable', 'warning')
        return
      }
      const clip = await useClipStore.getState().capture(text, { source: 'os-import' })
      showToast(clip ? 'Imported into clipboard history' : 'Clipboard history is disabled in Settings', clip ? 'success' : 'warning')
    },
  })

  // View ----------------------------------------------------------
  useCommand({
    id: 'view.command-palette', label: 'Command Palette…', category: 'view',
    accelerator: defaultAccelerator('commandPalette'),
    run: () => setCommandPaletteOpen(true),
  })
  useCommand({
    id: 'view.toggle-sidebar', label: 'Toggle Sidebar', category: 'view',
    accelerator: defaultAccelerator('toggleSidebar'),
    run: () => setSidebarOpen(prev => !prev),
  })
  useCommand({
    id: 'view.toggle-ai-panel', label: 'Toggle AI Panel', category: 'view',
    accelerator: defaultAccelerator('aiChat'),
    run: () => toggleAiPanel(),
  })
  useCommand({
    id: 'view.redraw-terminal', label: 'Redraw Terminal', category: 'view',
    description: 'Rebuild the terminal\'s glyphs and repaint — fixes a garbled screen without resizing the window',
    when: (ctx) => ctx.activeTabType === 'terminal',
    run: () => {
      if (activeTabId) terminalRefs.current.get(activeTabId)?.redraw()
    },
  })
  useCommand({
    id: 'view.zoom-reset', label: 'Actual Size', category: 'view',
    accelerator: defaultAccelerator('zoomReset'),
    run: () => updateAppSetting('view.zoomStep', 0),
  })
  useCommand({
    id: 'view.zoom-in', label: 'Zoom In', category: 'view',
    accelerator: defaultAccelerator('zoomIn'),
    run: () => updateAppSetting('view.zoomStep', nextZoomStep(getSettings()['view.zoomStep'], 1)),
  })
  useCommand({
    id: 'view.zoom-out', label: 'Zoom Out', category: 'view',
    accelerator: defaultAccelerator('zoomOut'),
    run: () => updateAppSetting('view.zoomStep', nextZoomStep(getSettings()['view.zoomStep'], -1)),
  })

  // Session -------------------------------------------------------
  useCommand({
    id: 'session.reconnect', label: 'Reconnect', category: 'session',
    accelerator: defaultAccelerator('reconnect'),
    // Reconnect only makes sense on a terminal that's in an
    // interruptible state. Greying it out for documents/topology is
    // the whole point of context-aware menus.
    when: (ctx) =>
      ctx.activeTabType === 'terminal' &&
      (ctx.terminalStatus === 'connected' ||
        ctx.terminalStatus === 'disconnected' ||
        ctx.terminalStatus === 'error'),
    run: () => reconnectActiveTerminal(),
  })
  useCommand({
    id: 'session.toggle-multi-send', label: 'Toggle Multi-Send', category: 'session',
    accelerator: defaultAccelerator('toggleMultiSend'),
    when: (ctx) => ctx.activeTabType === 'terminal',
    run: () => {
      if (activeTabId) toggleMultiSend(activeTabId)
    },
  })
  useCommand({
    id: 'session.connect-selected', label: 'Connect Selected Sessions', category: 'session',
    accelerator: defaultAccelerator('connectSelectedSessions'),
    when: (ctx) => ctx.selectionCount > 0,
    run: () => {
      if (selectedSessionIds.length > 0) handleBulkConnect(selectedSessionIds)
    },
  })
  useCommand({
    id: 'session.start-troubleshooting', label: 'Start Troubleshooting…', category: 'session',
    accelerator: defaultAccelerator('startTroubleshooting'),
    // Predicate doesn't read isTroubleshootingActive from context yet
    // (would require plumbing it through ActiveContext). For now the
    // dialog-open handler is the gate.
    run: () => {
      if (!isTroubleshootingActive) setTroubleshootingDialogOpen(true)
    },
  })

  // Window --------------------------------------------------------
  useCommand({
    id: 'window.next-tab', label: 'Show Next Tab', category: 'window',
    accelerator: defaultAccelerator('nextTab'),
    // Disable when there's only one (or zero) tabs — there's nowhere
    // to navigate to.
    when: () => tabs.length > 1,
    run: () => {
      if (tabs.length > 1 && activeTabId) {
        const i = tabs.findIndex(t => t.id === activeTabId)
        setActiveTabId(tabs[(i + 1) % tabs.length].id)
      }
    },
  })
  useCommand({
    id: 'window.previous-tab', label: 'Show Previous Tab', category: 'window',
    accelerator: defaultAccelerator('previousTab'),
    when: () => tabs.length > 1,
    run: () => {
      if (tabs.length > 1 && activeTabId) {
        const i = tabs.findIndex(t => t.id === activeTabId)
        setActiveTabId(tabs[(i - 1 + tabs.length) % tabs.length].id)
      }
    },
  })

  // Tools ---------------------------------------------------------
  // Each entry jumps to the corresponding Settings tab. openSettingsTab
  // already accepts an optional initial-tab arg.
  useCommand({
    id: 'tools.quick-actions', label: 'API Client…', category: 'tools',
    run: () => openApiClient(),
  })
  useCommand({
    id: 'tools.nso', label: 'Cisco NSO…', category: 'tools',
    when: () => localFeatureOn('nso'),
    run: () => openNso(),
  })
  useCommand({
    id: 'tools.api-new-request', label: 'API Client: New Request', category: 'tools',
    run: () => handleOpenApiRequestTab({}),
  })
  useCommand({
    id: 'tools.snippets', label: 'Snippets…', category: 'tools',
    when: whenSettingsTab('snippets'),
    run: () => openSettingsTab('snippets'),
  })
  useCommand({
    id: 'tools.mapped-keys', label: 'Mapped Keys…', category: 'tools',
    run: () => openSettingsTab('mappedKeys'),
  })
  useCommand({
    id: 'tools.vault', label: 'Credential Vault…', category: 'tools',
    when: whenSettingsTab('security'),
    run: () => openSettingsTab('security'),
  })
  useCommand({
    id: 'tools.recordings', label: 'Recordings…', category: 'tools',
    when: whenSettingsTab('recordings'),
    run: () => openSettingsTab('recordings'),
  })
  useCommand({
    id: 'tools.layouts', label: 'Saved Layouts…', category: 'tools',
    when: whenSettingsTab('layouts'),
    run: () => openSettingsTab('layouts'),
  })
  useCommand({
    id: 'tools.session-logs', label: 'Session Logs…', category: 'tools',
    when: whenSettingsTab('sessionLogs'),
    run: () => openSettingsTab('sessionLogs'),
  })
  useCommand({
    id: 'tools.host-keys', label: 'Trusted Host Keys…', category: 'tools',
    // The Controller only has /host-keys/prompts, not the trusted-key list.
    when: whenSettingsTab('hostKeys'),
    run: () => openSettingsTab('hostKeys'),
  })
  useCommand({
    id: 'tools.scratchpad', label: 'Scratchpad…', category: 'tools',
    description: 'Open a quick-notes scratchpad. Saves to the active workspace, or to Docs › Notes.',
    accelerator: defaultAccelerator('scratchpadOpen'),
    run: () => handleOpenScratchpad(),
  })

  // MOP -----------------------------------------------------------
  // Execution commands route to the active MopWorkspace through
  // `netstacks:mop-command`; the workspace publishes the `mop` flags
  // that gate them (useMopCommandBridge).
  useCommand({
    id: 'file.new-mop', label: 'New MOP', category: 'file',
    run: () => handleOpenMopTab(),
  })
  useCommand({
    id: 'mop.save', label: 'Save MOP', category: 'mop',
    when: (ctx) => ctx.activeTabType === 'mop',
    run: () => { handleSaveActiveDocument() },
  })
  useCommand({
    id: 'mop.start', label: 'Start Execution', category: 'mop',
    when: (ctx) => ctx.mop?.canStart === true,
    run: () => { if (activeTabId) dispatchMopCommand(activeTabId, 'start') },
  })
  useCommand({
    id: 'mop.run-next', label: 'Run Next Step', category: 'mop',
    when: (ctx) => ctx.mop?.canRunNext === true,
    run: () => { if (activeTabId) dispatchMopCommand(activeTabId, 'run-next') },
  })
  useCommand({
    id: 'mop.abort', label: 'Abort Execution…', category: 'mop',
    when: (ctx) => ctx.mop?.canAbort === true,
    run: () => { if (activeTabId) dispatchMopCommand(activeTabId, 'abort') },
  })
  useCommand({
    id: 'mop.complete', label: 'Complete Execution', category: 'mop',
    when: (ctx) => ctx.mop?.canComplete === true,
    run: () => { if (activeTabId) dispatchMopCommand(activeTabId, 'complete') },
  })

  // AI ------------------------------------------------------------
  useCommand({
    id: 'ai.settings', label: 'AI Settings…', category: 'ai',
    run: () => openSettingsTab('ai'),
  })
  useCommand({
    id: 'ai.mcp-servers', label: 'MCP Servers…', category: 'ai',
    // McpServersSection is gated !isEnterprise — so is this command.
    when: (ctx) => !ctx.isEnterprise,
    run: () => openSettingsTab('ai'),
  })
  useCommand({
    id: 'ai.memory', label: 'AI Memory…', category: 'ai',
    run: () => openSettingsTab('ai'),
  })
  useCommand({
    id: 'ai.toggle-chat', label: 'Toggle AI Assistant', category: 'ai',
    accelerator: defaultAccelerator('toggleAiChatPanel'),
    // Same target state as view.toggle-ai-panel — having both
    // surfaces is intentional ("AI" feels right for an AI menu).
    run: () => toggleAiPanel(),
  })

  // Window — Tabs submenu -----------------------------------------
  useCommand({
    id: 'window.close-all-tabs', label: 'Close All Tabs', category: 'window',
    accelerator: defaultAccelerator('closeAllTabs'),
    when: () => tabs.length > 0,
    run: () => closeAllTabs(),
  })
  useCommand({
    id: 'window.close-tabs-right', label: 'Close Tabs to the Right', category: 'window',
    // Needs an active tab AND at least one tab to its right.
    when: () => {
      if (!activeTabId) return false
      const i = tabs.findIndex(t => t.id === activeTabId)
      return i >= 0 && i < tabs.length - 1
    },
    run: () => {
      if (activeTabId) closeTabsToRight(activeTabId)
    },
  })
  useCommand({
    id: 'window.reopen-closed-tab', label: 'Reopen Closed Tab', category: 'window',
    accelerator: defaultAccelerator('reopenClosedTab'),
    when: () => closedTabs.length > 0,
    run: () => { void reopenLastClosedTab() },
  })

  // Navigation — Cmd+1..9 jumps to the Nth tab. Standard browser /
  // terminal-emulator convention; these don't appear in the native menu
  // (would clutter Window) but they're available via Palette and the
  // global keyboard accelerator.
  useCommand({
    id: 'navigation.go-to-tab-1', label: 'Go to Tab 1', category: 'navigation',
    accelerator: 'CmdOrCtrl+1',
    when: () => tabs.length >= 1,
    run: () => { if (tabs[0]) setActiveTabId(tabs[0].id) },
  })
  useCommand({
    id: 'navigation.go-to-tab-2', label: 'Go to Tab 2', category: 'navigation',
    accelerator: 'CmdOrCtrl+2',
    when: () => tabs.length >= 2,
    run: () => { if (tabs[1]) setActiveTabId(tabs[1].id) },
  })
  useCommand({
    id: 'navigation.go-to-tab-3', label: 'Go to Tab 3', category: 'navigation',
    accelerator: 'CmdOrCtrl+3',
    when: () => tabs.length >= 3,
    run: () => { if (tabs[2]) setActiveTabId(tabs[2].id) },
  })
  useCommand({
    id: 'navigation.go-to-tab-4', label: 'Go to Tab 4', category: 'navigation',
    accelerator: 'CmdOrCtrl+4',
    when: () => tabs.length >= 4,
    run: () => { if (tabs[3]) setActiveTabId(tabs[3].id) },
  })
  useCommand({
    id: 'navigation.go-to-tab-5', label: 'Go to Tab 5', category: 'navigation',
    accelerator: 'CmdOrCtrl+5',
    when: () => tabs.length >= 5,
    run: () => { if (tabs[4]) setActiveTabId(tabs[4].id) },
  })
  useCommand({
    id: 'navigation.go-to-tab-6', label: 'Go to Tab 6', category: 'navigation',
    accelerator: 'CmdOrCtrl+6',
    when: () => tabs.length >= 6,
    run: () => { if (tabs[5]) setActiveTabId(tabs[5].id) },
  })
  useCommand({
    id: 'navigation.go-to-tab-7', label: 'Go to Tab 7', category: 'navigation',
    accelerator: 'CmdOrCtrl+7',
    when: () => tabs.length >= 7,
    run: () => { if (tabs[6]) setActiveTabId(tabs[6].id) },
  })
  useCommand({
    id: 'navigation.go-to-tab-8', label: 'Go to Tab 8', category: 'navigation',
    accelerator: 'CmdOrCtrl+8',
    when: () => tabs.length >= 8,
    run: () => { if (tabs[7]) setActiveTabId(tabs[7].id) },
  })
  useCommand({
    id: 'navigation.go-to-last-tab', label: 'Go to Last Tab', category: 'navigation',
    accelerator: 'CmdOrCtrl+9',
    when: () => tabs.length > 0,
    run: () => { if (tabs.length > 0) setActiveTabId(tabs[tabs.length - 1].id) },
  })

  // Global keydown listener for Cmd/Ctrl+1..9. The accelerator field on
  // each command above is display-only; the actual key binding lives
  // here because these commands are intentionally excluded from the
  // native menu (would clutter Window).
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return
      if (!/^[1-9]$/.test(e.key)) return
      // Skip when typing in inputs/textareas/contenteditable so users
      // can still type digits in form fields with no modifier conflicts.
      const tgt = e.target as HTMLElement | null
      // The terminal's and the code editor's hidden textareas are not form
      // fields: Ctrl+digit means nothing to either, so tab switching works there.
      if (tgt && !tgt.closest('.xterm, .monaco-editor') && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || tgt.isContentEditable)) return
      const id = e.key === '9' ? 'navigation.go-to-last-tab' : `navigation.go-to-tab-${e.key}`
      e.preventDefault()
      void dispatchCommand(id, getActiveContext())
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  // Sidebar view switchers — equivalents to clicking the activity bar.
  // Available from the Palette so users can keyboard-navigate the app
  // without leaving home row.
  useCommand({
    id: 'navigation.view-sessions', label: isEnterprise ? 'Show Devices' : 'Show Sessions',
    category: 'navigation',
    run: () => { setActiveView('sessions'); setSidebarOpen(true) },
  })
  useCommand({
    id: 'navigation.view-topology', label: 'Show Topology', category: 'navigation',
    run: () => { setActiveView('topology'); setSidebarOpen(true) },
  })
  useCommand({
    id: 'navigation.view-docs', label: 'Show Documents', category: 'navigation',
    run: () => { setActiveView('docs'); setSidebarOpen(true) },
  })
  useCommand({
    id: 'navigation.view-changes', label: 'Show MOPs', category: 'navigation',
    run: () => { setActiveView('changes'); setSidebarOpen(true) },
  })
  useCommand({
    id: 'navigation.view-agents', label: 'Show Agents', category: 'navigation',
    run: () => { setActiveView('agents'); setSidebarOpen(true) },
  })
  useCommand({
    id: 'navigation.view-workspaces', label: 'Show Workspaces', category: 'navigation',
    // M1: gated in enterprise, where the panel has no backing surface. `when`
    // must be used rather than wrapping this hook in a conditional — useCommand
    // is a hook, and this codebase has already been bitten by that
    // (useEnterpriseSSH's `enabled` option exists because a ternary "violated
    // the Rules of Hooks (NS-TERM-13)"). Note `when` renders the palette row
    // DISABLED rather than hiding it (CommandPalette.tsx:56), so guard `run`
    // too instead of relying on the gate alone.
    when: () => !isEnterprise,
    run: () => { if (isEnterprise) return; setActiveView('workspaces'); setSidebarOpen(true) },
  })

  // Help ----------------------------------------------------------
  useCommand({
    id: 'help.docs', label: 'NetStacks Documentation', category: 'help',
    run: async () => {
      try {
        const { open } = await import('@tauri-apps/plugin-shell')
        await open('https://www.netstacks.net/docs')
      } catch {
        window.open('https://www.netstacks.net/docs', '_blank', 'noopener,noreferrer')
      }
    },
  })
  useCommand({
    id: 'help.about', label: 'About NetStacks', category: 'help',
    run: () => setShowAbout(true),
  })

  // Default context menu for areas without custom context menus
  // Child components with their own context menus call stopPropagation() so this only fires
  // for areas that don't have custom handlers (text content, empty areas, etc.)
  const handleGlobalContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault()

    const target = e.target as HTMLElement

    // Skip areas that have their own context menus via native event listeners
    // (these don't call React stopPropagation, so the event still reaches here)
    if (target.closest('.xterm')) return
    if (target.closest('.topology-canvas-container')) return
    if (target.closest('.topology-3d-canvas')) return

    // Build default context menu items based on what's selected/focused
    const selection = window.getSelection()?.toString() || ''
    const isEditable = target instanceof HTMLInputElement ||
                       target instanceof HTMLTextAreaElement ||
                       target.isContentEditable

    const items: MenuItem[] = []

    if (isEditable && selection) {
      items.push({
        id: 'default-cut',
        label: 'Cut',
        shortcut: 'Cmd+X',
        icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="14" height="14"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/></svg>,
        action: () => {
          void copyToClipboard(selection, { source: 'app-copy', tabType: 'context-menu' })
          document.execCommand('delete')
        }
      })
    }

    if (selection) {
      items.push({
        id: 'default-copy',
        label: 'Copy',
        shortcut: 'Cmd+C',
        icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="14" height="14"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>,
        action: () => {
          void copyToClipboard(selection, { source: 'app-copy', tabType: 'context-menu' })
        }
      })
    }

    if (isEditable) {
      items.push({
        id: 'default-paste',
        label: 'Paste',
        shortcut: 'Cmd+V',
        icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="14" height="14"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/></svg>,
        action: () => {
          readClipboardText().then(text => {
            if (!text) {
              showToast('OS clipboard is empty or unreadable', 'warning')
              return
            }
            if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
              const start = target.selectionStart ?? target.value.length
              const end = target.selectionEnd ?? start
              target.setRangeText(text, start, end, 'end')
              target.dispatchEvent(new Event('input', { bubbles: true }))
            } else {
              document.execCommand('insertText', false, text)
            }
          }).catch(() => {})
        }
      })
    }

    if (items.length > 0 && !isEditable) {
      // Add divider before Select All when we have Copy but no editable items
      items.push({ id: 'default-divider', label: '', divider: true, action: () => {} })
    }

    if (isEditable) {
      if (items.length > 0) {
        items.push({ id: 'default-divider', label: '', divider: true, action: () => {} })
      }
      items.push({
        id: 'default-select-all',
        label: 'Select All',
        shortcut: 'Cmd+A',
        action: () => {
          if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
            target.select()
          } else {
            document.execCommand('selectAll')
          }
        }
      })
    } else if (selection || target.closest('[class*="message"]') || target.closest('[class*="content"]') || target.closest('.sidebar-content') || target.closest('.welcome')) {
      // Show Select All for text content areas even if nothing selected yet
      items.push({
        id: 'default-select-all',
        label: 'Select All',
        shortcut: 'Cmd+A',
        action: () => {
          document.execCommand('selectAll')
        }
      })
    }

    if (items.length > 0) {
      setDefaultContextMenuPosition({ x: e.clientX, y: e.clientY })
      setDefaultContextMenuItems(items)
    }
  }, [])

  // Helper to render a single tab's content (Phase 25: Split View support)
  const renderTabContent = useCallback((tab: Tab) => {
    if (isTerminalTab(tab)) {
      return (
        <Terminal
          ref={(handle) => {
            if (handle) {
              terminalRefs.current.set(tab.id, handle)
            } else {
              terminalRefs.current.delete(tab.id)
            }
          }}
          id={tab.id}
          sessionId={tab.sessionId}
          quickConnectHost={tab.quickConnectHost}
          quickConnectPort={tab.quickConnectPort}
          quickConnectProfileId={tab.quickConnectProfileId}
          protocol={tab.protocol}
          sessionName={tab.title}
          cliFlavor={tab.cliFlavor}
          terminalTheme={tab.terminalTheme}
          fontSize={tab.fontSize}
          fontFamily={tab.fontFamily}
          scrollbackLines={tab.scrollbackLines}
          autoReconnect={tab.autoReconnect}
          reconnectDelay={tab.reconnectDelay}
          onAIAction={handleTerminalAIAction}
          onAIFloatingChat={handleTerminalAIFloatingChat}
          onForceClick={handleTerminalForceClick}
          onSessionSettings={tab.sessionId ? async () => {
            try {
              const allSessions = await listSessions()
              const session = allSessions.find(s => s.id === tab.sessionId)
              if (session) {
                setSessionSettingsSession(session)
              }
            } catch (err) {
              console.error('Failed to fetch session for settings:', err)
              showToast(`Could not open session settings: ${getErrorMessage(err, 'unknown error')}`, 'error')
            }
          } : undefined}
          onStatusChange={(status) => {
            updateTerminalStatus(tab.id, status)
            if (status === 'connected') setKnowledgeAnnounce({ tabId: tab.id, at: Date.now() })
          }}
          awaitingConnect={tab.awaitingConnect}
          onBroadcast={broadcast}
          onRegisterBroadcastListener={registerListener}
          onVisualizeTraceroute={handleVisualizeTraceroute}
          // Troubleshooting session capture (Phase 26)
          onTroubleshootingCapture={handleTroubleshootingCapture}
          isTroubleshootingActive={isTroubleshootingActive && isTroubleshootingCapturing(tab.id)}
          enterpriseProfileId={tab.enterpriseProfileId}
          enterpriseSessionDefinitionId={tab.enterpriseSessionDefinitionId}
          enterpriseTargetHost={tab.enterpriseTargetHost}
          enterpriseTargetPort={tab.enterpriseTargetPort}
          isJumpbox={tab.isJumpbox}
          onEnterpriseSessionId={(sid) => updateTabSessionId(tab.id, sid)}
          onReviewPaste={(text, raw) => setPastePreview({ text, tabId: tab.id, raw })}
          aiOverlordActive={aiOverlordActive}
          onOverlordAnnotationClick={(reason, text, highlightType) => {
            // Open AI side panel with context about this finding
            const prompt = `I'm looking at my terminal output and AI Overlord flagged something:\n\n**${highlightType.toUpperCase()}**: ${reason}\n\nThe flagged text was: \`${text}\`\n\nCan you explain this in more detail and suggest what I should do?`
            setAiExternalPrompt({ prompt, counter: Date.now() })
            setAiChatOpen(true)
            if (aiPanelCollapsed) {
              setAiPanelCollapsed(false)
              setAiExpandTrigger(prev => prev + 1)
            }
          }}
        />
      )
    } else if (isTopologyTab(tab) && (tab.topologyId || tab.temporaryTopology)) {
      return (
        <TopologyTabEditor
          topologyId={tab.topologyId}
          initialTopology={tab.temporaryTopology}
          isTemporary={tab.isTemporaryTopology}
          onDeviceDoubleClick={handleTopologyDeviceDoubleClick}
          onDeviceContextMenu={handleDeviceContextMenu}
          onDiscussTopologyWithAI={handleDiscussTopologyWithAI}
          onAskAIAboutElement={canAgents ? handleAskAIAboutElement : undefined}
          onAIDiscover={handleAIDiscover}
          onSaveTopology={(savedTopology) => handleSaveTopology(tab.id, savedTopology)}
          onOpenDeviceDetailTab={handleOpenDeviceDetailTab}
          onOpenLinkDetailTab={handleOpenLinkDetailTab}
          onSaveDeviceToDocs={handleSaveDeviceToDocs}
          onSaveLinkToDocs={handleSaveLinkToDocs}
          refreshKey={tab.topologyId ? topologyRefreshKeys[tab.topologyId] : undefined}
        />
      )
    } else if (isDocumentTab(tab) && tab.unsavedDoc) {
      return (
        <UnsavedDocumentTab
          tabId={tab.id}
          unsavedDoc={tab.unsavedDoc}
          onSave={handleUnsavedDocSave}
        />
      )
    } else if (isDocumentTab(tab) && tab.documentId && documentCache[tab.documentId]) {
      return (
        <DocumentTabEditor
          document={documentCache[tab.documentId]}
          tabId={tab.id}
          onSave={(content) => handleDocumentSave(tab.id, tab.documentId!, content)}
          onModified={(isModified) => handleDocumentModified(tab.id, isModified)}
        />
      )
    } else if (tab.type === 'agent-run' && tab.agentTaskId) {
      return (
        <AgentRunTab
          taskId={tab.agentTaskId}
          onOpenArtifact={handleOpenAgentArtifact}
          onContinueChat={(seed) => handleContinueAgentInChat(tab.id, seed)}
          onOpenRun={(id) => {
            const t = useAgentTasksStore.getState().tasks.find((x) => x.id === id)
            const title = (t?.delegation_label || t?.prompt || 'Agent run')
            handleOpenAgentRunTab(id, title.length > 32 ? `${title.slice(0, 32)}…` : title)
          }}
        />
      )
    } else if (tab.type === 'ai-chat') {
      // Full chat-session tab — the AI side panel in 'tab' variant (same chat
      // engine: streaming, tool audits, history), with room to breathe.
      return (
        <AISidePanel
          variant="tab"
          isOpen
          onClose={() => closeTab(tab.id)}
          onPopOut={() => handlePopoutAIChat(tab.id)}
          onDockToPanel={() => handleDockChatToPanel(tab.id)}
          onPromptCapture={(prompt) => setTabs(prev => prev.map(t => (t.id === tab.id ? { ...t, chatPrompt: prompt } : t)))}
          onManagePrompts={handleManagePrompts}
          initialMessages={tab.aiChatSeed}
          availableSessions={availableSessions}
          onExecuteCommand={handleAgentExecuteCommand}
          getTerminalContext={handleAgentGetTerminalContext}
          liveContextDeps={liveContextDeps}
          onOpenSession={handleAgentOpenSession}
          onOpenConsole={handleAgentOpenConsole}
          onListDocuments={handleAgentListDocuments}
          onReadDocument={handleAgentReadDocument}
          onSearchDocuments={handleAgentSearchDocuments}
          onSaveDocument={handleAgentSaveDocument}
          onNetBoxGetNeighbors={handleNetBoxGetNeighbors}
          onTopologyDeviceUpdated={handleTopologyDeviceUpdated}
          topologyCallbacks={topologyAICallbacks}
          onCreateMop={handleCreateMop}
          onTroubleshootingCapture={handleTroubleshootingAICapture}
          isTroubleshootingActive={isTroubleshootingActive}
          captureAIConversations={captureAIConversations}
          onNavigateToBackup={(deviceId, deviceName) => openBackupHistoryTab(deviceId, deviceName)}
          onNavigateToDevice={(deviceId, deviceName) => {
            const existing = tabs.find(t => t.type === 'device-detail' && t.deviceName === deviceName)
            if (existing) {
              setActiveTabId(existing.id)
            } else {
              const newTab: Tab = {
                id: `device-detail-${deviceId}-${Date.now()}`,
                type: 'device-detail',
                title: deviceName,
                status: 'ready',
                deviceName,
              }
              setTabs(prev => [...prev, newTab])
              setActiveTabId(newTab.id)
            }
          }}
          onOpenTerminalSession={(deviceName) => {
            const session = tabs.find(t => isTerminalTab(t) && t.title === deviceName)
            if (session) setActiveTabId(session.id)
          }}
          onNavigateToMop={(mopId, mopName) => handleOpenMopTab(mopId, mopName)}
          onNavigateToTopology={(topologyName) => {
            const existing = tabs.find(t => t.type === 'topology' && t.title === topologyName)
            if (existing) setActiveTabId(existing.id)
          }}
          onNavigateToSettings={(t) => openSettingsTab(t as import('./components/SettingsPanel').SettingsTab | undefined)}
        />
      )
    } else if (tab.type === 'device-detail' && tab.deviceName) {
      // Device detail tab - shows full device enrichment.
      // Pull jump info from the device's session so SNMP queries route
      // through the configured bastion when the device sits behind one.
      const deviceSession = tab.deviceSessionId ? chipSessionsById.get(tab.deviceSessionId) : undefined;
      // Sessions are authoritative for SNMP IPs: if this device's name
      // matches a session whose hostname we've seen, use that session's
      // host even if the topology stored a stale CDP loopback IP.
      const resolvedHost = resolveSnmpHost(tab.deviceName, tab.deviceHost, deviceEnrichments, chipSessionsById);
      return (
        <DeviceDetailTab
          deviceName={tab.deviceName}
          device={tab.deviceData}
          sessionId={tab.deviceSessionId}
          host={resolvedHost}
          profileId={tab.deviceProfileId || profiles[0]?.id}
          jumpHostId={deviceSession?.jump_host_id ?? null}
          jumpSessionId={deviceSession?.jump_session_id ?? null}
          deviceId={tab.deviceId}
          enrichment={tab.deviceSessionId ? (() => {
            // Look up enrichment by matching sessionId field to tab's deviceSessionId
            for (const enrichment of deviceEnrichments.values()) {
              if (enrichment.sessionId === tab.deviceSessionId) return enrichment;
            }
            // Also try direct key lookup (enrichment may be keyed by sessionId)
            return deviceEnrichments.get(tab.deviceSessionId);
          })() : undefined}
          onOpenTerminal={tab.deviceSessionId ? () => {
            // Open terminal for the device's session
            const existingTerminal = tabs.find(t => isTerminalTab(t) && t.sessionId === tab.deviceSessionId)
            if (existingTerminal) {
              setActiveTabId(existingTerminal.id)
            } else {
              // Create new terminal tab - find session first
              listSessions().then(sessions => {
                const session = sessions.find(s => s.id === tab.deviceSessionId)
                if (session) {
                  const newId = `ssh-${session.id}-${Date.now()}`
                  const { fontSize, fontFamily, terminalTheme, scrollbackLines, autoReconnect, reconnectDelay } = getEffectiveFontSettings(session)
                  const newTab: Tab = {
                    id: newId,
                    type: 'terminal',
                    title: session.name || session.host,
                    sessionId: session.id,
                    profileId: session.profile_id,
                    cliFlavor: (session.cli_flavor as Tab['cliFlavor']) || 'auto',
                    terminalTheme,
                    fontSize,
                    fontFamily,
                    scrollbackLines,
                    autoReconnect,
                    reconnectDelay,
                    color: session.color || undefined,
                    status: 'connecting',
                  }
                  setTabs(prev => [...prev, newTab])
                  setActiveTabId(newId)
                }
              })
            }
          } : undefined}
        />
      )
    } else if (tab.type === 'link-detail' && tab.connectionId) {
      // Link detail tab - shows side-by-side interface comparison.
      // Same session-IP-authoritative override as DeviceDetailTab: if the
      // source or target name matches a session whose hostname we've seen,
      // that session's host wins over CDP's potentially-loopback IP.
      const resolvedSourceHost = resolveSnmpHost(tab.sourceDeviceName, tab.sourceHost, deviceEnrichments, chipSessionsById);
      const resolvedTargetHost = resolveSnmpHost(tab.targetDeviceName, tab.targetHost, deviceEnrichments, chipSessionsById);
      return (
        <LinkDetailTab
          connectionId={tab.connectionId}
          sourceDeviceName={tab.sourceDeviceName || 'Unknown'}
          targetDeviceName={tab.targetDeviceName || 'Unknown'}
          linkEnrichment={getLinkEnrichment(tab.connectionId)}
          sourceHost={resolvedSourceHost}
          targetHost={resolvedTargetHost}
          profileId={tab.deviceProfileId || profiles[0]?.id}
          sourceInterfaceName={tab.sourceInterfaceName}
          targetInterfaceName={tab.targetInterfaceName}
        />
      )
    } else if (tab.type === 'sftp-editor' && tab.sftpConnectionId && tab.sftpFilePath) {
      return (
        <SftpEditorTab
          tabId={tab.id}
          connectionId={tab.sftpConnectionId}
          filePath={tab.sftpFilePath}
          fileName={tab.sftpFileName || ''}
          deviceName={tab.sftpDeviceName || ''}
          onDirtyChange={(dirty) => {
            setTabs(prev => prev.map(t =>
              t.id === tab.id
                ? {
                    ...t,
                    sftpDirty: dirty,
                    title: dirty
                      ? `SFTP: ${tab.sftpDeviceName}:${tab.sftpFileName} *`
                      : `SFTP: ${tab.sftpDeviceName}:${tab.sftpFileName}`,
                  }
                : t
            ))
          }}
        />
      )
    } else if (isNsoTab(tab) && tab.nsoSourceId) {
      return (
        <NsoWorkspace
          sourceId={tab.nsoSourceId}
          focus={tab.nsoFocus}
          onTitleChange={(title) => {
            setTabs(prev => prev.map(t => t.id === tab.id && t.title !== title ? { ...t, title } : t))
          }}
          onSourceChange={(nextId, section) => {
            // One tab per server, side by side: open (or go to) that server's
            // tab in the same section; this one stays open.
            void handleOpenNsoTab(nextId, { section })
          }}
        />
      )
    } else if (isMopTab(tab)) {
      return (
        <MopWorkspace
          tabId={tab.id}
          planId={tab.mopPlanId}
          executionId={tab.mopExecutionId}
          onTitleChange={(title) => {
            setTabs(prev => prev.map(t => t.id === tab.id ? { ...t, title } : t))
          }}
          onDelete={() => closeTab(tab.id)}
          onOpenDocument={handleOpenDocument}
        />
      )
    } else if (isScriptTab(tab) && tab.scriptData) {
      return (
        <ScriptEditor
          ref={(handle) => {
            if (handle) {
              scriptEditorRefs.current.set(tab.id, handle)
            } else {
              scriptEditorRefs.current.delete(tab.id)
            }
          }}
          tabId={tab.id}
          script={tab.scriptData}
          onSave={(updatedScript) => {
            setTabs(prev => prev.map(t =>
              t.id === tab.id
                ? { ...t, title: updatedScript.name, scriptId: updatedScript.id, scriptData: updatedScript }
                : t
            ))
          }}
        />
      )
    } else if (isSettingsTab(tab)) {
      return (
        <div className="settings-tab-content">
          <SettingsPanel initialTab={settingsInitialTab} initialTabRequest={settingsTabRequest} featureTabs={featureTabs} />
        </div>
      )
    } else if (tab.type === 'api-request' && tab.apiRequestInit) {
      return (
        <ApiRequestTab
          tabId={tab.id}
          init={tab.apiRequestInit}
          onDirtyChange={(dirty) => {
            setTabs(prev => prev.map(t => {
              if (t.id !== tab.id || t.apiRequestDirty === dirty) return t
              const name = t.apiRequestInit?.action?.name ?? 'New Request'
              return { ...t, apiRequestDirty: dirty, title: dirty ? `${name} *` : name }
            }))
          }}
          onSaved={(action) => {
            setTabs(prev => prev.map(t =>
              t.id === tab.id
                ? { ...t, title: action.name, apiRequestActionId: action.id, apiRequestInit: { ...t.apiRequestInit, action }, apiRequestDirty: false }
                : t
            ))
          }}
        />
      )
    } else if (tab.type === 'api-response' && tab.apiResponseData) {
      return (
        <ApiResponseTab
          title={tab.apiResponseTitle}
          data={tab.apiResponseData}
          statusCode={tab.apiResponseStatus}
          durationMs={tab.apiResponseDurationMs}
        />
      )
    } else if (tab.type === 'incident-detail') {
      return (
        <IncidentDetailTab
          incidentId={tab.incidentId}
          onOpenAlertTab={handleOpenAlertTab}
          onClose={() => closeTab(tab.id)}
          onTitleChange={(title) => setTabs(prev => prev.map(t => t.id === tab.id ? { ...t, title } : t))}
          onCreated={(id, title) => updateTabFields(tab.id, { incidentId: id, title })}
        />
      )
    } else if (tab.type === 'alert-detail') {
      return (
        <AlertDetailTab
          alertId={tab.alertId!}
          onOpenIncidentTab={(id) => handleOpenIncidentTab(id)}
          onTitleChange={(title) => setTabs(prev => prev.map(t => t.id === tab.id ? { ...t, title } : t))}
        />
      )
    } else if (tab.type === 'workspace' && tab.workspaceConfig) {
      return (
        <WorkspaceTab
          config={tab.workspaceConfig}
          isActive={tab.id === activeTabId}
          tabId={tab.id}
        />
      )
    } else if (tab.type === 'scratchpad') {
      return (
        <ScratchpadTab
          initialContent={tab.scratchpadInitialContent ?? ''}
          activeWorkspace={activeWsConfig}
          onClose={() => closeTerminal(tab.id)}
        />
      )
    } else if (tab.type === 'backup-history') {
      return (
        <BackupHistoryTab
          deviceId={tab.backupDeviceId!}
          deviceName={tab.deviceName || 'Device'}
          onAskAI={(question, context) => {
            // Open AI panel with the question pre-filled. Attach the config +
            // operator-notes context so the assistant can reason about the
            // exact backup the user selected (not just the question text).
            if (aiPanelCollapsed) setAiPanelCollapsed(false)
            const content = context ? `${question}\n\n---\n${context}` : question
            setAiPanelInitialMessages([{ id: `msg_${Date.now()}`, type: 'user', content, timestamp: new Date() }])
          }}
        />
      )
    } else {
      return (
        <div className="document-tab-content">
          <div className="document-tab-placeholder">
            <span className="document-tab-placeholder-icon">
              {getDocumentIcon(tab.documentCategory)}
            </span>
            <h2>Loading...</h2>
            <p>Loading document content...</p>
          </div>
        </div>
      )
    }
  }, [closeTerminal, closeTab, handleTerminalAIAction, handleTerminalAIFloatingChat, handleTerminalForceClick, updateTerminalStatus, updateTabSessionId, broadcast, registerListener, handleVisualizeTraceroute, handleTopologyDeviceDoubleClick, handleDeviceContextMenu, handleAIDiscover, handleSaveTopology, handleOpenDeviceDetailTab, handleOpenLinkDetailTab, handleSaveDeviceToDocs, handleSaveLinkToDocs, documentCache, handleDocumentSave, handleDocumentModified, tabs, topologyRefreshKeys, deviceEnrichments, getLinkEnrichment, profiles, isTroubleshootingActive, isTroubleshootingCapturing, handleTroubleshootingCapture, aiOverlordActive, settingsInitialTab, settingsTabRequest])

  // ── CommandRegistry: keep ActiveContext in sync with React state ──
  // Tracks active tab type + connection status + sidebar view + enterprise
  // mode so registered Commands can gate themselves via `when` predicates.
  // Runs whenever any of these inputs change; the store does its own
  // shallow-equality check before notifying subscribers, so a no-op
  // setContext call is cheap.
  useEffect(() => {
    const activeTab = tabs.find(t => t.id === activeTabId)
    const next: ActiveContext = {
      activeTabType: (activeTab?.type ?? null) as ActiveContext['activeTabType'],
      activeTabId: activeTabId ?? null,
      terminalStatus: activeTab?.type === 'terminal'
        ? (activeTab.status as ActiveContext['terminalStatus']) ?? null
        : null,
      activeSshSession: activeTab?.type === 'terminal' && activeTab.status === 'connected'
        && !!activeTab.sessionId && (activeTab.protocol ?? 'ssh') === 'ssh',
      // Per-tab dirty state isn't tracked in App.tsx yet — surfaces that
      // own dirty state (DocumentTabEditor, MopWorkspace, ScriptEditor)
      // will overwrite this via setContext when they mount/update.
      isDirty: false,
      activeSidebarView: activeView,
      // Sessions panel selection (drives e.g. session.connect-selected).
      // Other sidebar panels with their own selection state will need to
      // push to ActiveContext directly when their commands depend on it.
      selectionCount: selectedSessionIds.length,
      isEnterprise,
      // MopWorkspace re-publishes its execution flags via
      // useMopCommandBridge whenever its tab is the active one.
      mop: null,
    }
    useActiveContextStore.getState().setContext(next)
  }, [activeTabId, tabs, activeView, isEnterprise, selectedSessionIds])

  // Sidebar views, gated once and rendered either as the activity bar
  // (Windows/Linux) or as the macOS source list (SidebarSections).
  const nsoPanelEnabled = nsoOn
  const navItems: SidebarNavItem<ViewType>[] = [
    ...(showSessionsTab ? [{ id: 'sessions' as ViewType, label: 'Sessions', icon: Icons.sessions, testId: 'nav-sessions' }] : []),
    ...(canTopology ? [{ id: 'topology' as ViewType, label: 'Network Topology', icon: Icons.topology, testId: 'nav-topology' }] : []),
    ...(canDocs ? [{ id: 'docs' as ViewType, label: 'Documents', icon: Icons.docs, testId: 'nav-docs' }] : []),
    ...(canChanges && showChangesTab ? [{ id: 'changes' as ViewType, label: 'Changes', icon: Icons.changes, testId: 'nav-changes' }] : []),
    ...(canAgents && showAgentsTab ? [{ id: 'agents' as ViewType, label: 'Agents', icon: Icons.agents, testId: 'nav-agents' }] : []),
    ...(nsoPanelEnabled ? [{
      id: 'nso-services' as ViewType,
      label: 'NSO Services',
      testId: 'nav-nso-services',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="24" height="24">
          <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" strokeLinejoin="round" />
          <path d="M4 7.5L12 12l8-4.5M12 12v9" strokeLinejoin="round" />
        </svg>
      ),
    }] : []),
    ...allPluginPanels.map((pp) => ({
      id: `plugin:${pp.pluginName}:${pp.panel.id}` as ViewType,
      label: pp.panel.label,
      icon: pp.panel.icon && pluginIconMap[pp.panel.icon] ? pluginIconMap[pp.panel.icon] : defaultPluginIcon,
    })),
    ...(sftpConnectionCount > 0 ? [{
      id: 'sftp' as ViewType,
      label: `SFTP Browser (${sftpConnectionCount})`,
      icon: (
        <svg viewBox="0 0 16 16" fill="currentColor" width="24" height="24">
          <path d="M14.5 3H7.71l-.85-.85A.5.5 0 006.5 2h-5a.5.5 0 00-.5.5v11a.5.5 0 00.5.5h13a.5.5 0 00.5-.5v-10a.5.5 0 00-.5-.5z" />
        </svg>
      ),
    }] : []),
    /* M1: the Workspaces panel's entire backing surface is agent-only
       — the Controller serves no /workspace routes (git ops, local
       file ops), so in enterprise this panel loads and every call
       fails. Every other item here is already guarded (showSessionsTab,
       canTopology, canDocs, canChanges, canAgents,
       sftpConnectionCount); the matching Settings tab IS gated the same
       way at SettingsPanel.tsx:534. */
    ...(!isEnterprise && viewAvailable('workspaces', featureIsOn) ? [{
      id: 'workspaces' as ViewType,
      label: 'Workspaces',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="24" height="24">
          <path d="M3 7V17C3 18.1046 3.89543 19 5 19H19C20.1046 19 21 18.1046 21 17V9C21 7.89543 20.1046 7 19 7H13L11 5H5C3.89543 5 3 5.89543 3 7Z" />
          <path d="M12 11V17M9 14H15" strokeLinecap="round" />
        </svg>
      ),
    }] : []),
  ]
  const settingsLabel = `Settings (${formatShortcut(keyboard.getBinding('settings'))})`
  const sidebarPinButton = (
    <Tooltip label={sidebarPinned ? 'Unpin sidebar (auto-collapse)' : 'Pin sidebar (stay open)'}><button aria-label={sidebarPinned ? 'Unpin sidebar (auto-collapse)' : 'Pin sidebar (stay open)'}
      className={`sidebar-pin-btn ${sidebarPinned ? 'pinned' : ''}`}
      onClick={() => {
        // P1-2: persist via savePanelSettings so the value
        // survives reload. Previously only local state flipped,
        // and reload restored the old setting from disk.
        const next = !sidebarPinned
        setSidebarPinned(next)
        savePanelSettings({ ...loadPanelSettings(), leftSidebarPinned: next })
      }}
    >
      {sidebarPinned ? Icons.pin : Icons.pinOff}
    </button></Tooltip>
  )
  // The browser build has no title bar or app menu (lib/nativeWindow).
  const hasDesktopChrome = desktopChrome()
  // The macOS source list leaves Settings to the app menu (⌘,), as native
  // macOS apps do. The browser build has no app menu, so it keeps the
  // activity bar and its always-present Settings button.
  const useMacSourceList = hasDesktopChrome && platform === 'macos' && appSettings['ui.macSourceList']

  const splitMenuItems = (tabId: string): MenuItem[] => {
    const index = splitTabs.indexOf(tabId)
    const addable = tabs.filter(t => t.type === 'terminal' && !splitTabs.includes(t.id))
    const allMultiSend = splitTabs.every(id => isMultiSendEnabled(id))
    const swap = (from: number, to: number) => setSplitTabs(prev => {
      const next = [...prev]
      ;[next[from], next[to]] = [next[to], next[from]]
      return next
    })
    const items: MenuItem[] = []
    if (index > 0) items.push({ id: 'split-move-up', label: 'Move Up', action: () => swap(index, index - 1) })
    if (index < splitTabs.length - 1) items.push({ id: 'split-move-down', label: 'Move Down', action: () => swap(index, index + 1) })
    items.push(
      { id: 'split-remove', label: 'Remove from Split', action: () => setSplitTabs(prev => prev.filter(id => id !== tabId)) },
      { id: 'split-close-tab', label: 'Close Tab', action: () => closeTerminal(tabId) },
      { id: 'split-divider', label: '', divider: true, action: () => {} },
    )
    if (addable.length > 0 && splitTabs.length < 4) {
      items.push({
        id: 'split-add',
        label: 'Add Tab to Split',
        action: () => {},
        submenu: addable.map(tab => ({
          id: `split-add-${tab.id}`,
          label: tab.title,
          action: () => setSplitTabs(prev => [...prev, tab.id].slice(0, 4)),
        })),
      })
    }
    // Saved layouts and discovery from saved sessions need the local agent
    // (the Controller has no /layouts and its tabs carry no saved session).
    if (!isEnterprise) {
      items.push({ id: 'split-save-layout', label: 'Save as Layout', action: () => { void handleSaveSplitAsLayout() } })
    }
    items.push({ id: 'split-create-group', label: 'Create Group from Split', action: () => handleCreateGroupFromSplit() })
    if (!isEnterprise) {
      items.push({ id: 'split-group-discover', label: 'Create Group & Discover Topology', action: () => { void handleCreateGroupAndDiscover() } })
    }
    items.push(
      {
        id: 'split-multi-send',
        label: allMultiSend ? 'Disable Multi-Send on All' : 'Enable Multi-Send on All',
        action: () => splitTabs.forEach(id => {
          if (isMultiSendEnabled(id) === allMultiSend) toggleMultiSend(id)
        }),
      },
      { id: 'split-exit', label: 'Exit Split View', danger: true, action: () => setSplitTabs([]) },
      {
        id: 'split-close-all',
        label: 'Close All & Exit',
        danger: true,
        action: () => {
          const tabsToClose = [...splitTabs]
          setSplitTabs([])
          tabsToClose.forEach(id => closeTerminal(id))
        },
      },
    )
    return items
  }


  return (
    <div className="app" onContextMenu={handleGlobalContextMenu}>
        {/* CommandRegistry ↔ native menu bridge. Mounted at the root so
            it stays alive for the whole session. Doesn't render anything. */}
        <MenuBridge />
        {/* The title bar only makes sense inside the desktop window; the
            browser build (controller /terminal/) keeps the space. Command
            palette, sidebar and AI panel remain reachable via shortcuts. */}
        {hasDesktopChrome && (
        <TopBar
          platform={platform}
          onOpenCommandCenter={() => setCommandPaletteOpen(true)}
          onOpenClipboardHistory={() => setClipHistoryOpen(true)}
          menuSlot={platform === 'macos' ? undefined : <MenuBar />}
        />
        )}
        <div className="app-body" data-testid="app-body">
        {!useMacSourceList && (
        <div className="activity-bar" data-testid="activity-bar">
          <div className="activity-bar-top">
            {navItems.map(item => (
              <Tooltip key={item.id} label={item.label}><button
                className={`activity-bar-item ${activeView === item.id ? 'active' : ''}`}
                onClick={() => handleActivityClick(item.id)}
                aria-label={item.label}
                aria-pressed={activeView === item.id}
                data-testid={item.testId}
              >
                {item.icon}
              </button></Tooltip>
            ))}
          </div>
          <div className="activity-bar-bottom">
            <Tooltip label={settingsLabel}><button
              className="activity-bar-item"
              onClick={() => openSettingsTab()}
              aria-label={settingsLabel} data-testid="nav-settings"
            >
              {Icons.settings}
            </button></Tooltip>
          </div>
        </div>
        )}

        {useMacSourceList && !sidebarOpen && (
          <PanelTabRail items={navItems} activeId={activeView} onOpen={handleActivityClick} />
        )}

        {/* Sidebar */}
        <div
          className={`sidebar ${!sidebarOpen ? 'collapsed' : ''} ${sidebarOverlay ? 'overlay' : ''} ${useMacSourceList ? 'with-source-list' : ''}`}
          style={{ width: sidebarOpen ? sidebarWidth : 0 }}
        >
          {useMacSourceList ? (
            <SidebarSections
              items={navItems}
              activeId={activeView}
              onSelect={(view) => { if (view !== activeView) handleActivityClick(view) }}
              trailing={sidebarPinButton}
            />
          ) : (
          <div className="sidebar-header">
            <span>{getSidebarTitle()}</span>
            <span className="sidebar-header-extras" ref={sidebarHeaderExtrasRef} />
            {sidebarPinButton}
          </div>
          )}
          {/* macOS: panels' header controls get their own row (hidden while empty). */}
          {useMacSourceList && <span className="sidebar-header-extras sidebar-extras-row" ref={sidebarHeaderExtrasRef} />}
          <div className="sidebar-content">
            {activeView === 'sessions' && !isEnterprise && (
              <SessionPanel
                onConnect={handleSSHConnect}
                onQuickConnectHost={(host) => { setQuickConnectInitialHost(host); setQuickConnectOpen(true) }}
                onOpenConsole={handleOpenConsole}
                onOpenLocalShell={createTerminal}
                onBulkConnect={handleBulkConnect}
                onDisconnect={(sessionIds) => {
                  const ids = new Set(sessionIds);
                  // Close every connected terminal tab whose session matches.
                  tabs
                    .filter(t => isTerminalTab(t) && t.status === 'connected' && t.sessionId && ids.has(t.sessionId))
                    .forEach(t => closeTab(t.id, true));
                }}
                connectedSessionIds={
                  new Set(
                    tabs
                      .filter(t => isTerminalTab(t) && t.status === 'connected' && t.sessionId)
                      .map(t => t.sessionId!),
                  )
                }
                onSelectionChange={handleSelectionChange}
                onSessionUpdated={handleSessionUpdated}
                externalSessionUpdate={externalSessionUpdate}
                liveGroupId={liveGroupId}
                groupsRefreshKey={groupsRefreshKey}
                onLaunchGroup={handleLaunchGroup}
                onSaveCurrentAsGroup={handleSaveCurrentAsGroup}
                onTabDroppedOnGroup={handleTabDroppedOnGroup}
                onDiscoverTopology={handleDiscoverTopologyForSavedGroup}
                onOpenTopology={handleOpenTopologyTab}
                getTabTitle={getTabTitleForChip}
                onOpenRemoteWindow={async (sessionId) => {
                  setRemoteWindowDeploying(true)
                  try {
                    const { deployRemoteAgent, ensureRemoteCertTrusted, remoteWindowParams } = await import('./api/remoteAgent')
                    const result = await deployRemoteAgent(sessionId)
                    await ensureRemoteCertTrusted(result)
                    const { invoke } = await import('@tauri-apps/api/core')
                    await invoke('open_new_window', { urlParams: remoteWindowParams(result) })
                  } catch (err) {
                    console.error('[App] Failed to open remote window:', err)
                    showToast('Failed to open remote window: ' + getErrorMessage(err, String(err)), 'error')
                  } finally {
                    setRemoteWindowDeploying(false)
                  }
                }}
              />
            )}
            {activeView === 'sessions' && isEnterprise && (
              <EnterpriseDevicePanel
                onDeviceConnect={handleDeviceConnect}
                onDeviceQuickConnect={handleDeviceQuickConnect}
                onViewLatestBackup={(device) => openBackupHistoryTab(device.id, device.name)}
                onOpenBackupHistory={(device) => openBackupHistoryTab(device.id, device.name)}
                headerTarget={sidebarHeaderExtrasRef.current}
              />
            )}
            {activeView === 'topology' && canTopology && (
              <TopologyPanel
                selectedDeviceId={selectedDeviceId}
                onDeviceSelect={handleTopologyDeviceSelect}
                onDeviceConnect={handleOpenDeviceTerminal}
                onOpenTopology={handleOpenTopology}
                onOpenTracerouteTopology={handleOpenTracerouteTopology}
                onStartDiscovery={handleStartDiscoveryFromPanel}
                connectedSessionIds={connectedSessionIds}
              />
            )}
            {activeView === 'docs' && canDocs && (
              <DocsPanel
                onOpenDocument={handleOpenDocument}
                onDocumentsDeleted={handleDocumentsDeleted}
                onDocumentRenamed={handleDocumentRenamed}
                initialCategory={docsFocusCategory ?? undefined}
              />
            )}
            {activeView === 'changes' && canChanges && (
              <ChangesPanel onOpenMopTab={handleOpenMopTab} />
            )}
            {canAgents && activeView === 'agents' && (
              <AgentsPanel onOpenAgentRun={handleOpenAgentRunTab} />
            )}
            {/* M1: the panel itself. Its backing surface (F2 git ops, F3 local
                file ops) does not exist on the Controller, so in enterprise it
                rendered and every call failed. Entry points are gated above, so
                this guard should never be the one that fires — it is here so a
                path I have not found cannot resurrect the broken panel. */}
            {activeView === 'nso-services' && nsoPanelEnabled && <NsoServicesPanel />}
            {activeView === 'workspaces' && !isEnterprise && viewAvailable('workspaces', featureIsOn) && (
              <WorkspacesPanel
                onOpenWorkspace={openWorkspaceTab}
                onNewWorkspace={() => setShowNewWorkspace(true)}
                openWorkspaceIds={new Set(tabs.filter(t => t.type === 'workspace' && t.workspaceConfig).map(t => t.workspaceConfig!.id))}
                onCloseWorkspace={(id) => {
                  // Close the open workspace tab WITHOUT touching the saved
                  // config (delete on a separate path).
                  tabs
                    .filter(t => t.type === 'workspace' && t.workspaceConfig?.id === id)
                    .forEach(t => closeTab(t.id, true));
                }}
                onOpenScript={handleOpenScript}
                onNewScript={handleNewScript}
                onAIGenerate={() => setAiScriptGeneratorOpen(true)}
                onOpenApiRequest={handleOpenApiRequestTab}
                onApiRunResult={handleOpenApiResponseTab}
              />
            )}
            {activeView === 'sftp' && canSftp && (
              <SftpPanel onOpenFile={handleSftpOpenFile} />
            )}
            {activeView === 'plugin:incidents:incident-list' && (
              <IncidentsPanel onOpenIncidentTab={handleOpenIncidentTab} />
            )}
            {activeView === 'plugin:alerts:alert-list' && (
              <AlertsPanel onOpenAlertTab={handleOpenAlertTab} />
            )}
            {activeView === 'plugin:profiling-agents:profiling-agents-list' && !profilingChatAgent && (
              <ProfilingAgentsPanel
                onOpenChat={(id, name) => setProfilingChatAgent({ id, name })}
                adminUiBaseUrl={isEnterprise ? getClient().baseUrl : null}
              />
            )}
            {activeView === 'plugin:profiling-agents:profiling-agents-list' && profilingChatAgent && (
              <ProfilingAgentChat
                agentId={profilingChatAgent.id}
                agentName={profilingChatAgent.name}
                onBack={() => setProfilingChatAgent(null)}
              />
            )}
            {pluginPanels.map((pp) => {
              const viewId = `plugin:${pp.pluginName}:${pp.panel.id}`
              return activeView === viewId ? (
                <PluginPanel
                  key={viewId}
                  pluginName={pp.pluginName}
                  panelId={pp.panel.id}
                  label={pp.panel.label}
                  dataEndpoint={pp.panel.data_endpoint}
                  columns={pp.panel.columns}
                  actions={pp.panel.actions}
                  refreshIntervalSeconds={pp.panel.refresh_interval_seconds}
                />
              ) : null
            })}
          </div>
          {/* Resize handle */}
          {sidebarOpen && (
            <div
              className="sidebar-resize-handle"
              onMouseDown={startResizing}
            />
          )}
        </div>

        {/* Main Area - Always shows tabs (terminals, documents, topologies) */}
        <div className="main-area" data-testid="main-area" onClick={handleMainAreaClick}>
          {/* Tab Bar */}
              {tabs.length > 0 && (
                <div className="tab-bar" data-testid="tab-bar">
                  {/* Combined split tab when split view is active */}
                  {splitTabs.length >= 2 && (() => {
                    const splitTabObjects = splitTabs.map(id => tabs.find(t => t.id === id)).filter((t): t is Tab => t !== undefined)
                    const combinedTitle = splitTabObjects.map(t => t.title).join(' | ')
                    const isSplitActive = splitTabs.includes(activeTabId || '')
                    return (
                      <div
                        key="split-combined-tab"
                        role="button"
                        tabIndex={0}
                        className={`tab tab-type-split tab-split-combined ${isSplitActive ? 'active' : ''}`}
                        onClick={() => {
                          // Click on combined tab makes the first split tab active
                          if (splitTabs.length > 0) {
                            setActiveTabId(splitTabs[0])
                          }
                        }}
                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setActiveTabId(splitTabs[0]) }}
                        onContextMenu={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          // Use the first split tab for context menu (or could show split-wide menu)
                          setSplitContextMenuPosition({ x: e.clientX, y: e.clientY })
                          setSplitContextMenuTabId(splitTabs[0])
                        }}
                      >
                        <Tooltip label="Split View"><span className="tab-icon tab-icon-split" role="img" aria-label="Split View">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="14" height="14">
                            <rect x="3" y="3" width="18" height="18" rx="2" />
                            <line x1="12" y1="3" x2="12" y2="21" />
                          </svg>
                        </span></Tooltip>
                        <span className="tab-status-indicator" />
                        <span className="tab-title">{combinedTitle}</span>
                        <Tooltip label="Exit split view"><button aria-label="Exit split view"
                          className="tab-close"
                          onClick={(e) => {
                            e.stopPropagation()
                            // Exit split view - revert to first tab only
                            setSplitTabs([])
                            if (splitTabs.length > 0) {
                              setActiveTabId(splitTabs[0])
                            }
                          }}
                        >
                          ×
                        </button></Tooltip>
                      </div>
                    )
                  })()}
                  {/* Regular tabs (hide tabs that are in split view) */}
                  {tabs.filter(tab => !splitTabs.includes(tab.id)).map(tab => (
                    <div
                      key={tab.id}
                      role="button"
                      tabIndex={0}
                      data-tab-id={tab.id}
                      title={tab.type === 'ai-chat' ? (tab.chatPrompt || 'New chat — send a message to start') : tab.title}
                      className={`tab tab-type-${tab.type} tab-status-${tab.status} ${activeTabId === tab.id ? 'active' : ''} ${isTabSelected(tab.id) ? 'tab-selected' : ''} ${draggingTabId === tab.id ? 'dragging' : ''} ${tabReorderDropTarget?.tabId === tab.id ? `tab-reorder-${tabReorderDropTarget.side}` : ''} ${tab.sessionId && sharedSessions.has(tab.sessionId) ? 'tab-sharing' : ''}`}
                      onClick={(e) => {
                        // Don't trigger click if we were dragging
                        if (draggingTabId) return
                        if (e.shiftKey) {
                          rangeSelectTab(tab.id, tabs.map(t => t.id))
                        } else if (e.metaKey || e.ctrlKey) {
                          toggleTabSelection(tab.id, true)
                        } else {
                          toggleTabSelection(tab.id, false)
                          setActiveTabId(tab.id)
                        }
                      }}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setActiveTabId(tab.id) }}
                      onContextMenu={(e) => handleTabContextMenu(e, tab.id)}
                      onPointerDown={(e) => handleTabPointerDown(e, tab.id)}
                      style={tab.color ? { '--tab-color': tab.color } as React.CSSProperties : undefined}
                    >
                      {/* Tab icon - terminal, document, topology, or mop based on type */}
                      {isConsoleTab(tab) ? (
                        <Tooltip label="Console (out-of-band)"><span className="tab-icon tab-icon-console" role="img" aria-label="Console (out-of-band)">
                          <ConsoleIcon size={14} strokeWidth={1.5} />
                        </span></Tooltip>
                      ) : isTerminalTab(tab) ? (
                        <Tooltip label="Terminal"><span className="tab-icon tab-icon-terminal" role="img" aria-label="Terminal">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="14" height="14">
                            <polyline points="4 17 10 11 4 5" />
                            <line x1="12" y1="19" x2="20" y2="19" />
                          </svg>
                        </span></Tooltip>
                      ) : isTopologyTab(tab) ? (
                        <Tooltip label="Topology"><span className="tab-icon tab-icon-topology" role="img" aria-label="Topology">
                          {Icons.topologyTab}
                        </span></Tooltip>
                      ) : isMopTab(tab) ? (
                        <Tooltip label="MOP Workspace"><span className="tab-icon tab-icon-mop" role="img" aria-label="MOP Workspace">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="14" height="14">
                            <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2" />
                            <rect x="9" y="3" width="6" height="4" rx="1" />
                            <line x1="9" y1="12" x2="15" y2="12" />
                            <line x1="9" y1="16" x2="13" y2="16" />
                          </svg>
                        </span></Tooltip>
                      ) : isScriptTab(tab) ? (
                        <Tooltip label="Script"><span className="tab-icon tab-icon-script" role="img" aria-label="Script">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="14" height="14">
                            <polyline points="16 18 22 12 16 6" />
                            <polyline points="8 6 2 12 8 18" />
                            <line x1="14" y1="4" x2="10" y2="20" />
                          </svg>
                        </span></Tooltip>
                      ) : tab.type === 'workspace' ? (
                        <Tooltip label="Workspace"><span className="tab-icon tab-icon-workspace" role="img" aria-label="Workspace">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="14" height="14">
                            <path d="M3 7V17C3 18.1 3.9 19 5 19H19C20.1 19 21 18.1 21 17V9C21 7.9 20.1 7 19 7H13L11 5H5C3.9 5 3 5.9 3 7Z" />
                          </svg>
                        </span></Tooltip>
                      ) : isSettingsTab(tab) ? (
                        <Tooltip label="Settings"><span className="tab-icon tab-icon-settings" role="img" aria-label="Settings">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="14" height="14">
                            <circle cx="12" cy="12" r="3"/>
                            <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-2 2 2 2 0 01-2-2v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83 0 2 2 0 010-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 01-2-2 2 2 0 012-2h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 010-2.83 2 2 0 012.83 0l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 012-2 2 2 0 012 2v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 0 2 2 0 010 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 012 2 2 2 0 01-2 2h-.09a1.65 1.65 0 00-1.51 1z"/>
                          </svg>
                        </span></Tooltip>
                      ) : (
                        <Tooltip label={tab.documentCategory || 'Document'}><span className="tab-icon tab-icon-document">
                          {getDocumentIcon(tab.documentCategory)}
                        </span></Tooltip>
                      )}
                      {/* Status indicator dot */}
                      <span className="tab-status-indicator" />
                      {/* Multi-send indicator for terminal tabs */}
                      {isTerminalTab(tab) && isMultiSendEnabled(tab.id) && (
                        <Tooltip label="Multi-send enabled"><span className="tab-multisend-indicator" role="img" aria-label="Multi-send enabled">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="12" height="12">
                            <path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71" />
                            <path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71" />
                          </svg>
                        </span></Tooltip>
                      )}
                      {/* Share indicator for terminal tabs — click to manage/stop sharing */}
                      {isTerminalTab(tab) && tab.sessionId && sharedSessions.has(tab.sessionId) && (
                        <Tooltip label="Sharing — click to manage"><span
                          className="tab-share-indicator tab-share-indicator-active"
                          onClick={(e) => { e.stopPropagation(); setShareSessionTabId(tab.id) }}
                        >
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="12" height="12">
                            <circle cx="18" cy="5" r="3" />
                            <circle cx="6" cy="12" r="3" />
                            <circle cx="18" cy="19" r="3" />
                            <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                            <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                          </svg>
                        </span></Tooltip>
                      )}
                      {/* Viewer count badge for shared sessions */}
                      {isTerminalTab(tab) && tab.sessionId && (() => {
                        const share = sharedSessions.get(tab.sessionId!)
                        return share && share.viewerCount > 0 ? (
                          <Tooltip label={`${share.viewerCount} viewer${share.viewerCount !== 1 ? 's' : ''}`}><span className="tab-share-viewers">
                            {share.viewerCount}
                          </span></Tooltip>
                        ) : null
                      })()}
                      <span className="tab-title">{tab.title}</span>
                      <Tooltip label="Close Tab" shortcut={keyboard.getBinding('closeTab')}><button
                        className="tab-close"
                        aria-label="Close Tab"
                        onClick={(e) => {
                          e.stopPropagation()
                          closeTerminal(tab.id)
                        }}
                      >
                        ×
                      </button></Tooltip>
                    </div>
                  ))}
                  <Tooltip label="New Terminal"><button aria-label="New Terminal" className="tab-add" onClick={createTerminal}>
                    +
                  </button></Tooltip>
                </div>
              )}

              {/* Tab Content Area */}
              <div
                ref={splitContainerRef}
                className={`terminal-area ${isActiveTabInSplit ? 'split-view-mode' : ''} ${isResizingSplit ? 'resizing' : ''}`}
                data-drop-zone={draggingTabId && edgeDropZone ? edgeDropZone : undefined}
              >
                {tabs.length === 0 ? (
                  <div className="welcome">
                    <img src={`${import.meta.env.BASE_URL}logo.png`} alt="NetStacks" className="welcome-logo" />
                    <p className="welcome-hint">Press <kbd>{formatShortcut(keyboard.getBinding('newTerminal'))}</kbd> to open a terminal</p>
                    {!isEnterprise && !isRemoteAgentWindow() && (
                      <p className="welcome-hint welcome-features-hint">
                        More tools are off by default. Turn them on in{' '}
                        <button type="button" className="welcome-link" onClick={() => openSettingsTab('features')}>Settings → Features</button>.
                      </p>
                    )}
                  </div>
                ) : (
                  /* Phase 25: Always render all tabs, use CSS for split view layout */
                  <>
                    {tabs.map(tab => {
                      const splitIndex = splitViewTabs?.findIndex(t => t.id === tab.id) ?? -1
                      const isInSplitView = splitIndex >= 0
                      // Show split view only when active tab is part of the split
                      // Otherwise show only the active non-split tab
                      const isVisible = isActiveTabInSplit ? isInSplitView : (activeTabId === tab.id)

                      // Calculate split pane style based on layout type
                      const calculateSplitStyle = (): React.CSSProperties | undefined => {
                        // Only apply split styles when actively showing split view
                        if (!isInSplitView || !splitViewTabs || !isActiveTabInSplit) return undefined

                        const tabCount = splitViewTabs.length
                        const sizes = splitPaneSizes[splitSizeKey] || []

                        // Base style overrides CSS defaults - must explicitly set all position properties
                        const baseStyle: React.CSSProperties = {
                          position: 'absolute',
                          display: 'flex',
                          flexDirection: 'column',
                          // Reset all position properties to auto (overrides CSS bottom:0, right:0)
                          top: 'auto',
                          left: 'auto',
                          right: 'auto',
                          bottom: 'auto',
                        }

                        // Handle asymmetric layouts for 3 tabs
                        if (tabCount === 3 && splitLayout === '2-top-1-bottom') {
                          // sizes[0] = left/right ratio for top row, sizes[1] = top row height %, sizes[2] = bottom row height %
                          const leftWidth = sizes[0] || 50
                          const topHeight = sizes[1] || 50
                          const bottomHeight = sizes[2] || 50

                          if (splitIndex === 0) {
                            return { ...baseStyle, top: 0, left: 0, width: `${leftWidth}%`, height: `${topHeight}%` }
                          } else if (splitIndex === 1) {
                            return { ...baseStyle, top: 0, left: `${leftWidth}%`, width: `${100 - leftWidth}%`, height: `${topHeight}%` }
                          } else {
                            return { ...baseStyle, top: `${topHeight}%`, left: 0, width: '100%', height: `${bottomHeight}%` }
                          }
                        }

                        if (tabCount === 3 && splitLayout === '1-top-2-bottom') {
                          // sizes[0] = left/right ratio for bottom row, sizes[1] = top row height %, sizes[2] = bottom row height %
                          const leftWidth = sizes[0] || 50
                          const topHeight = sizes[1] || 50
                          const bottomHeight = sizes[2] || 50

                          if (splitIndex === 0) {
                            return { ...baseStyle, top: 0, left: 0, width: '100%', height: `${topHeight}%` }
                          } else if (splitIndex === 1) {
                            return { ...baseStyle, top: `${topHeight}%`, left: 0, width: `${leftWidth}%`, height: `${bottomHeight}%` }
                          } else {
                            return { ...baseStyle, top: `${topHeight}%`, left: `${leftWidth}%`, width: `${100 - leftWidth}%`, height: `${bottomHeight}%` }
                          }
                        }

                        // Handle 4 tabs as 2x2 grid
                        if (tabCount === 4) {
                          // sizes[0] = vertical divider position (left/right), sizes[1] = horizontal divider position (top/bottom)
                          const colWidth = sizes[0] || 50
                          const rowHeight = sizes[1] || 50
                          const row = Math.floor(splitIndex / 2)
                          const col = splitIndex % 2

                          return {
                            ...baseStyle,
                            top: row === 0 ? 0 : `${rowHeight}%`,
                            left: col === 0 ? 0 : `${colWidth}%`,
                            width: col === 0 ? `${colWidth}%` : `${100 - colWidth}%`,
                            height: row === 0 ? `${rowHeight}%` : `${100 - rowHeight}%`,
                          }
                        }

                        // Default: horizontal or vertical layout
                        const paneSize = sizes[splitIndex] || (100 / tabCount)
                        let position = 0
                        for (let i = 0; i < splitIndex; i++) {
                          position += sizes[i] || (100 / tabCount)
                        }

                        const isHorizontal = splitLayout === 'horizontal'
                        if (isHorizontal) {
                          // Horizontal: position left-to-right with explicit height
                          return { ...baseStyle, top: 0, left: `${position}%`, width: `${paneSize}%`, height: '100%' }
                        } else {
                          // Vertical: position top-to-bottom with explicit width
                          return { ...baseStyle, top: `${position}%`, left: 0, width: '100%', height: `${paneSize}%` }
                        }
                      }

                      const splitStyle = calculateSplitStyle()

                      return (
                        <div
                          key={tab.id}
                          data-tab-id={tab.id}
                          className={`terminal-instance ${isVisible ? 'active' : ''} ${isInSplitView ? 'split-pane-tab' : ''} ${draggingSplitTabId === tab.id ? 'dragging' : ''} ${splitDropTargetId === tab.id ? 'drop-target' : ''}`}
                          style={splitStyle}
                        >
                          {/* Split pane header with drag handle (only visible in split view) */}
                          <div
                            className="split-pane-header"
                            style={{ display: isInSplitView ? 'flex' : 'none', cursor: isInSplitView ? 'grab' : undefined }}
                            onPointerDown={isInSplitView ? (e) => handleSplitPanePointerDown(e, tab.id) : undefined}
                            onContextMenu={isInSplitView ? (e) => handleSplitPaneContextMenu(e, tab.id) : undefined}
                          >
                            <span className="split-pane-title">{tab.title}</span>
                            {/* Layout toggle - only show on first pane */}
                            {splitIndex === 0 && splitViewTabs && splitViewTabs.length >= 2 && (
                              <Tooltip label={`Layout: ${splitLayout}${splitViewTabs.length >= 3 ? ' (click to change)' : ''}`}><button
                                className="split-layout-toggle"
                                aria-label={`Split layout: ${splitLayout}`}
                                onClick={() => {
                                  // Cycle through layouts based on tab count
                                  const tabCount = splitViewTabs.length
                                  if (tabCount === 2) {
                                    // Toggle between horizontal and vertical
                                    setSplitLayout(prev => prev === 'horizontal' ? 'vertical' : 'horizontal')
                                  } else if (tabCount === 3) {
                                    // Cycle: horizontal -> vertical -> 2-top-1-bottom -> 1-top-2-bottom
                                    setSplitLayout(prev => {
                                      if (prev === 'horizontal') return 'vertical'
                                      if (prev === 'vertical') return '2-top-1-bottom'
                                      if (prev === '2-top-1-bottom') return '1-top-2-bottom'
                                      return 'horizontal'
                                    })
                                  } else if (tabCount === 4) {
                                    // For 4 tabs, just use grid
                                    setSplitLayout('horizontal')
                                  }
                                }}
                              >
                                {splitLayout === 'horizontal' ? '⬛⬛' :
                                 splitLayout === 'vertical' ? '⬛\n⬛' :
                                 splitLayout === '2-top-1-bottom' ? '⬛⬛\n⬛' : '⬛\n⬛⬛'}
                              </button></Tooltip>
                            )}
                            <Tooltip label="Remove from split view"><button aria-label="Remove from split view"
                              className="split-pane-remove"
                              onClick={() => {
                                // Remove tab from split view (fluid split - no group involved)
                                setSplitTabs(prev => prev.filter(id => id !== tab.id))
                              }}
                            >
                              ×
                            </button></Tooltip>
                          </div>
                          {/* Always use same DOM structure to prevent Terminal remount */}
                          <div className={isInSplitView ? 'split-pane-content' : 'single-pane-content'}>
                            {renderTabContent(tab)}
                          </div>
                        </div>
                      )
                    })}
                    {/* Resize handles between split panes */}
                    {splitViewTabs && splitViewTabs.length >= 2 && (() => {
                      const handles: React.ReactElement[] = []
                      const sizes = splitPaneSizes[splitSizeKey] || []
                      const tabCount = splitViewTabs.length

                      if (tabCount === 2) {
                        // Simple 2-pane layout
                        const isHorizontal = splitLayout === 'horizontal'
                        const size1 = sizes[0] || 50
                        handles.push(
                          <div
                            key="resize-0"
                            className={`split-resize-handle ${isHorizontal ? 'horizontal' : 'vertical'}`}
                            style={isHorizontal ? { left: `${size1}%` } : { top: `${size1}%` }}
                            onMouseDown={(e) => handleSplitResizeStart(e, 0)}
                          />
                        )
                      } else if (tabCount === 3) {
                        const leftWidth = sizes[0] || 50
                        const topHeight = sizes[1] || 50

                        if (splitLayout === '2-top-1-bottom') {
                          // Vertical handle between top panes
                          handles.push(
                            <div
                              key="resize-top"
                              className="split-resize-handle horizontal"
                              style={{ left: `${leftWidth}%`, top: 0, height: `${topHeight}%`, bottom: 'auto' }}
                              onMouseDown={(e) => handleSplitResizeStart(e, 0)}
                            />
                          )
                          // Horizontal handle between top row and bottom
                          handles.push(
                            <div
                              key="resize-row"
                              className="split-resize-handle vertical"
                              style={{ top: `${topHeight}%` }}
                              onMouseDown={(e) => handleSplitResizeStart(e, 1)}
                            />
                          )
                        } else if (splitLayout === '1-top-2-bottom') {
                          // Horizontal handle between top and bottom row
                          handles.push(
                            <div
                              key="resize-row"
                              className="split-resize-handle vertical"
                              style={{ top: `${topHeight}%` }}
                              onMouseDown={(e) => handleSplitResizeStart(e, 0)}
                            />
                          )
                          // Vertical handle between bottom panes
                          handles.push(
                            <div
                              key="resize-bottom"
                              className="split-resize-handle horizontal"
                              style={{ left: `${leftWidth}%`, top: `${topHeight}%`, height: `${100 - topHeight}%`, bottom: 'auto' }}
                              onMouseDown={(e) => handleSplitResizeStart(e, 1)}
                            />
                          )
                        } else {
                          // Linear 3-pane layout - two handles on the split axis
                          const isHorizontal = splitLayout === 'horizontal'
                          const size1 = sizes[0] || 33.33
                          const size2 = sizes[1] || 33.33
                          handles.push(
                            <div
                              key="resize-0"
                              className={`split-resize-handle ${isHorizontal ? 'horizontal' : 'vertical'}`}
                              style={isHorizontal ? { left: `${size1}%` } : { top: `${size1}%` }}
                              onMouseDown={(e) => handleSplitResizeStart(e, 0)}
                            />
                          )
                          handles.push(
                            <div
                              key="resize-1"
                              className={`split-resize-handle ${isHorizontal ? 'horizontal' : 'vertical'}`}
                              style={isHorizontal ? { left: `${size1 + size2}%` } : { top: `${size1 + size2}%` }}
                              onMouseDown={(e) => handleSplitResizeStart(e, 1)}
                            />
                          )
                        }
                      } else if (tabCount === 4) {
                        const colWidth = sizes[0] || 50
                        const rowHeight = sizes[1] || 50
                        // 2x2 grid - center vertical and horizontal handles
                        handles.push(
                          <div
                            key="resize-v"
                            className="split-resize-handle horizontal"
                            style={{ left: `${colWidth}%` }}
                            onMouseDown={(e) => handleSplitResizeStart(e, 0)}
                          />
                        )
                        handles.push(
                          <div
                            key="resize-h"
                            className="split-resize-handle vertical"
                            style={{ top: `${rowHeight}%` }}
                            onMouseDown={(e) => handleSplitResizeStart(e, 1)}
                          />
                        )
                      }

                      return handles
                    })()}
                  </>
                )}
          </div>
        </div>

        {/* AI Side Panel — portaled to Zone 3 when NetStacks Agent is active */}
        {/* Not mounted at all while AI is off: it asks the agent nothing. */}
        {canAgents && (aiPortalTarget ? createPortal(
        <div className="workspace-ai-panel-inline">
        <AISidePanel
          isOpen={true}
          onClose={() => {
            setAiChatOpen(false)
            setAiPanelInitialMessages(undefined)
          }}
          expandTrigger={aiExpandTrigger}
          onOpenAsTab={() => handleOpenAIChatTab()}
          onManagePrompts={handleManagePrompts}
          availableSessions={availableSessions}
          onExecuteCommand={handleAgentExecuteCommand}
          getTerminalContext={handleAgentGetTerminalContext}
          liveContextDeps={liveContextDeps}
          onOpenSession={handleAgentOpenSession}
          onOpenConsole={handleAgentOpenConsole}
          onListDocuments={handleAgentListDocuments}
          onReadDocument={handleAgentReadDocument}
          onSearchDocuments={handleAgentSearchDocuments}
          onSaveDocument={handleAgentSaveDocument}
          initialMessages={aiPanelInitialMessages}
          defaultPinned={aiPanelPinned}

          externalPrompt={aiExternalPrompt}
          topologyContext={aiTopologyContext ? {
            topologyId: aiTopologyContext.topologyId,
            devices: aiTopologyContext.devices,
            onRefresh: () => setAiTopologyContext(prev => prev ? { ...prev, refreshCounter: Date.now() } : null)
          } : undefined}
          // Integration callbacks for AI Discovery (Phase 22)
          onNetBoxGetNeighbors={handleNetBoxGetNeighbors}
          onTopologyDeviceUpdated={handleTopologyDeviceUpdated}
          topologyCallbacks={topologyAICallbacks}
          // MOP creation callback
          onCreateMop={handleCreateMop}
          // Troubleshooting session capture (Phase 26)
          onTroubleshootingCapture={handleTroubleshootingAICapture}
          isTroubleshootingActive={isTroubleshootingActive}
          captureAIConversations={captureAIConversations}
          onCollapsedChange={setAiPanelCollapsed}
          edgeTabTarget={edgeDockSlot}
          focusedSessionId={(() => {
            const activeTab = tabs.find(t => t.id === activeTabId)
            if (activeTab && isTerminalTab(activeTab) && (activeTab.sessionId || activeTab.enterpriseSessionDefinitionId)) return activeTab.id
            return undefined
          })()}
          focusedSessionName={(() => {
            const activeTab = tabs.find(t => t.id === activeTabId)
            if (activeTab && isTerminalTab(activeTab)) return activeTab.title
            return undefined
          })()}
          scriptContext={(() => {
            const activeTab = tabs.find(t => t.id === activeTabId)
            if (!activeTab || !isScriptTab(activeTab)) return undefined
            const handle = scriptEditorRefs.current.get(activeTab.id)
            if (!handle) return undefined
            return {
              name: handle.getName(),
              getContent: () => handle.getContent(),
              onApplyCode: (code: string) => handle.applyContent(code),
            }
          })()}
          onNavigateToBackup={(deviceId, deviceName, _searchText) => {
            openBackupHistoryTab(deviceId, deviceName)
          }}
          onNavigateToDevice={(deviceId, deviceName) => {
            const existing = tabs.find(t => t.type === 'device-detail' && t.deviceName === deviceName)
            if (existing) {
              setActiveTabId(existing.id)
            } else {
              const newTab: Tab = {
                id: `device-detail-${deviceId}-${Date.now()}`,
                type: 'device-detail',
                title: deviceName,
                status: 'ready',
                deviceName,
              }
              setTabs(prev => [...prev, newTab])
              setActiveTabId(newTab.id)
            }
          }}
          onOpenTerminalSession={(deviceName) => {
            const session = tabs.find(t => isTerminalTab(t) && t.title === deviceName)
            if (session) {
              setActiveTabId(session.id)
            }
          }}
          onNavigateToMop={(mopId, mopName) => {
            handleOpenMopTab(mopId, mopName)
          }}
          onNavigateToTopology={(topologyName) => {
            const existing = tabs.find(t => t.type === 'topology' && t.title === topologyName)
            if (existing) {
              setActiveTabId(existing.id)
            }
          }}
          onNavigateToSettings={(tab) => {
            openSettingsTab(tab as import('./components/SettingsPanel').SettingsTab | undefined)
          }}
        />
        </div>, aiPortalTarget) : (
        <AISidePanel
          isOpen={aiChatOpen && canAgents}
          onClose={() => {
            setAiChatOpen(false)
            setAiPanelInitialMessages(undefined)
          }}
          expandTrigger={aiExpandTrigger}
          onOpenAsTab={() => handleOpenAIChatTab()}
          onManagePrompts={handleManagePrompts}
          availableSessions={availableSessions}
          onExecuteCommand={handleAgentExecuteCommand}
          getTerminalContext={handleAgentGetTerminalContext}
          liveContextDeps={liveContextDeps}
          onOpenSession={handleAgentOpenSession}
          onOpenConsole={handleAgentOpenConsole}
          onListDocuments={handleAgentListDocuments}
          onReadDocument={handleAgentReadDocument}
          onSearchDocuments={handleAgentSearchDocuments}
          onSaveDocument={handleAgentSaveDocument}
          initialMessages={aiPanelInitialMessages}
          defaultPinned={aiPanelPinned}
          externalPrompt={aiExternalPrompt}
          topologyContext={aiTopologyContext ? {
            topologyId: aiTopologyContext.topologyId,
            devices: aiTopologyContext.devices,
            onRefresh: () => setAiTopologyContext(prev => prev ? { ...prev, refreshCounter: Date.now() } : null)
          } : undefined}
          onNetBoxGetNeighbors={handleNetBoxGetNeighbors}
          onTopologyDeviceUpdated={handleTopologyDeviceUpdated}
          topologyCallbacks={topologyAICallbacks}
          onCreateMop={handleCreateMop}
          onTroubleshootingCapture={handleTroubleshootingAICapture}
          isTroubleshootingActive={isTroubleshootingActive}
          captureAIConversations={captureAIConversations}
          onCollapsedChange={setAiPanelCollapsed}
          edgeTabTarget={edgeDockSlot}
          focusedSessionId={(() => {
            const activeTab = tabs.find(t => t.id === activeTabId)
            if (activeTab && isTerminalTab(activeTab) && (activeTab.sessionId || activeTab.enterpriseSessionDefinitionId)) return activeTab.id
            return undefined
          })()}
          focusedSessionName={(() => {
            const activeTab = tabs.find(t => t.id === activeTabId)
            if (activeTab && isTerminalTab(activeTab)) return activeTab.title
            return undefined
          })()}
          scriptContext={(() => {
            const activeTab = tabs.find(t => t.id === activeTabId)
            if (!activeTab || !isScriptTab(activeTab)) return undefined
            const handle = scriptEditorRefs.current.get(activeTab.id)
            if (!handle) return undefined
            return {
              name: handle.getName(),
              getContent: () => handle.getContent(),
              onApplyCode: (code: string) => handle.applyContent(code),
            }
          })()}
          onNavigateToBackup={(deviceId, deviceName) => {
            openBackupHistoryTab(deviceId, deviceName)
          }}
          onNavigateToDevice={(deviceId, deviceName) => {
            const existing = tabs.find(t => t.type === 'device-detail' && t.deviceName === deviceName)
            if (existing) {
              setActiveTabId(existing.id)
            } else {
              const newTab: Tab = {
                id: `device-detail-${deviceId}-${Date.now()}`,
                type: 'device-detail',
                title: deviceName,
                status: 'ready',
                deviceName,
              }
              setTabs(prev => [...prev, newTab])
              setActiveTabId(newTab.id)
            }
          }}
          onOpenTerminalSession={(deviceName) => {
            const session = tabs.find(t => isTerminalTab(t) && t.title === deviceName)
            if (session) {
              setActiveTabId(session.id)
            }
          }}
          onNavigateToMop={(mopId, mopName) => {
            handleOpenMopTab(mopId, mopName)
          }}
          onNavigateToTopology={(topologyName) => {
            const existing = tabs.find(t => t.type === 'topology' && t.title === topologyName)
            if (existing) {
              setActiveTabId(existing.id)
            }
          }}
          onNavigateToSettings={(tab) => {
            openSettingsTab(tab as import('./components/SettingsPanel').SettingsTab | undefined)
          }}
        />
        ))}

        <EdgeDock slotRef={setEdgeDockSlot}>
          {(() => {
            const activeTab = tabs.find(t => t.id === activeTabId)
            if (!activeTab || !isTerminalTab(activeTab)) return null
            const sessionId = sessionContextKey(activeTab, isEnterprise)
            if (!sessionId) return null
            return (
              <TeamKnowledge
                key={sessionId}
                sessionId={sessionId}
                announceAt={knowledgeAnnounce?.tabId === activeTab.id ? knowledgeAnnounce.at : undefined}
                onAnnounced={() => setKnowledgeAnnounce(null)}
                onOpenEntry={async (ctx) => {
                  if (isEnterprise) {
                    setEnterpriseContextEntry({ context: ctx, sessionKey: sessionId, sessionName: activeTab.title })
                    return
                  }
                  try {
                    setSessionSettingsTarget({ tab: 'context', contextId: ctx.id })
                    setSessionSettingsSession(await getSession(sessionId))
                  } catch (err) {
                    setSessionSettingsTarget(null)
                    showToast(getErrorMessage(err, 'Failed to load session'), 'error')
                  }
                }}
                onAskAI={(ctx) => handleAskAIAboutContext(ctx, activeTab.title)}
              />
            )
          })()}
        </EdgeDock>
        {enterpriseContextEntry && (
          <EnterpriseContextDialog
            context={enterpriseContextEntry.context}
            sessionKey={enterpriseContextEntry.sessionKey}
            sessionName={enterpriseContextEntry.sessionName}
            onClose={() => setEnterpriseContextEntry(null)}
            onError={(message) => showToast(message, 'error')}
          />
        )}

        {/* Hot Edge Zones - invisible trigger areas at window edges */}
        {hotEdgesEnabled && !sidebarOpen && (
          <div
            className="hot-edge hot-edge-left"
            onMouseEnter={() => {
              hotEdgeTimerRef.current = window.setTimeout(() => setSidebarOpen(true), 150)
            }}
            onMouseLeave={() => {
              if (hotEdgeTimerRef.current) clearTimeout(hotEdgeTimerRef.current)
            }}
          />
        )}
        {hotEdgesEnabled && canAgents && (!aiChatOpen || aiPanelCollapsed) && (
          <div
            className="hot-edge hot-edge-right"
            onMouseEnter={() => {
              hotEdgeTimerRef.current = window.setTimeout(() => {
                if (!aiChatOpen) {
                  setAiChatOpen(true)
                }
                setAiExpandTrigger(prev => prev + 1)
              }, 150)
            }}
            onMouseLeave={() => {
              if (hotEdgeTimerRef.current) clearTimeout(hotEdgeTimerRef.current)
            }}
          />
        )}
      </div>

      {/* Quick Call variable prompt */}
      {pendingQuickCall && (
        <QuickCallVariablesDialog
          call={pendingQuickCall.call}
          variables={pendingQuickCall.variables}
          onCancel={() => setPendingQuickCall(null)}
          onSubmit={async (values) => {
            const { call } = pendingQuickCall
            setPendingQuickCall(null)
            await runQuickCall(call, values)
          }}
        />
      )}

      {/* Status Bar */}
      <StatusBar
        activeSessionName={activeSessionName}
        activeProfileName={activeProfileName}
        connectedCount={connectedCount}
        activeView={activeView}
        onToggleAIOverlord={() => setAiOverlordActive(prev => !prev)}
        aiOverlordActive={aiOverlordActive}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        onOpenSettings={() => openSettingsTab()}
        onQuickPromptSelect={handleQuickPromptSelect}
        onManagePrompts={handleManagePrompts}
        onSnippetSelect={handleSnippetSelect}
        onManageSnippets={handleManageSnippets}
        onQuickCallSelect={handleQuickCallSelect}
        onManageQuickCalls={handleManageQuickCalls}
        onManageTunnels={handleManageTunnels}
        activeSessionId={tabs.find(t => t.id === activeTabId)?.sessionId}
        onManageNso={() => openSettingsTab('integrations')}
        troubleshootingSession={troubleshootingSession}
        onStartTroubleshootingSession={() => setTroubleshootingDialogOpen(true)}
        onEndTroubleshootingSession={handleEndTroubleshootingSession}
        onAttachTroubleshootingTopology={handleAttachTroubleshootingTopology}
        onOpenMcpSettings={() => openSettingsTab('ai')}
        isTerminalFocused={isTerminalFocused}
        canSftp={canSftp}
        sftpConnectionCount={sftpConnectionCount}
        onToggleSftp={handleStatusBarSftp}
        onOpenScratchpad={() => handleOpenScratchpad()}
        onOpenAgentRun={() => {
          const running = useAgentTasksStore.getState().tasks
            .filter(t => t.status === 'running')
            .sort((a, b) => (b.started_at ?? '').localeCompare(a.started_at ?? ''))
          const t = running[0]
          if (t) handleOpenAgentRunTab(t.id, t.prompt.length > 32 ? `${t.prompt.slice(0, 32)}…` : t.prompt)
        }}
        scratchpadMinimized={scratchpadExists && scratchpadMinimized}
      />

      {/* Command Palette */}
      <CommandPalette
        isOpen={commandPaletteOpen}
        onClose={() => { setCommandPaletteOpen(false); restoreTerminalFocus() }}
        commands={commands}
        onNavigate={handleNavigateHit}
      />

      {/* Clipboard history (mounted only while open — see NS-UI-15) */}
      {clipHistoryOpen && (
        <ClipHistoryPalette
          onClose={() => { setClipHistoryOpen(false); restoreTerminalFocus() }}
          canPaste={activeTabIsTerminal}
          onPaste={(clip) => pasteClipIntoActiveTerminal(clip)}
          onPreview={(clip) => { if (activeTabId) setPastePreview({ text: clip.text, tabId: activeTabId, raw: false }) }}
        />
      )}

      {/* Paste preview — mounted only while open */}
      {pastePreview && (
        <PastePreview
          text={pastePreview.text}
          flavor={tabs.find(t => t.id === pastePreview.tabId)?.cliFlavor ?? 'auto'}
          targetName={tabs.find(t => t.id === pastePreview.tabId)?.title ?? 'terminal'}
          initialRaw={pastePreview.raw}
          onClose={() => { setPastePreview(null); restoreTerminalFocus() }}
          onPaste={(text) => {
            const handle = terminalRefs.current.get(pastePreview.tabId)
            if (handle) handle.paste(text)
            else showToast('That terminal is no longer open', 'warning')
            setPastePreview(null)
            restoreTerminalFocus()
          }}
        />
      )}


      {/* Force Touch action popover (macOS force-click on terminal selection) */}
      <ForceTouchPopover
        isOpen={forcePopover.isOpen}
        position={forcePopover.position}
        context={forcePopover.context}
        options={forcePopover.options}
        onClose={() => setForcePopover(prev => ({ ...prev, isOpen: false }))}
      />

      {/* AI Inline Popup (context menu actions) - has full agent capability */}
      <AIInlinePopup
        isOpen={aiPopup.isOpen && canAgents}
        position={aiPopup.position}
        action={aiPopup.action}
        selectedText={aiPopup.selectedText}
        sessionId={aiPopup.sessionId}
        sessionName={aiPopup.sessionName}
        onClose={() => setAiPopup(prev => ({ ...prev, isOpen: false }))}
        availableSessions={availableSessions}
        onExecuteCommand={handleAgentExecuteCommand}
        getTerminalContext={handleAgentGetTerminalContext}
        liveContextDeps={liveContextDeps}
        onListDocuments={handleAgentListDocuments}
        onReadDocument={handleAgentReadDocument}
        onSearchDocuments={handleAgentSearchDocuments}
        onSaveDocument={handleAgentSaveDocument}
        onContinueInPanel={(messages) => {
          setAiPopup(prev => ({ ...prev, isOpen: false }))
          setAiPanelInitialMessages(messages)
          setAiChatOpen(true)
          setAiExpandTrigger(t => t + 1)
        }}
      />

      {/* AI Floating Chat (from terminal "Ask AI" context menu) - has full agent capability */}
      <AIFloatingChat
        isOpen={aiFloatingChat.isOpen && canAgents}
        position={aiFloatingChat.position}
        sessionId={aiFloatingChat.sessionId}
        sessionName={aiFloatingChat.sessionName}
        selectedText={aiFloatingChat.selectedText}
        initialPrompt={aiFloatingChat.initialPrompt}
        onNavigateToSettings={(tab) => openSettingsTab(tab as import('./components/SettingsPanel').SettingsTab | undefined)}
        onClose={() => setAiFloatingChat(prev => ({ ...prev, isOpen: false }))}
        availableSessions={availableSessions}
        onExecuteCommand={handleAgentExecuteCommand}
        getTerminalContext={handleAgentGetTerminalContext}
        liveContextDeps={liveContextDeps}
        onListDocuments={handleAgentListDocuments}
        onReadDocument={handleAgentReadDocument}
        onSearchDocuments={handleAgentSearchDocuments}
        onSaveDocument={handleAgentSaveDocument}
        topologyCallbacks={topologyAICallbacks}
        onContinueInPanel={(messages) => {
          setAiFloatingChat(prev => ({ ...prev, isOpen: false }))
          setAiPanelInitialMessages(messages)
          setAiChatOpen(true)
          setAiExpandTrigger(t => t + 1)
        }}
      />

      {/* AI Script Generator */}
      <AIScriptGenerator
        isOpen={aiScriptGeneratorOpen && canAgents}
        onClose={() => setAiScriptGeneratorOpen(false)}
        onOpenInEditor={(script) => {
          setAiScriptGeneratorOpen(false)
          handleOpenScript(script)
        }}
      />

      {/* Quick Connect Dialog */}
      <QuickConnectDialog
        isOpen={quickConnectOpen}
        onClose={() => {
          setQuickConnectOpen(false)
          setQuickConnectInitialHost(undefined)
          setQuickConnectInitialPort(undefined)
        }}
        initialHost={quickConnectInitialHost}
        initialPort={quickConnectInitialPort}
        onOpenProfiles={isEnterprise ? undefined : () => {
          setQuickConnectOpen(false)
          setQuickConnectInitialHost(undefined)
          openSettingsTab('profiles')
        }}
        onConnect={(sessionOrInfo) => {
          // If it's a saved session, it has an id
          if ('id' in sessionOrInfo && sessionOrInfo.id) {
            // Just saved from Quick Connect: show it in the sidebar right away.
            setExternalSessionUpdate(sessionOrInfo as Session)
            handleSSHConnect(sessionOrInfo as Session)
          } else {
            // Quick connect without saving - a temporary tab that keeps the
            // whole target, so it connects to the host (never a local shell).
            const newTab = quickConnectTab(sessionOrInfo as QuickConnectInfo, isEnterprise, `quick-${Date.now()}`)
            setTabs(prev => [...prev, newTab])
            setActiveTabId(newTab.id)
            logger.log('Quick connecting to:', newTab.title)
          }
        }}
      />

      {/* Tab Context Menu */}
      {contextMenuTabId && (
        <TabContextMenu
          position={contextMenuPosition}
          tabId={contextMenuTabId}
          sessionId={tabs.find(t => t.id === contextMenuTabId)?.sessionId}
          isMultiSendEnabled={isMultiSendEnabled(contextMenuTabId)}
          groups={tabGroups}
          currentGroupId={tabGroups.find(g => g.tabIds.includes(contextMenuTabId))?.id || null}
          onClose={closeContextMenu}
          onReconnect={() => {
            const handle = terminalRefs.current.get(contextMenuTabId)
            if (handle) {
              handle.reconnect()
              closeContextMenu()
            } else {
              showToast('Terminal not available for reconnect', 'error')
            }
          }}
          onDuplicateTab={() => duplicateTab(contextMenuTabId)}
          onPopOut={(() => {
            const tab = tabs.find(t => t.id === contextMenuTabId);
            if (!tab || tab.type !== 'terminal') return undefined;
            // Disable popout for local shell (jumpbox) tabs in enterprise mode — they can't reconnect in a separate window
            if (isEnterprise && !tab.sessionId) return undefined;
            return () => handlePopoutTab(contextMenuTabId);
          })()}
          onSplitRight={() => handleSplitFromContextMenu('horizontal')}
          onSplitDown={() => handleSplitFromContextMenu('vertical')}
          onToggleMultiSend={() => toggleMultiSend(contextMenuTabId)}
          onSelectAllTabs={() => selectAllTerminals(tabs.map(t => t.id))}
          onCreateGroup={createTabGroup}
          onMoveToGroup={moveToGroup}
          onRemoveFromGroup={removeFromGroup}
          onCloseTab={() => closeTerminal(contextMenuTabId)}
          onCloseOtherTabs={() => closeOtherTabs(contextMenuTabId)}
          onCloseTabsToRight={() => closeTabsToRight(contextMenuTabId)}
          onCloseAllTabs={() => closeAllTabs()}
          onReopenLastClosed={() => reopenLastClosedTab()}
          canReopenClosed={closedTabs.length > 0}
          onSessionSettings={() => handleOpenSessionSettings(contextMenuTabId)}
          onOpenConsole={tabs.some(t => t.id === contextMenuTabId && isConsoleTab(t))
            ? undefined
            : () => handleOpenConsoleFromTab(contextMenuTabId)}
          onOpenDeviceDetails={() => handleOpenDeviceDetailsFromTab(contextMenuTabId)}
          onDiscoverTopology={handleDiscoverTopologyFromGroup}
          selectedTabCount={tabSelectionCount}
          onGroupSelectedTabs={handleGroupSelectedTabs}
          onToggleSftp={canSftp && tabs.find(t => t.id === contextMenuTabId)?.sessionId ? async () => {
            const tab = tabs.find(t => t.id === contextMenuTabId)
            if (!tab?.sessionId) return
            const sftpState = useSftpStore.getState()
            const existing = sftpState.getConnectionForSession(tab.sessionId)
            if (existing) {
              await sftpState.closeConnection(existing.id)
            } else {
              await openSftpForSession(tab.sessionId)
            }
          } : undefined}
          isSftpEnabled={!!useSftpStore.getState().getConnectionForSession(tabs.find(t => t.id === contextMenuTabId)?.sessionId || '')}
          onShareSession={isEnterprise && tabs.find(t => t.id === contextMenuTabId)?.sessionId ? () => {
            setShareSessionTabId(contextMenuTabId)
          } : undefined}
          onDeployRemoteAgent={(() => {
            const ctxTab = tabs.find(t => t.id === contextMenuTabId)
            if (!ctxTab || ctxTab.type !== 'terminal' || ctxTab.protocol !== 'ssh') return undefined
            const flavor = ctxTab.cliFlavor
            if (flavor !== 'linux' && flavor !== 'auto') return undefined
            return () => setDeployAgentDialogOpen(true)
          })()}
        />
      )}

      {/* Share Session Dialog */}
      {shareSessionTabId && (() => {
        const shareTab = tabs.find(t => t.id === shareSessionTabId)
        if (!shareTab?.sessionId) return null
        return (
          <ShareSessionDialog
            isOpen={true}
            sessionId={shareTab.sessionId}
            sessionName={shareTab.title}
            onClose={() => setShareSessionTabId(null)}
            onShareStatusChange={(sid, share) => {
              setSharedSessions(prev => {
                const next = new Map(prev)
                if (share) {
                  next.set(sid, share)
                } else {
                  next.delete(sid)
                }
                return next
              })
            }}
          />
        )
      })()}

      {/* Split Pane Context Menu (Phase 25) */}
      <ContextMenu
        position={splitContextMenuTabId ? splitContextMenuPosition : null}
        items={splitContextMenuTabId ? splitMenuItems(splitContextMenuTabId) : []}
        onClose={closeSplitContextMenu}
      />

      {/* Device Details Overlay (shown on topology device click) */}
      <DeviceDetailsOverlay
        device={deviceOverlay.device}
        position={deviceOverlay.position}
        onClose={handleDeviceOverlayClose}
        onFocusTerminal={handleFocusTerminal}
        onOpenAIChat={handleOpenAIChat}
        onOpenSession={handleOpenDeviceTerminal}
        onOpenInTab={handleOpenDeviceDetailTab}
      />

      {/* Connection Details Overlay (shown on topology link click) */}
      <ConnectionDetailsOverlay
        connection={connectionOverlay.connection}
        position={connectionOverlay.position}
        onClose={handleConnectionOverlayClose}
      />

      {/* Device Context Menu (right-click on topology devices) */}
      <ContextMenu
        position={deviceContextMenu.position}
        items={deviceContextMenu.device ? getDeviceMenuItems(
          deviceContextMenu.device.name,
          handleDeviceEdit,
          handleDeviceDelete,
          // AI: Analyze Device
          () => {
            if (deviceContextMenu.device) {
              handleOpenAIChat(deviceContextMenu.device)
              const device = deviceContextMenu.device
              setAiExternalPrompt({
                prompt: `Analyze the network device "${device.name}" (${device.type}). Provide details about its role, typical configuration, and any recommendations for this ${device.platform || 'device'}.`,
                counter: Date.now()
              })
            }
            closeDeviceContextMenu()
          },
          // AI: Show Config
          () => {
            if (deviceContextMenu.device) {
              handleOpenAIChat(deviceContextMenu.device)
              const device = deviceContextMenu.device
              setAiExternalPrompt({
                prompt: `Generate a recommended baseline configuration for "${device.name}" (${device.type}, ${device.platform || 'unknown platform'}). Include common best practices for this device type.`,
                counter: Date.now()
              })
            }
            closeDeviceContextMenu()
          },
          // AI: Troubleshoot
          () => {
            if (deviceContextMenu.device) {
              handleOpenAIChat(deviceContextMenu.device)
              const device = deviceContextMenu.device
              setAiExternalPrompt({
                prompt: `Help me troubleshoot potential issues with "${device.name}" (${device.type}). What common problems should I check for on this ${device.platform || 'device'}?`,
                counter: Date.now()
              })
            }
            closeDeviceContextMenu()
          },
          // AI: Find Path To...
          () => {
            if (deviceContextMenu.device) {
              handleOpenAIChat(deviceContextMenu.device)
              const device = deviceContextMenu.device
              setAiExternalPrompt({
                prompt: `Help me trace the network path from "${device.name}" to another device. What commands should I run to discover the path and what should I look for?`,
                counter: Date.now()
              })
            }
            closeDeviceContextMenu()
          },
          // Focus Terminal
          () => {
            if (deviceContextMenu.device) handleFocusTerminal(deviceContextMenu.device)
            closeDeviceContextMenu()
          },
          // Open AI Chat
          () => {
            if (deviceContextMenu.device) handleOpenAIChat(deviceContextMenu.device)
            closeDeviceContextMenu()
          },
          // Connect (open SSH session to device)
          () => {
            if (deviceContextMenu.device) handleOpenDeviceTerminal(deviceContextMenu.device)
            closeDeviceContextMenu()
          },
          // Add to Discovery (only for neighbor devices)
          deviceContextMenu.device?.isNeighbor ? async () => {
            const device = deviceContextMenu.device
            if (!device) return
            closeDeviceContextMenu()

            const allSessions = await listSessions()
            const matchedSession = allSessions.find(s =>
              (device.primaryIp && s.host === device.primaryIp) ||
              s.name.toLowerCase() === device.name.toLowerCase()
            )

            if (!matchedSession) {
              showToast(`"${device.name}" is not a managed device. No saved session found matching this device by IP or name. Add it as a session first, then try again.`, 'warning')
              return
            }

            const topoTab = tabs.find(t => t.type === 'topology' && t.topologyId === deviceContextMenu.topologyId)
            setDiscoveryGroupName(topoTab?.topologyName || topoTab?.title || 'Discovery')
            setDiscoveryTargetTopologyId(deviceContextMenu.topologyId || null)
            setDiscoveryDevices([{
              name: device.name,
              tabId: '',
              ip: matchedSession.host || device.primaryIp,
              profileId: matchedSession.profile_id,
              snmpProfileId: matchedSession.profile_id,
              cliFlavor: matchedSession.cli_flavor,
            }])
            setDiscoveryModalOpen(true)
          } : undefined
        ) : []}
        onClose={closeDeviceContextMenu}
      />

      {/* Default Context Menu (right-click in areas without custom menus) */}
      <ContextMenu
        position={defaultContextMenuPosition}
        items={defaultContextMenuItems}
        onClose={() => {
          setDefaultContextMenuPosition(null)
          setDefaultContextMenuItems([])
        }}
      />

      {/* Discovery Modal */}
      <DiscoveryModal
        isOpen={discoveryModalOpen}
        onClose={() => setDiscoveryModalOpen(false)}
        groupName={discoveryGroupName}
        devices={discoveryDevices}
        onDiscoveryComplete={handleDiscoveryComplete}
      />

      {/* Discovery Toast (auto-discovery prompt when new tab joins topology group) */}
      {discoveryToast && (
        <DiscoveryToast
          isVisible={discoveryToast.isVisible}
          deviceName={discoveryToast.deviceName}
          groupName={discoveryToast.groupName}
          onRunDiscovery={handleToastRunDiscovery}
          onDismiss={handleToastDismiss}
        />
      )}

      {/* AI Progress Panel (floating, for background topology enrichment) */}
      <AIProgressPanel
        isRunning={aiProgressRunning}
        currentTask={aiProgressTask}
        logs={aiProgressLogs}
        progress={aiProgressPercent}
        isComplete={aiEnrichmentComplete}
        onDismiss={() => {
          setAiProgressRunning(false)
          setAiProgressLogs([])
          setAiProgressPercent(0)
          setAiProgressTask('')
          setAiEnrichmentComplete(false)
          setAiEnrichmentMessages([])
        }}
        onOpenInAIPanel={() => {
          // Transfer messages to AI side panel
          setAiPanelInitialMessages(aiEnrichmentMessages)
          setAiChatOpen(true)
          // Clear enrichment state
          setAiEnrichmentComplete(false)
          setAiProgressLogs([])
          setAiProgressPercent(0)
          setAiProgressTask('')
        }}
      />

      {/* About Modal */}
      <AboutModal
        isOpen={showAbout}
        onClose={() => setShowAbout(false)}
      />

      {/* Scratchpad — transient Monaco editor for quick notes */}
      {scratchpadExists && (
        <Scratchpad
          minimized={scratchpadMinimized}
          maximized={scratchpadMaximized}
          onMinimize={handleMinimizeScratchpad}
          onToggleMaximize={handleToggleScratchpadMax}
          onPopToTab={handlePopScratchpadToTab}
          onClose={handleCloseScratchpad}
          activeWorkspace={activeWsConfig}
        />
      )}

      {/* New Workspace Dialog */}
      {showNewWorkspace && (
        <WorkspaceNewDialog
          sessions={[]}
          onSubmit={openWorkspaceTab}
          onCancel={() => setShowNewWorkspace(false)}
        />
      )}

      {/* Remote Window Deploy — shown while deploying agent for right-click "Open Remote Window" */}
      {remoteWindowDeploying && (
        <ModalFrame id="remote-window-deploy" resizable={false} className="workspace-deploy-loading" style={{ background: 'var(--color-bg-primary)', borderRadius: 8, padding: 32, minWidth: 280, height: 'auto', width: 'auto' }} label="Deploying agent">
          <div className="workspace-deploy-spinner" />
          <div className="workspace-deploy-text">Deploying agent...</div>
          <div className="workspace-deploy-subtext">Uploading and launching the remote agent binary</div>
        </ModalFrame>
      )}

      {/* Deploy Remote Agent — opens workspace dialog pre-filled for the active SSH session */}
      {deployAgentDialogOpen && (
        <WorkspaceNewDialog
          sessions={[]}
          initialMode="remote"
          initialSessionId={activeTabSessionId}
          onSubmit={(config) => { openWorkspaceTab(config); setDeployAgentDialogOpen(false) }}
          onCancel={() => setDeployAgentDialogOpen(false)}
        />
      )}

      {/* Troubleshooting Session Dialog (Phase 26) */}
      <TroubleshootingDialog
        isOpen={troubleshootingDialogOpen}
        onClose={() => setTroubleshootingDialogOpen(false)}
        onStart={handleStartTroubleshootingSession}
        connectedSessions={connectedSessionsForTroubleshooting}
      />

      {/* Launch Group Dialog (Plan 1: Tab Groups Redesign) */}
      {pendingLaunch && (
        <LaunchDialog
          groupName={pendingLaunch.name}
          tabCount={pendingLaunch.tabs.length}
          tabSummary={pendingLaunch.tabs
            .map((t) => getTabTitleForChip(t.sessionId || t.topologyId || t.documentId || ''))
            .join(', ')}
          hasTopology={!!pendingLaunch.topologyId}
          defaultAction={defaultLaunchAction || 'alongside'}
          onConfirm={handleLaunchDialogConfirm}
          onCancel={() => setPendingLaunch(null)}
        />
      )}

      {/* Name Prompt Modal (Plan 1: Tab Groups - Tauri-compatible name prompt) */}
      {namePrompt && (
        <NamePromptModal
          title={namePrompt.title}
          onConfirm={(name) => {
            const cb = namePrompt.onConfirm;
            setNamePrompt(null);
            cb(name);
          }}
          onCancel={() => setNamePrompt(null)}
        />
      )}

      {/* Device Edit Dialog (from topology device context menu) */}
      <DeviceEditDialog
        device={editingDevice.device}
        onSave={handleSaveDeviceEdit}
        onClose={() => setEditingDevice({ device: null, topologyId: null })}
      />

      {/* Session Settings Dialog (from tab/terminal context menu) */}
      <SessionSettingsDialog
        isOpen={sessionSettingsSession !== null}
        session={sessionSettingsSession}
        initialTab={sessionSettingsTarget?.tab}
        initialContextId={sessionSettingsTarget?.contextId}
        onSaveAndOpenConsole={sessionSettingsTarget?.tab === 'console' ? handleOpenConsole : undefined}
        onClose={() => { setSessionSettingsSession(null); setSessionSettingsTarget(null) }}
        onPreviewFont={(fontSize, fontFamily) => {
          // Live preview font changes on the terminal
          if (sessionSettingsSession) {
            setTabs(prev => prev.map(tab =>
              tab.sessionId === sessionSettingsSession.id
                ? { ...tab, fontSize, fontFamily }
                : tab
            ))
          }
        }}
        onSessionSaved={(updatedSession) => {
          // Update any open tabs with this session to reflect new settings
          setTabs(prev => prev.map(tab =>
            tab.sessionId === updatedSession.id
              ? {
                  ...tab,
                  title: updatedSession.name,
                  ...(() => {
                    const eff = getEffectiveFontSettings(updatedSession)
                    return { terminalTheme: eff.terminalTheme, fontSize: eff.fontSize, fontFamily: eff.fontFamily, scrollbackLines: eff.scrollbackLines, autoReconnect: eff.autoReconnect, reconnectDelay: eff.reconnectDelay }
                  })(),
                  color: updatedSession.color || undefined,
                  cliFlavor: updatedSession.cli_flavor,
                }
              : tab
          ))
          // Notify SessionPanel of the update so reconnects use fresh data
          setExternalSessionUpdate(updatedSession)
          // Close dialog after save
          setSessionSettingsSession(null)
          setSessionSettingsTarget(null)
        }}
      />

      {/* Enterprise Connect Dialog (credential selection before SSH) */}
      {enterpriseConnectSession && (
        <EnterpriseConnectDialog
          session={enterpriseConnectSession}
          onConnect={handleEnterpriseProfileSelected}
          onCancel={() => setEnterpriseConnectSession(null)}
          deviceName={enterpriseConnectSession.id.startsWith('device-') ? enterpriseConnectSession.name : undefined}
          deviceProfileId={enterpriseConnectDeviceProfileId ?? undefined}
        />
      )}

      {/* Toast notifications */}
      <ToastContainer />

      {/* Confirmation dialog host (imperative API: confirmDialog({...})) */}
      <ConfirmDialogHost />


      {/* First-run onboarding wizard (SP2) — standalone only: it writes AI
          and integration config to the local agent. */}
      {!isEnterprise && (
        <OnboardingWizard
          isOpen={wizardOpen}
          onClose={handleWizardClose}
          onOpenIntegrations={handleWizardOpenIntegrations}
        />
      )}

      {/* AI-proposed API Resource (SP5-C) — user enters the secret + saves */}
      {prefillApiResource && (
        <ApiResourceDialog
          resource={prefillApiResource}
          mode="create"
          onClose={() => setPrefillApiResource(null)}
          onSaved={() => {
            setPrefillApiResource(null)
            showToast('API Resource saved — the AI can now use it to collect and onboard devices.', 'success')
          }}
        />
      )}

      {/* Auto-update checker (Tauri only) */}
      {isTauri && <UpdateChecker />}
      </div>
  )
}

// Wrapper component that provides the TabSelectionProvider and EnrichmentProvider contexts
function App() {
  return (
    <TabSelectionProvider>
      <EnrichmentProvider>
        <AppContent />
      </EnrichmentProvider>
    </TabSelectionProvider>
  )
}

export default App
