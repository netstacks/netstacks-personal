import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import MopExecuteTab, { type MopExecuteTabProps } from '../MopExecuteTab';
import type { MopExecution, MopExecutionDevice, MopExecutionStep } from '../../../types/mop';
import type { MopExecutionState, UseMopExecutionReturn } from '../../../hooks/useMopExecution';
import type { UseAiPilotReturn } from '../../../hooks/useAiPilot';
import type { UseMopExecuteViewReturn, MopExecuteDialogKind } from '../useMopExecuteView';
import { useState } from 'react';

afterEach(() => cleanup());

function execution(over: Partial<MopExecution> = {}): MopExecution {
  return {
    id: 'e1', plan_id: 'p1', plan_revision: 1, name: 'Core BGP change', execution_strategy: 'sequential', control_mode: 'manual',
    status: 'running', on_failure: 'pause', created_by: 'u', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    ...over,
  };
}

function device(id: string, order: number, over: Partial<MopExecutionDevice> = {}): MopExecutionDevice {
  return { id, execution_id: 'e1', device_name: id, device_host: `${id}.lab`, device_order: order, status: 'running', ...over };
}

function step(id: string, deviceId: string, type: MopExecutionStep['step_type'], over: Partial<MopExecutionStep> = {}): MopExecutionStep {
  return { id, execution_device_id: deviceId, step_order: 0, step_type: type, command: `cmd ${id}`, mock_enabled: false, status: 'pending', ...over };
}

function buildState(exec: MopExecution | null, devices: MopExecutionDevice[], stepsByDevice: Record<string, MopExecutionStep[]>): MopExecutionState {
  let total = 0, failed = 0, done = 0;
  for (const list of Object.values(stepsByDevice)) {
    for (const s of list) {
      if (s.step_type === 'rollback') continue;
      total++;
      if (s.status === 'failed') failed++;
      if (s.status === 'passed' || s.status === 'skipped' || s.status === 'mocked') done++;
    }
  }
  return {
    execution: exec,
    devices,
    stepsByDevice,
    loading: false,
    error: null,
    progress: exec ? {
      phase: 'change_execution', totalDevices: devices.length, completedDevices: 0, currentDeviceIndex: 0,
      totalSteps: total, completedSteps: done, failedSteps: failed, skippedSteps: 0, mockedSteps: 0,
      percentComplete: total ? Math.round((done / total) * 100) : 0,
    } : null,
    phaseRunning: null,
    phaseResults: {},
    lastPhaseSummary: null,
  };
}

type BuildPropsOverrides = {
  [K in keyof MopExecuteTabProps]?: MopExecuteTabProps[K] extends object ? Partial<MopExecuteTabProps[K]> : MopExecuteTabProps[K];
};

function buildProps(state: MopExecutionState, over: BuildPropsOverrides = {}): MopExecuteTabProps {
  const noop = () => {};
  const execHook = {
    state,
    pauseExecution: vi.fn(async () => {}),
    resumeExecution: vi.fn(async () => {}),
    updateStepOutput: vi.fn(async () => {}),
    resetExecution: vi.fn(),
  } as unknown as UseMopExecutionReturn;
  const aiPilot = {
    state: { active: false, level: 1, commentary: [], planApproved: false, escalated: false, currentSuggestion: null, phaseGate: null },
    activate: noop, deactivate: noop,
  } as unknown as UseAiPilotReturn;
  const view: UseMopExecuteViewReturn = {
    currentPhase: state.progress?.phase ?? 'device_selection',
    progress: state.progress,
    selection: { selectedExecStepId: null, setSelectedExecStepId: vi.fn(), selectedExecStepData: null, ...over.view?.selection },
    phases: { collapsedPhases: new Set(), togglePhaseCollapse: noop, ...over.view?.phases },
    rollback: { rollbackVisible: new Set(), setRollbackVisible: noop, ...over.view?.rollback },
    devices: { expandedExecutionDevices: new Set(state.devices.map(d => d.id)), setExpandedExecutionDevices: noop, toggleExecutionDeviceExpand: noop, ...over.view?.devices },
    editing: { editingStepId: null, setEditingStepId: noop, editingStepCommand: '', setEditingStepCommand: noop, handleStartEditStep: noop, ...over.view?.editing },
    dialog: { dialog: null, abortReason: '', setAbortReason: noop, openDialog: noop, closeDialog: noop, ...over.view?.dialog },
  };
  return {
    nso: over.nso as MopExecuteTabProps['nso'],
    view,
    exec: {
      execution: state.execution,
      devices: state.devices,
      execState: state,
      execHook,
      controlMode: 'manual',
      setControlMode: noop,
      executionStrategy: 'sequential',
      setExecutionStrategy: noop,
      onFailure: 'pause',
      setOnFailure: noop,
      executionStarting: false,
      runningPhase: null,
      rollbackRunning: false,
      executingStepId: null,
      ...over.exec,
    },
    plan: {
      steps: [],
      stepCount: 3,
      stepsBySection: { pre_check: [], change: [], post_check: [], rollback: [], api_action: [] },
      selectedDeviceIds: new Set(['r1', 'r2']),
      selectedDeviceList: [],
      hasPerDeviceSteps: false,
      perDeviceSteps: {},
      quickActions: [],
      scripts: [],
      isApprovalGated: false,
      approvalStatus: 'draft',
      variableMaps: {},
      variableIssues: [],
      ...over.plan,
    },
    ai: { aiRiskLevel: null, aiRiskReason: null, aiRiskChecking: false, aiPilot, ...over.ai },
    actions: {
      startExecutionFlow: vi.fn(),
      handleRunPhase: vi.fn(),
      handleRunAll: vi.fn(),
      handleExecuteStep: vi.fn(),
      handleSkipStep: vi.fn(),
      handleRunNextStep: vi.fn(),
      handleRunPendingInPhase: vi.fn(),
      handleRunStepOnAllDevices: vi.fn(),
      handleRunRollback: vi.fn(),
      handleAbort: vi.fn(),
      handleComplete: vi.fn(),
      handleNewExecution: vi.fn(),
      handleSaveEditStep: noop,
      getStepStatusColor: () => '#000',
      getDeviceStatusInfo: (d) => {
        const list = state.stepsByDevice[d.id] || [];
        const passed = list.filter(s => s.status === 'passed').length;
        const failed = list.filter(s => s.status === 'failed').length;
        return { passed, failed, total: list.length, label: `${passed}/${list.length} passed` };
      },
      setActiveTab: noop,
      formatDurationMs: (ms) => `${ms}ms`,
      ...over.actions,
    },
  };
}

const runningWithFailures = () => {
  const devices = [device('r1', 0, { cli_flavor: 'cisco-ios' }), device('r2', 1)];
  const steps = {
    r1: [
      step('s1', 'r1', 'pre_check', { status: 'passed' }),
      step('s2', 'r1', 'change', { status: 'failed', error_message: '% Invalid input detected', step_order: 1 }),
      step('s3', 'r1', 'rollback', { step_order: 2 }),
    ],
    r2: [
      step('s4', 'r2', 'pre_check', { status: 'failed', step_order: 0, assertion_results: [{ assertion: 'CONTAINS: Established', passed: false, detail: 'not found' }] }),
      step('s5', 'r2', 'change', { step_order: 1 }),
    ],
  };
  return buildState(execution(), devices, steps);
};


/** The confirm dialogs' state lives in useMopExecuteView; give the tab a real one. */
function StatefulTab(props: MopExecuteTabProps) {
  const [dialog, setDialog] = useState<MopExecuteDialogKind | null>(null);
  const [abortReason, setAbortReason] = useState('');
  const view: UseMopExecuteViewReturn = {
    ...props.view,
    dialog: {
      dialog,
      abortReason,
      setAbortReason,
      openDialog: (kind) => { if (kind === 'abort') setAbortReason(''); setDialog(kind); },
      closeDialog: () => setDialog(null),
    },
  };
  return <MopExecuteTab {...props} view={view} />;
}

describe('MopExecuteTab', () => {
  it('renders the devices, their flavor badge and the failure marker', () => {
    render(<MopExecuteTab {...buildProps(runningWithFailures())} />);
    expect(screen.getByText('r1')).toBeInTheDocument();
    expect(screen.getByText('r2')).toBeInTheDocument();
    expect(screen.getByText('Cisco IOS/IOS-XE')).toBeInTheDocument();
    expect(screen.getByTitle('% Invalid input detected')).toBeInTheDocument();
    // Rollback group is listed (collapsed) once an execution exists, with its
    // show/hide toggle and a per-device "Run rollback" action
    expect(screen.getAllByText('Rollback').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: /Run rollback/ })).toBeInTheDocument();
    expect(screen.queryByText('cmd s3')).not.toBeInTheDocument(); // collapsed until toggled
  });

  it('labels Complete with the failure count and confirms before completing', () => {
    const props = buildProps(runningWithFailures());
    render(<StatefulTab {...props} />);
    const complete = screen.getByRole('button', { name: 'Complete with 2 failures' });
    fireEvent.click(complete);
    expect(props.actions.handleComplete).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'Complete execution' })).toBeInTheDocument();
    // The page behind is inert while the confirm is open; act inside the dialog.
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Complete with 2 failures' }));
    expect(props.actions.handleComplete).toHaveBeenCalledTimes(1);
  });

  it('Abort asks for confirmation and passes the optional reason', () => {
    const props = buildProps(runningWithFailures());
    render(<StatefulTab {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Abort' }));
    expect(props.actions.handleAbort).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'Abort execution' })).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText(/Reason \(optional\)/), { target: { value: 'BGP flapped' } });
    fireEvent.click(screen.getByRole('button', { name: 'Abort execution' }));
    expect(props.actions.handleAbort).toHaveBeenCalledWith('BGP flapped');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // There is exactly one abort control and no "Cancel" execution button
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
  });

  it('shows the selected step\'s error and assertion pills in the output pane', () => {
    const state = runningWithFailures();
    const props = buildProps(state, {
      view: { selection: { selectedExecStepId: 's4', selectedExecStepData: { step: state.stepsByDevice.r2[0], device: state.devices[1] } } },
    });
    render(<StatefulTab {...props} />);
    expect(screen.getByTestId('mop-assertion-results')).toHaveTextContent('CONTAINS: Established');
  });

  it('keyboard: Enter runs the next step, N selects it', () => {
    const props = buildProps(runningWithFailures());
    render(<StatefulTab {...props} />);
    const root = screen.getByTestId('mop-execute-tab');
    fireEvent.keyDown(root, { key: 'Enter' });
    expect(props.actions.handleRunNextStep).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(root, { key: 'n' });
    expect(props.view.selection.setSelectedExecStepId).toHaveBeenCalledWith('s5');
  });

  it('finished execution keeps the view, offers New Execution behind a confirm', () => {
    const state = runningWithFailures();
    state.execution = execution({ status: 'aborted' });
    const props = buildProps(state);
    render(<StatefulTab {...props} />);
    expect(screen.getByText('r1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'New Execution' }));
    expect(props.actions.handleNewExecution).not.toHaveBeenCalled();
    // The page behind is inert while the confirm is open; act inside the dialog.
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'New Execution' }));
    expect(props.actions.handleNewExecution).toHaveBeenCalledTimes(1);
    // History moved to Review: no executions list on the Execute tab.
    expect(screen.queryByText('Executions')).toBeNull();
  });
});

describe('MopExecuteTab — NSO gating', () => {
  const nsoProps = { options: { nso_dry_run_format: 'cli' as const, nso_commit_queue: 'none' as const }, setOptions: vi.fn(), approver: 'alice' };

  it('shows no NSO options or lane without the nso prop (NSO off / no NSO steps)', () => {
    render(<MopExecuteTab {...buildProps(buildState(null, [], {}))} />);
    expect(screen.queryByRole('textbox', { name: 'Commit label' })).toBeNull();
    expect(screen.queryByText(/NSO lane/)).toBeNull();
  });

  it('shows the NSO commit options before the run when given', () => {
    render(<MopExecuteTab {...buildProps(buildState(null, [], {}), { nso: nsoProps })} />);
    expect(screen.getByRole('textbox', { name: 'Commit label' })).toBeInTheDocument();
  });

  it('shows the approval panel for a lane step waiting on its dry-run', () => {
    const lane = device('lane', 3, { nso_source_id: 'nso-lab', device_name: 'NSO', status: 'waiting' });
    const waiting = step('n1', 'lane', 'change', { status: 'awaiting_approval', execution_source: 'nso', nso_kind: 'service', nso_target_label: 'l3vpn acme', nso_dry_run_output: '=== pe1 ===\n+ x' });
    render(<MopExecuteTab {...buildProps(buildState(execution(), [lane], { lane: [waiting] }), { nso: nsoProps })} />);
    expect(screen.getByRole('button', { name: /approve & commit/i })).toBeInTheDocument();
  });
});

describe('MopExecuteTab — after Approve & commit', () => {
  const nsoProps = { options: {}, setOptions: vi.fn(), approver: 'alice' };
  const lane = device('lane', 3, { nso_source_id: 'nso-lab', device_name: 'NSO', status: 'waiting' });
  const waiting = step('n1', 'lane', 'change', { status: 'awaiting_approval', execution_source: 'nso', nso_kind: 'service', nso_dry_run_output: 'x' });

  function setup(result: MopExecutionStep, onFailure: 'pause' | 'skip' | 'abort') {
    const props = buildProps(buildState(execution({ control_mode: 'auto_run', on_failure: onFailure }), [lane], { lane: [waiting] }), { nso: nsoProps, exec: { controlMode: 'auto_run', onFailure } });
    (props.exec.execHook as unknown as Record<string, unknown>).commitNsoStep = vi.fn(async () => result);
    render(<MopExecuteTab {...props} />);
    fireEvent.click(screen.getByRole('button', { name: /approve & commit/i }));
    return props;
  }

  it('automatic: carries on with the rest of the run when the commit passed', async () => {
    const props = setup({ ...waiting, status: 'passed' }, 'pause');
    await vi.waitFor(() => expect(props.actions.handleRunAll).toHaveBeenCalled());
    expect(props.actions.handleRunPhase).not.toHaveBeenCalled();
  });

  it('stops (and pauses) when the commit failed', async () => {
    const props = setup({ ...waiting, status: 'failed' }, 'pause');
    await vi.waitFor(() => expect(props.exec.execHook.pauseExecution).toHaveBeenCalled());
    expect(props.actions.handleRunAll).not.toHaveBeenCalled();
  });

  it('aborts when on_failure is abort', async () => {
    const props = setup({ ...waiting, status: 'failed' }, 'abort');
    await vi.waitFor(() => expect(props.actions.handleAbort).toHaveBeenCalled());
    expect(props.actions.handleRunPhase).not.toHaveBeenCalled();
  });
});

describe('MopExecuteTab — simplified run', () => {
  const ranChanges = () => {
    const devices = [device('r1', 0), device('r2', 1)];
    return buildState(execution({ status: 'paused' }), devices, {
      r1: [step('p1', 'r1', 'pre_check', { status: 'passed' }), step('c1', 'r1', 'change', { status: 'passed', step_order: 1 }), step('b1', 'r1', 'rollback', { step_order: 2 })],
      r2: [step('p2', 'r2', 'pre_check', { status: 'passed' }), step('c2', 'r2', 'change', { step_order: 1 }), step('b2', 'r2', 'rollback', { step_order: 2 })],
    });
  };
  const preChecksDone = () => {
    const devices = [device('r1', 0)];
    return buildState(execution(), devices, {
      r1: [step('p1', 'r1', 'pre_check', { status: 'passed' }), step('c1', 'r1', 'change', { step_order: 1 }), step('b1', 'r1', 'rollback', { step_order: 2 })],
    });
  };

  it('before the run: one Start button, mode choice, the rest under Advanced', () => {
    render(<MopExecuteTab {...buildProps(buildState(null, [], {}), { exec: { controlMode: 'auto_run' } })} />);
    expect(screen.getByRole('button', { name: 'Start' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Automatic' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Step by step' })).toBeInTheDocument();
    expect(screen.getByText('Sequential')).not.toBeVisible();
    fireEvent.click(screen.getByText('Advanced'));
    expect(screen.getByText('Sequential')).toBeVisible();
  });

  it('offers AI Pilot only when an AI provider is set up', () => {
    const { unmount } = render(<MopExecuteTab {...buildProps(buildState(null, [], {}), { ai: { aiAvailable: false } })} />);
    expect(screen.queryByRole('button', { name: 'AI Pilot' })).toBeNull();
    unmount();
    render(<MopExecuteTab {...buildProps(buildState(null, [], {}), { ai: { aiAvailable: true } })} />);
    expect(screen.getByRole('button', { name: 'AI Pilot' })).toBeInTheDocument();
  });

  it('automatic: a stopped run has one Continue, no per-phase run buttons', () => {
    const props = buildProps(ranChanges(), { exec: { controlMode: 'auto_run' } });
    render(<MopExecuteTab {...props} />);
    expect(screen.queryByRole('button', { name: /Run Pre-Checks|Run Changes/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(props.actions.handleRunAll).toHaveBeenCalled();
  });

  it('says when it is waiting on you, and holds every run button', () => {
    const lane = device('lane', 3, { nso_source_id: 'nso-lab', device_name: 'NSO', status: 'waiting' });
    const waiting = step('n1', 'lane', 'change', { status: 'awaiting_approval', execution_source: 'nso', nso_kind: 'service', nso_dry_run_output: 'x' });
    const st = buildState(execution(), [device('r1', 0), lane], { r1: [step('p1', 'r1', 'pre_check')], lane: [waiting] });
    render(<MopExecuteTab {...buildProps(st, { exec: { controlMode: 'manual' }, nso: { options: {}, setOptions: vi.fn(), approver: 'a' } })} />);
    expect(screen.getByRole('status')).toHaveTextContent(/waiting on you/i);
    expect(screen.getByRole('button', { name: 'Run next step' })).toBeDisabled();
  });

  it('step by step: asks before crossing from pre-checks into changes', () => {
    const props = buildProps(preChecksDone(), { exec: { controlMode: 'manual' } });
    render(<MopExecuteTab {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Run next step' }));
    expect(props.actions.handleRunNextStep).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: /start changes/i })).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /start changes/i }));
    expect(props.actions.handleRunNextStep).toHaveBeenCalled();
  });

  it('no rollback controls before any change ran', () => {
    render(<MopExecuteTab {...buildProps(preChecksDone(), { exec: { controlMode: 'auto_run' } })} />);
    expect(screen.queryByRole('button', { name: /roll back/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /run rollback/i })).toBeNull();
  });

  it.each([
    ['waiting for approval', { status: 'awaiting_approval' as const, nso_dry_run_output: 'x' }, false],
    ['rejected (nothing committed)', { status: 'failed' as const, nso_dry_run_output: 'x', error_message: 'Rejected' }, false],
    ['committed', { status: 'passed' as const, nso_rollback_id: 7 }, true],
  ])('NSO change %s: rollback controls only once NSO committed something', (_label, over, shown) => {
    const devices = [device('lane', 0, { device_name: 'NSO' })];
    const state = buildState(execution({ status: 'paused' }), devices, {
      lane: [
        step('n1', 'lane', 'change', { execution_source: 'nso', nso_kind: 'service', ...over }),
        step('nb', 'lane', 'rollback', { execution_source: 'nso', nso_kind: 'rollback', step_order: 1 }),
      ],
    });
    render(<MopExecuteTab {...buildProps(state, { exec: { controlMode: 'manual' } })} />);
    expect(!!screen.queryByRole('button', { name: /roll back all/i })).toBe(shown);
    expect(!!screen.queryByRole('button', { name: /run rollback/i })).toBe(shown);
  });

  it('rolling back asks first and names the devices', () => {
    const props = buildProps(ranChanges(), { exec: { controlMode: 'auto_run' } });
    render(<MopExecuteTab {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Roll back all devices' }));
    expect(props.actions.handleRunRollback).not.toHaveBeenCalled();
    const dlg = screen.getByRole('dialog');
    expect(dlg).toHaveTextContent('r1');
    expect(dlg).toHaveTextContent('r2');
    fireEvent.click(within(dlg).getByRole('button', { name: /roll back/i }));
    expect(props.actions.handleRunRollback).toHaveBeenCalledWith(undefined);
  });
});

describe('MopExecuteTab — phase stepper', () => {
  it('ticks only phases whose steps all finished (an aborted run is not "done")', () => {
    const st = buildState(execution({ status: 'aborted' }), [device('r1', 0)], {
      r1: [step('p1', 'r1', 'pre_check', { status: 'passed' }), step('c1', 'r1', 'change', { status: 'passed', step_order: 1 }), step('c2', 'r1', 'change', { status: 'skipped', step_order: 2, error_message: 'aborted' }), step('c3', 'r1', 'change', { status: 'pending', step_order: 3 })],
    });
    st.progress = { ...st.progress!, phase: 'review' };
    const { container } = render(<MopExecuteTab {...buildProps(st)} />);
    const phases = [...container.querySelectorAll('.mop-execute-phase')];
    const byLabel = (l: string) => phases.find(p => p.textContent?.startsWith(l))!;
    expect(byLabel('Pre-Checks')).toHaveClass('complete');
    expect(byLabel('Changes')).not.toHaveClass('complete');
  });
});

describe('MopExecuteTab — after failures', () => {
  const failedNothingPending = () => buildState(execution({ status: 'paused' }), [device('r1', 0)], {
    r1: [step('p1', 'r1', 'pre_check', { status: 'passed' }), step('c1', 'r1', 'change', { status: 'failed', step_order: 1 })],
  });

  it('never claims "all steps have run" when some failed', () => {
    render(<MopExecuteTab {...buildProps(failedNothingPending(), { exec: { controlMode: 'auto_run' } })} />);
    expect(screen.getByRole('status')).not.toHaveTextContent(/all steps have run/i);
    expect(screen.getByRole('status')).toHaveTextContent(/1 step failed/i);
  });

  it('automatic: a paused run always offers Continue, even with nothing pending', () => {
    const props = buildProps(failedNothingPending(), { exec: { controlMode: 'auto_run' } });
    render(<MopExecuteTab {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(props.actions.handleRunAll).toHaveBeenCalled();
  });

  it('does not tick a phase that has no steps', () => {
    const st = buildState(execution({ status: 'aborted' }), [device('r1', 0)], { r1: [] });
    st.progress = { ...st.progress!, phase: 'review' };
    const { container } = render(<MopExecuteTab {...buildProps(st)} />);
    expect(container.querySelectorAll('.mop-execute-phase.complete').length).toBe(0);
  });
});
