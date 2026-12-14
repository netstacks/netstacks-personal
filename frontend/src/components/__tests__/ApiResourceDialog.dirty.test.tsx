import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const confirm = vi.fn()
vi.mock('../ConfirmDialog', () => ({ confirmDialog: (...a: unknown[]) => confirm(...a) }))

import ApiResourceDialog from '../ApiResourceDialog'

afterEach(() => { cleanup(); confirm.mockReset() })

describe('ApiResourceDialog discard guard', () => {
  it('Cancel closes immediately when nothing was typed', async () => {
    const onClose = vi.fn()
    render(<ApiResourceDialog resource={null} onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(confirm).not.toHaveBeenCalled()
  })

  it('asks before discarding a typed form, and keeps it open when declined', async () => {
    confirm.mockResolvedValue(false)
    const onClose = vi.fn()
    render(<ApiResourceDialog resource={null} onClose={onClose} />)
    fireEvent.change(document.querySelector('input') as HTMLInputElement, { target: { value: 'My API' } })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(confirm).toHaveBeenCalled())
    expect(onClose).not.toHaveBeenCalled()
  })

  it('backdrop click does not dismiss', () => {
    const onClose = vi.fn()
    render(<ApiResourceDialog resource={null} onClose={onClose} />)
    const overlay = document.querySelector('.ns-modal-overlay')
    expect(overlay).not.toBeNull()
    fireEvent.mouseDown(overlay!)
    fireEvent.click(overlay!)
    expect(onClose).not.toHaveBeenCalled()
  })
})
