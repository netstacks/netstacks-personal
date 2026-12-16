import { useState, useCallback, useEffect, useRef } from 'react';
import './AIScriptGenerator.css';
import { useShortcut } from '../hooks/useKeyboard'
import { generateScript, type Script } from '../api/scripts';

import { getErrorMessage } from '../api/errors'
import Tooltip from './Tooltip';
import ModalFrame from './ModalFrame';
interface AIScriptGeneratorProps {
  isOpen: boolean;
  onClose: () => void;
  /** Called with the finished script (unsaved, no id): open it in the script editor. */
  onOpenInEditor: (script: Script) => void;
}

// Icons
const Icons = {
  close: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  ),
  ai: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M12 2a10 10 0 0110 10c0 5.52-4.48 10-10 10S2 17.52 2 12 6.48 2 12 2z" />
      <path d="M8 14s1.5 2 4 2 4-2 4-2" />
      <circle cx="9" cy="10" r="1" fill="currentColor" />
      <circle cx="15" cy="10" r="1" fill="currentColor" />
    </svg>
  ),
  send: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <line x1="22" y1="2" x2="11" y2="13" />
      <polygon points="22 2 15 22 11 13 2 9 22 2" />
    </svg>
  ),
};

const EXAMPLE_PROMPTS = [
  'Backup running configs from all network devices',
  'Check interface status across all routers',
  'Collect system uptime from all switches',
  'Search for specific MAC address across VLANs',
  'Generate network topology diagram',
];

function AIScriptGenerator({ isOpen, onClose, onOpenInEditor }: AIScriptGeneratorProps) {
  const generateShortcut = useShortcut('aiGenerateScript');
  const [prompt, setPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  // Seconds since Generate was pressed: the answer arrives in one piece, so
  // this is the only sign of progress while the model writes.
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!generating) return;
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [generating]);

  const handleGenerate = useCallback(async () => {
    if (!prompt.trim()) return;

    // Create new AbortController for this request
    abortControllerRef.current = new AbortController();

    setElapsed(0);
    setGenerating(true);
    setError(null);

    try {
      const result = await generateScript(prompt, abortControllerRef.current.signal);
      if (!result.script?.trim()) {
        setError('The model returned no script. Try rewording the request.');
        return;
      }
      // The script belongs in the script editor, not in this dialog.
      const now = new Date().toISOString();
      onOpenInEditor({
        id: '',
        name: `AI Script: ${prompt.slice(0, 50)}${prompt.length > 50 ? '...' : ''}`,
        content: result.script,
        last_run_at: null,
        created_at: now,
        updated_at: now,
      });
      setPrompt('');
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        setError('Generation stopped');
      } else {
        setError(getErrorMessage(err, 'Failed to generate script'));
      }
    } finally {
      setGenerating(false);
      abortControllerRef.current = null;
    }
  }, [prompt, onOpenInEditor]);

  const handleStop = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
  }, []);

  const handlePromptKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleGenerate();
    }
  };

  const handleExampleClick = (example: string) => {
    setPrompt(example);
  };

  if (!isOpen) return null;

  return (
    <ModalFrame id="ai-script-generator" onDismiss={onClose} className="ai-generator" label="Generate Script">
      <div className="ai-generator-header">
        <div className="ai-generator-title">
          {Icons.ai}
          <span>AI Script Generator</span>
        </div>
        <Tooltip label="Close (Esc)"><button className="ns-btn ns-btn--ghost ns-icon-btn" onClick={onClose} aria-label="Close (Esc)">
          {Icons.close}
        </button></Tooltip>
      </div>

      <div className="ai-generator-content">
        {/* Prompt Input */}
        <div className="ai-prompt-section">
          <label className="ai-prompt-label">
            Describe what you want the script to do:
          </label>
          <div className="ai-prompt-input-wrapper">
            <textarea data-ai-fill="off"
              className="ai-prompt-input"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={handlePromptKeyDown}
              placeholder="e.g., Backup running config from all network devices in the Production folder..."
              rows={3}
              disabled={generating}
            />
            {generating ? (
              <Tooltip label="Stop generating"><button
                className="ai-prompt-submit ai-stop-btn"
                onClick={handleStop}
              >
                <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16">
                  <rect x="6" y="6" width="12" height="12" rx="2" />
                </svg>
                <span>Stop</span>
              </button></Tooltip>
            ) : (
              <Tooltip label="Generate (Enter)"><button
                className="ai-prompt-submit"
                onClick={handleGenerate}
                disabled={!prompt.trim()}
              >
                {Icons.send}
                <span>Generate</span>
              </button></Tooltip>
            )}
          </div>
        </div>

        {/* Example Prompts */}
        {!generating && (
          <div className="ai-examples">
            <span className="ai-examples-label">Examples:</span>
            <div className="ai-examples-list">
              {EXAMPLE_PROMPTS.map((example, index) => (
                <button
                  key={index}
                  className="ai-example-btn"
                  onClick={() => handleExampleClick(example)}
                  disabled={generating}
                >
                  {example}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Error */}
        {generating && (
          <div className="ai-generating" role="status">
            <span className="ai-generating-spinner" aria-hidden="true" />
            <span>Generating script… {elapsed}s</span>
            <span className="ai-generating-hint">Large models can take a minute or more.</span>
          </div>
        )}

        {error && (
          <div className="ai-error" role="alert">
            {error}
          </div>
        )}

      </div>

      <div className="ai-generator-footer">
        <span className="ai-generator-hint">
          Press <kbd>{generateShortcut}</kbd> anywhere to open this dialog
        </span>
      </div>
    </ModalFrame>
  );
}

export default AIScriptGenerator;
