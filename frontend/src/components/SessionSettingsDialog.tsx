import { useState, useEffect, useMemo, useRef } from 'react';
import { getErrorMessage } from '../api/errors';
import { useDirtyGuard } from '../hooks/useDirtyGuard';
import { useMode } from '../hooks/useMode';
import './SessionSettingsDialog.css';
import {
  createSession,
  updateSession,
  listFolders,
  listJumpHosts,
  listSessions,
  getSessionJumpDependents,
  CLI_FLAVOR_OPTIONS,
  PORT_FORWARD_TYPE_OPTIONS,
  type Session,
  type Folder,
  type NewSession,
  type CliFlavor,
  type PortForward,
  type PortForwardType,
  type JumpHost,
  type JumpDependents,
  type Protocol,
  PROTOCOL_OPTIONS,
} from '../api/sessions';
import { listProfiles, type CredentialProfile } from '../api/profiles';
import { TERMINAL_THEMES } from '../lib/terminalThemes';
import AITabInput from './AITabInput';
import SessionContextEditor from './SessionContextEditor';
import AskAiHelp from './AskAiHelp';
import DeviceMemoryEditor from './DeviceMemoryEditor';
import ProfileEditorDialog from './ProfileEditorDialog';
import Switch from './Switch';
import { useCapabilitiesStore } from '../stores/capabilitiesStore';

import DialogFooter from './DialogFooter';
import Tooltip from './Tooltip';
import ModalFrame from './ModalFrame';
import SessionNsoTab, { saveSessionNsoLinks, type SessionNsoLinks } from './nso/SessionNsoTab';
import { listNsoSources } from '../api/nso';
import { listNsoLinks } from '../api/nsoLinks';
import { getSettings } from '../hooks/useSettings';
import { showToast } from './Toast';
interface SessionSettingsDialogProps {
  isOpen: boolean;
  session: Session | null;  // null = create mode, session = edit mode
  onClose: () => void;
  onSessionSaved: (session: Session) => void;
  defaultFolderId?: string | null;  // Pre-select folder when creating new session
  /** Callback to preview font changes in real-time on the terminal */
  onPreviewFont?: (fontSize: number | null, fontFamily: string | null) => void;
  /** Tab to show when the dialog opens (default: General). */
  initialTab?: SessionSettingsTab;
  /** Context entry to show expanded when the dialog opens on the Context tab. */
  initialContextId?: string;
  /** When set, the dialog was opened from "Open Console" on a session without
   *  console access: it offers a "Save & Open Console" action that saves and
   *  then hands the saved session back so the caller can open the console. */
  onSaveAndOpenConsole?: (session: Session) => void;
}

export type SessionSettingsTab = 'general' | 'ssh' | 'console' | 'terminal' | 'context' | 'memory' | 'nso';

// Font family options for terminal
const FONT_FAMILY_OPTIONS = [
  { id: '', label: 'Default (Menlo, Monaco, Consolas)' },
  { id: 'Menlo, Monaco, Consolas, monospace', label: 'Menlo' },
  { id: 'Monaco, Menlo, Consolas, monospace', label: 'Monaco' },
  { id: 'Consolas, Monaco, Menlo, monospace', label: 'Consolas' },
  { id: '"SF Mono", Menlo, Monaco, monospace', label: 'SF Mono' },
  { id: '"Fira Code", Menlo, Monaco, monospace', label: 'Fira Code' },
  { id: '"JetBrains Mono", Menlo, Monaco, monospace', label: 'JetBrains Mono' },
  { id: '"Source Code Pro", Menlo, Monaco, monospace', label: 'Source Code Pro' },
  { id: '"Ubuntu Mono", Menlo, Monaco, monospace', label: 'Ubuntu Mono' },
  { id: '"IBM Plex Mono", Menlo, Monaco, monospace', label: 'IBM Plex Mono' },
  { id: '"Cascadia Code", Menlo, Monaco, monospace', label: 'Cascadia Code' },
  { id: '"Hack", Menlo, Monaco, monospace', label: 'Hack' },
];

// Icons for the dialog
const Icons = {
  close: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  ),
  plus: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  ),
  trash: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" />
    </svg>
  ),
  reset: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  ),
};

interface ClampedNumberInputProps {
  id: string;
  value: number;
  min: number;
  max: number;
  onCommit: (value: number) => void;
  style?: React.CSSProperties;
}

/**
 * Numeric input that keeps whatever the user typed (including "") while
 * editing and only clamps to [min, max] on blur — so emptying the field to
 * type a new value doesn't snap it back to a default mid-keystroke.
 */
function ClampedNumberInput({ id, value, min, max, onCommit, style }: ClampedNumberInputProps) {
  const [text, setText] = useState(String(value));
  // Re-sync the draft when the committed value changes from outside (session
  // load, protocol switch) — derived during render, no effect needed.
  const [syncedValue, setSyncedValue] = useState(value);
  if (value !== syncedValue) {
    setSyncedValue(value);
    setText(String(value));
  }

  return (
    <input className="ns-input"
      id={id}
      type="number"
      value={text}
      min={min}
      max={max}
      style={style}
      onChange={(e) => {
        setText(e.target.value);
        const n = parseInt(e.target.value, 10);
        if (!isNaN(n) && n >= min && n <= max) onCommit(n);
      }}
      onBlur={() => {
        const n = parseInt(text, 10);
        const clamped = isNaN(n) ? value : Math.min(max, Math.max(min, n));
        setText(String(clamped));
        onCommit(clamped);
      }}
    />
  );
}

function SessionSettingsDialog({
  isOpen,
  session,
  onClose,
  onSessionSaved,
  defaultFolderId,
  onPreviewFont,
  initialTab,
  initialContextId,
  onSaveAndOpenConsole,
}: SessionSettingsDialogProps) {
  const [activeTab, setActiveTab] = useState<SessionSettingsTab>('general');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [profiles, setProfiles] = useState<CredentialProfile[]>([]);
  const [jumpHosts, setJumpHosts] = useState<JumpHost[]>([]);
  const [jumpSessions, setJumpSessions] = useState<Session[]>([]);
  const [jumpDependents, setJumpDependents] = useState<JumpDependents | null>(null);
  const [selectedProfileId, setSelectedProfileId] = useState<string>('');
  // Inline profile creation from the SSH tab, so a first-time user doesn't
  // have to leave the dialog for Settings → Profiles.
  const [profileEditorOpen, setProfileEditorOpen] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const hasAITools = useCapabilitiesStore((s) => s.hasFeature('local_ai_tools'));
  // Cisco NSO links (sourceId → device name); saved with the session.
  const [nsoAvailable, setNsoAvailable] = useState(false);
  const [nsoInitial, setNsoInitial] = useState<SessionNsoLinks>({});
  const [nsoLinks, setNsoLinks] = useState<SessionNsoLinks>({});

  const isEditing = !!session;
  const selectedProfile = profiles.find((p) => p.id === selectedProfileId) ?? null;

  // General tab state
  const [name, setName] = useState('');
  const [host, setHost] = useState('');
  const [port, setPort] = useState(22);
  const [folderId, setFolderId] = useState<string | null>(null);

  const [protocol, setProtocol] = useState<Protocol>('ssh');

  // SSH tab state — jump is encoded as a single string so a single <select className="ns-select">
  // can offer both kinds in optgroups (mutually exclusive at the data layer):
  //   ''             — inherit from profile
  //   'host:<id>'    — use a JumpHost record
  //   'session:<id>' — use another Session as the jump endpoint
  const [jumpSelection, setJumpSelection] = useState<string>('');
  // Jump hosts are a standalone-mode concept. In enterprise mode the Controller
  // is the egress/jump, so the Jump (Bastion) section is hidden entirely.
  const { isEnterprise } = useMode();
  const [legacySsh, setLegacySsh] = useState(false);
  const [portForwards, setPortForwards] = useState<PortForward[]>([]);
  const [newForwardType, setNewForwardType] = useState<PortForwardType>('local');
  const [newLocalPort, setNewLocalPort] = useState<number | ''>('');
  const [newRemoteHost, setNewRemoteHost] = useState('');
  const [newRemotePort, setNewRemotePort] = useState<number | ''>('');

  // Terminal tab state
  const [autoReconnect, setAutoReconnect] = useState(true);
  const [reconnectDelay, setReconnectDelay] = useState(5);
  const [scrollbackLines, setScrollbackLines] = useState(10000);
  const [localEcho, setLocalEcho] = useState(false);
  const [fontSizeOverride, setFontSizeOverride] = useState<number | null>(null);
  const [cliFlavor, setCliFlavor] = useState<CliFlavor>('auto');
  // Auto commands on connect
  const [autoCommands, setAutoCommands] = useState<string[]>([]);
  const [newAutoCommand, setNewAutoCommand] = useState('');

  // SFTP state
  const [sftpStartPath, setSftpStartPath] = useState<string>('');
  // OOB console access (terminal server exposing this device's serial line)
  const [consoleHost, setConsoleHost] = useState('');
  const [consolePort, setConsolePort] = useState<number | ''>('');
  const [consoleProtocol, setConsoleProtocol] = useState<Protocol>('ssh');
  const [consoleProfileId, setConsoleProfileId] = useState<string>('');
  const [consoleLegacySsh, setConsoleLegacySsh] = useState(false);

  // Display state
  const [terminalTheme, setTerminalTheme] = useState<string | null>(null);
  const [fontFamily, setFontFamily] = useState<string | null>(null);

  // Track original font settings for cancel/reset
  const [originalFontSize, setOriginalFontSize] = useState<number | null>(null);
  const [originalFontFamily, setOriginalFontFamily] = useState<string | null>(null);

  // Load session data when dialog opens
  useEffect(() => {
    if (isOpen) {
      if (session) {
        // Edit mode: populate with existing session data
        setName(session.name);
        setHost(session.host);
        setPort(session.port);
        setFolderId(session.folder_id);
        setAutoReconnect(session.auto_reconnect);
        setReconnectDelay(session.reconnect_delay);
        setScrollbackLines(session.scrollback_lines);
        setLocalEcho(session.local_echo);
        setFontSizeOverride(session.font_size_override);
        setOriginalFontSize(session.font_size_override);
        setCliFlavor(session.cli_flavor || 'auto');
        setTerminalTheme(session.terminal_theme || null);
        setFontFamily(session.font_family || null);
        setOriginalFontFamily(session.font_family || null);
        setSelectedProfileId(session.profile_id);
        setProtocol(session.protocol || 'ssh');
        // Encode existing jump ref into the unified selection.
        if (session.jump_host_id) {
          setJumpSelection(`host:${session.jump_host_id}`);
        } else if (session.jump_session_id) {
          setJumpSelection(`session:${session.jump_session_id}`);
        } else {
          setJumpSelection('');
        }
        setLegacySsh(session.legacy_ssh || false);
        setPortForwards(session.port_forwards || []);
        setNewForwardType('local');
        setNewLocalPort('');
        setNewRemoteHost('');
        setNewRemotePort('');
        setAutoCommands(session.auto_commands || []);
        setNewAutoCommand('');
        setSftpStartPath(session.sftp_start_path || '');
        setConsoleHost(session.console_host || '');
        setConsolePort(session.console_port ?? '');
        setConsoleProtocol(session.console_protocol || 'ssh');
        setConsoleProfileId(session.console_profile_id || '');
        setConsoleLegacySsh(session.console_legacy_ssh || false);
      } else {
        // Create mode: reset to defaults
        setName('');
        setHost('');
        setPort(22);
        setFolderId(defaultFolderId || null);
        setAutoReconnect(true);
        setReconnectDelay(5);
        setScrollbackLines(10000);
        setLocalEcho(false);
        setFontSizeOverride(null);
        setOriginalFontSize(null);
        setCliFlavor('auto');
        setTerminalTheme(null);
        setFontFamily(null);
        setOriginalFontFamily(null);
        setSelectedProfileId('');
        setProtocol('ssh');
        setJumpSelection('');
        setLegacySsh(false);
        setPortForwards([]);
        setNewForwardType('local');
        setNewLocalPort('');
        setNewRemoteHost('');
        setNewRemotePort('');
        setAutoCommands([]);
        setNewAutoCommand('');
        setSftpStartPath('');
        setConsoleHost('');
        setConsolePort('');
        setConsoleProtocol('ssh');
        setConsoleProfileId('');
        setConsoleLegacySsh(false);
      }

      // Reset to the requested tab and clear errors
      setActiveTab(initialTab ?? 'general');
      setError(null);

      // Load folders, profiles, and jump hosts
      listFolders()
        .then(setFolders)
        .catch(() => setFolders([]));
      listProfiles()
        .then(setProfiles)
        .catch(() => setProfiles([]));
      listJumpHosts()
        .then(setJumpHosts)
        .catch(() => setJumpHosts([]));
      // Sessions list (filtered to leaves) feeds the "Sessions" optgroup.
      listSessions()
        .then(setJumpSessions)
        .catch(() => setJumpSessions([]));
      // In edit mode, fetch dependents so the UI can show "used as jump by N".
      if (session) {
        getSessionJumpDependents(session.id)
          .then(setJumpDependents)
          .catch(() => setJumpDependents(null));
      } else {
        setJumpDependents(null);
      }

      // Cisco NSO: the tab shows only when NSO is on and a server is set up.
      setNsoAvailable(false);
      setNsoInitial({});
      setNsoLinks({});
      if (session && !isEnterprise && getSettings()['integrations.nsoEnabled'] === true) {
        Promise.all([listNsoSources(), listNsoLinks({ sessionId: session.id })])
          .then(([sources, existing]) => {
            const initial: SessionNsoLinks = {};
            for (const src of sources) initial[src.id] = existing.find(l => l.nso_source_id === src.id)?.nso_device_name ?? null;
            setNsoInitial(initial);
            setNsoLinks(initial);
            setNsoAvailable(sources.length > 0);
          })
          .catch(() => setNsoAvailable(false));
      }

      // Focus name input after a short delay
      setTimeout(() => nameInputRef.current?.focus(), 50);
    }
  }, [isOpen, session, defaultFolderId, initialTab, isEnterprise]);

  // Dirty-state guard — snapshot the loaded session (or create-mode
  // defaults) and prompt before discarding edits on close.
  const initialSnapshot = useMemo(() => session ? {
    name: session.name,
    host: session.host,
    port: session.port,
    folderId: session.folder_id,
    selectedProfileId: session.profile_id,
    protocol: session.protocol || 'ssh',
    jumpSelection: session.jump_host_id
      ? `host:${session.jump_host_id}`
      : session.jump_session_id
      ? `session:${session.jump_session_id}`
      : '',
    legacySsh: session.legacy_ssh || false,
    portForwards: session.port_forwards || [],
    autoReconnect: session.auto_reconnect,
    reconnectDelay: session.reconnect_delay,
    scrollbackLines: session.scrollback_lines,
    localEcho: session.local_echo,
    fontSizeOverride: session.font_size_override,
    cliFlavor: session.cli_flavor || 'auto',
    autoCommands: session.auto_commands || [],
    sftpStartPath: session.sftp_start_path || '',
    terminalTheme: session.terminal_theme || null,
    fontFamily: session.font_family || null,
    consoleHost: session.console_host || '',
    consolePort: (session.console_port ?? '') as number | '',
    consoleProtocol: session.console_protocol || 'ssh',
    consoleProfileId: session.console_profile_id || '',
    consoleLegacySsh: session.console_legacy_ssh || false,
    nsoLinks: nsoInitial,
  } : {
    name: '', host: '', port: 22, folderId: defaultFolderId || null,
    selectedProfileId: '', protocol: 'ssh' as Protocol, jumpSelection: '',
    legacySsh: false, portForwards: [] as PortForward[],
    autoReconnect: true, reconnectDelay: 5, scrollbackLines: 10000,
    localEcho: false, fontSizeOverride: null as number | null,
    cliFlavor: 'auto' as CliFlavor, autoCommands: [] as string[],
    sftpStartPath: '', terminalTheme: null as string | null,
    fontFamily: null as string | null,
    consoleHost: '', consolePort: '' as number | '', consoleProtocol: 'ssh' as Protocol,
    consoleProfileId: '', consoleLegacySsh: false,
    nsoLinks: nsoInitial,
  }, [session, defaultFolderId, nsoInitial]);

  const currentSnapshot = {
    name, host, port, folderId, selectedProfileId, protocol, jumpSelection,
    legacySsh, portForwards, autoReconnect, reconnectDelay, scrollbackLines,
    localEcho, fontSizeOverride, cliFlavor, autoCommands, sftpStartPath,
    terminalTheme, fontFamily,
    consoleHost, consolePort, consoleProtocol, consoleProfileId, consoleLegacySsh,
    nsoLinks,
  };

  const { confirmDiscard, reset: resetDirty } = useDirtyGuard(currentSnapshot, {
    initial: initialSnapshot,
    resetKey: `${session?.id ?? 'new'}:${isOpen ? '1' : '0'}`,
  });

  const handleSave = async (andOpenConsole = false) => {
    // Validation
    if (!name.trim()) {
      setError('Name is required');
      setActiveTab('general');
      return;
    }
    if (!host.trim()) {
      setError('Host is required');
      setActiveTab('general');
      return;
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      setError('Port must be between 1 and 65535');
      setActiveTab('general');
      return;
    }
    // Profile is required - all auth comes from profile
    if (!selectedProfileId) {
      setError('Credential Profile is required');
      setActiveTab('ssh');
      return;
    }
    // Console access is all-or-nothing: host + port together, or neither.
    const consoleHostTrimmed = consoleHost.trim();
    const consoleConfigured = consoleHostTrimmed !== '' || consolePort !== '' || andOpenConsole;
    if (consoleConfigured) {
      if (!consoleHostTrimmed) {
        setError('Console access needs a terminal server host');
        setActiveTab('console');
        return;
      }
      if (consolePort === '' || !Number.isInteger(consolePort) || consolePort < 1 || consolePort > 65535) {
        setError('Console port must be between 1 and 65535');
        setActiveTab('console');
        return;
      }
      if (consoleProtocol === 'ssh' && !consoleProfileId) {
        setError('Console access over SSH needs a credential profile for the terminal server login');
        setActiveTab('console');
        return;
      }
    }

    setSaving(true);
    setError(null);

    try {
      const sessionData: NewSession = {
        name: name.trim(),
        host: host.trim(),
        port,
        folder_id: folderId,
        icon: null,
        color: null,
        auto_reconnect: autoReconnect,
        reconnect_delay: reconnectDelay,
        scrollback_lines: scrollbackLines,
        local_echo: localEcho,
        font_size_override: fontSizeOverride,
        profile_id: selectedProfileId,
        cli_flavor: cliFlavor,
        terminal_theme: terminalTheme,
        font_family: fontFamily,
        // Decode the unified jump selection into mutually-exclusive fields.
        jump_host_id: jumpSelection.startsWith('host:') ? jumpSelection.slice(5) : null,
        jump_session_id: jumpSelection.startsWith('session:') ? jumpSelection.slice(8) : null,
        legacy_ssh: legacySsh,
        port_forwards: portForwards,
        auto_commands: autoCommands,
        protocol,
        sftp_start_path: sftpStartPath || null,
        console_host: consoleConfigured ? consoleHostTrimmed : null,
        console_port: consoleConfigured ? (consolePort as number) : null,
        console_protocol: consoleProtocol,
        console_profile_id: consoleConfigured && consoleProfileId ? consoleProfileId : null,
        console_legacy_ssh: consoleLegacySsh,
      };

      let savedSession: Session;
      if (isEditing && session) {
        savedSession = await updateSession(session.id, sessionData);
      } else {
        savedSession = await createSession(sessionData);
      }

      if (nsoAvailable) {
        const failed = await saveSessionNsoLinks(savedSession.id, nsoInitial, nsoLinks);
        if (failed.length > 0) showToast(`Session saved, but the NSO link was not: ${failed.map(f => f.error).join('; ')}`, 'warning');
      }

      // Mark snapshot clean before invoking the close — otherwise the
      // confirmDiscard guard above would re-prompt for these saved edits.
      resetDirty();
      onSessionSaved(savedSession);
      onClose();
      if (andOpenConsole) onSaveAndOpenConsole?.(savedSession);
    } catch (err) {
      setError(getErrorMessage(err, `Failed to ${isEditing ? 'update' : 'create'} session`));
    } finally {
      setSaving(false);
    }
  };

  // Port forwarding handlers (Phase 06.3)
  const handleAddPortForward = () => {
    if (newLocalPort === '') return;
    // Dynamic forwards only need local port
    if (newForwardType !== 'dynamic' && (!newRemoteHost.trim() || newRemotePort === '')) return;

    const newForward: PortForward = {
      id: crypto.randomUUID(),
      forward_type: newForwardType,
      local_port: newLocalPort as number,
      remote_host: newForwardType === 'dynamic' ? null : newRemoteHost.trim(),
      remote_port: newForwardType === 'dynamic' ? null : (newRemotePort as number),
      bind_address: null,
      enabled: true,
    };

    setPortForwards([...portForwards, newForward]);
    setNewLocalPort('');
    setNewRemoteHost('');
    setNewRemotePort('');
  };

  const handleDeletePortForward = (forwardId: string) => {
    setPortForwards(portForwards.filter((f) => f.id !== forwardId));
  };

  const handleTogglePortForward = (forwardId: string) => {
    setPortForwards(
      portForwards.map((f) =>
        f.id === forwardId ? { ...f, enabled: !f.enabled } : f
      )
    );
  };

  const formatPortForward = (fwd: PortForward): string => {
    if (fwd.forward_type === 'dynamic') {
      return `SOCKS on :${fwd.local_port}`;
    }
    const arrow = fwd.forward_type === 'local' ? '->' : '<-';
    return `:${fwd.local_port} ${arrow} ${fwd.remote_host}:${fwd.remote_port}`;
  };

  // Handle font size slider change with live preview
  const handleFontSizeChange = (newSize: number | null) => {
    setFontSizeOverride(newSize);
    onPreviewFont?.(newSize, fontFamily);
  };

  // Handle font family change with live preview
  const handleFontFamilyChange = (newFamily: string | null) => {
    setFontFamily(newFamily);
    onPreviewFont?.(fontSizeOverride, newFamily);
  };

  // Handle dialog close - reset font preview to original values, and
  // prompt to discard any unsaved edits before actually closing.
  const handleClose = async () => {
    if (!(await confirmDiscard())) return;
    onPreviewFont?.(originalFontSize, originalFontFamily);
    onClose();
  };


  // Auto-switch default port when protocol changes (only in create mode)
  useEffect(() => {
    if (!isEditing) {
      setPort(protocol === 'telnet' ? 23 : 22);
    }
  }, [protocol, isEditing]);

  // Inherit defaults from selected profile (create mode only)
  useEffect(() => {
    if (!isEditing && selectedProfileId) {
      const profile = profiles.find((p) => p.id === selectedProfileId);
      if (profile) {
        setAutoReconnect(profile.auto_reconnect);
        setReconnectDelay(profile.reconnect_delay);
        setScrollbackLines(profile.scrollback_lines);
        setLocalEcho(profile.local_echo);
        setCliFlavor((profile.cli_flavor || 'auto') as CliFlavor);
        setAutoCommands(profile.auto_commands || []);
        setTerminalTheme(profile.terminal_theme || null);
        setFontFamily(profile.default_font_family || null);
        setFontSizeOverride(profile.default_font_size || null);
      }
    }
  }, [selectedProfileId, isEditing, profiles]);

  if (!isOpen) return null;

  // In create mode, only show General and SSH tabs (others require saved session)
  const tabs: { id: SessionSettingsTab; label: string; requiresSession?: boolean }[] = [
    { id: 'general', label: 'General' },
    { id: 'ssh', label: protocol === 'telnet' ? 'Auth' : 'SSH' },
    { id: 'console', label: 'Console' },
    { id: 'terminal', label: 'Terminal' },
    ...(hasAITools ? [{ id: 'context' as SessionSettingsTab, label: 'Context', requiresSession: true }] : []),
    ...(hasAITools ? [{ id: 'memory' as SessionSettingsTab, label: 'Device Memory', requiresSession: true }] : []),
    ...(nsoAvailable ? [{ id: 'nso' as SessionSettingsTab, label: 'NSO', requiresSession: true }] : []),
  ];

  const availableTabs = tabs.filter(tab => !tab.requiresSession || isEditing);

  return (
    <ModalFrame id="session-settings" modal={false} onDismiss={handleClose} dismissEnabled={!saving} className="settings-dialog" label={isEditing ? `Edit Session: ${session.name}` : 'New Session'}>
      <div className="settings-dialog-header">
        <h2>{isEditing ? `Edit Session: ${session.name}` : 'New Session'}</h2>
        <div className="settings-dialog-header-actions">
          {activeTab === 'ssh' && (
            <AskAiHelp
              topic="SSH connection settings"
              prompt={`Help me with this session's SSH settings: host ${host || '(not set)'}:${port}, credential profile ${selectedProfile ? `"${selectedProfile.name}" (${selectedProfile.auth_type})` : 'not selected'}, jump ${jumpSelection ? 'set' : 'inherited from the profile'}. `
                + 'Explain credential profiles vs per-session settings, how the jump/bastion choice works (a Jump Host record or another session), local/dynamic port forwards, and the legacy SSH algorithms option for old devices — and what to check when the connection fails.'}
            />
          )}
          {activeTab === 'console' && (
            <AskAiHelp
              topic="console access"
              prompt={`Help me set up out-of-band console access for this session. Terminal server: ${consoleHost ? `${consoleHost}:${consolePort || '(no port)'} over ${consoleProtocol}` : 'not set'}, login profile ${consoleProfileId ? 'selected' : 'not selected'}. `
                + 'Explain how the terminal-server port maps to the serial line (e.g. Opengear SSH 3000+N, Cisco async Telnet 2000+N), which credentials log into the terminal server, reaching it through a jump host, and the legacy SSH option for old terminal servers.'}
            />
          )}
          <Tooltip label="Close"><button className="ns-btn ns-btn--ghost ns-icon-btn" onClick={handleClose} aria-label="Close">
            {Icons.close}
          </button></Tooltip>
        </div>
      </div>

      <div className="settings-dialog-tabs">
        {availableTabs.map((tab) => (
          <button
            key={tab.id}
            className={`settings-dialog-tab ${activeTab === tab.id ? 'active' : ''}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="settings-dialog-content">
        {error && <div className="settings-dialog-error">{error}</div>}

        {/* General Tab */}
        {activeTab === 'general' && (
          <div className="settings-tab-content">
            <div className="form-group">
              <label htmlFor="session-name">Session Name</label>
              <AITabInput
                ref={nameInputRef}
                id="session-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="My Server"
                aiField="session_name"
                aiPlaceholder="Display name for this saved SSH/telnet session"
                aiContext={{ host, protocol }}
                onAIValue={(v) => setName(v)}
              />
            </div>

            <div className="form-group">
              <label htmlFor="session-protocol">Protocol</label>
              <select className="ns-select"
                id="session-protocol"
                value={protocol}
                onChange={(e) => setProtocol(e.target.value as Protocol)}
              >
                {PROTOCOL_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-row">
              <div className="form-group flex-grow">
                <label htmlFor="session-host">Host</label>
                <input data-ai-fill="off" className="ns-input"
                  id="session-host"
                  type="text"
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  placeholder="192.168.1.1 or hostname"
                />
              </div>
              <div className="form-group" style={{ width: '120px' }}>
                <label htmlFor="session-port">Port</label>
                <ClampedNumberInput
                  id="session-port"
                  value={port}
                  onCommit={setPort}
                  min={1}
                  max={65535}
                />
              </div>
            </div>

            {folders.length > 0 && (
              <div className="form-group">
                <label htmlFor="session-folder">Folder</label>
                <select className="ns-select"
                  id="session-folder"
                  value={folderId || ''}
                  onChange={(e) => setFolderId(e.target.value || null)}
                >
                  <option value="">No folder</option>
                  {folders.map((folder) => (
                    <option key={folder.id} value={folder.id}>
                      {folder.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        {/* SSH Tab */}
        {activeTab === 'ssh' && (
          <div className="settings-tab-content">
            {/* Profile Selector (Required) */}
            <div className="form-section profile-section">
              <h3>Credential Profile <span className="required-marker">*</span></h3>
              <div className="form-group">
                {profiles.length === 0 ? (
                  <div className="profile-warning">
                    <span>No credential profiles configured.</span>
                    <button
                      type="button"
                      className="ns-btn"
                      onClick={() => setProfileEditorOpen(true)}
                    >
                      + Create Profile
                    </button>
                  </div>
                ) : (
                  <>
                    <select aria-label="Credential profile"
                      id="credential-profile"
                      value={selectedProfileId}
                      onChange={(e) => setSelectedProfileId(e.target.value)}
                      className="ns-select"
                      aria-invalid={!selectedProfileId}
                    >
                      <option value="">Select a profile...</option>
                      {profiles.map((profile) => (
                        <option key={profile.id} value={profile.id}>
                          {profile.name}
                        </option>
                      ))}
                    </select>
                    <span className="form-hint">
                      {selectedProfile
                        ? `Uses: ${selectedProfile.username}@:${selectedProfile.port} (${selectedProfile.auth_type})`
                        : 'All authentication settings come from the selected profile'}
                      {' · '}
                      <button
                        type="button"
                        className="link-button"
                        onClick={() => setProfileEditorOpen(true)}
                      >
                        New profile
                      </button>
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Jump (Bastion) Section — SSH only. Either a JumpHost record
                or another Session can be selected as the jump endpoint. */}
            {!isEnterprise && protocol === 'ssh' && <div className="form-section">
              <h3>Jump (Bastion)</h3>
              <p className="form-hint">
                Connect through an intermediary SSH server. You can pick another Session
                as the jump (one source of truth per machine) or a dedicated Jump Host record.
              </p>

              <div className="form-group">
                <label htmlFor="jump-host">Jump</label>
                <select className="ns-select"
                  id="jump-host"
                  value={jumpSelection}
                  onChange={(e) => setJumpSelection(e.target.value)}
                >
                  {(() => {
                    // The "inherit" option label reflects what the profile would
                    // give us — could be a JumpHost OR a Session OR direct.
                    const profile = selectedProfile;
                    let inheritedName = 'direct';
                    if (profile?.jump_host_id) {
                      inheritedName = jumpHosts.find(j => j.id === profile.jump_host_id)?.name ?? '(deleted jump host)';
                    } else if (profile?.jump_session_id) {
                      const sess = jumpSessions.find(s => s.id === profile.jump_session_id);
                      inheritedName = sess ? `session: ${sess.name}` : '(deleted session)';
                    }
                    return (
                      <option value="">{`Inherit from profile (${inheritedName})`}</option>
                    );
                  })()}
                  {jumpSessions.length > 0 && (
                    <optgroup label="Sessions">
                      {jumpSessions
                        // Don't let the user pick THIS session as its own jump.
                        .filter((s) => !session || s.id !== session.id)
                        .map((s) => (
                          <option key={`session:${s.id}`} value={`session:${s.id}`}>
                            {s.name} ({s.host})
                          </option>
                        ))}
                    </optgroup>
                  )}
                  {jumpHosts.length > 0 && (
                    <optgroup label="Jump Hosts">
                      {jumpHosts.map((jh) => {
                        const jumpProfile = profiles.find(p => p.id === jh.profile_id);
                        return (
                          <option key={`host:${jh.id}`} value={`host:${jh.id}`}>
                            {jh.name} ({jumpProfile?.username || '?'}@{jh.host}:{jh.port})
                          </option>
                        );
                      })}
                    </optgroup>
                  )}
                </select>
                <span className="form-hint">
                  By default the session inherits the jump configured on its profile.
                  Pick a different one here to override. Manage Jump Host records in
                  Settings &gt; Jump Hosts.
                </span>
              </div>

              {/* "Used as jump by N" hint — visible when editing an existing
                  session that other artifacts depend on. */}
              {jumpDependents && (jumpDependents.sessions.length > 0
                  || jumpDependents.tunnels.length > 0
                  || jumpDependents.profiles.length > 0) && (
                <div className="form-hint">
                  <strong>Used as jump by:</strong>{' '}
                  {[
                    jumpDependents.sessions.length > 0 && `${jumpDependents.sessions.length} session(s)`,
                    jumpDependents.tunnels.length > 0 && `${jumpDependents.tunnels.length} tunnel(s)`,
                    jumpDependents.profiles.length > 0 && `${jumpDependents.profiles.length} profile(s)`,
                  ].filter(Boolean).join(', ')}.
                  {' '}This session must remain a leaf — adding a jump here will be rejected by the agent.
                </div>
              )}
            </div>}

            {/* Port Forwarding Section (Phase 06.3) - SSH only */}
            {protocol === 'ssh' && <div className="form-section">
              <h3>Port Forwarding</h3>
              <p className="form-hint">
                Create SSH tunnels to access remote services locally or expose local services to the remote host.
              </p>

              {portForwards.length > 0 && (
                <div className="port-forwards-list">
                  {portForwards.map((fwd) => (
                    <div key={fwd.id} className={`port-forward-item ${!fwd.enabled ? 'disabled' : ''}`}>
                      <Switch
                        size="sm"
                        checked={fwd.enabled}
                        onChange={() => handleTogglePortForward(fwd.id)}
                        label={`Enable port forward ${formatPortForward(fwd)}`}
                      />
                      <span className="port-forward-type">
                        {PORT_FORWARD_TYPE_OPTIONS.find(o => o.value === fwd.forward_type)?.label || fwd.forward_type}
                      </span>
                      <span className="port-forward-spec">{formatPortForward(fwd)}</span>
                      <Tooltip label="Delete"><button
                        className="ns-btn ns-btn--ghost ns-btn--danger ns-icon-btn"
                        onClick={() => handleDeletePortForward(fwd.id)}
                        aria-label="Delete"
                      >
                        {Icons.trash}
                      </button></Tooltip>
                    </div>
                  ))}
                </div>
              )}

              <div className="port-forward-add">
                <Tooltip label="Forward type"><select aria-label="Forward type"
                  value={newForwardType}
                  onChange={(e) => setNewForwardType(e.target.value as PortForwardType)}
                  className="ns-select port-forward-type-select"
                >
                  {PORT_FORWARD_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value} title={opt.description}>
                      {opt.label}
                    </option>
                  ))}
                </select></Tooltip>
                <input
                  type="number"
                  placeholder="Local port"
                  value={newLocalPort}
                  onChange={(e) => setNewLocalPort(e.target.value ? parseInt(e.target.value) : '')}
                  className="ns-input port-forward-local"
                  min={1}
                  max={65535}
                />
                {newForwardType !== 'dynamic' && (
                  <>
                    <span className="port-forward-arrow">
                      {newForwardType === 'local' ? '->' : '<-'}
                    </span>
                    <input data-ai-fill="off"
                      type="text"
                      placeholder="Remote host"
                      value={newRemoteHost}
                      onChange={(e) => setNewRemoteHost(e.target.value)}
                      className="ns-input port-forward-host"
                    />
                    <input
                      type="number"
                      placeholder="Port"
                      value={newRemotePort}
                      onChange={(e) => setNewRemotePort(e.target.value ? parseInt(e.target.value) : '')}
                      className="ns-input port-forward-remote"
                      min={1}
                      max={65535}
                    />
                  </>
                )}
                <Tooltip label="Add port forward"><button
                  className="ns-btn ns-btn--primary ns-icon-btn"
                  onClick={handleAddPortForward}
                  disabled={
                    newLocalPort === '' ||
                    (newForwardType !== 'dynamic' && (!newRemoteHost.trim() || newRemotePort === ''))
                  }
                  aria-label="Add port forward"
                >
                  {Icons.plus}
                </button></Tooltip>
              </div>
            </div>}

            {/* Legacy SSH Section - SSH only */}
            {protocol === 'ssh' && <div className="form-section">
              <h3>Compatibility</h3>
              <p className="form-hint">
                Options for connecting to older or specialized network devices.
              </p>

              <div className="form-group">
                <div className="setting-row">
                  <div>
                    <label>Legacy SSH Algorithms</label>
                    <span className="form-hint">
                      Enable older, less secure algorithms for compatibility with legacy devices (e.g., older Cisco switches, HP ProCurve, etc.).
                    </span>
                  </div>
                  <Switch checked={legacySsh} onChange={setLegacySsh} label="Legacy SSH Algorithms" />
                </div>
              </div>
            </div>}

            {/* SFTP Starting Directory - SSH only */}
            {protocol === 'ssh' && <div className="form-group">
              <label htmlFor="sftp-start-path">SFTP Starting Directory</label>
              <input data-ai-fill="off"
                id="sftp-start-path"
                type="text"
                value={sftpStartPath}
                onChange={(e) => setSftpStartPath(e.target.value)}
                placeholder="e.g. /var/log or disk0:/ (optional)"
                className="ns-input"
              />
              <span className="form-hint">
                Directory to open when starting SFTP. Leave empty for auto-detect based on device type.
              </span>
            </div>}
          </div>
        )}

        {/* Console Tab — OOB console access via a terminal server */}
        {activeTab === 'console' && (
          <div className="settings-tab-content">
            <div className="form-section">
              <h3>Console Access</h3>
              <p className="form-hint">
                Out-of-band console via a terminal server (Opengear, Cisco async, Avocent, Lantronix, …).
                NetStacks connects to the terminal server on the port mapped to this device&apos;s serial
                line; the resulting shell is the device console. Leave empty to disable.
              </p>

              <div className="form-group">
                <label htmlFor="console-protocol">Protocol</label>
                <select className="ns-select"
                  id="console-protocol"
                  value={consoleProtocol}
                  onChange={(e) => setConsoleProtocol(e.target.value as Protocol)}
                >
                  {PROTOCOL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <div className="form-row">
                  <div className="form-group" style={{ flex: 3 }}>
                    <label htmlFor="console-host">Terminal Server</label>
                    <input data-ai-fill="off"
                      id="console-host"
                      type="text"
                      value={consoleHost}
                      onChange={(e) => setConsoleHost(e.target.value)}
                      placeholder="oob-site1.example.net or 10.0.0.5"
                      className="ns-input"
                    />
                  </div>
                  <div className="form-group" style={{ flex: 1 }}>
                    <label htmlFor="console-port">Port</label>
                    <input
                      id="console-port"
                      type="number"
                      min={1}
                      max={65535}
                      value={consolePort}
                      onChange={(e) => setConsolePort(e.target.value === '' ? '' : parseInt(e.target.value, 10))}
                      placeholder={consoleProtocol === 'telnet' ? '2001' : '3001'}
                      className="ns-input"
                    />
                  </div>
                </div>
                <span className="form-hint">
                  Opengear: serial port N → SSH 3000+N (Telnet 2000+N). Cisco async line N → Telnet 2000+N.
                </span>
              </div>

              <div className="form-group">
                <label htmlFor="console-profile">
                  Terminal Server Credential Profile
                  {consoleProtocol === 'telnet' && <span className="form-hint"> (optional)</span>}
                </label>
                <select
                  id="console-profile"
                  value={consoleProfileId}
                  onChange={(e) => setConsoleProfileId(e.target.value)}
                  className="ns-select"
                  aria-invalid={consoleProtocol === 'ssh' && !!consoleHost.trim() && !consoleProfileId}
                >
                  <option value="">{consoleProtocol === 'telnet' ? 'None (no login prompt)' : 'Select a profile...'}</option>
                  {profiles.map((profile) => (
                    <option key={profile.id} value={profile.id}>
                      {profile.name} ({profile.username})
                    </option>
                  ))}
                </select>
                <span className="form-hint">
                  Login for the terminal server itself, not the device. A jump configured on this
                  profile is honoured (for OOB networks behind a bastion).
                  {' · '}
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => setProfileEditorOpen(true)}
                  >
                    New profile
                  </button>
                </span>
              </div>

              {consoleProtocol === 'ssh' && (
                <div className="form-group">
                  <div className="setting-row">
                    <div>
                      <label>Legacy SSH Algorithms</label>
                      <span className="form-hint">
                        Older terminal-server firmware often needs legacy key exchange and ciphers.
                      </span>
                    </div>
                    <Switch checked={consoleLegacySsh} onChange={setConsoleLegacySsh} label="Legacy SSH Algorithms (console)" />
                  </div>
                </div>
              )}

              {(consoleHost.trim() || consolePort !== '') && (
                <button
                  type="button"
                  className="ns-btn"
                  onClick={() => {
                    setConsoleHost('');
                    setConsolePort('');
                    setConsoleProfileId('');
                    setConsoleLegacySsh(false);
                  }}
                >
                  Clear console access
                </button>
              )}
            </div>
          </div>
        )}

        {/* Terminal Tab */}
        {activeTab === 'terminal' && (
          <div className="settings-tab-content">
            <div className="form-group">
              <div className="setting-row">
                <div>
                  <label>Auto-Reconnect</label>
                  <span className="form-hint">Automatically reconnect when disconnected</span>
                </div>
                <Switch checked={autoReconnect} onChange={setAutoReconnect} label="Auto-Reconnect" />
              </div>
            </div>

            {autoReconnect && (
              <div className="form-group">
                <label htmlFor="reconnect-delay">Reconnect Delay (seconds)</label>
                <ClampedNumberInput
                  id="reconnect-delay"
                  value={reconnectDelay}
                  onCommit={setReconnectDelay}
                  min={1}
                  max={60}
                  style={{ width: '100px' }}
                />
              </div>
            )}

            <div className="form-group">
              <label htmlFor="scrollback-lines">Scrollback Lines</label>
              <ClampedNumberInput
                id="scrollback-lines"
                value={scrollbackLines}
                onCommit={setScrollbackLines}
                min={100}
                max={100000}
                style={{ width: '120px' }}
              />
              <span className="form-hint">Number of lines to keep in terminal history</span>
            </div>

            <div className="form-group">
              <div className="setting-row">
                <div>
                  <label>Local Echo</label>
                  <span className="form-hint">Echo typed characters locally</span>
                </div>
                <Switch checked={localEcho} onChange={setLocalEcho} label="Local Echo" />
              </div>
            </div>

            <div className="form-section">
              <h3>Auto Commands on Connect</h3>
              <p className="form-hint">
                Commands that run automatically after SSH connection establishes. Useful for "enable", "terminal length 0", etc.
              </p>

              {autoCommands.length > 0 && (
                <div className="auto-commands-list">
                  {autoCommands.map((cmd, index) => (
                    <div key={index} className="auto-command-item">
                      <code>{cmd}</code>
                      <Tooltip label="Remove command"><button aria-label="Remove command"
                        type="button"
                        className="ns-btn ns-btn--ghost ns-btn--danger ns-icon-btn"
                        onClick={() => {
                          setAutoCommands(autoCommands.filter((_, i) => i !== index));
                        }}
                      >
                        ×
                      </button></Tooltip>
                    </div>
                  ))}
                </div>
              )}

              <div className="form-group">
                <div className="input-group">
                  <AITabInput
                    aria-label="Command to run on connect"
                    value={newAutoCommand}
                    onChange={(e) => setNewAutoCommand(e.target.value)}
                    aiField="command to run on connect"
                    aiPlaceholder="One CLI command to send right after login (e.g. disable paging); not already in the list"
                    aiContext={{ host, cliFlavor, existing: autoCommands.join('; ') }}
                    onAIValue={setNewAutoCommand}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newAutoCommand.trim()) {
                        e.preventDefault();
                        setAutoCommands([...autoCommands, newAutoCommand.trim()]);
                        setNewAutoCommand('');
                      }
                    }}
                    placeholder="Enter command..."
                  />
                  <button
                    type="button"
                    className="ns-btn"
                    onClick={() => {
                      if (newAutoCommand.trim()) {
                        setAutoCommands([...autoCommands, newAutoCommand.trim()]);
                        setNewAutoCommand('');
                      }
                    }}
                    disabled={!newAutoCommand.trim()}
                  >
                    Add
                  </button>
                </div>
              </div>
            </div>

            <div className="form-section">
              <h3>AI Features</h3>
              <div className="form-group">
                <label htmlFor="cli-flavor">CLI Flavor</label>
                <select className="ns-select"
                  id="cli-flavor"
                  value={cliFlavor}
                  onChange={(e) => setCliFlavor(e.target.value as CliFlavor)}
                >
                  {CLI_FLAVOR_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <span className="form-hint">
                  Set the device CLI type for AI command suggestions. Auto-detect lets the AI figure it out from context.
                </span>
              </div>
            </div>

            <div className="form-section">
              <h3>Display</h3>
              <div className="form-group">
                <label>Terminal Theme</label>
                <select aria-label="Terminal Theme" className="ns-select"
                  value={terminalTheme || ''}
                  onChange={(e) => setTerminalTheme(e.target.value || null)}
                >
                  <option value="">Default</option>
                  {TERMINAL_THEMES.map((theme) => (
                    <option key={theme.id} value={theme.id}>
                      {theme.name}
                    </option>
                  ))}
                </select>
                <span className="form-hint">
                  Color theme for this session's terminal. Leave as Default to use the global setting.
                </span>
              </div>

              <div className="form-group">
                <label>Font Family</label>
                <select aria-label="Font Family" className="ns-select"
                  value={fontFamily || ''}
                  onChange={(e) => handleFontFamilyChange(e.target.value || null)}
                >
                  {FONT_FAMILY_OPTIONS.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <span className="form-hint">
                  Font for this session's terminal. Requires the font to be installed on your system.
                </span>
              </div>

              <div className="form-group">
                <label htmlFor="session-font-size">
                  Font Size: {fontSizeOverride ?? 14}px
                </label>
                <div className="slider-container">
                  <span className="slider-label">8</span>
                  <input
                    id="session-font-size"
                    type="range"
                    value={fontSizeOverride ?? 14}
                    onChange={(e) => handleFontSizeChange(parseInt(e.target.value))}
                    min={8}
                    max={32}
                    step={1}
                    className="font-size-slider"
                  />
                  <span className="slider-label">32</span>
                </div>
                <span className="form-hint">
                  Drag to adjust font size. Changes preview in real-time.
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Context Tab (only for existing sessions) */}
        {activeTab === 'context' && isEditing && session && (
          <div className="settings-tab-content">
            <SessionContextEditor
              sessionId={session.id}
              currentUser={selectedProfile?.username || 'Unknown'}
              initialExpandedId={initialContextId}
            />
          </div>
        )}

        {/* Cisco NSO links (only for existing sessions) */}
        {activeTab === 'nso' && isEditing && session && nsoAvailable && (
          <div className="settings-tab-content">
            <SessionNsoTab session={session} value={nsoLinks} onChange={setNsoLinks} />
          </div>
        )}

        {/* Device Memory Tab (only for existing sessions) */}
        {activeTab === 'memory' && isEditing && session && (
          <div className="settings-tab-content">
            <DeviceMemoryEditor
              sessionId={session.id}
              currentUser={selectedProfile?.username || 'Unknown'}
            />
          </div>
        )}
      </div>

      <DialogFooter
        primary={{
          label: saving ? 'Saving...' : onSaveAndOpenConsole ? 'Save & Open Console' : 'Save',
          onClick: () => handleSave(onSaveAndOpenConsole !== undefined),
          disabled: saving,
        }}
        onCancel={handleClose}
        leading={onSaveAndOpenConsole && (
          <button className="ns-btn" onClick={() => handleSave()} disabled={saving}>
            {saving ? 'Saving...' : 'Save'}
          </button>
        )}
      />

      {/* Inline profile creation (SSH tab shortcut) */}
      <ProfileEditorDialog
        isOpen={profileEditorOpen}
        profile={null}
        cloneFrom={null}
        profiles={profiles}
        onClose={() => setProfileEditorOpen(false)}
        onSaved={() => {
          setProfileEditorOpen(false);
          const known = new Set(profiles.map((p) => p.id));
          listProfiles()
            .then((next) => {
              setProfiles(next);
              // Auto-select the profile that was just created.
              const created = next.find((p) => !known.has(p.id));
              if (created) setSelectedProfileId(created.id);
            })
            .catch(() => {});
          window.dispatchEvent(new Event('profiles-changed'));
        }}
      />
    </ModalFrame>
  );
}

export default SessionSettingsDialog;
