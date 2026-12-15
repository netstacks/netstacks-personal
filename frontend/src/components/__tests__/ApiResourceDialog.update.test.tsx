import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const api = vi.hoisted(() => ({ updateApiResource: vi.fn(), createApiResource: vi.fn() }))
vi.mock('../../api/quickActions', async (orig) => ({ ...(await orig<object>()), ...api }))

import ApiResourceDialog from '../ApiResourceDialog'
import type { ApiResource } from '../../types/quickAction'

afterEach(() => { cleanup(); vi.clearAllMocks() })

const resource = { id: 'r1', name: 'DevNSO', base_url: 'http://nso.example.net:8080', auth_type: 'basic', default_headers: {}, custom_headers: [], verify_ssl: true, timeout_secs: 30, test_path: null } as unknown as ApiResource

describe('ApiResourceDialog: Update', () => {
  it('hands the saved resource back to a caller that only listens for onSaved (the API resource picker)', async () => {
    api.updateApiResource.mockResolvedValue(undefined)
    const onSaved = vi.fn()
    render(<ApiResourceDialog resource={resource} mode="edit" onClose={() => {}} onSaved={onSaved} />)
    fireEvent.change(screen.getByDisplayValue('DevNSO'), { target: { value: 'Dev NSO' } })
    fireEvent.click(screen.getByRole('button', { name: 'Update' }))
    await waitFor(() => expect(api.updateApiResource).toHaveBeenCalledWith('r1', expect.objectContaining({ name: 'Dev NSO' })))
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1', name: 'Dev NSO', base_url: 'http://nso.example.net:8080' })))
  })
})
