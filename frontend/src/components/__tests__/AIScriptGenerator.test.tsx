import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'

const api = vi.hoisted(() => ({ generateScript: vi.fn(), createScript: vi.fn() }))
vi.mock('../../api/scripts', () => api)

import AIScriptGenerator from '../AIScriptGenerator'

const onOpenInEditor = vi.fn()
const open = () => render(<AIScriptGenerator isOpen onClose={vi.fn()} onOpenInEditor={onOpenInEditor} />)
const ask = () => {
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Collect uptime' } })
  fireEvent.click(screen.getByText('Generate'))
}

beforeEach(() => { api.generateScript.mockReset(); onOpenInEditor.mockReset() })

describe('AI Script Generator feedback', () => {
  it('shows that it is working, with the elapsed time, until the script arrives', async () => {
    vi.useFakeTimers()
    try {
      let finish: (v: { script: string; explanation: string }) => void = () => {}
      api.generateScript.mockReturnValue(new Promise(resolve => { finish = resolve }))
      open()
      ask()
      expect(screen.getByRole('status')).toHaveTextContent('Generating script…')
      await act(async () => { vi.advanceTimersByTime(12000) })
      expect(screen.getByRole('status')).toHaveTextContent('12s')
      await act(async () => { finish({ script: 'print(1)', explanation: '' }) })
      expect(screen.queryByRole('status')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('opens the finished script in the script editor instead of showing it in the dialog', async () => {
    api.generateScript.mockResolvedValue({ script: 'print(1)', explanation: 'Prints one.' })
    open()
    ask()
    await waitFor(() => expect(onOpenInEditor).toHaveBeenCalledTimes(1))
    expect(onOpenInEditor.mock.calls[0][0]).toMatchObject({ id: '', name: 'AI Script: Collect uptime', content: 'print(1)' })
    expect(screen.queryByText('print(1)')).toBeNull()
    expect(screen.queryByText('Save Script')).toBeNull()
  })

  it('says so and opens nothing when the model returns no script', async () => {
    api.generateScript.mockResolvedValue({ script: '   ', explanation: '' })
    open()
    ask()
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('The model returned no script'))
    expect(onOpenInEditor).not.toHaveBeenCalled()
  })

  it('shows the reason when generation fails', async () => {
    api.generateScript.mockRejectedValue(new Error('The model took longer than 3 minutes to answer.'))
    open()
    ask()
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('took longer than 3 minutes'))
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('says it was stopped when the user stops it', async () => {
    api.generateScript.mockRejectedValue(Object.assign(new Error('stopped'), { name: 'AbortError' }))
    open()
    ask()
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Generation stopped'))
  })
})
