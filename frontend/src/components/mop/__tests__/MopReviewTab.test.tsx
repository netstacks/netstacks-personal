import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import MopReviewTab, { type MopReviewTabProps } from '../MopReviewTab';
import type { MopExecution } from '../../../types/mop';

vi.mock('../MopNsoRun', () => ({ MopNsoReviewStep: () => null }));
vi.mock('../MopConfigDiff', () => ({ default: () => null }));

const ex = (id: string, name: string, status: MopExecution['status']): MopExecution =>
  ({ id, name, status, control_mode: 'manual', created_at: '2026-03-01T10:00:00Z' }) as MopExecution;

function props(over: Partial<MopReviewTabProps> = {}): MopReviewTabProps {
  const execution = ex('e2', 'Run 2', 'pending');
  return {
    execution,
    executionDevices: [],
    execState: { stepsByDevice: {} } as MopReviewTabProps['execState'],
    executionProgress: null as unknown as MopReviewTabProps['executionProgress'],
    steps: [],
    deviceDiffs: {},
    loadingDiffs: false,
    aiAnalysis: null,
    analyzingAi: false,
    aiError: null,
    generatingDoc: false,
    aiEnhancingDoc: false,
    handleGenerateDocument: vi.fn(),
    handleAiGenerateDocument: vi.fn(),
    handleAnalyzeExecution: vi.fn(),
    getStepStatusColor: () => '#000',
    getDeviceStatusInfo: () => ({ label: '' }),
    StepComparisons: () => null,
    planExecutions: [ex('e2', 'Run 2', 'pending'), ex('e1', 'Run 1', 'complete')],
    executionLocked: false,
    onSelectExecution: vi.fn(),
    ...over,
  };
}

describe('MopReviewTab execution picker', () => {
  it('lists the plan executions and loads the chosen one', () => {
    const p = props();
    render(<MopReviewTab {...p} />);
    const select = screen.getByLabelText('Execution') as HTMLSelectElement;
    expect(select.value).toBe('e2');
    expect(screen.getByRole('option', { name: /Run 1/ })).toBeInTheDocument();
    fireEvent.change(select, { target: { value: 'e1' } });
    expect(p.onSelectExecution).toHaveBeenCalledWith('e1');
  });

  it('is disabled with a reason while an execution is running or paused', () => {
    render(<MopReviewTab {...props({ executionLocked: true })} />);
    expect(screen.getByLabelText('Execution')).toBeDisabled();
    expect(screen.getByText(/running or paused/i)).toBeInTheDocument();
  });

  it('shows the picker even with no open execution', () => {
    render(<MopReviewTab {...props({ execution: null })} />);
    expect(screen.getByLabelText('Execution')).toBeInTheDocument();
  });

  it('is hidden when the plan has no executions', () => {
    render(<MopReviewTab {...props({ planExecutions: [] })} />);
    expect(screen.queryByLabelText('Execution')).toBeNull();
  });
});
