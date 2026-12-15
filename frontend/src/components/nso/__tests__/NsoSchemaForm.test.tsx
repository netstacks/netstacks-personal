import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { useState } from 'react'

const api = vi.hoisted(() => ({ getNsoLeafrefValues: vi.fn(), showNsoConfig: vi.fn() }))
vi.mock('../../../api/nso', async (orig) => ({ ...(await orig<object>()), ...api }))

import NsoSchemaForm from '../NsoSchemaForm'
import type { NsoField, NsoValues } from '../../../lib/nsoSchema'

const leaf = (name: string, extra: Partial<NsoField> = {}): NsoField =>
  ({ kind: 'leaf', name, prefix: 'ncs', description: '', mandatory: false, isKey: false, input: 'text', ...extra })
const fields: NsoField[] = [
  leaf('template-name', { isLeafref: true, leafrefTarget: '/ncs:devices/template/name', mandatory: true }),
  { ...leaf('variable'), kind: 'list', keys: ['name'], children: [leaf('name', { isKey: true }), leaf('value')] },
]

let last: NsoValues = {}
function Harness() {
  const [values, setValues] = useState<NsoValues>({})
  return <NsoSchemaForm sourceId="s1" fields={fields} values={values} onChange={v => { last = v; setValues(v) }} />
}

beforeEach(() => {
  last = {}
  api.getNsoLeafrefValues.mockResolvedValue(['ntp', 'snmp'])
  api.showNsoConfig.mockResolvedValue('devices {\n template ntp {\n  ntp server {$NTP_SERVER};\n  ntp source {$SOURCE_IF};\n  hostname {$DEVICE};\n }\n}')
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

describe('NsoSchemaForm references', () => {
  it('offers what a leafref field can point at, read from NSO', async () => {
    render(<Harness />)
    fireEvent.focus(screen.getByLabelText(/template-name/))
    await waitFor(() => expect(document.querySelectorAll('datalist option')).toHaveLength(2))
    expect(api.getNsoLeafrefValues).toHaveBeenCalledWith('s1', '/ncs:devices/template/name')
  })

  it('fills the name/value list with the variables the chosen entry uses', async () => {
    render(<Harness />)
    const input = screen.getByLabelText(/template-name/)
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: 'ntp' } })
    fireEvent.blur(input)
    await waitFor(() => expect(last.variable).toEqual([{ name: 'NTP_SERVER' }, { name: 'SOURCE_IF' }]))
    expect(api.showNsoConfig).toHaveBeenCalledWith('s1', '/ncs:devices/template{ntp}', 'cli')
    expect(screen.getByText(/ntp uses 2 variables/)).toBeInTheDocument()
    fireEvent.change(screen.getByRole('textbox', { name: 'value for NTP_SERVER' }), { target: { value: '192.0.2.1' } })
    expect(last.variable).toEqual([{ name: 'NTP_SERVER', value: '192.0.2.1' }, { name: 'SOURCE_IF' }])
  })

  it('says so when the chosen entry takes no variables', async () => {
    api.showNsoConfig.mockResolvedValue('devices { template snmp { snmp community public; } }')
    render(<Harness />)
    const input = screen.getByLabelText(/template-name/)
    fireEvent.change(input, { target: { value: 'snmp' } })
    fireEvent.blur(input)
    expect(await screen.findByText(/snmp uses no variables/)).toBeInTheDocument()
  })

  it('shows a name/value list as a compact table', () => {
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: '+ Add' }))
    expect(screen.getByRole('textbox', { name: 'name 1' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'value 1' })).toBeInTheDocument()
  })
})
