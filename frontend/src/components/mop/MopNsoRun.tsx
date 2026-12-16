// Execute-tab pieces for a plan's NSO steps: the commit options for the run,
// and the panel for a dry-run that waits for Approve & commit.

import { useState } from 'react';
import type { MopExecutionStep, NsoCommitQueue, NsoDryRunOutformat, NsoExecutionOptions } from '../../types/mop';
import { isApiErrorCode } from '../../api/errors';
import { getMopErrorMessage } from '../../api/mop';
import NsoCodeView, { type NsoCodeLanguage } from '../nso/NsoCodeView';
import { cliCDeviceText, parseCliCModifications } from '../../lib/nsoModifications';

const FORMATS: { value: NsoDryRunOutformat; label: string }[] = [
  { value: 'cli', label: 'CLI' },
  { value: 'native', label: 'Native' },
  { value: 'xml', label: 'XML' },
];
const QUEUES: NsoCommitQueue[] = ['none', 'async', 'sync', 'bypass'];

export function MopNsoRunOptions({ options, onChange }: {
  options: NsoExecutionOptions;
  onChange: (next: NsoExecutionOptions) => void;
}) {
  const set = (patch: Partial<NsoExecutionOptions>) => onChange({ ...options, ...patch });
  return (
    <div className="mop-nso-run-options" aria-label="NSO commit options">
      <div className="mop-execute-config-group">
        <label>NSO dry-run</label>
        <div className="ns-segmented" role="radiogroup" aria-label="Dry-run format">
          {FORMATS.map(f => (
            <button
              key={f.value}
              type="button"
              role="radio"
              aria-checked={(options.nso_dry_run_format ?? 'cli') === f.value}
              className={`ns-segment ${(options.nso_dry_run_format ?? 'cli') === f.value ? 'active' : ''}`}
              onClick={() => set({ nso_dry_run_format: f.value })}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>
      <div className="mop-execute-config-group">
        <label htmlFor="mop-nso-label">Commit label</label>
        <input id="mop-nso-label" className="ns-input" aria-label="Commit label" value={options.nso_commit_label ?? ''}
          onChange={e => set({ nso_commit_label: e.target.value || null })} placeholder="e.g. the change ticket" />
      </div>
      <div className="mop-execute-config-group">
        <label htmlFor="mop-nso-comment">Commit comment</label>
        <input id="mop-nso-comment" className="ns-input" aria-label="Commit comment" value={options.nso_commit_comment ?? ''}
          onChange={e => set({ nso_commit_comment: e.target.value || null })} placeholder="Defaults to the MOP name" />
      </div>
      <div className="mop-execute-config-group">
        <label htmlFor="mop-nso-queue">Commit queue</label>
        <select id="mop-nso-queue" className="ns-select" aria-label="Commit queue" value={options.nso_commit_queue ?? 'none'}
          onChange={e => set({ nso_commit_queue: e.target.value as NsoCommitQueue })}>
          {QUEUES.map(q => <option key={q} value={q}>{q === 'none' ? 'None' : q}</option>)}
        </select>
      </div>
    </div>
  );
}

/** "=== name ===" blocks of the stored dry-run text; one unnamed block otherwise. */
function splitDryRun(text: string): { name: string | null; body: string }[] {
  const re = /^=== (.+?) ===$/gm;
  const heads = [...text.matchAll(re)];
  if (heads.length === 0) return [{ name: null, body: text }];
  return heads.map((m, i) => ({
    name: m[1],
    body: text.slice(m.index! + m[0].length, i + 1 < heads.length ? heads[i + 1].index : undefined).replace(/^\n+|\n+$/g, ''),
  }));
}

/** The step does not record the dry-run format, so tell XML from CLI by its text. */
function dryRunLanguage(body: string): NsoCodeLanguage {
  return body.trimStart().startsWith('<') ? 'xml' : 'netcli';
}

/** Read-only Monaco view of one device's output (CLI/XML/plain text). */
function OutputView({ id, body, language, label }: { id: string; body: string; language: NsoCodeLanguage; label: string }) {
  return <NsoCodeView value={body} language={language} path={`mop-nso-run/${id}`} lines={Math.min(16, body.split('\n').length)} ariaLabel={label} />;
}

function ApprovalCard({ step, approver, onCommit, onReject, onRefresh }: {
  step: MopExecutionStep;
  approver: string;
  onCommit: (stepId: string) => Promise<void>;
  onReject: (stepId: string, reason?: string) => Promise<void>;
  onRefresh: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const output = step.nso_dry_run_output ?? step.output ?? '';
  const blocks = splitDryRun(output);
  const isRollback = step.nso_kind === 'rollback';

  const commit = async () => {
    setBusy(true);
    setNotice(null);
    try {
      await onCommit(step.id);
    } catch (err) {
      if (isApiErrorCode(err, 'NSO_DRY_RUN_CHANGED')) {
        setNotice('NSO\'s dry-run changed since you reviewed it. The new one is shown — review it and approve again.');
        await onRefresh().catch(() => {});
      } else {
        setNotice(getMopErrorMessage(err, 'NSO commit failed'));
      }
    } finally {
      setBusy(false);
    }
  };
  const reject = async () => {
    setBusy(true);
    setNotice(null);
    try {
      await onReject(step.id, reason.trim() || undefined);
    } catch (err) {
      setNotice(getMopErrorMessage(err, 'Reject failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mop-nso-approval-card">
      <div className="mop-nso-approval-head">
        <span className="mop-step-source-badge nso">NSO</span>
        <strong>{step.nso_target_label || step.description || 'NSO step'}</strong>
        <span className="mop-nso-approval-sub">
          {isRollback ? 'Preview of the rollback file NSO will apply (NSO cannot dry-run a rollback)' : 'Dry-run — nothing is committed yet'}
        </span>
      </div>
      {notice && <p className="mop-nso-step-error" role="alert">{notice}</p>}
      <div className="mop-nso-approval-output">
        {blocks.map((b, i) => (
          <section key={b.name ?? i} className="mop-nso-approval-device">
            {b.name && <h4>{b.name}</h4>}
            <OutputView id={`${step.id}/dry/${i}`} body={b.body || 'No changes'} language={dryRunLanguage(b.body)} label={`Dry-run output${b.name ? `: ${b.name}` : ''}`} />
          </section>
        ))}
      </div>
      <div className="mop-nso-approval-actions">
        <button type="button" className="ns-btn ns-btn--primary" disabled={busy} onClick={() => { void commit(); }}>
          Approve &amp; commit
        </button>
        <input className="ns-input" aria-label="Reject reason" placeholder="Reason (optional)" value={reason} onChange={e => setReason(e.target.value)} />
        <button type="button" className="ns-btn ns-btn--danger" disabled={busy} onClick={() => { void reject(); }}>Reject</button>
        <span className="mop-nso-approval-sub">Approving as {approver}</span>
      </div>
    </div>
  );
}

export function MopNsoApprovalPanel({ steps, approver, onCommit, onReject, onRefresh }: {
  /** NSO lane steps waiting for approval. */
  steps: MopExecutionStep[];
  approver: string;
  onCommit: (stepId: string) => Promise<void>;
  onReject: (stepId: string, reason?: string) => Promise<void>;
  onRefresh: () => Promise<void>;
}) {
  if (steps.length === 0) return null;
  return (
    <div className="mop-nso-approval" aria-label="NSO approval">
      {steps.map(s => (
        <ApprovalCard key={s.id} step={s} approver={approver} onCommit={onCommit} onReject={onReject} onRefresh={onRefresh} />
      ))}
    </div>
  );
}

/** Review tab: one NSO step after the run — the dry-run that was approved,
 *  who approved it, the rollback file, and what NSO changed per device. */
export function MopNsoReviewStep({ step }: { step: MopExecutionStep }) {
  const blocks = splitDryRun(step.nso_dry_run_output ?? '');
  const mods = step.nso_modifications ? parseCliCModifications(step.nso_modifications) : null;
  return (
    <div className="mop-nso-review-step">
      <div className="mop-nso-approval-head">
        <span className="mop-step-source-badge nso">NSO</span>
        <strong>{step.nso_target_label || step.description || 'NSO step'}</strong>
        {step.approved_by && (
          <span className="mop-nso-approval-sub">
            Approved by {step.approved_by}{step.approved_at ? ` · ${new Date(step.approved_at).toLocaleString()}` : ''}
          </span>
        )}
        {step.nso_rollback_id != null && <span className="mop-nso-approval-sub">Rollback file {step.nso_rollback_id}</span>}
        {step.nso_commit_queue_id && <span className="mop-nso-approval-sub">Commit queue item {step.nso_commit_queue_id}</span>}
      </div>
      {step.nso_dry_run_output && (
        <details className="mop-nso-review-dryrun">
          <summary>{step.nso_kind === 'rollback' ? 'Rollback file' : 'Dry-run that was approved'}</summary>
          {blocks.map((b, i) => (
            <section key={b.name ?? i} className="mop-nso-approval-device">
              {b.name && <h5>{b.name}</h5>}
              <OutputView id={`${step.id}/approved/${i}`} body={b.body || 'No changes'} language={dryRunLanguage(b.body)} label={`Approved dry-run${b.name ? `: ${b.name}` : ''}`} />
            </section>
          ))}
        </details>
      )}
      {mods && mods.devices.length > 0 && (
        <div className="mop-nso-approval-output">
          <div className="mop-nso-preview-title">What NSO changed</div>
          {mods.devices.map(d => (
            <section key={d.name} className="mop-nso-approval-device">
              <h4>{d.name}</h4>
              <OutputView id={`${step.id}/changed/${d.name}`} body={cliCDeviceText(d)} language="netcli" label={`What NSO changed: ${d.name}`} />
            </section>
          ))}
        </div>
      )}
      {step.error_message && <p className="mop-nso-step-error">{step.error_message}</p>}
    </div>
  );
}
