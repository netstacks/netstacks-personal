// Pure helpers shared by MopWorkspace / MopExecuteTab / MopDevicesTab and
// covered by src/components/mop/__tests__/mopHelpers.test.ts. Nothing here
// touches React or the API client.

import { turnOnHint, type FeatureId } from '../../features/registry';
import type { MopStep, MopStepType, NsoStepKind } from '../../types/change';
import { createMopStep } from '../../types/change';
import type { MopExecution, MopExecutionDevice, MopExecutionStep, NewMopExecutionStep } from '../../types/mop';
import type { PhaseExecutionResult, MopAiAnalysisResponse } from '../../api/mop';
import { PHASE_STEP_TYPES, STEP_TYPE_ORDER, type PhaseStepType } from './constants';
import { resolveMopVariables, resolveScriptArgs } from '../../lib/mopVariables';

// ============================================================================
// Plan-step selection (the "current steps for the active device" ternary)
// ============================================================================

/** Steps the Plan tab is editing: the active device's override list when a
 *  per-device plan is in use, otherwise the base plan. */
export function stepsForActiveDevice(
  hasPerDeviceSteps: boolean,
  activeDevicePill: string | null,
  perDeviceSteps: Record<string, MopStep[]>,
  steps: MopStep[],
): MopStep[] {
  if (hasPerDeviceSteps && activeDevicePill) {
    return perDeviceSteps[activeDevicePill] || [];
  }
  return steps;
}

/** Highest `order` in a section (0 when empty) — the next new step gets +1. */
export function maxOrderInSection(steps: MopStep[], stepType: MopStepType): number {
  let max = 0;
  for (const s of steps) {
    if (s.step_type === stepType && s.order > max) max = s.order;
  }
  return max;
}

/** Build new plan steps for `commands` appended to a section. */
export function buildStepsForSection(
  existing: MopStep[],
  stepType: MopStepType,
  items: Array<{ command: string; description?: string }>,
): MopStep[] {
  let order = maxOrderInSection(existing, stepType);
  return items.map(item => createMopStep(stepType, item.command, ++order, item.description));
}

/** Non-mutating sort: section order first, then `order` within the section. */
export function sortPlanSteps(steps: MopStep[]): MopStep[] {
  return [...steps].sort((a, b) => {
    const typeDiff = (STEP_TYPE_ORDER[a.step_type] ?? 99) - (STEP_TYPE_ORDER[b.step_type] ?? 99);
    return typeDiff !== 0 ? typeDiff : a.order - b.order;
  });
}

// ============================================================================
// Device scope
// ============================================================================

/** Device-scope predicate: `specific` steps only run on their listed devices. */
type StepSource = 'cli' | 'quick_action' | 'script' | 'nso';
type FeatureCheck = (id: FeatureId) => boolean;

/** The feature a step source needs besides MOPs itself (NSO is asked separately). */
const STEP_SOURCE_FEATURE: Partial<Record<StepSource, FeatureId>> = { quick_action: 'apis', script: 'scripts' };
const STEP_SOURCE_NOUN: Partial<Record<StepSource, string>> = { quick_action: 'quick action', script: 'script' };

/**
 * Step sources the Plan tab offers: always CLI; a quick action only with the
 * API client, a script only with Python scripts, NSO only when NSO is on.
 */
export function planStepSources(nsoEnabled: boolean, on: FeatureCheck = () => true): StepSource[] {
  const sources: StepSource[] = ['cli'];
  if (on('apis')) sources.push('quick_action');
  if (on('scripts')) sources.push('script');
  if (nsoEnabled) sources.push('nso');
  return sources;
}

/** Why a saved step cannot be edited or run right now (its feature is off); null when it can. */
export function unavailableStepNote(step: Pick<MopStep, 'execution_source'>, on: FeatureCheck): string | null {
  const feature = STEP_SOURCE_FEATURE[(step.execution_source || 'cli') as StepSource];
  return feature && !on(feature) ? `${turnOnHint(feature)} to edit or run this step` : null;
}

/** Why a plan cannot start: it has steps whose feature is off (empty: it can). */
export function stepSourceIssues(steps: Pick<MopStep, 'execution_source'>[], on: FeatureCheck): string[] {
  const issues: string[] = [];
  for (const source of ['quick_action', 'script'] as const) {
    const feature = STEP_SOURCE_FEATURE[source]!;
    if (!on(feature) && steps.some(s => s.execution_source === source)) {
      issues.push(`${turnOnHint(feature)} to run this plan (it has ${STEP_SOURCE_NOUN[source]} steps)`);
    }
  }
  return issues;
}

/** The NSO kinds a step of this phase can be. */
export function nsoKindsFor(stepType: MopStep['step_type']): NsoStepKind[] {
  if (stepType === 'pre_check' || stepType === 'post_check') return ['check'];
  if (stepType === 'rollback') return ['service', 'config', 'payload', 'rollback'];
  return ['service', 'config', 'payload'];
}

/** The kind a new NSO step starts as: a Rollback-phase step is a rollback. */
export function defaultNsoKind(stepType: MopStep['step_type']): NsoStepKind {
  return stepType === 'rollback' ? 'rollback' : nsoKindsFor(stepType)[0];
}

/**
 * Check steps run NSO actions directly (no dry-run, no approval), so their
 * Action list hides anything whose name suggests a state change. NSO's schema
 * does not mark actions read-only, so this is a deny-list of verbs matched as
 * whole hyphen-separated words (so check-sync and compare-config stay, while
 * sync-to, re-deploy and apply-template go). Everything is still reachable
 * through "Show all actions".
 */
export const STATE_CHANGING_ACTION_VERBS = [
  'delete', 'sync-to', 'sync-from', 'migrate', 'deploy', 're-deploy', 'un-deploy', 'apply',
  'rollback', 'load', 'set', 'create', 'remove', 'clear', 'reset', 'purge',
  // Touch the device or NSO's view of it, even if not its running config.
  'rename', 'add', 'copy', 'scp', 'disconnect', 'install', 'update', 'commit', 'restart', 'reboot', 'touch',
] as const;

/** A step the agent would refuse to save: no command, unless it is an NSO
 *  step whose request lives in nso_* (every kind but device config). */
export function hasBlankStep(steps: MopStep[], perDevice: Record<string, MopStep[]>): boolean {
  const blank = (s: MopStep) => {
    const needsCommand = s.execution_source !== 'nso' || s.nso_kind === 'config';
    return needsCommand && !(s.command ?? '').trim();
  };
  return steps.some(blank) || Object.values(perDevice).some(list => list.some(blank));
}

export function isReadOnlyNsoAction(name: string): boolean {
  const padded = `-${name.toLowerCase()}-`;
  return !STATE_CHANGING_ACTION_VERBS.some(v => padded.includes(`-${v}-`));
}

/** One clean service name (last path segment, no module prefix) plus its description. */
export function nsoServiceLabel(p: { path: string; description?: string }): string {
  const last = p.path.split('/').filter(Boolean).pop() ?? p.path;
  const name = last.includes(':') ? last.slice(last.lastIndexOf(':') + 1) || last : last;
  return p.description && p.description !== name ? `${name} — ${p.description}` : name;
}

/** Example text for a section's paste box: show commands for checks, config for changes. */
export function pastePlaceholder(stepType: MopStep['step_type'], label: string): string {
  const head = `Paste ${label.toLowerCase()} commands, one per line...\n\n`;
  if (stepType === 'change') return `${head}set system ntp server 192.0.2.10\nset interfaces ge-0/0/1 description uplink\ncommit`;
  if (stepType === 'rollback') return `${head}delete system ntp server 192.0.2.10\ndelete interfaces ge-0/0/1 description\ncommit`;
  return `${head}show ip bgp summary\nshow ip route\nshow interfaces status`;
}

const PHASE_LABELS: Record<string, string> = {
  pre_check: 'Pre-check', change: 'Change', post_check: 'Post-check', rollback: 'Rollback',
};
export function phaseLabel(stepType: MopStep['step_type']): string {
  return PHASE_LABELS[stepType] ?? stepType;
}

export function stepAppliesToDevice(step: Pick<MopStep, 'device_scope' | 'device_ids'>, deviceId: string): boolean {
  if (step.device_scope !== 'specific') return true;
  return (step.device_ids || []).includes(deviceId);
}

/** How many of `selectedIds` a step will actually run on. */
export function scopedDeviceCount(step: Pick<MopStep, 'device_scope' | 'device_ids'>, selectedIds: Iterable<string>): number {
  let n = 0;
  for (const id of selectedIds) if (stepAppliesToDevice(step, id)) n++;
  return n;
}

export interface ExecutionStepBatch {
  /** Steps to POST for the device (execution_device_id is added by the API wrapper). */
  execSteps: Omit<NewMopExecutionStep, 'execution_device_id'>[];
  /** Plan step id at each index of `execSteps` — used to remap pairings after creation. */
  planIds: string[];
}

/** Clone plan steps for one execution device, honouring device scope. Pairings
 *  still carry the plan id here; call `remapPairedStepIds` once the agent has
 *  assigned execution ids. When `vars` (the device's resolved variable map)
 *  is given, `{{name}}` placeholders in the command, expected output,
 *  quick-action variables and script-arg strings are resolved; unknown
 *  placeholders are left verbatim (the agent re-resolves idempotently). */
export function buildExecutionStepsForDevice(planSteps: MopStep[], deviceId: string, vars?: Record<string, string>): ExecutionStepBatch {
  const scoped = sortPlanSteps(planSteps).filter(s => stepAppliesToDevice(s, deviceId));
  const planIds = scoped.map(s => s.id);
  const inBatch = new Set(planIds);
  const text = (value: string | undefined): string | undefined => (vars && value ? resolveMopVariables(value, vars) : value);
  const execSteps = scoped.map((step, idx) => ({
    step_order: idx,
    step_type: step.step_type,
    command: text(step.command) ?? '',
    description: step.description,
    expected_output: text(step.expected_output),
    mock_enabled: false,
    execution_source: step.execution_source,
    quick_action_id: step.quick_action_id,
    quick_action_variables: vars && step.quick_action_variables
      ? Object.fromEntries(Object.entries(step.quick_action_variables).map(([k, v]) => [k, resolveMopVariables(v, vars)]))
      : step.quick_action_variables,
    script_id: step.script_id,
    script_args: vars && step.script_args ? resolveScriptArgs(step.script_args, vars) : step.script_args,
    // A partner that is out of scope for this device cannot be paired here.
    paired_step_id: step.paired_step_id && inBatch.has(step.paired_step_id) ? step.paired_step_id : undefined,
    output_format: step.output_format,
    ...(step.execution_source === 'nso' ? {
      nso_kind: step.nso_kind,
      nso_request: step.nso_request && vars
        ? resolveScriptArgs(step.nso_request as unknown as Record<string, unknown>, vars) as unknown as typeof step.nso_request
        : step.nso_request,
      nso_target_label: text(step.nso_target_label),
      // Still a plan id; remapped to the execution id once the lane's steps exist.
      nso_rollback_of: step.nso_rollback_of,
    } : {}),
  }));
  return { execSteps, planIds };
}

/** Rewrite `paired_step_id` from plan ids to the execution ids the agent
 *  returned. `created[i]` must correspond to `planIds[i]`. Unknown ids are
 *  left untouched so a pairing never silently disappears. */
export function remapPairedStepIds(created: MopExecutionStep[], planIds: string[]): MopExecutionStep[] {
  const planToExec = new Map<string, string>();
  planIds.forEach((planId, i) => {
    if (created[i]) planToExec.set(planId, created[i].id);
  });
  return created.map(step => {
    if (!step.paired_step_id) return step;
    const mapped = planToExec.get(step.paired_step_id);
    return mapped ? { ...step, paired_step_id: mapped } : step;
  });
}

// ============================================================================
// Pairing on the plan
// ============================================================================

/** Link two plan steps both ways. */
export function pairPlanSteps(steps: MopStep[], aId: string, bId: string): MopStep[] {
  return steps.map(s => {
    if (s.id === aId) return { ...s, paired_step_id: bId };
    if (s.id === bId) return { ...s, paired_step_id: aId };
    return s;
  });
}

/** Clear the link on `stepId` and on whichever step points back at it. Never removes a step. */
export function unpairPlanStep(steps: MopStep[], stepId: string): MopStep[] {
  const target = steps.find(s => s.id === stepId);
  const partnerId = target?.paired_step_id;
  return steps.map(s => {
    if (s.id === stepId || s.id === partnerId || s.paired_step_id === stepId) {
      if (!s.paired_step_id) return s;
      return { ...s, paired_step_id: undefined };
    }
    return s;
  });
}

/** Apply a partial update; when `paired_step_id` is part of the update the
 *  partner is kept in sync (set both ways, or cleared both ways). */
export function applyPlanStepUpdate(steps: MopStep[], stepId: string, updates: Partial<MopStep>): MopStep[] {
  let next = steps;
  if ('paired_step_id' in updates) {
    next = unpairPlanStep(next, stepId);
    if (updates.paired_step_id) next = pairPlanSteps(next, stepId, updates.paired_step_id);
    const rest = { ...updates };
    delete rest.paired_step_id;
    updates = rest;
  }
  if (Object.keys(updates).length === 0) return next;
  return next.map(s => (s.id === stepId ? { ...s, ...updates } : s));
}

/** Remove a step and clear the partner's dangling link. */
export function removePlanStep(steps: MopStep[], stepId: string): MopStep[] {
  return unpairPlanStep(steps, stepId).filter(s => s.id !== stepId);
}

/** Copy of a step for "Duplicate": keeps source/args/scope/format, never the
 *  pairing or any run-time result. Inserted right after the original and the
 *  section is renumbered. */
export function duplicatePlanStep(steps: MopStep[], stepId: string): MopStep[] {
  const step = steps.find(s => s.id === stepId);
  if (!step) return steps;
  const copy: MopStep = {
    ...createMopStep(step.step_type, step.command, step.order + 0.5, step.description, step.execution_source),
    expected_output: step.expected_output,
    quick_action_id: step.quick_action_id,
    quick_action_variables: step.quick_action_variables ? { ...step.quick_action_variables } : undefined,
    script_id: step.script_id,
    script_args: step.script_args ? { ...step.script_args } : undefined,
    output_format: step.output_format,
    device_scope: step.device_scope,
    device_ids: step.device_ids ? [...step.device_ids] : undefined,
    nso_kind: step.nso_kind,
    nso_request: step.nso_request ? structuredClone(step.nso_request) : undefined,
    nso_target_label: step.nso_target_label,
    nso_rollback_of: step.nso_rollback_of,
    nso_path: step.nso_path,
    nso_keys: step.nso_keys ? [...step.nso_keys] : undefined,
    nso_operation: step.nso_operation,
    nso_body: step.nso_body,
    nso_body_format: step.nso_body_format,
  };
  const withNew = [...steps, copy];
  const orderMap = new Map<string, number>();
  let order = 1;
  for (const s of sortPlanSteps(withNew.filter(s => s.step_type === step.step_type))) {
    orderMap.set(s.id, order++);
  }
  return withNew.map(s => (orderMap.has(s.id) ? { ...s, order: orderMap.get(s.id)! } : s));
}

// ============================================================================
// Execution-side predicates
// ============================================================================

/** Devices that a phase still has work on: not skipped, with at least one
 *  pending step of that type. */
export function devicesEligibleForPhase(
  devices: MopExecutionDevice[],
  stepsByDevice: Record<string, MopExecutionStep[]>,
  stepType: MopStepType,
): MopExecutionDevice[] {
  return devices.filter(d =>
    d.status !== 'skipped' &&
    (stepsByDevice[d.id] || []).some(s => s.step_type === stepType && (s.status === 'pending' || s.status === 'awaiting_approval')),
  );
}

/** True when the phase before `stepType` still has pending steps on any
 *  non-skipped device — the phase buttons use this to enforce order. */
export function previousPhaseIncomplete(
  devices: MopExecutionDevice[],
  stepsByDevice: Record<string, MopExecutionStep[]>,
  stepType: PhaseStepType,
): boolean {
  const idx = PHASE_STEP_TYPES.indexOf(stepType);
  if (idx <= 0) return false;
  for (let i = 0; i < idx; i++) {
    if (devicesEligibleForPhase(devices, stepsByDevice, PHASE_STEP_TYPES[i]).length > 0) return true;
  }
  return false;
}

export interface NextPendingStep {
  device: MopExecutionDevice;
  step: MopExecutionStep;
}

/** Next runnable step in manual mode: device order, then phase order, then
 *  step_order. Rollback steps and skipped devices are never auto-selected.
 *  When `preferredDeviceId` is given that device is searched first. */
export function findNextPendingStep(
  devices: MopExecutionDevice[],
  stepsByDevice: Record<string, MopExecutionStep[]>,
  preferredDeviceId?: string | null,
): NextPendingStep | null {
  const ordered = [...devices].sort((a, b) => a.device_order - b.device_order);
  if (preferredDeviceId) {
    const prefIdx = ordered.findIndex(d => d.id === preferredDeviceId);
    if (prefIdx > 0) {
      const [pref] = ordered.splice(prefIdx, 1);
      ordered.unshift(pref);
    }
  }
  for (const device of ordered) {
    if (device.status === 'skipped') continue;
    const candidates = (stepsByDevice[device.id] || [])
      .filter(s => s.status === 'pending' && s.step_type !== 'rollback')
      .sort((a, b) => {
        const typeDiff = (STEP_TYPE_ORDER[a.step_type] ?? 99) - (STEP_TYPE_ORDER[b.step_type] ?? 99);
        return typeDiff !== 0 ? typeDiff : a.step_order - b.step_order;
      });
    if (candidates.length > 0) return { device, step: candidates[0] };
  }
  return null;
}

/** Pending steps of one phase on one device, in step order. */
export function pendingStepsInPhase(steps: MopExecutionStep[], stepType: MopStepType): MopExecutionStep[] {
  return steps
    .filter(s => s.step_type === stepType && s.status === 'pending')
    .sort((a, b) => a.step_order - b.step_order);
}

/** The "same" step on other devices: same type + command (device clones share
 *  both). Returns pending matches only, excluding the source step. */
export function matchingStepsOnOtherDevices(
  source: MopExecutionStep,
  devices: MopExecutionDevice[],
  stepsByDevice: Record<string, MopExecutionStep[]>,
): MopExecutionStep[] {
  const out: MopExecutionStep[] = [];
  for (const device of devices) {
    if (device.id === source.execution_device_id || device.status === 'skipped') continue;
    const match = (stepsByDevice[device.id] || []).find(s =>
      s.id !== source.id && s.step_type === source.step_type && s.command === source.command && s.status === 'pending',
    );
    if (match) out.push(match);
  }
  return out;
}

/** Human-readable notes for a phase result (skips, early stop, save errors). */
export function phaseResultNotes(result: PhaseExecutionResult): string[] {
  const notes: string[] = [];
  if (result.steps_failed > 0) notes.push(`${result.steps_failed} failed`);
  if (result.steps_skipped > 0) notes.push(`${result.steps_skipped} skipped`);
  if (result.stopped_early) notes.push('stopped early');
  if (result.post_command_error) notes.push(`config save failed: ${result.post_command_error}`);
  return notes;
}

/** Per-device pass/fail summary used by device headers. */
export function deviceStepSummary(steps: MopExecutionStep[]): { passed: number; failed: number; total: number; label: string } {
  const passed = steps.filter(s => s.status === 'passed' || s.status === 'mocked').length;
  const failed = steps.filter(s => s.status === 'failed').length;
  const total = steps.length;
  return { passed, failed, total, label: `${passed}/${total} passed${failed > 0 ? `, ${failed} failed` : ''}` };
}

// ============================================================================
// Expected-output assertions (grammar mirrored by the agent's evaluate_assertions)
// ============================================================================

export type AssertionType = 'CONTAINS' | 'NOT_CONTAINS' | 'REGEX' | 'TEXT';
export interface Assertion {
  type: AssertionType;
  value: string;
  line: number; // line index in the expected_output string
}

export function parseAssertions(expectedOutput: string): Assertion[] {
  if (!expectedOutput) return [];
  return expectedOutput.split('\n').map((line, i) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('CONTAINS:')) return { type: 'CONTAINS' as const, value: trimmed.slice(9).trim(), line: i };
    if (trimmed.startsWith('NOT_CONTAINS:')) return { type: 'NOT_CONTAINS' as const, value: trimmed.slice(13).trim(), line: i };
    if (trimmed.startsWith('REGEX:')) return { type: 'REGEX' as const, value: trimmed.slice(6).trim(), line: i };
    if (!trimmed) return null;
    return { type: 'TEXT' as const, value: trimmed, line: i };
  }).filter((a): a is Assertion => a !== null);
}

export function hasStructuredAssertions(expectedOutput: string | undefined): boolean {
  if (!expectedOutput) return false;
  return expectedOutput.split('\n').some(line => {
    const t = line.trim();
    return t.startsWith('CONTAINS:') || t.startsWith('NOT_CONTAINS:') || t.startsWith('REGEX:');
  });
}

// ============================================================================
// AI analysis (Review tab)
// ============================================================================

const RISK_LEVELS = new Set(['low', 'medium', 'high', 'critical', 'unknown']);

/** Fill in the provenance fields older agents omit and sanitise the shape. */
export function normalizeAnalysisResponse(res: Partial<MopAiAnalysisResponse> & Pick<MopAiAnalysisResponse, 'analysis'>): MopAiAnalysisResponse {
  // The agent emits lowercase (low|medium|high|critical|unknown); tolerate any case.
  const riskRaw = typeof res.risk_level === 'string' ? res.risk_level.trim().toLowerCase() : '';
  const risk = RISK_LEVELS.has(riskRaw) ? riskRaw : 'unknown';
  return {
    execution_id: res.execution_id,
    analysis: typeof res.analysis === 'string' ? res.analysis : '',
    risk_level: risk,
    recommendations: Array.isArray(res.recommendations) ? res.recommendations.filter((r): r is string => typeof r === 'string') : [],
    source: res.source === 'rules' ? 'rules' : 'ai',
    model: typeof res.model === 'string' ? res.model : null,
    warnings: Array.isArray(res.warnings) ? res.warnings.filter((w): w is string => typeof w === 'string') : [],
  };
}

/** Stored analysis of a (re)opened execution, or null when it has none. */
export function analysisFromExecution(execution: Pick<MopExecution, 'id' | 'ai_analysis' | 'ai_analysis_meta'>): MopAiAnalysisResponse | null {
  if (!execution.ai_analysis?.trim()) return null;
  const meta = execution.ai_analysis_meta;
  return normalizeAnalysisResponse({
    execution_id: execution.id,
    analysis: execution.ai_analysis,
    risk_level: meta?.risk_level,
    recommendations: meta?.recommendations,
    source: meta?.source,
    model: meta?.model,
    warnings: ['cached'],
  });
}

// ============================================================================
// Wording
// ============================================================================

/** "1 step" / "2 steps". */
export function stepCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'step' : 'steps'}`;
}

/** Turn the agent's validation jargon ("mop_steps[0].command must be
 *  non-empty") into a sentence; anything else passes through unchanged. */
export function humanizeMopSaveError(message: string): string {
  const m = /^mop_steps\[(\d+)\]\.(\w+) must be non-empty\.?$/.exec(message.trim());
  if (!m) return message;
  const n = Number(m[1]) + 1;
  const field = m[2] === 'command' ? 'command' : m[2].replace(/_/g, ' ');
  return `Step ${n} has no ${field}`;
}

// ============================================================================
// Review tab — which execution to show
// ============================================================================

/** The executions list carries no step counts, so "ran" means the agent moved
 *  it past `pending` (started, finished, failed or aborted). */
export function executionHasRun(e: Pick<MopExecution, 'status' | 'started_at'>): boolean {
  return e.status !== 'pending' || !!e.started_at;
}

/** Execution Review should open on: the open one when it ran a step
 *  (`openRanSteps`, from its live progress), else the newest that ran, else
 *  the open one (null when nothing is open). */
export function defaultReviewExecutionId(
  executions: MopExecution[],
  openId: string | null,
  openRanSteps: boolean,
): string | null {
  if (openId && openRanSteps) return openId;
  const newestRun = [...executions]
    .filter(executionHasRun)
    .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))[0];
  return newestRun?.id ?? openId;
}

// ============================================================================
// Paste → steps
// ============================================================================

const JUNOS_SET_STYLE = /^(set|delete|deactivate|activate)\s/;

/** Commands for the steps a paste creates. Checks: one per line. Everything
 *  else: a line plus its indented continuation lines (Cisco/Arista blocks) is
 *  one step, consecutive Junos `set`/`delete` lines are one step, and a bare
 *  `!` separator ends a block. Blocks keep their relative indentation. */
export function groupPastedCommands(text: string, stepType: MopStepType): string[] {
  const raw = text.split('\n').map(l => l.trimEnd()).filter(l => l.trim());
  if (raw.length === 0) return [];
  if (stepType === 'pre_check' || stepType === 'post_check') return raw.map(l => l.trim());

  const indentOf = (l: string) => l.length - l.trimStart().length;
  const base = Math.min(...raw.map(indentOf));
  const lines = raw.map(l => l.slice(base));

  const groups: string[][] = [];
  let current: string[] | null = null;
  for (const line of lines) {
    if (line.trim() === '!') { current = null; continue; }
    const continuation = indentOf(line) > 0;
    const junos = JUNOS_SET_STYLE.test(line);
    const prevJunos = current !== null && JUNOS_SET_STYLE.test(current[0]);
    if (current && ((continuation && !junos) || (junos && prevJunos))) {
      current.push(line);
    } else {
      current = [line];
      groups.push(current);
    }
  }
  return groups.map(g => g.join('\n'));
}

/** What the Test Terminal can do with a plan step: run its CLI command,
 *  preview an NSO step (dry-run / read-only check), or nothing. A rollback
 *  undoes a commit made during the run, so it has nothing to preview yet. */
export function testTerminalKind(step: MopStep): 'cli' | 'nso' | null {
  if (step.execution_source === 'nso') return step.nso_kind === 'rollback' ? null : 'nso';
  return step.command.trim() ? 'cli' : null;
}
