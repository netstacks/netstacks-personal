import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'

vi.mock('@monaco-editor/react', () => ({
  default: ({ value, language }: { value: string; language: string }) => (
    <textarea data-testid="code" data-language={language} readOnly value={value} onChange={() => {}} />
  ),
}))

import NsoOutputView from '../NsoOutputView'

afterEach(() => cleanup())
const ok = (data: unknown) => ({ ok: true, status: 200, data, error: null })

describe('NsoOutputView text formatting', () => {
  it('shows XML output pretty-printed in a highlighted view', () => {
    render(<NsoOutputView result={ok({ result: '<rpc-reply><data><x>1</x></data></rpc-reply>' })} />)
    const code = screen.getByTestId('code') as HTMLTextAreaElement
    expect(code.dataset.language).toBe('xml')
    expect(code.value).toContain('\n  <data>')
  })

  it('shows JSON output pretty-printed', () => {
    render(<NsoOutputView result={ok({ result: '{"a":{"b":1}}' })} />)
    const code = screen.getByTestId('code') as HTMLTextAreaElement
    expect(code.dataset.language).toBe('json')
    expect(code.value).toBe('{\n  "a": {\n    "b": 1\n  }\n}')
  })

  it('keeps CLI text in a plain block', () => {
    render(<NsoOutputView result={ok({ result: 'Cisco IOS XR Software\nUptime 3 days' })} />)
    expect(screen.queryByTestId('code')).not.toBeInTheDocument()
    expect(screen.getByText(/Uptime 3 days/)).toBeInTheDocument()
  })

  it('keeps line breaks in multi-line text nested in a result tree (get-modifications)', () => {
    const data = 'devices device r1\n config\n  hostname pe1\n !\n!'
    const { container } = render(<NsoOutputView result={ok({ 'svc:output': { 'cli-c': { 'local-node': { data } }, other: 'x' } })} />)
    const pre = container.querySelector('pre')
    expect(pre?.textContent).toBe(data)
  })

  it('right-aligns numeric table cells', () => {
    render(<NsoOutputView result={ok({ interface: [{ name: 'Gi0/0/0/1', 'in-octets': 1200, state: 'up' }, { name: 'Gi0/0/0/2', 'in-octets': 7, state: 'down' }] })} />)
    expect(screen.getByText('1200').className).toContain('nso-num')
    expect(screen.getByText('Gi0/0/0/1').className).not.toContain('nso-num')
  })
})
