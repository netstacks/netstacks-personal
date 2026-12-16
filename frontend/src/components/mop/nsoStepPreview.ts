// Test Terminal preview of an NSO plan step: what the step would do, without
// doing it. Edits are dry-run (nothing is committed), device config is
// dry-run through NSO's CLI, and only read-only check actions run as-is.

import type { MopStep } from '../../types/change';
import { renderNsoOutput, type NsoRestconfRequest, type NsoRestconfResponse } from '../../api/nso';
import type { ExecCommandResult } from '../../api/mopTestTerminal';
import type { NsoSchemaLookup } from '../../lib/nsoMopCli';
import { buildNsoLaneSteps } from './nsoLane';
import { isReadOnlyNsoAction } from './mopHelpers';

export interface NsoPreviewDeps {
  /** Selected sessions mapped to NSO devices. */
  deviceMap: Record<string, string>;
  nsoDevices: { name: string; nedType: string | null }[];
  lookup: NsoSchemaLookup;
  vars?: Record<string, string>;
  varsFor?: (sessionId: string) => Record<string, string>;
  restconf: (req: NsoRestconfRequest) => Promise<NsoRestconfResponse>;
  cliDryRun: (text: string) => Promise<{ ok: boolean; output: string; error: string | null }>;
}

const fail = (error: string, started: number): ExecCommandResult =>
  ({ success: false, output: '', error, execution_time_ms: Date.now() - started });

export async function previewNsoStep(step: MopStep, deps: NsoPreviewDeps): Promise<ExecCommandResult> {
  const started = Date.now();
  if (step.nso_kind === 'rollback') {
    return fail('A rollback undoes a commit made while the MOP runs, so it can only be previewed on Execute.', started);
  }
  if (step.nso_kind === 'config') {
    if (!step.command.trim()) return fail('This NSO step is not finished: it has no device commands.', started);
    if (Object.keys(deps.deviceMap).length === 0) {
      return fail('No device this step applies to is mapped to NSO (Devices tab).', started);
    }
  } else if (!step.nso_request) {
    return fail('This NSO step is not finished.', started);
  }
  if (step.nso_kind === 'check') {
    const action = step.nso_request!.path.split('/').pop() ?? '';
    if (!isReadOnlyNsoAction(action)) {
      return fail(`"${action}" can change NSO or the device, so the Test Terminal will not run it. It only runs on Execute.`, started);
    }
  }

  const lane = await buildNsoLaneSteps([step], deps.deviceMap, deps.nsoDevices, deps.lookup, deps.vars, deps.varsFor);
  if (lane.errors.length) return fail(lane.errors.join('; '), started);
  const exec = lane.first.execSteps[0];

  if (step.nso_kind === 'config') {
    if (!exec.nso_devices?.length) return fail('No device this step applies to is mapped to NSO (Devices tab).', started);
    const r = await deps.cliDryRun(exec.command);
    return r.ok
      ? { success: true, output: r.output, execution_time_ms: Date.now() - started }
      : fail(r.error || 'NSO dry-run failed', started);
  }

  const req = exec.nso_request!;
  const base = { method: req.method, path: req.path, body: req.body, body_xml: req.body_xml };
  // A check runs its read-only action; anything else is a dry-run only.
  const res = await deps.restconf(step.nso_kind === 'check' ? base : { ...base, dry_run: 'cli' });
  return res.ok
    ? { success: true, output: renderNsoOutput(res), execution_time_ms: Date.now() - started }
    : fail(res.error || `NSO returned HTTP ${res.status}`, started);
}
