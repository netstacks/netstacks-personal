// The NSO lane of an execution: plan steps whose source is NSO run once, on
// one execution "device" that stands for the NSO server, instead of per
// session. Device-config steps carry the NSO CLI for every mapped device.

import type { MopStep } from '../../types/change';
import type { NewMopExecutionStep } from '../../types/mop';
import { combineNsoCli, toNsoCli, type NsoSchemaLookup } from '../../lib/nsoMopCli';
import { findPlaceholders, resolveMopVariables } from '../../lib/mopVariables';
import { buildExecutionStepsForDevice, stepAppliesToDevice, sortPlanSteps } from './mopHelpers';

type LaneStep = Omit<NewMopExecutionStep, 'execution_device_id'>;

/** The NSO device a session is, by exact name or management address only.
 *  A MOP sends changes to these devices, so there is no fuzzy guessing. */
export function exactNsoMatch<D extends { name: string; address: string }>(devices: D[], s: { name: string; host?: string }): D | null {
  const lower = (v: string) => v.trim().toLowerCase();
  return devices.find(d => lower(d.name) === lower(s.name))
    ?? devices.find(d => !!s.host && (lower(d.name) === lower(s.host) || lower(d.address) === lower(s.host)))
    ?? null;
}

/** The session → NSO device map restricted to the sessions selected for the run. */
export function selectedNsoMap(map: Record<string, string>, selected: Set<string>): Record<string, string> {
  return Object.fromEntries(Object.entries(map).filter(([sid]) => selected.has(sid)));
}

export function planHasNsoSteps(steps: MopStep[]): boolean {
  return steps.some(s => s.execution_source === 'nso');
}

export function withoutNsoSteps(steps: MopStep[]): MopStep[] {
  return steps.filter(s => s.execution_source !== 'nso');
}

/** Session ids a config step applies to that are mapped to NSO devices. */
function configTargets(step: MopStep, deviceMap: Record<string, string>): string[] {
  return Object.keys(deviceMap).filter(sid => stepAppliesToDevice(step, sid));
}

export interface NsoLaneBatches {
  /** Every lane step except rollback-kind ones (created first). */
  first: { execSteps: LaneStep[]; planIds: string[] };
  /** Rollback-kind steps; `remap(planId → execId)` rewrites their targets. */
  second: { planIds: string[]; remap: (ids: Record<string, string>) => LaneStep[] };
  /** Translation errors ("pe1: line 2: …"); a non-empty list blocks the start. */
  errors: string[];
}

export async function buildNsoLaneSteps(
  planSteps: MopStep[],
  deviceMap: Record<string, string>,
  nsoDevices: { name: string; nedType: string | null }[],
  lookup: NsoSchemaLookup,
  /** Plan-level variables for steps that run once on the lane. */
  vars?: Record<string, string>,
  /** Per-session variables; device-config CLI is resolved per mapped device. */
  varsFor?: (sessionId: string) => Record<string, string>,
): Promise<NsoLaneBatches> {
  const nso = sortPlanSteps(planSteps).filter(s => s.execution_source === 'nso');
  // device_scope is about sessions; the lane runs each NSO step once.
  const unscoped = nso.map(s => ({ ...s, device_scope: 'all' as const, device_ids: undefined }));
  const { execSteps, planIds } = buildExecutionStepsForDevice(unscoped, '__nso_lane__', vars);
  const errors: string[] = [];

  for (let i = 0; i < execSteps.length; i++) {
    const plan = nso.find(s => s.id === planIds[i])!;
    if (plan.nso_kind !== 'config') {
      // Runs once on the lane: there is no device, so {{device.*}} or any
      // other unresolved placeholder blocks the start.
      const left = findPlaceholders(JSON.stringify(execSteps[i].nso_request ?? '') + (execSteps[i].nso_target_label ?? ''));
      for (const name of left) errors.push(`NSO step "${plan.nso_target_label || plan.description || plan.id}": {{${name}}} has no value on the NSO lane`);
      continue;
    }
    const targets = configTargets(plan, deviceMap);
    const names = targets.map(sid => deviceMap[sid]);
    const parts = [];
    const seen = new Set<string>();
    for (const sid of targets) {
      const name = deviceMap[sid];
      if (seen.has(name)) continue;
      seen.add(name);
      const nedType = nsoDevices.find(d => d.name === name)?.nedType ?? null;
      const text = varsFor ? resolveMopVariables(plan.command, varsFor(sid)) : execSteps[i].command;
      const left = findPlaceholders(text);
      if (left.length) errors.push(`${name}: ${left.map(n => `{{${n}}}`).join(', ')} has no value`);
      const r = await toNsoCli(text, { name, nedType }, lookup);
      errors.push(...r.errors.map(e => (e.includes(name) ? e : `${name}: ${e}`)));
      parts.push(r);
    }
    const sent = [...new Set(names)];
    execSteps[i] = { ...execSteps[i], command: combineNsoCli(parts), nso_devices: sent, nso_target_label: sent.join(', ') };
  }

  const isRollback = (i: number) => execSteps[i].nso_kind === 'rollback';
  const firstIdx = execSteps.map((_, i) => i).filter(i => !isRollback(i));
  const secondIdx = execSteps.map((_, i) => i).filter(isRollback);
  return {
    first: { execSteps: firstIdx.map(i => execSteps[i]), planIds: firstIdx.map(i => planIds[i]) },
    second: {
      planIds: secondIdx.map(i => planIds[i]),
      remap: ids => secondIdx.map(i => ({
        ...execSteps[i],
        nso_rollback_of: execSteps[i].nso_rollback_of ? ids[execSteps[i].nso_rollback_of!] : undefined,
      })),
    },
    errors,
  };
}

/** Why a plan with NSO steps cannot start yet (empty: it can). */
export function nsoStartIssues(
  steps: MopStep[],
  ctx: { enabled: boolean; enterprise?: boolean; sourceId: string | null; deviceMap: Record<string, string>; sessions: { id: string; name: string }[] },
): string[] {
  const nso = steps.filter(s => s.execution_source === 'nso');
  if (nso.length === 0) return [];
  if (ctx.enterprise) return ['NSO steps are not available in enterprise mode; remove them to run this plan'];
  if (!ctx.enabled) return ['NSO is turned off in Settings, but this plan has NSO steps'];
  if (!ctx.sourceId) return ['Choose the NSO server in the Devices tab'];
  const issues: string[] = [];
  const unmapped = new Set<string>();
  for (const s of nso) {
    const label = s.description || s.nso_target_label || `step ${s.order}`;
    if (s.nso_kind === 'config') {
      if (!s.command.trim()) issues.push(`NSO step "${label}" is not finished`);
      for (const sess of ctx.sessions) {
        if (stepAppliesToDevice(s, sess.id) && !ctx.deviceMap[sess.id]) unmapped.add(sess.name);
      }
    } else if (s.nso_kind === 'rollback') {
      if (!s.nso_rollback_of) issues.push(`NSO step "${label}" is not finished`);
    } else if (!s.nso_request) {
      issues.push(`NSO step "${label}" is not finished`);
    }
  }
  for (const name of unmapped) issues.push(`${name} is not mapped to an NSO device (Devices tab)`);
  return issues;
}
