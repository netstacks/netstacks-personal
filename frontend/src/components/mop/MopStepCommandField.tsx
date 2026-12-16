// MopStepCommandField — the CLI command editor of a plan step. One-liners use
// the single-line AI input; a command with newlines (a config block), or one
// the user switches with the "Multi-line" toggle, uses the netcli code editor.

import { useState } from 'react';
import AITabInput from '../AITabInput';
import Tooltip from '../Tooltip';
import MopCodeEditor from './MopCodeEditor';
import type { MopStepType } from '../../types/change';

export interface MopStepCommandFieldProps {
  value: string;
  onChange: (value: string) => void;
  stepType: MopStepType;
  description?: string;
}

export default function MopStepCommandField({ value, onChange, stepType, description }: MopStepCommandFieldProps) {
  const [forceMulti, setForceMulti] = useState(false);
  const hasNewline = value.includes('\n');
  const multi = forceMulti || hasNewline;

  return (
    <div className="mop-plan-step-command">
      {multi ? (
        <MopCodeEditor
          ariaLabel="Command"
          language="netcli"
          minLines={3}
          maxLines={16}
          value={value}
          onChange={onChange}
          placeholder="One command per line; sent in order"
        />
      ) : (
        <AITabInput
          aria-label="Command"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Enter command to send..."
          className="mop-plan-step-command-field"
          aiField="MOP step command"
          aiPlaceholder="The CLI command this change step sends to the device"
          aiContext={{ stepDescription: description, stepType }}
          onAIValue={onChange}
        />
      )}
      <Tooltip label={hasNewline ? 'Remove the extra lines to go back to one line' : multi ? 'Back to a single-line input' : 'Edit as a multi-line config block'}>
        <button
          type="button"
          className="ns-btn ns-btn--small mop-plan-step-multiline-toggle"
          onClick={() => setForceMulti(!multi)}
          disabled={multi && hasNewline}
        >
          {multi ? 'Single line' : 'Multi-line'}
        </button>
      </Tooltip>
    </div>
  );
}
