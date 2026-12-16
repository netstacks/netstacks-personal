import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';

vi.mock('@monaco-editor/react', () => ({
  default: ({ value, language, onChange, options }: { value: string; language: string; onChange?: (v: string) => void; options?: { ariaLabel?: string } }) => (
    <textarea aria-label={options?.ariaLabel} data-language={language} value={value} onChange={e => onChange?.(e.target.value)} />
  ),
}));
vi.mock('../../AITabInput', () => ({
  default: ({ value, onChange, 'aria-label': label }: { value: string; onChange: (e: { target: { value: string } }) => void; 'aria-label': string }) => (
    <input aria-label={label} value={value} onChange={e => onChange(e)} />
  ),
}));

import MopStepCommandField from '../MopStepCommandField';

afterEach(cleanup);

const base = { stepType: 'change' as const, description: undefined };

describe('MopStepCommandField', () => {
  it('keeps the single-line input for one-liners', () => {
    render(<MopStepCommandField {...base} value="show version" onChange={vi.fn()} />);
    expect(screen.getByRole('textbox', { name: 'Command' }).tagName).toBe('INPUT');
  });

  it('uses the netcli code editor when the command has newlines', () => {
    render(<MopStepCommandField {...base} value={'interface Gi0/1\n shutdown'} onChange={vi.fn()} />);
    const box = screen.getByRole('textbox', { name: 'Command' });
    expect(box.tagName).toBe('TEXTAREA');
    expect(box).toHaveAttribute('data-language', 'netcli');
    expect(screen.getByRole('button', { name: 'Single line' })).toBeDisabled();
  });

  it('switches to the editor on the Multi-line toggle and back while there is one line', () => {
    const onChange = vi.fn();
    render(<MopStepCommandField {...base} value="hostname r1" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Multi-line' }));
    expect(screen.getByRole('textbox', { name: 'Command' }).tagName).toBe('TEXTAREA');
    fireEvent.change(screen.getByRole('textbox', { name: 'Command' }), { target: { value: 'hostname r1\nip domain-name x' } });
    expect(onChange).toHaveBeenCalledWith('hostname r1\nip domain-name x');
    fireEvent.click(screen.getByRole('button', { name: 'Single line' }));
    expect(screen.getByRole('textbox', { name: 'Command' }).tagName).toBe('INPUT');
  });
});
