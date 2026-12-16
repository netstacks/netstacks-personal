import { describe, it, expect } from 'vitest';
import type { MopStep } from '../../../types/change';
import type { MopExecutionDevice, MopExecutionStep } from '../../../types/mop';
import {
  stepAppliesToDevice,
  scopedDeviceCount,
  buildExecutionStepsForDevice,
  remapPairedStepIds,
  applyPlanStepUpdate,
  unpairPlanStep,
  removePlanStep,
  duplicatePlanStep,
  sortPlanSteps,
  devicesEligibleForPhase,
  previousPhaseIncomplete,
  findNextPendingStep,
  matchingStepsOnOtherDevices,
  buildStepsForSection,
  stepsForActiveDevice,
  phaseResultNotes,
  normalizeAnalysisResponse,
  analysisFromExecution,
  humanizeMopSaveError,
  stepCountLabel,
  executionHasRun,
  defaultReviewExecutionId,
  groupPastedCommands,
} from '../mopHelpers';
import type { MopExecution } from '../../../types/mop';

function planStep(over: Partial<MopStep> & Pick<MopStep, 'id' | 'step_type' | 'command'>): MopStep {
  return { order: 1, status: 'pending', execution_source: 'cli', device_scope: 'all', ...over };
}

function device(id: string, order: number, status: MopExecutionDevice['status'] = 'pending'): MopExecutionDevice {
  return { id, execution_id: 'e1', device_name: id, device_host: `${id}.example`, device_order: order, status };
}

function execStep(over: Partial<MopExecutionStep> & Pick<MopExecutionStep, 'id' | 'execution_device_id' | 'step_type'>): MopExecutionStep {
  return { step_order: 0, command: 'show version', mock_enabled: false, status: 'pending', ...over };
}

describe('device scope', () => {
  it('runs everywhere unless the scope is specific', () => {
    expect(stepAppliesToDevice({ device_scope: 'all' }, 'r1')).toBe(true);
    expect(stepAppliesToDevice({}, 'r1')).toBe(true);
    expect(stepAppliesToDevice({ device_scope: 'specific', device_ids: ['r2'] }, 'r1')).toBe(false);
    expect(stepAppliesToDevice({ device_scope: 'specific', device_ids: ['r1', 'r2'] }, 'r1')).toBe(true);
    expect(stepAppliesToDevice({ device_scope: 'specific' }, 'r1')).toBe(false);
  });

  it('counts the selected devices a step applies to', () => {
    expect(scopedDeviceCount({ device_scope: 'specific', device_ids: ['r1'] }, ['r1', 'r2', 'r3'])).toBe(1);
    expect(scopedDeviceCount({ device_scope: 'all' }, new Set(['r1', 'r2']))).toBe(2);
  });

  it('buildExecutionStepsForDevice resolves {{name}} placeholders when a variable map is given', () => {
    const steps = [
      planStep({ id: 'c', step_type: 'change', command: 'vlan {{vlan}}', expected_output: 'CONTAINS: {{vlan}} on {{device.name}}' }),
      planStep({
        id: 'q', step_type: 'post_check', command: 'qa', execution_source: 'quick_action',
        quick_action_variables: { target: '{{ device.host }}', keep: '{{unknown}}' },
      }),
      planStep({
        id: 's', step_type: 'post_check', command: 'script', execution_source: 'script', order: 2,
        script_args: { vlan: '{{vlan}}', n: 1, nested: { list: ['{{vlan}}'] } },
      }),
    ];
    const vars = { vlan: '200', 'device.host': '10.0.0.1', 'device.name': 'sw1', 'device.type': '' };
    const { execSteps } = buildExecutionStepsForDevice(steps, 'sw1', vars);
    expect(execSteps[0].command).toBe('vlan 200');
    expect(execSteps[0].expected_output).toBe('CONTAINS: 200 on sw1');
    expect(execSteps[1].quick_action_variables).toEqual({ target: '10.0.0.1', keep: '{{unknown}}' });
    expect(execSteps[2].script_args).toEqual({ vlan: '200', n: 1, nested: { list: ['200'] } });
    // Plan steps are never mutated
    expect(steps[0].command).toBe('vlan {{vlan}}');
    // Without a map the template is sent as-is (the agent resolves)
    expect(buildExecutionStepsForDevice(steps, 'sw1').execSteps[0].command).toBe('vlan {{vlan}}');
  });

  it('buildExecutionStepsForDevice filters by scope, sorts by section, and drops out-of-scope pairings', () => {
    const steps = [
      planStep({ id: 'post', step_type: 'post_check', command: 'show ip bgp', order: 1, paired_step_id: 'pre' }),
      planStep({ id: 'chg2', step_type: 'change', command: 'router bgp 1', order: 2, device_scope: 'specific', device_ids: ['r2'] }),
      planStep({ id: 'chg1', step_type: 'change', command: 'conf t', order: 1 }),
      planStep({ id: 'pre', step_type: 'pre_check', command: 'show ip bgp', order: 1, paired_step_id: 'post', device_scope: 'specific', device_ids: ['r2'] }),
    ];
    const r1 = buildExecutionStepsForDevice(steps, 'r1');
    expect(r1.planIds).toEqual(['chg1', 'post']);
    expect(r1.execSteps.map(s => s.step_order)).toEqual([0, 1]);
    // pre is out of scope on r1 → post's pairing is cleared, never dangling
    expect(r1.execSteps[1].paired_step_id).toBeUndefined();

    const r2 = buildExecutionStepsForDevice(steps, 'r2');
    expect(r2.planIds).toEqual(['pre', 'chg1', 'chg2', 'post']);
    expect(r2.execSteps[0].paired_step_id).toBe('post');
    expect(r2.execSteps[3].paired_step_id).toBe('pre');
  });
});

describe('pairing remap', () => {
  it('rewrites plan ids to the execution ids the agent returned', () => {
    const created = [
      execStep({ id: 'x1', execution_device_id: 'd1', step_type: 'pre_check', paired_step_id: 'post' }),
      execStep({ id: 'x2', execution_device_id: 'd1', step_type: 'change' }),
      execStep({ id: 'x3', execution_device_id: 'd1', step_type: 'post_check', paired_step_id: 'pre' }),
    ];
    const remapped = remapPairedStepIds(created, ['pre', 'chg', 'post']);
    expect(remapped[0].paired_step_id).toBe('x3');
    expect(remapped[1].paired_step_id).toBeUndefined();
    expect(remapped[2].paired_step_id).toBe('x1');
  });

  it('leaves unknown ids untouched', () => {
    const created = [execStep({ id: 'x1', execution_device_id: 'd1', step_type: 'pre_check', paired_step_id: 'ghost' })];
    expect(remapPairedStepIds(created, ['pre'])[0].paired_step_id).toBe('ghost');
  });
});

describe('plan pairing maintenance', () => {
  const base = () => [
    planStep({ id: 'pre', step_type: 'pre_check', command: 'show a', paired_step_id: 'post' }),
    planStep({ id: 'post', step_type: 'post_check', command: 'show a', paired_step_id: 'pre' }),
    planStep({ id: 'chg', step_type: 'change', command: 'x', execution_source: 'script', script_id: 's1', script_args: { a: 1 }, device_scope: 'specific', device_ids: ['r1'], output_format: 'json' }),
  ];

  it('unpair on either side clears both links and deletes nothing', () => {
    const next = unpairPlanStep(base(), 'post');
    expect(next).toHaveLength(3);
    expect(next.find(s => s.id === 'pre')!.paired_step_id).toBeUndefined();
    expect(next.find(s => s.id === 'post')!.paired_step_id).toBeUndefined();
  });

  it('applyPlanStepUpdate mirrors a paired_step_id change on the partner', () => {
    const cleared = applyPlanStepUpdate(base(), 'pre', { paired_step_id: undefined });
    expect(cleared.find(s => s.id === 'post')!.paired_step_id).toBeUndefined();

    const steps = [...cleared, planStep({ id: 'post2', step_type: 'post_check', command: 'show b' })];
    const paired = applyPlanStepUpdate(steps, 'pre', { paired_step_id: 'post2', description: 'd' });
    expect(paired.find(s => s.id === 'pre')!.paired_step_id).toBe('post2');
    expect(paired.find(s => s.id === 'pre')!.description).toBe('d');
    expect(paired.find(s => s.id === 'post2')!.paired_step_id).toBe('pre');
  });

  it('remove clears the partner link', () => {
    const next = removePlanStep(base(), 'pre');
    expect(next.map(s => s.id)).toEqual(['post', 'chg']);
    expect(next[0].paired_step_id).toBeUndefined();
  });

  it('duplicate copies source/args/scope/format but never the pairing', () => {
    const next = duplicatePlanStep(base(), 'chg');
    const copies = next.filter(s => s.step_type === 'change');
    expect(copies).toHaveLength(2);
    const copy = copies.find(s => s.id !== 'chg')!;
    expect(copy.execution_source).toBe('script');
    expect(copy.script_id).toBe('s1');
    expect(copy.script_args).toEqual({ a: 1 });
    expect(copy.device_scope).toBe('specific');
    expect(copy.device_ids).toEqual(['r1']);
    expect(copy.output_format).toBe('json');
    expect(copy.paired_step_id).toBeUndefined();
    expect(copies.map(s => s.order).sort()).toEqual([1, 2]);

    const dupPre = duplicatePlanStep(base(), 'pre');
    const preCopy = dupPre.filter(s => s.step_type === 'pre_check').find(s => s.id !== 'pre')!;
    expect(preCopy.paired_step_id).toBeUndefined();
  });

  it('sortPlanSteps does not mutate its input', () => {
    const steps = [planStep({ id: 'b', step_type: 'post_check', command: 'b' }), planStep({ id: 'a', step_type: 'pre_check', command: 'a' })];
    const sorted = sortPlanSteps(steps);
    expect(sorted.map(s => s.id)).toEqual(['a', 'b']);
    expect(steps.map(s => s.id)).toEqual(['b', 'a']);
  });

  it('buildStepsForSection continues the section numbering', () => {
    const existing = [planStep({ id: 'a', step_type: 'change', command: 'a', order: 4 })];
    const added = buildStepsForSection(existing, 'change', [{ command: 'b' }, { command: 'c', description: 'x' }]);
    expect(added.map(s => s.order)).toEqual([5, 6]);
    expect(added[1].description).toBe('x');
  });

  it('stepsForActiveDevice picks the override list only when one is active', () => {
    const base_ = [planStep({ id: 'a', step_type: 'change', command: 'a' })];
    const per = { r1: [planStep({ id: 'b', step_type: 'change', command: 'b' })] };
    expect(stepsForActiveDevice(true, 'r1', per, base_)).toBe(per.r1);
    expect(stepsForActiveDevice(true, 'r9', per, base_)).toEqual([]);
    expect(stepsForActiveDevice(false, 'r1', per, base_)).toBe(base_);
  });
});

describe('phase predicates', () => {
  const devices = [device('d1', 0), device('d2', 1), device('d3', 2, 'skipped')];
  const stepsByDevice = {
    d1: [
      execStep({ id: 'a', execution_device_id: 'd1', step_type: 'pre_check', status: 'passed' }),
      execStep({ id: 'b', execution_device_id: 'd1', step_type: 'change', step_order: 1 }),
    ],
    d2: [
      execStep({ id: 'c', execution_device_id: 'd2', step_type: 'pre_check' }),
      execStep({ id: 'd', execution_device_id: 'd2', step_type: 'change', step_order: 1 }),
    ],
    d3: [execStep({ id: 'e', execution_device_id: 'd3', step_type: 'pre_check' })],
  };

  it('devicesEligibleForPhase skips skipped devices and finished phases', () => {
    expect(devicesEligibleForPhase(devices, stepsByDevice, 'pre_check').map(d => d.id)).toEqual(['d2']);
    expect(devicesEligibleForPhase(devices, stepsByDevice, 'change').map(d => d.id)).toEqual(['d1', 'd2']);
    expect(devicesEligibleForPhase(devices, stepsByDevice, 'post_check')).toEqual([]);
  });

  it('previousPhaseIncomplete enforces pre_check → change → post_check', () => {
    expect(previousPhaseIncomplete(devices, stepsByDevice, 'pre_check')).toBe(false);
    expect(previousPhaseIncomplete(devices, stepsByDevice, 'change')).toBe(true); // d2 pre-check pending
    expect(previousPhaseIncomplete(devices, stepsByDevice, 'post_check')).toBe(true);
    const done = { ...stepsByDevice, d2: stepsByDevice.d2.map(s => ({ ...s, status: 'passed' as const })) };
    expect(previousPhaseIncomplete(devices, done, 'change')).toBe(false);
    expect(previousPhaseIncomplete(devices, done, 'post_check')).toBe(true); // d1 change pending
  });

  it('findNextPendingStep walks device order → phase → step order and honours a preferred device', () => {
    expect(findNextPendingStep(devices, stepsByDevice)?.step.id).toBe('b');
    expect(findNextPendingStep(devices, stepsByDevice, 'd2')?.step.id).toBe('c');
    expect(findNextPendingStep(devices, stepsByDevice, 'd3')?.step.id).toBe('b'); // skipped device never chosen
    const rollbackOnly = { d1: [execStep({ id: 'r', execution_device_id: 'd1', step_type: 'rollback' })] };
    expect(findNextPendingStep([device('d1', 0)], rollbackOnly)).toBeNull();
  });

  it('matchingStepsOnOtherDevices finds the same command/type elsewhere', () => {
    const source = stepsByDevice.d1[1];
    const other = { ...stepsByDevice, d2: [...stepsByDevice.d2, execStep({ id: 'f', execution_device_id: 'd2', step_type: 'change', command: 'other', step_order: 2 })] };
    expect(matchingStepsOnOtherDevices(source, devices, other).map(s => s.id)).toEqual(['d']);
  });

  it('phaseResultNotes surfaces skips, early stop and save errors', () => {
    expect(phaseResultNotes({
      device_id: 'd1', step_type: 'change', steps_executed: 3, steps_passed: 1, steps_failed: 1, steps_skipped: 1,
      snapshot_id: null, combined_output: '', stopped_early: true, post_command_error: 'write memory: % Invalid input',
    })).toEqual(['1 failed', '1 skipped', 'stopped early', 'config save failed: write memory: % Invalid input']);
    expect(phaseResultNotes({
      device_id: 'd1', step_type: 'pre_check', steps_executed: 2, steps_passed: 2, steps_failed: 0, steps_skipped: 0,
      snapshot_id: 's', combined_output: '', stopped_early: false, post_command_error: null,
    })).toEqual([]);
  });
});

describe('AI analysis normalisation', () => {
  it('fills provenance defaults for older agents and drops junk', () => {
    expect(normalizeAnalysisResponse({ analysis: 'ok', risk_level: 'bogus', recommendations: ['a', 3 as unknown as string] })).toEqual({
      execution_id: undefined, analysis: 'ok', risk_level: 'unknown', recommendations: ['a'], source: 'ai', model: null, warnings: [],
    });
    expect(normalizeAnalysisResponse({ analysis: 'x', risk_level: 'high', source: 'rules', model: null, warnings: ['AI provider not configured'] }).source).toBe('rules');
    expect(normalizeAnalysisResponse({ analysis: 'x', risk_level: 'HIGH' }).risk_level).toBe('high');
  });

  it('hydrates from a stored execution analysis + meta', () => {
    expect(analysisFromExecution({ id: 'e1', ai_analysis: '   ' })).toBeNull();
    expect(analysisFromExecution({
      id: 'e1',
      ai_analysis: 'All good',
      ai_analysis_meta: { risk_level: 'low', recommendations: ['keep'], source: 'ai', model: 'anthropic/claude', analyzed_at: '2026-01-01T00:00:00Z' },
    })).toEqual({
      execution_id: 'e1', analysis: 'All good', risk_level: 'low', recommendations: ['keep'], source: 'ai', model: 'anthropic/claude', warnings: ['cached'],
    });
    // Older agents: text only
    expect(analysisFromExecution({ id: 'e2', ai_analysis: 'text' })?.risk_level).toBe('unknown');
  });
});

describe('humanizeMopSaveError / stepCountLabel', () => {
  it('maps step validation errors to a sentence', () => {
    expect(humanizeMopSaveError('mop_steps[0].command must be non-empty')).toBe('Step 1 has no command');
    expect(humanizeMopSaveError('mop_steps[4].command must be non-empty')).toBe('Step 5 has no command');
  });
  it('passes other messages through', () => {
    expect(humanizeMopSaveError('Something else')).toBe('Something else');
  });
  it('pluralises', () => {
    expect(stepCountLabel(1)).toBe('1 step');
    expect(stepCountLabel(2)).toBe('2 steps');
  });
});

describe('NSO step fields', () => {
  const nsoStep = planStep({
    id: 'n1', step_type: 'change', command: '', execution_source: 'nso',
    nso_kind: 'service', nso_target_label: 'l3vpn {{vpn}}', nso_path: '/l3vpn:vpn/l3vpn', nso_keys: ['acme'],
    nso_operation: 'replace', nso_body: '{"x":"{{vpn}}"}',
    nso_request: { method: 'PUT', path: '/data/l3vpn:vpn/l3vpn=acme', body: { 'l3vpn:l3vpn': [{ name: '{{vpn}}' }] } },
  });

  it('buildExecutionStepsForDevice carries the NSO request, resolving variables', () => {
    const { execSteps } = buildExecutionStepsForDevice([nsoStep], 'lane', { vpn: 'acme' });
    expect(execSteps[0]).toMatchObject({
      execution_source: 'nso', nso_kind: 'service', nso_target_label: 'l3vpn acme',
      nso_request: { method: 'PUT', path: '/data/l3vpn:vpn/l3vpn=acme', body: { 'l3vpn:l3vpn': [{ name: 'acme' }] } },
    });
  });

  it('duplicatePlanStep copies the NSO fields', () => {
    const out = duplicatePlanStep([nsoStep], 'n1');
    const copy = out.find(s => s.id !== 'n1')!;
    expect(copy).toMatchObject({ nso_kind: 'service', nso_keys: ['acme'], nso_operation: 'replace', nso_body: '{"x":"{{vpn}}"}' });
    expect(copy.nso_request).toEqual(nsoStep.nso_request);
    expect(copy.nso_request).not.toBe(nsoStep.nso_request);
  });
});

import { defaultNsoKind, isReadOnlyNsoAction, nsoServiceLabel, testTerminalKind } from '../mopHelpers'

describe('NSO form helpers', () => {
  it('defaults a rollback-phase step to the rollback kind', () => {
    expect(defaultNsoKind('rollback')).toBe('rollback')
    expect(defaultNsoKind('change')).toBe('service')
    expect(defaultNsoKind('pre_check')).toBe('check')
  })
  it('keeps diagnostic actions and drops state-changing ones', () => {
    for (const n of ['check-sync', 'compare-config', 'connect', 'ping']) expect(isReadOnlyNsoAction(n)).toBe(true)
    for (const n of ['sync-to', 'sync-from', 'delete-config', 'migrate', 're-deploy', 'un-deploy', 'reactive-re-deploy', 'apply-template', 'load-native-config', 'rename', 'add-capability', 'copy-capabilities', 'scp-to', 'scp-from', 'disconnect', 'copy-config', 'install', 'update-config']) expect(isReadOnlyNsoAction(n)).toBe(false)
  })
  it('labels a service by its last segment and description', () => {
    expect(nsoServiceLabel({ path: '/l3vpn:vpn/l3vpn:/l3vpn:vpn/l3vpn', description: 'Layer-3 VPN' })).toBe('l3vpn — Layer-3 VPN')
    expect(nsoServiceLabel({ path: '/a:b/a:svc', description: '' })).toBe('svc')
  })
})

describe('defaultReviewExecutionId', () => {
  const ex = (id: string, status: MopExecution['status'], created: string, started?: string) =>
    ({ id, status, created_at: created, started_at: started, name: id }) as MopExecution;
  const list = [
    ex('new', 'pending', '2026-03-03'),
    ex('done', 'complete', '2026-03-02', '2026-03-02'),
    ex('old', 'failed', '2026-03-01', '2026-03-01'),
  ];

  it('treats pending, never-started executions as not run', () => {
    expect(executionHasRun(list[0])).toBe(false);
    expect(executionHasRun(list[1])).toBe(true);
  });

  it('keeps the open execution when it ran a step', () => {
    expect(defaultReviewExecutionId(list, 'old', true)).toBe('old');
  });

  it('falls back to the newest execution that ran when the open one is empty', () => {
    expect(defaultReviewExecutionId(list, 'new', false)).toBe('done');
    expect(defaultReviewExecutionId(list, null, false)).toBe('done');
  });

  it('returns the open id when nothing ran anywhere, null with no open execution', () => {
    const none = [ex('a', 'pending', '2026-03-03')];
    expect(defaultReviewExecutionId(none, 'a', false)).toBe('a');
    expect(defaultReviewExecutionId(none, null, false)).toBeNull();
  });
});

describe('groupPastedCommands', () => {
  it('groups a Cisco/Arista line with its indented continuation into one change step', () => {
    const text = 'interface Gi0/1\n description uplink\n ip address 10.0.0.1 255.255.255.0\n!\ninterface Gi0/2\n shutdown\nhostname r1';
    expect(groupPastedCommands(text, 'change')).toEqual([
      'interface Gi0/1\n description uplink\n ip address 10.0.0.1 255.255.255.0',
      'interface Gi0/2\n shutdown',
      'hostname r1',
    ]);
  });

  it('groups consecutive Junos set/delete lines into one step', () => {
    const text = 'set interfaces ge-0/0/0 description x\nset interfaces ge-0/0/0 unit 0\ndelete protocols ospf\n';
    expect(groupPastedCommands(text, 'change')).toEqual([text.trim()]);
  });

  it('starts a new Junos group after a non-set line', () => {
    expect(groupPastedCommands('set a b\nset c d\ncommit\nset e f', 'change'))
      .toEqual(['set a b\nset c d', 'commit', 'set e f']);
  });

  it('keeps checks one step per line, ignoring indentation', () => {
    const text = 'show version\n  show ip route\nset cli screen-length 0';
    expect(groupPastedCommands(text, 'pre_check')).toEqual(['show version', 'show ip route', 'set cli screen-length 0']);
    expect(groupPastedCommands(text, 'post_check')).toHaveLength(3);
  });

  it('dedents a uniformly indented paste and ignores blank lines', () => {
    expect(groupPastedCommands('\n  router ospf 1\n   network 10.0.0.0\n\n  hostname r1\n', 'change'))
      .toEqual(['router ospf 1\n network 10.0.0.0', 'hostname r1']);
  });

  it('returns nothing for blank input', () => {
    expect(groupPastedCommands('  \n\n', 'change')).toEqual([]);
  });
});

import { hasBlankStep } from '../mopHelpers'

describe('hasBlankStep (autosave waits while a new step is unfilled)', () => {
  const s = (over: Record<string, unknown>) => ({ id: 'x', step_type: 'change', command: '', ...over }) as never
  it('matches the agent: a command is needed unless an NSO step carries its request', () => {
    expect(hasBlankStep([s({ command: 'show x' })], {})).toBe(false)
    expect(hasBlankStep([s({ command: '  ' })], {})).toBe(true)
    expect(hasBlankStep([s({ execution_source: 'nso', nso_kind: 'check' })], {})).toBe(false)
    expect(hasBlankStep([s({ execution_source: 'nso', nso_kind: 'config' })], {})).toBe(true)
    expect(hasBlankStep([], { dev1: [s({ command: '' })] })).toBe(true)
  })
})

describe('testTerminalKind', () => {
  const st = (over: Partial<MopStep>): MopStep => ({ id: 'a', order: 1, step_type: 'change', command: '', status: 'pending', ...over })
  it('runs CLI steps that have a command, previews NSO steps, and nothing else', () => {
    expect(testTerminalKind(st({ command: 'show ver' }))).toBe('cli')
    expect(testTerminalKind(st({ command: '  ' }))).toBeNull()
    expect(testTerminalKind(st({ execution_source: 'nso', nso_kind: 'service' }))).toBe('nso')
    expect(testTerminalKind(st({ execution_source: 'nso', nso_kind: 'config', command: 'x' }))).toBe('nso')
    expect(testTerminalKind(st({ execution_source: 'nso', nso_kind: 'rollback' }))).toBeNull()
  })
})

describe('isReadOnlyNsoAction: touch', () => {
  it('treats touch as state-changing (it re-deploys a service)', () => {
    expect(isReadOnlyNsoAction('touch')).toBe(false)
  })
})
