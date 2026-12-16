import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'

vi.mock('@monaco-editor/react', () => ({
  default: ({ value, language, onChange, options }: { value: string; language: string; onChange?: (v: string) => void; options?: { ariaLabel?: string } }) => (
    <textarea aria-label={options?.ariaLabel} data-language={language} value={value} onChange={e => onChange?.(e.target.value)} />
  ),
}))

import MopCodeEditor from '../MopCodeEditor'

afterEach(cleanup)

describe('MopCodeEditor', () => {
  it('exposes a labelled textbox and reports edits', () => {
    const onChange = vi.fn()
    render(<MopCodeEditor value="a" onChange={onChange} language="plaintext" ariaLabel="Thing" />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Thing' }), { target: { value: 'b' } })
    expect(onChange).toHaveBeenCalledWith('b')
    expect(screen.queryByRole('button', { name: 'Format' })).toBeNull()
  })

  it('formats JSON with two spaces', () => {
    const onChange = vi.fn()
    render(<MopCodeEditor value='{"a":{"b":1}}' onChange={onChange} language="json" ariaLabel="J" />)
    fireEvent.click(screen.getByRole('button', { name: 'Format' }))
    expect(onChange).toHaveBeenCalledWith('{\n  "a": {\n    "b": 1\n  }\n}')
  })

  it('shows a parse error inline and leaves the text alone', () => {
    const onChange = vi.fn()
    render(<MopCodeEditor value="{oops" onChange={onChange} language="json" ariaLabel="J" />)
    fireEvent.click(screen.getByRole('button', { name: 'Format' }))
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(/Not valid JSON/)
  })

  it('formats XML', () => {
    const onChange = vi.fn()
    render(<MopCodeEditor value="<a><b>1</b><c/></a>" onChange={onChange} language="xml" ariaLabel="X" />)
    fireEvent.click(screen.getByRole('button', { name: 'Format' }))
    expect(onChange.mock.calls[0][0]).toContain('\n  <b>1</b>')
  })
})
