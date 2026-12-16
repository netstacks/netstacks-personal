// MopExecuteTab — extracted from MopWorkspace.renderExecuteTab
// Renders the Execute sub-tab: phase progress, config bar,
// phase/rollback controls, manual-mode drivers, device step list, output pane

import { useCallback, useMemo, useState } from 'react';
import type React from 'react';
import './MopWorkspace.css';
import type { MopStep, MopStepType } from '../../types/change';
import type { Session } from '../../api/sessions';
import type { DeviceSummary } from '../../api/enterpriseDevices';
import type {
  MopExecutionDevice,
  MopExecutionStep,
  ControlMode,
  ExecutionStrategy,
  OnFailureBehavior,
} from '../../types/mop';
import type { MopExecutionState } from '../../hooks/useMopExecution';
import type { UseMopExecutionReturn } from '../../hooks/useMopExecution';
import type { UseAiPilotReturn } from '../../hooks/useAiPilot';
import type { UseMopExecuteViewReturn } from './useMopExecuteView';
import type { QuickAction } from '../../types/quickAction';
import type { Script } from '../../api/scripts';
import type { CliFlavor } from '../../types/enrichment';
import { CLI_FLAVOR_META } from '../../lib/cliFlavorMeta';
import {
  STEP_SECTIONS,
  DEVICE_STATUS_CLASSES,
  EXEC_STATUS_COLORS,
  EXEC_STATUS_LABELS,
  PHASE_STEP_TYPES,
  capitalize,
  isExecutionFinished,
  type PhaseStepType,
} from './constants';
import { resolveMopVariables, type VariableIssue } from '../../lib/mopVariables';
import {
  stepAppliesToDevice,
  scopedDeviceCount,
  sortPlanSteps,
  devicesEligibleForPhase,
  previousPhaseIncomplete,
  findNextPendingStep,
  pendingStepsInPhase,
  phaseResultNotes,
  stepCountLabel,
} from './mopHelpers';

import DialogFooter from '../DialogFooter';
import Tooltip from '../Tooltip';
import ModalFrame from '../ModalFrame';
import { MopNsoApprovalPanel, MopNsoRunOptions } from './MopNsoRun';
import { withoutNsoSteps } from './nsoLane';
import type { NsoExecutionOptions } from '../../types/mop';
// ============================================================================
// Props Interface
// ============================================================================

export interface MopExecuteExecProps {
  execution: MopExecutionState['execution'];
  devices: MopExecutionDevice[];
  execState: MopExecutionState;
  execHook: UseMopExecutionReturn;
  // Execution config
  controlMode: ControlMode;
  setControlMode: (v: ControlMode) => void;
  executionStrategy: ExecutionStrategy;
  setExecutionStrategy: (v: ExecutionStrategy) => void;
  onFailure: OnFailureBehavior;
  setOnFailure: (v: OnFailureBehavior) => void;
  // Execution flow
  executionStarting: boolean;
  runningPhase: string | null;
  rollbackRunning: boolean;
  executingStepId: string | null;
}

export interface MopExecutePlanProps {
  // Plan steps (for pre-execution preview)
  steps: MopStep[];
  stepCount: number;
  stepsBySection: Record<MopStepType, MopStep[]>;
  selectedDeviceIds: Set<string>;
  selectedDeviceList: (DeviceSummary | Session)[];
  // Per-device steps
  hasPerDeviceSteps: boolean;
  perDeviceSteps: Record<string, MopStep[]>;
  // Quick actions & scripts (for output panel details)
  quickActions: QuickAction[];
  scripts: Script[];
  // Approval gating
  isApprovalGated: boolean | string | null;
  approvalStatus: string;
  // Plan variables: resolved map per selected device id (preview) and the
  // `device → variable` problems that block Start
  variableMaps: Record<string, Record<string, string>>;
  variableIssues: VariableIssue[];
}

export interface MopExecuteAiProps {
  aiRiskLevel: string | null;
  aiRiskReason: string | null;
  aiRiskChecking: boolean;
  aiPilot: UseAiPilotReturn;
  /** An AI provider is set up; AI Pilot is offered only then. */
  aiAvailable?: boolean;
}

export interface MopExecuteActions {
  startExecutionFlow: () => void;
  handleRunPhase: (stepType: PhaseStepType) => void;
  /** Automatic mode: run every remaining phase (resumes a paused run first). */
  handleRunAll: () => void;
  handleExecuteStep: (stepId: string) => void;
  handleSkipStep: (stepId: string) => void;
  handleRunNextStep: () => void;
  handleRunPendingInPhase: (deviceId: string, stepType: MopStepType) => void;
  handleRunStepOnAllDevices: (stepId: string) => void;
  /** Roll back one device, or every device when called without an id. */
  handleRunRollback: (deviceId?: string) => void;
  handleAbort: (reason?: string) => void;
  handleComplete: () => void;
  handleNewExecution: () => void;
  handleSaveEditStep: (stepId: string) => void;
  getStepStatusColor: (status: string) => string;
  getDeviceStatusInfo: (device: MopExecutionDevice) => { passed: number; failed: number; total: number; label: string };
  // Tab switching
  setActiveTab: (tab: 'plan' | 'devices' | 'execute' | 'review' | 'history') => void;
  // Formatters
  formatDurationMs: (ms: number) => string;
}

/** Present only when the plan has NSO steps and NSO is on. */
export interface MopExecuteNsoProps {
  options: NsoExecutionOptions;
  setOptions: (next: NsoExecutionOptions) => void;
  /** Recorded as approved_by on commits. */
  approver: string;
}

export interface MopExecuteTabProps {
  nso?: MopExecuteNsoProps;
  /** Split-pane view state (selection, collapsed phases, rollback, editing). */
  view: UseMopExecuteViewReturn;
  exec: MopExecuteExecProps;
  plan: MopExecutePlanProps;
  actions: MopExecuteActions;
  ai: MopExecuteAiProps;
}


const PHASES: { key: string; label: string; stepType?: PhaseStepType }[] = [
  { key: 'pre_checks', label: 'Pre-Checks', stepType: 'pre_check' },
  { key: 'changes', label: 'Changes', stepType: 'change' },
  { key: 'post_checks', label: 'Post-Checks', stepType: 'post_check' },
  { key: 'review', label: 'Review' },
];

const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

function flavorLabel(flavor: string | null | undefined): string | null {
  if (!flavor || flavor === 'auto') return null;
  const meta = CLI_FLAVOR_META[flavor as CliFlavor];
  return meta ? (meta.vendor ? `${meta.vendor} ${meta.platform}` : meta.platform) : flavor;
}

// ============================================================================
// Component
// ============================================================================

export default function MopExecuteTab({ view, exec, plan, actions, ai, nso }: MopExecuteTabProps) {
  const {
    execution,
    devices: executionDevices,
    execState,
    execHook,
    controlMode,
    setControlMode,
    executionStrategy,
    setExecutionStrategy,
    onFailure,
    setOnFailure,
    executionStarting,
    runningPhase,
    rollbackRunning,
    executingStepId,
  } = exec;
  const { currentPhase, progress: executionProgress } = view;
  const { selectedExecStepId, setSelectedExecStepId, selectedExecStepData } = view.selection;
  const { collapsedPhases, togglePhaseCollapse } = view.phases;
  const { rollbackVisible, setRollbackVisible } = view.rollback;
  const { expandedExecutionDevices, toggleExecutionDeviceExpand } = view.devices;
  const { editingStepId, setEditingStepId, editingStepCommand, setEditingStepCommand, handleStartEditStep } = view.editing;
  const {
    steps,
    stepCount,
    stepsBySection,
    selectedDeviceIds,
    selectedDeviceList,
    hasPerDeviceSteps,
    perDeviceSteps,
    quickActions,
    scripts,
    isApprovalGated,
    approvalStatus,
    variableMaps,
    variableIssues,
  } = plan;
  const { aiRiskLevel, aiRiskReason, aiRiskChecking, aiPilot, aiAvailable = false } = ai;
  const {
    startExecutionFlow,
    handleRunPhase,
    handleRunAll,
    handleExecuteStep,
    handleSkipStep,
    handleRunNextStep,
    handleRunPendingInPhase,
    handleRunStepOnAllDevices,
    handleRunRollback,
    handleAbort,
    handleComplete,
    handleNewExecution,
    handleSaveEditStep,
    getStepStatusColor,
    getDeviceStatusInfo,
    setActiveTab,
    formatDurationMs,
  } = actions;

  // Local UI state
  const { dialog, abortReason, setAbortReason, openDialog, closeDialog } = view.dialog;
  const [runAnyway, setRunAnyway] = useState<Set<string>>(new Set());

  const phaseIndex = PHASES.findIndex(p => {
    if (currentPhase === 'pre_checks' && p.key === 'pre_checks') return true;
    if (currentPhase === 'change_execution' && p.key === 'changes') return true;
    if (currentPhase === 'post_checks' && p.key === 'post_checks') return true;
    if (currentPhase === 'review' && p.key === 'review') return true;
    return false;
  });

  const hasSteps = stepCount > 0;
  const hasDevices = selectedDeviceIds.size > 0;
  const hasVariableIssues = variableIssues.length > 0;
  const canStart = hasSteps && hasDevices && !execution && !executionStarting && !hasVariableIssues;
  const isRunning = execution?.status === 'running';
  const isPaused = execution?.status === 'paused';
  const isFinished = isExecutionFinished(execution?.status);
  const isActive = isRunning || isPaused;
  const busy = !!runningPhase || rollbackRunning || !!execState.phaseRunning;
  const failedSteps = executionProgress?.failedSteps ?? 0;
  const pendingSteps = useMemo(
    () => executionDevices.reduce((n, d) => n + (execState.stepsByDevice[d.id] || []).filter(s => s.status === 'pending' && s.step_type !== 'rollback').length, 0),
    [executionDevices, execState.stepsByDevice],
  );
  const anyRollbackSteps = useMemo(
    () => executionDevices.some(d => (execState.stepsByDevice[d.id] || []).some(s => s.step_type === 'rollback')),
    [executionDevices, execState.stepsByDevice],
  );
  const stepsOf = useCallback((type: MopStepType) => executionDevices.flatMap(d => (execState.stepsByDevice[d.id] || []).filter(s => s.step_type === type)), [executionDevices, execState.stepsByDevice]);
  const awaitingApproval = useMemo(
    () => executionDevices.some(d => (execState.stepsByDevice[d.id] || []).some(s => s.status === 'awaiting_approval')),
    [executionDevices, execState.stepsByDevice],
  );
  // Rollback only makes sense once something may have been changed: a CLI
  // change that ran (even a failed one can be half-applied), or an NSO change
  // NSO actually committed. A dry-run awaiting approval, or one rejected or
  // refused by NSO, changed nothing.
  const changeApplied = stepsOf('change').some(s => s.execution_source === 'nso'
    ? s.nso_rollback_id != null || s.status === 'passed'
    : s.status === 'passed' || s.status === 'failed' || s.status === 'mocked');
  const canRollback = anyRollbackSteps && changeApplied;
  const [confirm, setConfirm] = useState<{ kind: 'rollback'; deviceId?: string } | { kind: 'phase'; stepType: PhaseStepType } | null>(null);
  const requestRollback = (deviceId?: string) => setConfirm({ kind: 'rollback', deviceId });

  // Step by step: crossing into a phase nobody has started yet asks first.
  const runNextWithGate = useCallback(() => {
    const next = findNextPendingStep(executionDevices, execState.stepsByDevice, selectedExecStepData?.device.id ?? null);
    if (next) {
      const t = next.step.step_type as MopStepType;
      const earlier: Partial<Record<MopStepType, MopStepType>> = { change: 'pre_check', post_check: 'change' };
      const before = earlier[t];
      if (before && stepsOf(before).length > 0 && stepsOf(t).every(s => s.status === 'pending')) {
        setConfirm({ kind: 'phase', stepType: t as PhaseStepType });
        return;
      }
    }
    handleRunNextStep();
  }, [executionDevices, execState.stepsByDevice, selectedExecStepData, stepsOf, handleRunNextStep]);

  const phaseName = (t: string) => PHASES.find(p => p.stepType === t)?.label ?? t.replace('_', ' ');
  const statusText = (() => {
    if (!execution || isFinished) return null;
    if (awaitingApproval) return 'Waiting on you: review the NSO dry-run and approve or reject it.';
    if (execState.phaseRunning) return `Running ${phaseName(execState.phaseRunning.stepType).toLowerCase()} on ${execState.phaseRunning.deviceIds.length} device${execState.phaseRunning.deviceIds.length !== 1 ? 's' : ''}…`;
    if (rollbackRunning) return 'Rolling back…';
    if (busy || executingStepId) return 'Running…';
    if (pendingSteps === 0) {
      return failedSteps > 0
        ? `Finished with ${failedSteps} step${failedSteps !== 1 ? 's' : ''} failed. Retry or skip them, roll back, or complete.`
        : 'All steps passed. Complete the execution, or roll back.';
    }
    if (isPaused) {
      return failedSteps > 0
        ? `Stopped: ${failedSteps} step${failedSteps !== 1 ? 's' : ''} failed. Retry or skip them, then ${controlMode === 'auto_run' ? 'Continue' : 'resume'}.`
        : `Paused. ${controlMode === 'auto_run' ? 'Continue' : 'Resume'} when ready.`;
    }
    return controlMode === 'manual' ? 'Ready: Run next step (Enter).' : controlMode === 'auto_run' ? 'Ready: press Continue.' : null;
  })();

  const rollbackTitle = !anyRollbackSteps
    ? 'No rollback steps in this plan'
    : busy ? 'Wait for the current phase to finish'
      : isFinished ? 'Run the rollback steps against the finished execution'
        : 'Run the rollback steps';

  const phaseCount = (stepType: PhaseStepType): string | number => {
    if (!execution) return (stepsBySection[stepType] || []).length;
    let total = 0, done = 0;
    for (const d of executionDevices) {
      const devSteps = execState.stepsByDevice[d.id] || [];
      const phaseSteps = devSteps.filter(s => s.step_type === stepType);
      total += phaseSteps.length;
      done += phaseSteps.filter(s => s.status === 'passed' || s.status === 'skipped' || s.status === 'mocked').length;
    }
    return `${done}/${total}`;
  };

  // A phase is ticked only when every step in it finished (pending = not done).
  const phaseFinished = (stepType?: PhaseStepType): boolean => {
    if (!stepType || !execution) return true;
    const list = stepsOf(stepType);
    return list.length > 0 && list.every(s => s.status === 'passed' || s.status === 'mocked' || (s.status === 'skipped' && s.error_message !== 'aborted'));
  };

  // Notes from the last phase / rollback (failures, skips, save errors, 409s)
  const phaseNotes = useMemo(() => {
    const summary = execState.lastPhaseSummary;
    if (!summary) return null;
    const lines: { deviceName: string; text: string; error: boolean }[] = [];
    for (const deviceId of summary.deviceIds) {
      const device = executionDevices.find(d => d.id === deviceId);
      const name = device?.device_name || deviceId;
      const err = summary.errors[deviceId];
      if (err) {
        lines.push({ deviceName: name, text: err, error: true });
        continue;
      }
      const result = execState.phaseResults[deviceId];
      if (!result) continue;
      const notes = phaseResultNotes(result);
      if (notes.length > 0) lines.push({ deviceName: name, text: notes.join(' · '), error: result.steps_failed > 0 || !!result.post_command_error });
    }
    const extras: string[] = [];
    if (summary.aborted) extras.push('Execution aborted (On Failure = Abort).');
    if (summary.paused) extras.push('Stopped after this phase.');
    if (lines.length === 0 && extras.length === 0) return null;
    return { stepType: summary.stepType, lines, extras };
  }, [execState.lastPhaseSummary, execState.phaseResults, executionDevices]);

  // Keyboard driver (manual mode): Enter = run selected/next, S = skip, N = next
  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!execution || isFinished || controlMode !== 'manual') return;
    const target = e.target as HTMLElement;
    if (EDITABLE_TAGS.has(target.tagName) || target.isContentEditable) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const selected = selectedExecStepData?.step ?? null;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (busy || executingStepId) return;
      if (awaitingApproval) return;
      if (selected && selected.status === 'pending' && isActive) handleExecuteStep(selected.id);
      else runNextWithGate();
    } else if (e.key === 's' || e.key === 'S') {
      e.preventDefault();
      if (selected && (selected.status === 'pending' || selected.status === 'failed') && isActive) handleSkipStep(selected.id);
    } else if (e.key === 'n' || e.key === 'N') {
      e.preventDefault();
      const next = findNextPendingStep(executionDevices, execState.stepsByDevice, selectedExecStepData?.device.id ?? null);
      if (next) setSelectedExecStepId(next.step.id);
    }
  }, [execution, isFinished, controlMode, selectedExecStepData, busy, executingStepId, isActive, awaitingApproval, handleExecuteStep, handleSkipStep, executionDevices, execState.stepsByDevice, setSelectedExecStepId, runNextWithGate]);

  const approvalPanel = (() => {
    if (!(nso && execution && !isFinished)) return null;
    const lanes = executionDevices.filter(d => !!d.nso_source_id);
    const waiting = lanes.flatMap(d => (execState.stepsByDevice[d.id] || []).filter(s => s.status === 'awaiting_approval'));
    const continueAfter = (stepId: string, done: MopExecutionStep | undefined) => {
      const step = waiting.find(s => s.id === stepId);
      if (!step || controlMode === 'manual') return;
      if (done?.status !== 'passed' && onFailure !== 'skip') {
        // A failed commit is a failed lane: on_failure decides, the phase stops.
        if (onFailure === 'abort') actions.handleAbort('NSO commit failed');
        else void execHook.pauseExecution().catch(() => {});
        return;
      }
      if (step.step_type === 'rollback') actions.handleRunRollback(step.execution_device_id);
      else if (controlMode === 'auto_run') handleRunAll();
      else actions.handleRunPhase(step.step_type as PhaseStepType);
    };
    return (
      <MopNsoApprovalPanel
        steps={waiting}
        approver={nso.approver}
        onCommit={async id => { continueAfter(id, await execHook.commitNsoStep(id, nso.approver)); }}
        onReject={async (id, reason) => { await execHook.rejectNsoStep(id, reason); }}
        onRefresh={async () => { for (const l of lanes) await execHook.loadSteps(l.id); }}
      />
    );
        })();

  const rollbackAllBtn = canRollback ? (
    <Tooltip label={rollbackTitle}><button
      className="ns-btn ns-btn--small mop-execute-rollback-btn"
      disabled={busy || awaitingApproval || !(isActive || isFinished)}
      onClick={() => requestRollback()}
    >
      {rollbackRunning ? 'Rolling back...' : 'Roll back all devices'}
    </button></Tooltip>
  ) : null;

  const onCompleteClick = () => {
    if (failedSteps > 0 || pendingSteps > 0) openDialog('complete');
    else handleComplete();
  };

  const completeLabel = failedSteps > 0 ? `Complete with ${failedSteps} failure${failedSteps !== 1 ? 's' : ''}` : 'Complete';

  return (
    <div className="mop-execute-tab" tabIndex={0} onKeyDown={handleKeyDown} data-testid="mop-execute-tab">
      {/* Phase progress bar */}
      <div className="mop-execute-phase-bar">
        {PHASES.map((phase, idx) => (
          <span key={phase.key} style={{ display: 'contents' }}>
            {idx > 0 && <span className="mop-execute-phase-arrow">&rarr;</span>}
            <span className={`mop-execute-phase ${idx === phaseIndex ? 'active' : ''} ${idx < phaseIndex && phaseFinished(phase.stepType) ? 'complete' : ''}`}>
              {idx < phaseIndex && phaseFinished(phase.stepType) && (
                <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" style={{ marginRight: 4 }}>
                  <path d="M6.5 12l-4-4 1.4-1.4L6.5 9.2l5.6-5.6L13.5 5z" />
                </svg>
              )}
              {phase.label}
              {phase.stepType && (
                <span className="mop-execute-phase-count">{phaseCount(phase.stepType)}</span>
              )}
            </span>
          </span>
        ))}
      </div>

      {/* Overall progress bar */}
      {execution && executionProgress && (
        <div className="mop-execute-progress-bar">
          <div
            className={`mop-execute-progress-fill ${executionProgress.failedSteps > 0 ? 'has-failures' : ''}`}
            style={{ width: `${executionProgress.percentComplete}%` }}
          />
          <span className="mop-execute-progress-label">
            {executionProgress.percentComplete}% complete
            {executionProgress.failedSteps > 0 && ` · ${executionProgress.failedSteps} failed`}
            {execState.phaseRunning && ` · running ${execState.phaseRunning.stepType.replace('_', ' ')} on ${execState.phaseRunning.deviceIds.length} device${execState.phaseRunning.deviceIds.length !== 1 ? 's' : ''}`}
          </span>
        </div>
      )}

      {/* Configuration bar */}
      <div className="mop-execute-config-bar">
        {/* AI Risk Badge */}
        {aiRiskLevel && (
          <Tooltip label={aiRiskReason || `Risk: ${aiRiskLevel}`}><div
            className={`mop-ai-risk-badge ${aiRiskLevel}`}
          >
            {aiRiskLevel === 'critical' && (
              <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor">
                <path d="M8 1l7 14H1L8 1zm-.5 5v4h1V6h-1zm0 5v1.5h1V11h-1z" />
              </svg>
            )}
            {capitalize(aiRiskLevel)} Risk
          </div></Tooltip>
        )}
        {aiRiskChecking && (
          <div className="mop-ai-risk-badge checking">
            <span className="mop-ai-loading small" /> Checking...
          </div>
        )}

        <div className="mop-execute-config-group">
          <label>Run</label>
          <div className="ns-segmented mop-execute-config-select" role="group" aria-label="How to run">
            {(['auto_run', 'manual', ...(aiAvailable ? ['ai_pilot'] : [])] as ControlMode[]).map(m => (
              <Tooltip key={m} label={
                m === 'auto_run' ? 'Runs pre-checks, changes and post-checks back to back; stops on a failure or an NSO approval'
                  : m === 'manual' ? 'You run each step (Enter = next step)'
                  : 'An AI assistant comments on and can drive the run'
              }><button
                className={`ns-segment mop-execute-config-option ${controlMode === m ? 'active' : ''}`}
                onClick={() => setControlMode(m)}
                // Switch between automatic and step-by-step any time the run is idle; AI Pilot is chosen up front.
                disabled={!!execution && (busy || m === 'ai_pilot' || controlMode === 'ai_pilot' || isFinished)}
              >
                {m === 'manual' ? 'Step by step' : m === 'auto_run' ? 'Automatic' : 'AI Pilot'}
              </button></Tooltip>
            ))}
          </div>
        </div>

        {!execution && (
          <span className="mop-execute-summary">
            {selectedDeviceIds.size} device{selectedDeviceIds.size !== 1 ? 's' : ''} · {stepCount} step{stepCount !== 1 ? 's' : ''}
          </span>
        )}

        <div style={{ flex: 1 }} />

        {!execution ? (
          isApprovalGated ? (
            <span className="mop-approval-gate-label">
              {approvalStatus === 'pending_review' ? 'Awaiting Approval' : 'Rejected — Edit & Resubmit'}
            </span>
          ) : (
            <Tooltip label={!hasSteps ? 'Add steps first' : !hasDevices ? 'Select devices first' : hasVariableIssues ? 'Resolve the variable issues listed below first' : 'Start execution'}><button
              className="ns-btn mop-workspace-header-btn ns-btn--primary"
              disabled={!canStart}
              onClick={startExecutionFlow}
            >
              {executionStarting ? 'Starting...' : 'Start'}
            </button></Tooltip>
          )
        ) : isFinished ? (
          <div style={{ display: 'flex', gap: 6 }}>
            <span className="mop-execute-finished-label" style={{ color: EXEC_STATUS_COLORS[execution.status] }}>
              {EXEC_STATUS_LABELS[execution.status] || capitalize(execution.status)}
            </span>
            <Tooltip label="Reset the view for another run — this execution stays available in Review"><button
              className="ns-btn mop-workspace-header-btn"
              onClick={() => openDialog('new')}
            >
              New Execution
            </button></Tooltip>
            <button
              className="ns-btn mop-workspace-header-btn ns-btn--primary"
              onClick={() => setActiveTab('review')}
            >
              View Results
            </button>
          </div>
        ) : (
          <div className="mop-execute-config-group" style={{ flexDirection: 'row', gap: 6 }}>
            {isRunning && (
              <button className="ns-btn mop-workspace-header-btn" onClick={() => execHook.pauseExecution()} disabled={busy}>
                Pause
              </button>
            )}
            {isPaused && controlMode !== 'auto_run' && (
              <button className="ns-btn mop-workspace-header-btn ns-btn--primary" onClick={() => execHook.resumeExecution()} disabled={busy}>
                Resume
              </button>
            )}
            <Tooltip label={pendingSteps > 0 ? `${pendingSteps} step${pendingSteps !== 1 ? 's' : ''} still pending` : 'Mark the execution complete'}><button
              className="ns-btn mop-workspace-header-btn ns-btn--primary"
              onClick={onCompleteClick}
              disabled={busy || !!executingStepId}
            >
              {completeLabel}
            </button></Tooltip>
            <Tooltip label="Abort the execution (asks for confirmation)"><button
              className="ns-btn mop-workspace-header-btn ns-btn--danger"
              onClick={() => openDialog('abort')}
            >
              Abort
            </button></Tooltip>
          </div>
        )}
      </div>

      {/* Advanced settings (before the run; every one has a default) */}
      {!execution && (
        <details className="mop-execute-advanced">
          <summary>Advanced</summary>
          <div className="mop-execute-advanced-body">
            <div className="mop-execute-config-group">
              <label>Devices</label>
              <div className="ns-segmented mop-execute-config-select">
                {(['sequential', 'parallel_by_phase'] as ExecutionStrategy[]).map(strategy => (
                  <Tooltip key={strategy} label={strategy === 'sequential' ? 'One device at a time per phase' : 'All devices at once per phase'}><button
                    className={`ns-segment mop-execute-config-option ${executionStrategy === strategy ? 'active' : ''}`}
                    onClick={() => setExecutionStrategy(strategy)}
                  >
                    {strategy === 'sequential' ? 'Sequential' : 'Parallel'}
                  </button></Tooltip>
                ))}
              </div>
            </div>
            <div className="mop-execute-config-group">
              <label>When a step fails</label>
              <div className="ns-segmented mop-execute-config-select">
                {(['pause', 'skip', 'abort'] as OnFailureBehavior[]).map(b => (
                  <Tooltip key={b} label={
                      b === 'pause' ? 'Stop after the phase so you can look'
                        : b === 'skip' ? 'Keep going on the remaining devices and phases'
                        : 'Abort the execution after the first device with failures'
                    }><button
                    className={`ns-segment mop-execute-config-option ${onFailure === b ? 'active' : ''}`}
                    onClick={() => setOnFailure(b)}
                  >
                    {b === 'pause' ? 'Stop' : b === 'skip' ? 'Keep going' : 'Abort'}
                  </button></Tooltip>
                ))}
              </div>
            </div>
            {controlMode === 'ai_pilot' && (
              <div className="mop-execute-config-group">
                <label>AI involvement</label>
                <select
                  className="ns-select"
                  aria-label="AI involvement"
                  value={aiPilot.state.level}
                  onChange={e => aiPilot.setLevel(Number(e.target.value) as 1 | 2 | 3 | 4)}
                >
                  <option value={1}>Comment on each result</option>
                  <option value={2}>Suggest the next step, you approve</option>
                  <option value={3}>Run the next phase when the AI says proceed</option>
                  <option value={4}>Run every phase after you approve the plan</option>
                </select>
              </div>
            )}
            {nso && <MopNsoRunOptions options={nso.options} onChange={nso.setOptions} />}
          </div>
        </details>
      )}

      {statusText && (
        <div className={`mop-execute-status ${awaitingApproval ? 'waiting' : isPaused && failedSteps > 0 ? 'stopped' : ''}`} role="status">{statusText}</div>
      )}

      {/* Automatic: one Continue (runs every remaining phase) */}
      {execution && controlMode === 'auto_run' && !isFinished && (
        <div className="mop-execute-autorun-bar">
          {(pendingSteps > 0 || isPaused) && (
            <Tooltip label={awaitingApproval ? 'Approve or reject the NSO dry-run first' : 'Run the remaining phases; stops on a failure or an NSO approval'}><button
              className="ns-btn mop-workspace-header-btn ns-btn--primary"
              disabled={busy || !!executingStepId || awaitingApproval || !isActive}
              onClick={handleRunAll}
            >
              {busy ? 'Running…' : 'Continue'}
            </button></Tooltip>
          )}
          <span style={{ flex: 1 }} />
          {rollbackAllBtn}
        </div>
      )}

      {/* Phase controls (auto-run / AI pilot) + rollback */}
      {execution && controlMode === 'ai_pilot' && !isFinished && (
        <div className="mop-execute-autorun-bar">
          {PHASE_STEP_TYPES.map(stepType => {
            const phase = PHASES.find(p => p.stepType === stepType)!;
            const isCurrentPhaseRunning = runningPhase === stepType || execState.phaseRunning?.stepType === stepType;
            const eligible = devicesEligibleForPhase(executionDevices, execState.stepsByDevice, stepType).length;
            const blocked = previousPhaseIncomplete(executionDevices, execState.stepsByDevice, stepType) && !runAnyway.has(stepType);
            const disabled = busy || awaitingApproval || eligible === 0 || blocked;
            const title = isCurrentPhaseRunning ? `Running ${phase.label}…`
              : eligible === 0 ? `No pending ${phase.label.toLowerCase()} on any device`
              : blocked ? 'Run the previous phase first (or use "Run anyway")'
              : `Run ${phase.label} on ${eligible} device${eligible !== 1 ? 's' : ''}`;
            return (
              <span key={phase.key} className="mop-execute-phase-btn-group">
                <Tooltip label={title}><button
                  className={`ns-btn mop-workspace-header-btn ${isCurrentPhaseRunning ? '' : 'ns-btn--primary'}`}
                  disabled={disabled}
                  onClick={() => handleRunPhase(stepType)}
                >
                  {isCurrentPhaseRunning ? `Running ${phase.label}...` : `Run ${phase.label}`}
                </button></Tooltip>
                {blocked && eligible > 0 && !busy && (
                  <Tooltip label="Ignore phase order for this phase"><button
                    className="mop-execute-run-anyway"
                    onClick={() => setRunAnyway(prev => new Set(prev).add(stepType))}
                  >
                    Run anyway
                  </button></Tooltip>
                )}
              </span>
            );
          })}
          <span style={{ flex: 1 }} />
          {rollbackAllBtn}
        </div>
      )}

      {/* Step by step */}
      {execution && controlMode === 'manual' && !isFinished && (
        <div className="mop-execute-autorun-bar mop-execute-manual-bar">
          <Tooltip label={awaitingApproval ? 'Approve or reject the NSO dry-run first' : !isActive ? 'Resume the execution first' : pendingSteps === 0 ? 'No pending steps' : 'Run the next pending step (Enter)'}><button
            className="ns-btn mop-workspace-header-btn ns-btn--primary"
            onClick={runNextWithGate}
            disabled={busy || !!executingStepId || !isActive || pendingSteps === 0 || awaitingApproval}
          >
            Run next step
          </button></Tooltip>
          <Tooltip label="Skip the selected step (S)"><button
            className="ns-btn mop-workspace-header-btn"
            onClick={() => selectedExecStepData && handleSkipStep(selectedExecStepData.step.id)}
            disabled={!isActive || !selectedExecStepData || !(selectedExecStepData.step.status === 'pending' || selectedExecStepData.step.status === 'failed')}
          >
            Skip selected
          </button></Tooltip>
          <span className="mop-execute-manual-hint">Enter = run · S = skip · N = select next</span>
          <span style={{ flex: 1 }} />
          {rollbackAllBtn}
        </div>
      )}

      {/* Rollback once the execution is finished (the agent accepts rollback in complete/failed/aborted) */}
      {execution && isFinished && canRollback && (
        <div className="mop-execute-autorun-bar">
          {rollbackAllBtn}
          <span className="mop-execute-manual-hint">Runs each device's rollback steps with the platform's config wrapper.</span>
        </div>
      )}

      {/* Notes from the last phase / rollback */}
      {phaseNotes && (
        <div className="mop-execute-phase-notes" data-testid="mop-phase-notes">
          <div className="mop-execute-phase-notes-title">
            Last {phaseNotes.stepType.replace('_', ' ')} run
          </div>
          {phaseNotes.lines.map(line => (
            <div key={line.deviceName} className={`mop-execute-phase-note ${line.error ? 'error' : ''}`}>
              <strong>{line.deviceName}</strong>: {line.text}
            </div>
          ))}
          {phaseNotes.extras.map(extra => (
            <div key={extra} className="mop-execute-phase-note">{extra}</div>
          ))}
        </div>
      )}

      {/* AI Pilot panels */}
      {controlMode === 'ai_pilot' && aiPilot.state.active && execution && (
        <>
          {/* AI Pilot header — shows active level + emergency off switch.
              Critical for L4 (Autopilot) where the only off-switch otherwise
              is to close the tab. */}
          <div className="mop-ai-pilot-header">
            <div className="mop-ai-pilot-header-status">
              <span className="mop-ai-pilot-header-dot" />
              <span>AI Pilot active · L{aiPilot.state.level}</span>
              {aiPilot.state.driving && <span className="mop-ai-pilot-driving">running phases automatically…</span>}
              {aiPilot.state.processing && !aiPilot.state.driving && <Tooltip label="AI thinking"><span className="mop-ai-loading small" role="img" aria-label="AI thinking" /></Tooltip>}
            </div>
            <Tooltip label="Deactivate AI Pilot — execution stays running, AI stops driving"><button
              className="ns-btn mop-workspace-header-btn"
              onClick={aiPilot.deactivate}
            >
              Stop AI Pilot
            </button></Tooltip>
          </div>

          {/* L4 plan approval gate */}
          {aiPilot.state.level === 4 && !aiPilot.state.planApproved && (
            <div className="mop-ai-pilot-gate">
              <div className="mop-ai-pilot-gate-icon">
                <svg viewBox="0 0 16 16" width="20" height="20" fill="currentColor">
                  <path d="M8 1a7 7 0 100 14A7 7 0 008 1zM7 4h2v5H7V4zm0 6h2v2H7v-2z" />
                </svg>
              </div>
              <div className="mop-ai-pilot-gate-content">
                <strong>L4 Autopilot requires plan approval</strong>
                <p>On approval the pilot runs pre-checks, the change and post-checks back to back. Each phase gate must come back "proceed" with enough confidence; any failed step, other recommendation or low confidence stops it and hands control back to you.</p>
              </div>
              <button className="ns-btn mop-workspace-header-btn ns-btn--primary" onClick={aiPilot.approvePlan}>
                Approve Plan
              </button>
            </div>
          )}

          {/* Confidence escalation */}
          {aiPilot.state.escalated && (
            <div className="mop-ai-pilot-escalation">
              <div className="mop-ai-pilot-gate-icon">
                <svg viewBox="0 0 16 16" width="20" height="20" fill="#f48747">
                  <path d="M8 1l7 14H1L8 1zm-.5 5v4h1V6h-1zm0 5v1.5h1V11h-1z" />
                </svg>
              </div>
              <div className="mop-ai-pilot-gate-content">
                <strong>AI confidence below threshold</strong>
                <p>The AI is uncertain about the current state. Human review recommended before continuing.</p>
              </div>
              <button
                className="ns-btn mop-workspace-header-btn"
                onClick={() => aiPilot.activate(aiPilot.state.level)}
              >
                Acknowledge &amp; Continue
              </button>
            </div>
          )}

          {/* L2 suggestion dialog */}
          {aiPilot.state.currentSuggestion && (
            <div className="mop-ai-pilot-suggestion">
              <div className="mop-ai-pilot-suggestion-header">
                <svg viewBox="0 0 16 16" width="14" height="14" fill="#c586c0">
                  <path d="M8 1C4.1 1 1 4.1 1 8s3.1 7 7 7 7-3.1 7-7-3.1-7-7-7zm0 12c-2.8 0-5-2.2-5-5s2.2-5 5-5 5 2.2 5 5-2.2 5-5 5z" />
                </svg>
                AI Suggestion
                <span className="mop-ai-pilot-confidence">
                  {(aiPilot.state.currentSuggestion.confidence * 100).toFixed(0)}% confident
                </span>
              </div>
              <div className="mop-ai-pilot-suggestion-body">
                <strong>Action: </strong>{aiPilot.state.currentSuggestion.action.replace(/_/g, ' ')}
                <p>{aiPilot.state.currentSuggestion.rationale}</p>
              </div>
              <div className="mop-ai-pilot-suggestion-actions">
                <button className="ns-btn mop-workspace-header-btn ns-btn--primary" onClick={aiPilot.approveSuggestion}>
                  Approve
                </button>
                <button className="ns-btn mop-workspace-header-btn" onClick={aiPilot.dismissSuggestion}>
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {/* L3 phase gate dialog */}
          {aiPilot.state.phaseGate && (
            <div className="mop-ai-pilot-gate">
              <div className="mop-ai-pilot-gate-content">
                <strong>Phase Gate: {aiPilot.state.phaseGate.phase.replace(/_/g, ' ')}</strong>
                <p>{aiPilot.state.phaseGate.rationale}</p>
                <div className="mop-ai-pilot-gate-results">
                  {aiPilot.state.phaseGate.deviceResults.map(d => (
                    <span key={d.name} className="mop-ai-pilot-gate-device">
                      {d.name}: {d.passed}/{d.total}
                      {d.failed > 0 && <span className="mop-ai-pilot-gate-failed"> ({d.failed} failed)</span>}
                    </span>
                  ))}
                </div>
                <span className={`mop-ai-pilot-recommendation ${aiPilot.state.phaseGate.recommendation}`}>
                  AI recommends: {aiPilot.state.phaseGate.recommendation}
                </span>
              </div>
              <div className="mop-ai-pilot-suggestion-actions">
                <button className="ns-btn mop-workspace-header-btn ns-btn--primary" onClick={aiPilot.approvePhaseGate}>
                  Proceed
                </button>
                <button className="ns-btn mop-workspace-header-btn ns-btn--danger" onClick={aiPilot.rejectPhaseGate}>
                  Pause
                </button>
              </div>
            </div>
          )}

          {/* AI commentary feed */}
          {aiPilot.state.commentary.length > 0 && (
            <div className="mop-ai-pilot-commentary">
              <div className="mop-ai-pilot-commentary-header">
                <svg viewBox="0 0 16 16" width="12" height="12" fill="#c586c0">
                  <path d="M8 1C4.1 1 1 4.1 1 8s3.1 7 7 7 7-3.1 7-7-3.1-7-7-7z" />
                </svg>
                AI Commentary
                <span style={{ flex: 1 }} />
                <Tooltip label="Clear"><button className="ns-btn ns-btn--ghost ns-icon-btn ns-btn--small mop-plan-step-action-btn" onClick={aiPilot.clearCommentary} aria-label="Clear">
                  <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor">
                    <path d="M8 1a7 7 0 100 14A7 7 0 008 1zm3 8H5V7h6v2z" />
                  </svg>
                </button></Tooltip>
              </div>
              <div className="mop-ai-pilot-commentary-feed">
                {aiPilot.state.commentary.slice(-10).map(entry => (
                  <div key={entry.id} className={`mop-ai-pilot-comment ${entry.type}`}>
                    <span className="mop-ai-pilot-comment-time">
                      {new Date(entry.timestamp).toLocaleTimeString()}
                    </span>
                    {entry.deviceName && (
                      <span className="mop-ai-pilot-comment-device">{entry.deviceName}</span>
                    )}
                    {entry.stepCommand && (
                      <span className="mop-ai-pilot-comment-cmd">{entry.stepCommand}</span>
                    )}
                    <span className="mop-ai-pilot-comment-msg">{entry.message}</span>
                    {entry.confidence != null && (
                      <span className={`mop-ai-pilot-confidence ${entry.confidence < 0.5 ? 'low' : ''}`}>
                        {(entry.confidence * 100).toFixed(0)}%
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* Pre-start block: unresolved placeholders / empty required variables */}
      {!execution && hasVariableIssues && (
        <div className="mop-workspace-banner error mop-variable-issues" role="alert" data-testid="mop-variable-issues">
          <span className="mop-variable-issues-title">
            Execution is blocked until every device resolves its variables (Plan tab → Variables, Devices tab → per-device values):
          </span>
          <ul>
            {variableIssues.map(issue => (
              <li key={`${issue.deviceId}:${issue.name}`}>
                {issue.deviceName} → <code>{`{{${issue.name}}}`}</code>{' '}
                {issue.reason === 'required' ? '(required, no value)' : '(not declared)'}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Execution content */}
      <div className="mop-execute-content">
        {!hasSteps && !hasDevices && !execution && !executionStarting ? (
          <div className="mop-workspace-empty">
            <div className="mop-workspace-empty-icon">
              <svg viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.4">
                <polygon points="5,3 19,12 5,21" />
              </svg>
            </div>
            <h3>Ready to Execute</h3>
            <p>Add steps to your plan and select target devices to start execution.</p>
            <div className="mop-workspace-empty-actions">
              <button className="ns-btn mop-workspace-header-btn" onClick={() => setActiveTab('plan')}>
                Go to Plan
              </button>
              <button className="ns-btn mop-workspace-header-btn" onClick={() => setActiveTab('devices')}>
                Go to Devices
              </button>
            </div>
          </div>
        ) : executionStarting ? (
          <div className="mop-workspace-empty">
            <p>Creating execution and cloning steps to devices...</p>
          </div>
        ) : !execution ? (
          /* Pre-execution preview: show plan steps and selected devices */
          <div className="mop-execute-split-pane">
            <div className="mop-execute-left">
              {/* NSO lane preview: NSO steps run once, through the NSO server */}
              {nso && selectedDeviceList.length > 0 && (
                <div className="mop-execute-device-panel pending">
                  <div className="mop-execute-device-header" style={{ cursor: 'default' }}>
                    <span className="mop-execute-device-status pending" />
                    <span className="mop-step-source-badge nso">NSO</span>
                    <span className="mop-execute-device-name">NSO lane</span>
                    <span style={{ flex: 1 }} />
                    <span className="mop-execute-device-progress">{stepCountLabel(steps.filter(s => s.execution_source === 'nso').length)}</span>
                  </div>
                  <div className="mop-execute-device-steps">
                    {sortPlanSteps(steps.filter(s => s.execution_source === 'nso')).map((step, idx) => (
                      <div key={step.id} className="mop-execute-step pending">
                        <div className="mop-execute-step-main">
                          <span className="mop-execute-step-status pending" style={{ background: '#6e7681' }} />
                          <span className="mop-execute-step-order">{idx + 1}</span>
                          <span className="mop-execute-step-command">{step.step_type.replace('_', '-')} · {step.nso_kind ?? 'nso'}: {step.nso_target_label || step.description || 'not configured'}</span>
                          <span style={{ flex: 1 }} />
                          <span className="mop-execute-step-status-label pending">
                            {step.nso_kind === 'check' ? 'Runs directly' : step.nso_kind === 'rollback' ? 'Preview, then approve' : 'Dry-run, then approve'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Selected devices summary */}
              {selectedDeviceList.length > 0 ? (
                selectedDeviceList.map(device => {
                  const deviceName = 'name' in device ? device.name : (device as Session).name;
                  const deviceHost = 'host' in device ? device.host : '';
                  // NSO steps run once on the NSO lane (previewed above), not per device.
                  const devicePlanSteps = withoutNsoSteps(hasPerDeviceSteps ? (perDeviceSteps[device.id] || steps) : steps);
                  const scopedSteps = sortPlanSteps(devicePlanSteps).filter(s => stepAppliesToDevice(s, device.id));
                  // Matches the start flow: with an NSO lane, a session with nothing of its own is left out.
                  if (nso && scopedSteps.length === 0) return null;
                  const flavor = flavorLabel((device as Session).cli_flavor);
                  return (
                    <div key={device.id} className="mop-execute-device-panel pending">
                      <div className="mop-execute-device-header" style={{ cursor: 'default' }}>
                        <span className="mop-execute-device-status pending" />
                        <span className="mop-execute-device-name">{deviceName}</span>
                        <span className="mop-execute-device-host">{deviceHost}</span>
                        {flavor && <Tooltip label="CLI flavor"><span className="mop-execute-flavor-badge">{flavor}</span></Tooltip>}
                        <span style={{ flex: 1 }} />
                        <span className="mop-execute-device-progress">
                          {scopedSteps.length === devicePlanSteps.length
                            ? stepCountLabel(scopedSteps.length)
                            : `${scopedSteps.length} of ${devicePlanSteps.length} ${devicePlanSteps.length === 1 ? 'step' : 'steps'}`}
                        </span>
                      </div>
                      <div className="mop-execute-device-steps">
                        {STEP_SECTIONS.filter(s => s.type !== 'rollback').map(({ type, label, color }) => {
                          const sectionSteps = scopedSteps.filter(s => s.step_type === type);
                          if (sectionSteps.length === 0) return null;
                          const phaseKey = `preview:${device.id}:${type}`;
                          const isPhaseCollapsed = collapsedPhases.has(phaseKey);
                          return (
                            <div key={type} className={`mop-execute-step-group ${isPhaseCollapsed ? 'collapsed' : ''}`}>
                              <div
                                className="mop-execute-step-group-header"
                                onClick={() => togglePhaseCollapse(phaseKey)}
                              >
                                <span className={`mop-execute-step-group-chevron ${isPhaseCollapsed ? '' : 'expanded'}`}>
                                  <svg viewBox="0 0 16 16" width="10" height="10" fill="currentColor">
                                    <path d="M6 4l4 4-4 4z" />
                                  </svg>
                                </span>
                                <span className="mop-plan-section-dot" style={{ background: color }} />
                                <span>{label}</span>
                                <span className="mop-execute-step-group-count">{sectionSteps.length}</span>
                              </div>
                              {!isPhaseCollapsed && sectionSteps.map((step, idx) => {
                                const scoped = step.device_scope === 'specific';
                                const n = scoped ? scopedDeviceCount(step, selectedDeviceIds) : selectedDeviceIds.size;
                                const deviceVars = variableMaps[device.id];
                                const resolvedCommand = deviceVars ? resolveMopVariables(step.command, deviceVars) : step.command;
                                const wasResolved = resolvedCommand !== step.command;
                                return (
                                  <div key={step.id} className="mop-execute-step pending">
                                    <div className="mop-execute-step-main">
                                      <span className="mop-execute-step-status pending" style={{ background: '#6e7681' }} />
                                      <span className="mop-execute-step-order" style={{ color }}>{idx + 1}</span>
                                      {step.execution_source === 'quick_action' && <span className="mop-step-source-badge api">API</span>}
                                      {step.execution_source === 'script' && <span className="mop-step-source-badge script">Script</span>}
                                      <span
                                        className={`mop-execute-step-command ${wasResolved ? 'resolved' : ''}`}
                                        title={wasResolved ? `Template: ${step.command}` : undefined}
                                      >
                                        {resolvedCommand || '(empty)'}
                                      </span>
                                      {scoped && (
                                        <Tooltip label="Device scope from the Devices tab"><span className="mop-execute-step-scope">
                                          ({n} of {selectedDeviceIds.size} devices)
                                        </span></Tooltip>
                                      )}
                                      <span style={{ flex: 1 }} />
                                      <span className="mop-execute-step-status-label pending">Pending</span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              ) : hasSteps ? (
                <div className="mop-workspace-empty" style={{ height: '100%' }}>
                  <p>Select devices in the Devices tab to preview execution.</p>
                  <button className="ns-btn mop-workspace-header-btn" onClick={() => setActiveTab('devices')}>Go to Devices</button>
                </div>
              ) : (
                <div className="mop-workspace-empty" style={{ height: '100%' }}>
                  <p>Add steps in the Plan tab.</p>
                  <button className="ns-btn mop-workspace-header-btn" onClick={() => setActiveTab('plan')}>Go to Plan</button>
                </div>
              )}
            </div>
            <div className="mop-execute-right">
              <div className="mop-execute-output-empty">
                <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.3">
                  <rect x="2" y="3" width="20" height="18" rx="2" />
                  <line x1="2" y1="9" x2="22" y2="9" />
                </svg>
                <span>Step output will appear here during execution</span>
              </div>
            </div>
          </div>
        ) : (
          /* Split-pane: steps on left, selected step output on right */
          <div className="mop-execute-split-pane">
            {/* Left panel — device step list */}
            <div className="mop-execute-left">
              {executionDevices.map(device => {
                const deviceSteps = execState.stepsByDevice[device.id] || [];
                const statusInfo = getDeviceStatusInfo(device);
                const isExpanded = expandedExecutionDevices.has(device.id);
                const statusClass = DEVICE_STATUS_CLASSES[device.status] || 'pending';
                const hasRollback = deviceSteps.some(s => s.step_type === 'rollback');
                const isDeviceSkipped = device.status === 'skipped';
                const devicePhaseRunning = !!execState.phaseRunning?.deviceIds.includes(device.id);
                const flavor = flavorLabel(device.cli_flavor);

                return (
                  <div key={device.id} className={`mop-execute-device-panel ${statusClass}`}>
                    <div
                      className="mop-execute-device-header"
                      onClick={() => toggleExecutionDeviceExpand(device.id)}
                    >
                      <span className={`mop-execute-device-status ${statusClass}`} />
                      <span className="mop-execute-device-name">{device.device_name}</span>
                      <span className="mop-execute-device-host">{device.device_host}</span>
                      {flavor && <Tooltip label="CLI flavor (drives the config wrapper)"><span className="mop-execute-flavor-badge">{flavor}</span></Tooltip>}
                      {isDeviceSkipped && <span className="mop-execute-device-skipped">Skipped</span>}
                      {devicePhaseRunning && <Tooltip label="Phase running"><span className="mop-ai-loading small" role="img" aria-label="Phase running" /></Tooltip>}
                      <span style={{ flex: 1 }} />
                      <span className="mop-execute-device-progress">
                        {statusInfo.label}
                      </span>
                      {hasRollback && !isDeviceSkipped && canRollback && (
                        <Tooltip label={busy ? 'Wait for the current phase to finish' : !(isActive || isFinished) ? 'Start the execution first' : 'Run this device\'s rollback steps'}><button
                          className="ns-btn ns-btn--small mop-execute-rollback-btn ns-btn--danger"
                          disabled={busy || !(isActive || isFinished)}
                          onClick={(e) => { e.stopPropagation(); requestRollback(device.id); }}
                        >
                          <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor">
                            <polygon points="4,2 13,8 4,14" />
                          </svg>
                          Run rollback
                        </button></Tooltip>
                      )}
                      {hasRollback && (
                        <Tooltip label="Show / hide rollback steps"><button
                          className={`ns-btn ns-btn--small mop-execute-rollback-btn ${rollbackVisible.has(device.id) ? 'active' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setRollbackVisible(prev => {
                              const next = new Set(prev);
                              if (next.has(device.id)) next.delete(device.id);
                              else next.add(device.id);
                              return next;
                            });
                          }}
                        >
                          <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor">
                            <path d="M8 1v2a5 5 0 110 10v2a7 7 0 100-14zm0 4v2l3 3h-2v2H7V10H5l3-3z" />
                          </svg>
                          Rollback
                        </button></Tooltip>
                      )}
                      <span className={`mop-execute-device-chevron ${isExpanded ? 'expanded' : ''}`}>
                        <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor">
                          <path d="M6 4l4 4-4 4z" />
                        </svg>
                      </span>
                    </div>
                    {device.nso_source_id && approvalPanel}

                    {isExpanded && (
                      <div className="mop-execute-device-steps">
                        {STEP_SECTIONS.map(({ type, label, color }) => {
                          const phaseSteps = deviceSteps
                            .filter(s => s.step_type === type)
                            .sort((a, b) => a.step_order - b.step_order);
                          if (phaseSteps.length === 0) return null;
                          const phaseKey = `${device.id}:${type}`;
                          // Rollback is always listed but collapsed until toggled
                          const isRollback = type === 'rollback';
                          const isPhaseCollapsed = isRollback ? !rollbackVisible.has(device.id) : collapsedPhases.has(phaseKey);
                          const toggleGroup = () => {
                            if (isRollback) {
                              setRollbackVisible(prev => {
                                const next = new Set(prev);
                                if (next.has(device.id)) next.delete(device.id);
                                else next.add(device.id);
                                return next;
                              });
                            } else {
                              togglePhaseCollapse(phaseKey);
                            }
                          };
                          const pendingHere = pendingStepsInPhase(phaseSteps, type).length;
                          const canRunPhaseHere = controlMode === 'manual' && !isRollback && isActive && !isDeviceSkipped && pendingHere > 0 && !busy && !executingStepId;

                          return (
                            <div key={type} className={`mop-execute-step-group ${isPhaseCollapsed ? 'collapsed' : ''}`}>
                              <div
                                className="mop-execute-step-group-header"
                                onClick={toggleGroup}
                              >
                                <span className={`mop-execute-step-group-chevron ${isPhaseCollapsed ? '' : 'expanded'}`}>
                                  <svg viewBox="0 0 16 16" width="10" height="10" fill="currentColor">
                                    <path d="M6 4l4 4-4 4z" />
                                  </svg>
                                </span>
                                <span className="mop-plan-section-dot" style={{ background: color }} />
                                <span>{label}</span>
                                <span className="mop-execute-step-group-count">
                                  {phaseSteps.filter(s => s.status === 'passed' || s.status === 'mocked' || s.status === 'skipped').length}/{phaseSteps.length}
                                </span>
                                <span style={{ flex: 1 }} />
                                {canRunPhaseHere && (
                                  <Tooltip label={`Run the ${pendingHere} pending ${label.toLowerCase()} on ${device.device_name}, in order`}><button
                                    className="ns-btn ns-btn--small"
                                    onClick={(e) => { e.stopPropagation(); handleRunPendingInPhase(device.id, type); }}
                                  >
                                    Run pending ({pendingHere})
                                  </button></Tooltip>
                                )}
                              </div>

                              {!isPhaseCollapsed && phaseSteps.map((step, idx) => {
                                const isExecuting = executingStepId === step.id;
                                const isEditing = editingStepId === step.id;
                                const isSelected = selectedExecStepId === step.id;
                                const stepActive = isActive && !isDeviceSkipped && !busy;
                                const canRun = controlMode === 'manual' && step.status === 'pending' && stepActive;
                                const canRunAll = canRun && executionDevices.length > 1 && !isRollback;
                                const canRetry = step.status === 'failed' && stepActive;
                                const canSkip = (step.status === 'pending' || step.status === 'failed') && stepActive;
                                const canEdit = step.status === 'pending' && stepActive;
                                const canReset = step.status === 'skipped' && stepActive;
                                const failedAssertions = step.assertion_results?.filter(a => !a.passed).length ?? 0;

                                return (
                                  <div
                                    key={step.id}
                                    className={`mop-execute-step ${step.status} ${isSelected ? 'selected' : ''}`}
                                    onClick={() => setSelectedExecStepId(step.id)}
                                  >
                                    <div className="mop-execute-step-main">
                                      <Tooltip label={step.status}><span
                                        className={`mop-execute-step-status ${step.status}`}
                                        style={{ background: getStepStatusColor(step.status) }}
                                        role="img" aria-label={step.status}
                                      /></Tooltip>
                                      <span className="mop-execute-step-order" style={{ color }}>{idx + 1}</span>
                                      {step.execution_source === 'quick_action' && <span className="mop-step-source-badge api">API</span>}
                                      {step.execution_source === 'script' && <span className="mop-step-source-badge script">Script</span>}
                                      {step.execution_source === 'nso' && <span className="mop-step-source-badge nso">NSO</span>}

                                      {step.execution_source === 'nso' && !isEditing ? (
                                        <span className="mop-execute-step-command">
                                          {step.nso_kind ?? 'nso'}: {step.nso_target_label || 'NSO step'}
                                        </span>
                                      ) : isEditing ? (
                                        <input data-ai-fill="off" aria-label="Step command"
                                          className="mop-execute-step-edit-input"
                                          value={editingStepCommand}
                                          onChange={(e) => setEditingStepCommand(e.target.value)}
                                          onBlur={() => handleSaveEditStep(step.id)}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter') { e.preventDefault(); handleSaveEditStep(step.id); }
                                            if (e.key === 'Escape') setEditingStepId(null);
                                          }}
                                          onClick={(e) => e.stopPropagation()}
                                          autoFocus
                                        />
                                      ) : (
                                        <span className="mop-execute-step-command">
                                          {step.command || '(empty)'}
                                        </span>
                                      )}

                                      {step.error_message && (
                                        <span className="mop-execute-step-error-mark" title={step.error_message}>!</span>
                                      )}
                                      {failedAssertions > 0 && (
                                        <Tooltip label={`${failedAssertions} assertion${failedAssertions !== 1 ? 's' : ''} failed`}><span className="mop-assertion-pill fail small">
                                          {failedAssertions} assert
                                        </span></Tooltip>
                                      )}

                                      <span style={{ flex: 1 }} />

                                      {step.duration_ms != null && (
                                        <span className="mop-execute-step-duration">
                                          {formatDurationMs(step.duration_ms)}
                                        </span>
                                      )}

                                      <span className={`mop-execute-step-status-label ${step.status}`}>
                                        {isExecuting ? 'Running...' : capitalize(step.status)}
                                      </span>

                                      <div className="mop-execute-step-actions">
                                        {canRun && (
                                          <Tooltip label="Run this step"><button
                                            className="ns-btn ns-btn--ghost ns-icon-btn ns-btn--small mop-execute-step-action-btn"
                                            onClick={(e) => { e.stopPropagation(); handleExecuteStep(step.id); }}
                                            disabled={isExecuting || !!executingStepId}
                                            aria-label="Run this step"
                                          >
                                            <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor">
                                              <polygon points="4,2 13,8 4,14" />
                                            </svg>
                                          </button></Tooltip>
                                        )}
                                        {canRunAll && (
                                          <Tooltip label="Run this step on all devices"><button
                                            className="ns-btn ns-btn--ghost ns-icon-btn ns-btn--small mop-execute-step-action-btn"
                                            onClick={(e) => { e.stopPropagation(); handleRunStepOnAllDevices(step.id); }}
                                            disabled={isExecuting || !!executingStepId}
                                            aria-label="Run this step on all devices"
                                          >
                                            <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor">
                                              <polygon points="2,2 8,8 2,14" />
                                              <polygon points="8,2 14,8 8,14" />
                                            </svg>
                                          </button></Tooltip>
                                        )}
                                        {canRetry && (
                                          <Tooltip label="Retry this step"><button
                                            className="ns-btn ns-btn--ghost ns-icon-btn ns-btn--small mop-execute-step-action-btn"
                                            onClick={(e) => { e.stopPropagation(); handleExecuteStep(step.id); }}
                                            disabled={!!executingStepId}
                                            aria-label="Retry this step"
                                          >
                                            <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor">
                                              <path d="M13 8a5 5 0 01-5 5 5 5 0 01-5-5 5 5 0 015-5v2l3-3-3-3v2a7 7 0 107 7h-2z" />
                                            </svg>
                                          </button></Tooltip>
                                        )}
                                        {canSkip && (
                                          <Tooltip label="Skip this step"><button
                                            className="ns-btn ns-btn--ghost ns-icon-btn ns-btn--small mop-execute-step-action-btn"
                                            onClick={(e) => { e.stopPropagation(); handleSkipStep(step.id); }}
                                            aria-label="Skip this step"
                                          >
                                            <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor">
                                              <path d="M4 3l5 5-5 5V3zm6 0h2v10h-2V3z" />
                                            </svg>
                                          </button></Tooltip>
                                        )}
                                        {/* The inline input is single-line; multi-line blocks are edited in the Plan tab */}
                                        {canEdit && !isEditing && !step.command.includes('\n') && (
                                          <Tooltip label="Edit command before running"><button
                                            className="ns-btn ns-btn--ghost ns-icon-btn ns-btn--small mop-execute-step-action-btn"
                                            onClick={(e) => { e.stopPropagation(); handleStartEditStep(step); }}
                                            aria-label="Edit command before running"
                                          >
                                            <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor">
                                              <path d="M13.23 1h-1.46L3.52 9.25l-.16.22L1 13.59 2.41 15l4.12-2.36.22-.16L15 4.23V2.77L13.23 1zM2.41 13.59l1.51-3 1.45 1.45-2.96 1.55zm3.83-2.06L4.47 9.76l6.69-6.69 1.77 1.77-6.69 6.69z" />
                                            </svg>
                                          </button></Tooltip>
                                        )}
                                        {canReset && (
                                          <Tooltip label="Revert to pending"><button
                                            className="ns-btn ns-btn--ghost ns-icon-btn ns-btn--small mop-execute-step-action-btn"
                                            onClick={(e) => { e.stopPropagation(); execHook.updateStepOutput(step.id, { output: '', status: 'pending' }); }}
                                            aria-label="Revert to pending"
                                          >
                                            <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor">
                                              <path d="M8 1v2a5 5 0 110 10v2a7 7 0 100-14z" />
                                            </svg>
                                          </button></Tooltip>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Right panel — selected step output */}
            <div className="mop-execute-right">
              {selectedExecStepData ? (
                <>
                  <div className="mop-execute-output-header">
                    <div className="mop-execute-output-meta">
                      {selectedExecStepData.step.execution_source === 'quick_action' && <span className="mop-step-source-badge api">API</span>}
                      {selectedExecStepData.step.execution_source === 'script' && <span className="mop-step-source-badge script">Script</span>}
                      <span className="mop-execute-output-command">{selectedExecStepData.step.command}</span>
                      <span className="mop-execute-output-device">{selectedExecStepData.device.device_name}</span>
                    </div>
                    <div className="mop-execute-output-status-row">
                      <span
                        className={`mop-execute-step-status-label ${selectedExecStepData.step.status}`}
                      >
                        {executingStepId === selectedExecStepData.step.id ? 'Running...' : capitalize(selectedExecStepData.step.status)}
                      </span>
                      {selectedExecStepData.step.duration_ms != null && (
                        <span className="mop-execute-step-duration">
                          {formatDurationMs(selectedExecStepData.step.duration_ms)}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Why the step failed (transport, vendor error marker, assertion, config save) */}
                  {selectedExecStepData.step.error_message && (
                    <div className="mop-execute-error-message" data-testid="mop-step-error">
                      {selectedExecStepData.step.error_message}
                    </div>
                  )}

                  {/* Evaluated expected_output assertions */}
                  {selectedExecStepData.step.assertion_results && selectedExecStepData.step.assertion_results.length > 0 && (
                    <div className="mop-assertion-results" data-testid="mop-assertion-results">
                      {selectedExecStepData.step.assertion_results.map((a, i) => (
                        <span
                          key={`${a.assertion}-${i}`}
                          className={`mop-assertion-pill ${a.passed ? 'pass' : 'fail'}`}
                          title={a.detail || (a.passed ? 'Passed' : 'Failed')}
                        >
                          {a.passed ? '✓' : '✗'} {a.assertion}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Request details for API / Script steps */}
                  {selectedExecStepData.step.execution_source === 'quick_action' && (
                    <div className="mop-execute-request-details">
                      <div className="mop-execute-request-title">Request</div>
                      {selectedExecStepData.step.quick_action_id && (() => {
                        const qa = quickActions.find(q => q.id === selectedExecStepData.step.quick_action_id);
                        if (!qa) return <span className="mop-execute-request-line">Action: {selectedExecStepData.step.quick_action_id}</span>;
                        return (
                          <>
                            <span className="mop-execute-request-line"><strong>{qa.method}</strong> {qa.path}</span>
                            {qa.headers && Object.keys(qa.headers).length > 0 && (
                              <span className="mop-execute-request-line mop-dim">Headers: {Object.keys(qa.headers).join(', ')}</span>
                            )}
                          </>
                        );
                      })()}
                      {selectedExecStepData.step.quick_action_variables && Object.keys(selectedExecStepData.step.quick_action_variables).length > 0 && (
                        <div className="mop-execute-request-vars">
                          <span className="mop-execute-request-line mop-dim">Variables (resolved):</span>
                          {Object.entries(selectedExecStepData.step.quick_action_variables).map(([k, v]) => (
                            <span key={k} className="mop-execute-request-line">&nbsp;&nbsp;{k} = <code>{String(v)}</code></span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {selectedExecStepData.step.execution_source === 'script' && (
                    <div className="mop-execute-request-details">
                      <div className="mop-execute-request-title">Script Execution</div>
                      {selectedExecStepData.step.script_id && (() => {
                        const sc = scripts.find(s => s.id === selectedExecStepData.step.script_id);
                        return <span className="mop-execute-request-line">Script: <strong>{sc?.name || selectedExecStepData.step.script_id}</strong></span>;
                      })()}
                      {selectedExecStepData.step.script_args && Object.keys(selectedExecStepData.step.script_args).length > 0 && (
                        <div className="mop-execute-request-vars">
                          <span className="mop-execute-request-line mop-dim">Parameters (as sent):</span>
                          {Object.entries(selectedExecStepData.step.script_args).map(([k, v]) => (
                            <span key={k} className="mop-execute-request-line">&nbsp;&nbsp;{k} = <code>{String(v)}</code></span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="mop-execute-output-body">
                    {selectedExecStepData.step.output ? (
                      <>
                        {(selectedExecStepData.step.execution_source === 'quick_action' || selectedExecStepData.step.execution_source === 'script') && (
                          <div className="mop-execute-response-title">Response</div>
                        )}
                        <pre>{selectedExecStepData.step.output}</pre>
                      </>
                    ) : executingStepId === selectedExecStepData.step.id || execState.phaseRunning?.deviceIds.includes(selectedExecStepData.device.id) ? (
                      <div className="mop-execute-output-waiting">
                        <span className="mop-ai-loading small" /> {selectedExecStepData.step.status === 'running' || executingStepId === selectedExecStepData.step.id ? 'Executing...' : 'Waiting for this step...'}
                      </div>
                    ) : (
                      <div className="mop-execute-output-empty-msg">No output yet</div>
                    )}
                  </div>
                  {selectedExecStepData.step.ai_feedback && (
                    <div className="mop-execute-output-ai-feedback">
                      <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" opacity="0.6">
                        <path d="M8 1C4.1 1 1 4.1 1 8s3.1 7 7 7 7-3.1 7-7-3.1-7-7-7zm0 12c-2.8 0-5-2.2-5-5s2.2-5 5-5 5 2.2 5 5-2.2 5-5 5zm-.5-3h1v1h-1v-1zm0-6h1v5h-1V4z" />
                      </svg>
                      <span>{selectedExecStepData.step.ai_feedback}</span>
                    </div>
                  )}
                </>
              ) : (
                <div className="mop-execute-output-empty">
                  <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.3">
                    <rect x="2" y="3" width="20" height="18" rx="2" />
                    <line x1="2" y1="9" x2="22" y2="9" />
                  </svg>
                  <span>Select a step to view its output</span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Confirm: crossing into the next phase (step by step) or rolling back */}
      {confirm && (() => {
        if (confirm.kind === 'phase') {
          const before: PhaseStepType = confirm.stepType === 'change' ? 'pre_check' : 'change';
          const done = stepsOf(before);
          const passed = done.filter(s => s.status === 'passed' || s.status === 'mocked').length;
          const failed = done.filter(s => s.status === 'failed').length;
          const title = `Start ${phaseName(confirm.stepType).toLowerCase()}?`;
          return (
            <ModalFrame id="mop-execute-confirm" onDismiss={() => setConfirm(null)} className="mop-workspace-dialog" label="MOP">
              <h3>{title}</h3>
              <p>{phaseName(before)} done: {passed} passed{failed > 0 ? `, ${failed} failed` : ''}.</p>
              <DialogFooter primary={{ label: title.replace('?', ''), onClick: () => { setConfirm(null); handleRunNextStep(); } }} onCancel={() => setConfirm(null)} inline />
            </ModalFrame>
          );
        }
        const targets = confirm.deviceId
          ? executionDevices.filter(d => d.id === confirm.deviceId)
          : executionDevices.filter(d => (execState.stepsByDevice[d.id] || []).some(s => s.step_type === 'rollback'));
        const label = confirm.deviceId ? `Roll back ${targets[0]?.device_name ?? 'device'}` : 'Roll back all devices';
        return (
          <ModalFrame id="mop-execute-confirm" onDismiss={() => setConfirm(null)} className="mop-workspace-dialog" label="MOP">
            <h3>{label}?</h3>
            <p>Runs the rollback steps on:</p>
            <ul className="mop-execute-confirm-list">
              {targets.map(d => <li key={d.id}>{d.device_name}{d.nso_source_id ? ' (NSO rollback: preview, then approve)' : ''}</li>)}
            </ul>
            <DialogFooter primary={{ label, danger: true, onClick: () => { setConfirm(null); handleRunRollback(confirm.deviceId); } }} onCancel={() => setConfirm(null)} inline />
          </ModalFrame>
        );
      })()}

      {/* Confirmation dialogs: Abort (with reason), Complete with failures/pending, New Execution */}
      {dialog && (
        <ModalFrame id="mop-execute-dialog" onDismiss={() => closeDialog()} className="mop-workspace-dialog" label="MOP">
          {dialog === 'abort' && (
            <>
              <h3>Abort execution</h3>
              <p>Running steps are marked failed and pending steps skipped. This cannot be undone.</p>
              <textarea data-ai-fill="off"
                className="ns-textarea mop-workspace-dialog-textarea"
                value={abortReason}
                onChange={(e) => setAbortReason(e.target.value)}
                placeholder="Reason (optional) — recorded on the execution"
                rows={2}
                autoFocus
              />
              <DialogFooter
                primary={{ label: 'Abort execution', onClick: () => { closeDialog(); handleAbort(abortReason.trim() || undefined); }, danger: true }}
                onCancel={() => closeDialog()}
                inline
              />
            </>
          )}
          {dialog === 'complete' && (
            <>
              <h3>Complete execution</h3>
              <p>
                {failedSteps > 0 && `${failedSteps} step${failedSteps !== 1 ? 's' : ''} failed. `}
                {pendingSteps > 0 && `${pendingSteps} step${pendingSteps !== 1 ? 's' : ''} never ran. `}
                Mark the execution complete anyway? The results stay as they are.
              </p>
              <DialogFooter
                primary={{ label: completeLabel, onClick: () => { closeDialog(); handleComplete(); } }}
                onCancel={() => closeDialog()}
                inline
              />
            </>
          )}
          {dialog === 'new' && (
            <>
              <h3>Start a new execution?</h3>
              <p>The finished execution stays saved and can be reopened from the Executions list. Only this view is reset.</p>
              <DialogFooter
                primary={{ label: 'New Execution', onClick: () => { closeDialog(); handleNewExecution(); } }}
                onCancel={() => closeDialog()}
                inline
              />
            </>
          )}
        </ModalFrame>
      )}
    </div>
  );
}
