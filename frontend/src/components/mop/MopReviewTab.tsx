// MopReviewTab — extracted from MopWorkspace.renderReviewTab
// Renders the Review sub-tab: execution summary stats, AI analysis, per-device results
// with config diffs, step comparisons, and document generation actions

import { MopNsoReviewStep } from './MopNsoRun';
import { formatDurationMs } from '../../lib/formatters';
import './MopWorkspace.css';
import type { MopStep } from '../../types/change';
import type { MopExecution, MopExecutionDevice } from '../../types/mop';
import type { MopExecutionState } from '../../hooks/useMopExecution';
import MopConfigDiff from './MopConfigDiff';
import type { SnapshotDiff, MopAiAnalysisResponse } from '../../api/mop';

import { capitalize, isExecutionFinished, EXEC_STATUS_LABELS } from './constants';
import Tooltip from '../Tooltip';

// ============================================================================
// Props Interface
// ============================================================================

export interface MopReviewTabProps {
  // Execution state
  execution: MopExecutionState['execution'];
  executionDevices: MopExecutionDevice[];
  execState: MopExecutionState;
  executionProgress: MopExecutionState['progress'];

  // Plan steps (for pre-execution document generation)
  steps: MopStep[];

  // Review state
  deviceDiffs: Record<string, SnapshotDiff>;
  loadingDiffs: boolean;
  aiAnalysis: MopAiAnalysisResponse | null;
  analyzingAi: boolean;
  aiError: string | null;

  // Document generation
  generatingDoc: boolean;
  aiEnhancingDoc: boolean;
  handleGenerateDocument: () => void;
  handleAiGenerateDocument: () => void;

  // AI analysis (`force` re-runs the model instead of returning the stored analysis)
  handleAnalyzeExecution: (force?: boolean) => void;

  // Step status helpers
  getStepStatusColor: (status: string) => string;
  getDeviceStatusInfo: (device: MopExecutionDevice) => { label: string };

  // Step Comparisons sub-component
  StepComparisons: React.ComponentType<{ execState: MopExecutionState }>;

  // Execution picker: every execution of this plan. Switching replaces the
  // open execution, so it is locked while one is running or paused.
  planExecutions: MopExecution[];
  executionLocked: boolean;
  onSelectExecution: (id: string) => void;
}

interface ExecutionPickerProps {
  executions: MopExecution[];
  currentId: string | undefined;
  locked: boolean;
  onSelect: (id: string) => void;
}

function ExecutionPicker({ executions, currentId, locked, onSelect }: ExecutionPickerProps) {
  if (executions.length === 0) return null;
  return (
    <div className="mop-review-picker">
      <label htmlFor="mop-review-execution">Execution</label>
      <select
        id="mop-review-execution"
        className="ns-select"
        value={currentId ?? ''}
        disabled={locked}
        onChange={e => e.target.value && onSelect(e.target.value)}
      >
        {!currentId && <option value="" disabled>Select an execution</option>}
        {executions.map(x => (
          <option key={x.id} value={x.id}>
            {x.name} · {EXEC_STATUS_LABELS[x.status] || x.status} · {new Date(x.started_at || x.created_at).toLocaleString()}
          </option>
        ))}
      </select>
      {locked && (
        <span className="mop-review-picker-note">
          An execution is running or paused. Complete or abort it on the Execute tab to review another.
        </span>
      )}
    </div>
  );
}

/** "AI · anthropic/claude-…" or "Rule-based — AI provider not configured". */
function analysisProvenance(a: MopAiAnalysisResponse): string {
  const warnings = (a.warnings || []).filter(w => w !== 'cached');
  const cached = (a.warnings || []).includes('cached') ? ' (stored)' : '';
  if (a.source === 'rules') {
    return `Rule-based${warnings.length ? ` — ${warnings.join('; ')}` : ''}`;
  }
  return `AI · ${a.model || 'model'}${cached}${warnings.length ? ` — ${warnings.join('; ')}` : ''}`;
}

// ============================================================================
// Document actions — shared by the pre-execution empty state and the
// finished-execution summary bar
// ============================================================================

interface DocumentActionsProps {
  className: string;
  generatingDoc: boolean;
  aiEnhancingDoc: boolean;
  onGenerate: () => void;
  onAiGenerate: () => void;
  children?: React.ReactNode;
}

function DocumentActions({ className, generatingDoc, aiEnhancingDoc, onGenerate, onAiGenerate, children }: DocumentActionsProps) {
  const busy = generatingDoc || aiEnhancingDoc;
  return (
    <div className={className}>
      {children}
      <button className="ns-btn mop-workspace-header-btn" onClick={onGenerate} disabled={busy}>
        <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor">
          <path d="M3 2h7l3 3v9H3V2zm7 1H4v10h8V5.5L10 3z" />
        </svg>
        {generatingDoc ? 'Generating...' : 'Generate Document'}
      </button>
      <button className="ns-btn mop-workspace-header-btn ns-btn--primary" onClick={onAiGenerate} disabled={busy}>
        <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor">
          <path d="M8 1C4.1 1 1 4.1 1 8s3.1 7 7 7 7-3.1 7-7-3.1-7-7-7zm0 12.5c-3 0-5.5-2.5-5.5-5.5S5 2.5 8 2.5s5.5 2.5 5.5 5.5-2.5 5.5-5.5 5.5z" />
          <path d="M10.5 5.5L7.5 8l-2-1.5" fill="none" stroke="currentColor" strokeWidth="1.2" />
        </svg>
        {aiEnhancingDoc ? 'AI Generating...' : 'AI Generate Document'}
      </button>
    </div>
  );
}

// ============================================================================
// Component
// ============================================================================

export default function MopReviewTab(props: MopReviewTabProps) {
  const {
    execution,
    executionDevices,
    execState,
    executionProgress,
    steps,
    deviceDiffs,
    loadingDiffs,
    aiAnalysis,
    analyzingAi,
    aiError,
    generatingDoc,
    aiEnhancingDoc,
    handleGenerateDocument,
    handleAiGenerateDocument,
    handleAnalyzeExecution,
    getStepStatusColor,
    getDeviceStatusInfo,
    StepComparisons,
    planExecutions,
    executionLocked,
    onSelectExecution,
  } = props;

  const picker = (
    <ExecutionPicker
      executions={planExecutions}
      currentId={execution?.id}
      locked={executionLocked}
      onSelect={onSelectExecution}
    />
  );

  const isFinished = isExecutionFinished(execution?.status);

  if (!execution) {
    return (
      <div className="mop-review-tab">
        {picker}
        <div className="mop-workspace-empty">
          <div className="mop-workspace-empty-icon">
            <svg viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.4">
              <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
              <polyline points="14,2 14,8 20,8" />
              <line x1="16" y1="13" x2="8" y2="13" />
              <line x1="16" y1="17" x2="8" y2="17" />
            </svg>
          </div>
          <h3>Execution Review</h3>
          <p>
            After execution completes, review pre/post config diffs per device, AI analysis, and generate a MOP document.
          </p>
        </div>
        {steps.length > 0 && (
          <DocumentActions
            className="mop-review-doc-actions"
            generatingDoc={generatingDoc}
            aiEnhancingDoc={aiEnhancingDoc}
            onGenerate={handleGenerateDocument}
            onAiGenerate={handleAiGenerateDocument}
          >
            <span>Generate a MOP document from your plan:</span>
          </DocumentActions>
        )}
      </div>
    );
  }

  const totalSteps = executionProgress?.totalSteps || 0;
  const passedSteps = executionProgress?.completedSteps || 0;
  const failedSteps = executionProgress?.failedSteps || 0;
  const skippedSteps = executionProgress?.skippedSteps || 0;

  return (
    <div className="mop-review-tab">
      {picker}
      {/* Summary bar */}
      <div className="mop-review-summary">
        <div className="mop-review-summary-stat">
          <span className="mop-review-summary-value">{executionDevices.length}</span>
          <span className="mop-review-summary-label">Devices</span>
        </div>
        <div className="mop-review-summary-stat">
          <span className="mop-review-summary-value">{totalSteps}</span>
          <span className="mop-review-summary-label">Steps</span>
        </div>
        <div className="mop-review-summary-stat">
          <span className="mop-review-summary-value success">{passedSteps}</span>
          <span className="mop-review-summary-label">Passed</span>
        </div>
        <div className="mop-review-summary-stat">
          <span className="mop-review-summary-value error">{failedSteps}</span>
          <span className="mop-review-summary-label">Failed</span>
        </div>
        {skippedSteps > 0 && (
          <div className="mop-review-summary-stat">
            <span className="mop-review-summary-value">{skippedSteps}</span>
            <span className="mop-review-summary-label">Skipped</span>
          </div>
        )}
        <div style={{ flex: 1 }} />

        {/* Execution status badge */}
        <span className={`mop-workspace-status ${execution.status}`}>
          <span className="mop-workspace-status-dot" />
          {capitalize(execution.status)}
        </span>

        {isFinished && (
          <DocumentActions
            className="mop-review-doc-actions-inline"
            generatingDoc={generatingDoc}
            aiEnhancingDoc={aiEnhancingDoc}
            onGenerate={handleGenerateDocument}
            onAiGenerate={handleAiGenerateDocument}
          />
        )}
      </div>

      {/* AI Analysis section */}
      <div className="mop-review-section">
        <div className="mop-review-section-header">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" opacity="0.6">
            <path d="M8 1C4.1 1 1 4.1 1 8s3.1 7 7 7 7-3.1 7-7-3.1-7-7-7zm0 12.5c-3 0-5.5-2.5-5.5-5.5S5 2.5 8 2.5s5.5 2.5 5.5 5.5-2.5 5.5-5.5 5.5zM8 4.5c-.8 0-1.5.7-1.5 1.5H5c0-1.7 1.3-3 3-3s3 1.3 3 3c0 1.2-.8 2.2-1.9 2.7-.3.1-.6.5-.6.8v.5H7v-.5c0-.8.5-1.6 1.2-1.9.5-.2.8-.7.8-1.2 0-.8-.4-1.4-1-1.4zM7 11h2v2H7v-2z" />
          </svg>
          AI Analysis
          {isFinished && (
            <Tooltip label={aiAnalysis ? 'Ask the AI again (ignores the stored analysis)' : 'Analyze outputs, assertions and config diffs'}><button
              className="ns-btn mop-workspace-header-btn"
              onClick={() => handleAnalyzeExecution(!!aiAnalysis)}
              disabled={analyzingAi}
              style={{ marginLeft: 'auto' }}
            >
              {analyzingAi ? 'Analyzing...' : aiAnalysis ? 'Re-run' : 'Run AI Analysis'}
            </button></Tooltip>
          )}
        </div>

        {aiAnalysis ? (
          <div className="mop-review-ai-content">
            <div className={`mop-review-ai-risk ${aiAnalysis.risk_level}`}>
              Risk Level: {aiAnalysis.risk_level.toUpperCase()}
            </div>
            <div className={`mop-review-ai-source ${aiAnalysis.source === 'rules' ? 'rules' : ''}`} data-testid="mop-review-ai-source">
              {analysisProvenance(aiAnalysis)}
            </div>
            <div className="mop-review-ai-text">{aiAnalysis.analysis}</div>
            {aiAnalysis.recommendations.length > 0 && (
              <div className="mop-review-ai-recommendations">
                <strong>Recommendations:</strong>
                <ul>
                  {aiAnalysis.recommendations.map((rec, i) => (
                    <li key={i}>{rec}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : aiError ? (
          <div className="mop-review-ai-placeholder" style={{ color: '#f44747' }}>
            {aiError}
          </div>
        ) : (
          <div className="mop-review-ai-placeholder">
            {isFinished
              ? 'Click "Run AI Analysis" to analyze execution results, validate outputs, and get recommendations.'
              : 'AI analysis will be available after execution completes.'}
          </div>
        )}
      </div>

      {/* Per-device results */}
      <div className="mop-review-section">
        <div className="mop-review-section-header">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" opacity="0.6">
            <path d="M3 1h10v14H3V1zm1 1v12h8V2H4zm2 2h4v1H6V4zm0 2h4v1H6V6zm0 2h3v1H6V8z" />
          </svg>
          Device Results
        </div>

        {loadingDiffs && (
          <div className="mop-review-ai-placeholder">Loading device results...</div>
        )}

        {executionDevices.map(device => {
          const deviceSteps = execState.stepsByDevice[device.id] || [];
          const diff = deviceDiffs[device.id];
          const statusInfo = getDeviceStatusInfo(device);

          return (
            <div key={device.id} className="mop-review-device-diff">
              <div className="mop-review-device-diff-header">
                <span className={`mop-execute-device-status ${device.status}`} />
                <span className="mop-review-device-name">{device.device_name}</span>
                <span className="mop-review-device-host">{device.device_host}</span>
                <span style={{ flex: 1 }} />
                <span className="mop-review-device-result">{statusInfo.label}</span>
              </div>

              {/* Step results summary */}
              <div className="mop-review-device-steps">
                {[...deviceSteps]
                  .sort((a, b) => a.step_order - b.step_order)
                  .map((step, idx) => (
                    <div key={step.id} className={`mop-review-step ${step.status}`}>
                      <span
                        className="mop-execute-step-status"
                        style={{ background: getStepStatusColor(step.status) }}
                      />
                      <span className="mop-review-step-order">{idx + 1}</span>
                      {step.execution_source === 'quick_action' && <span className="mop-step-source-badge api">API</span>}
                      {step.execution_source === 'script' && <span className="mop-step-source-badge script">Script</span>}
                      {step.execution_source === 'nso' && <span className="mop-step-source-badge nso">NSO</span>}
                      <span className="mop-review-step-command">{step.execution_source === 'nso' ? (step.nso_target_label || step.nso_kind || 'NSO step') : step.command}</span>
                      <span style={{ flex: 1 }} />
                      {step.duration_ms != null && (
                        <span className="mop-execute-step-duration">
                          {formatDurationMs(step.duration_ms)}
                        </span>
                      )}
                      <span className={`mop-execute-step-status-label ${step.status}`}>
                        {capitalize(step.status)}
                      </span>
                    </div>
                  ))
                }
              </div>

              {/* NSO steps: approved dry-run, rollback file, what NSO changed */}
              {device.nso_source_id && deviceSteps
                .filter(s => s.execution_source === 'nso' && s.status !== 'pending')
                .sort((a, b) => a.step_order - b.step_order)
                .map(s => <MopNsoReviewStep key={`nso-${s.id}`} step={s} />)}

              {/* Config diff */}
              {diff && diff.has_changes && (
                <div className="mop-review-diff-content">
                  <div className="mop-review-diff-title">Config Changes</div>
                  <MopConfigDiff diff={diff} />
                </div>
              )}

              {diff && !diff.has_changes && (
                <div className="mop-review-diff-placeholder">
                  No configuration changes detected.
                </div>
              )}

              {!diff && !loadingDiffs && isFinished && (
                <div className="mop-review-diff-placeholder">
                  No snapshot data available for this device.
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Step Comparisons — paired + auto-matched pre/post diffs + manual compare */}
      <StepComparisons execState={execState} />
    </div>
  );
}
