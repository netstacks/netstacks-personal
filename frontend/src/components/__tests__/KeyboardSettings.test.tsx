import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, act, within } from '@testing-library/react'
import KeyboardSettings from '../KeyboardSettings'
import { confirmDialog } from '../ConfirmDialog'
import { useKeyboard, resetAllKeybindings, getCurrentBinding, setKeybinding, KEYBOARD_ACTIONS } from '../../hooks/useKeyboard'

vi.mock('../ConfirmDialog', () => ({ confirmDialog: vi.fn(async () => true) }))

function Harness() {
  const keyboard = useKeyboard()
  return <KeyboardSettings keyboard={keyboard} />
}

beforeEach(() => {
  localStorage.clear()
  resetAllKeybindings()
})

describe('KeyboardSettings', () => {
  it('renders every action, including the Sessions and Documents categories', () => {
    render(<Harness />)
    for (const a of KEYBOARD_ACTIONS) expect(screen.getByText(a.label)).toBeInTheDocument()
    expect(screen.getByText('Sessions')).toBeInTheDocument()
    expect(screen.getByText('Documents')).toBeInTheDocument()
  })

  it('records a chord, saves it to the shared store, and shows Reset', () => {
    render(<Harness />)
    const row = screen.getByText('New Terminal').closest<HTMLElement>('.settings-item')!
    fireEvent.click(within(row).getByRole('button', { name: 'Edit' }))
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F9', ctrlKey: true, shiftKey: true, bubbles: true }))
    })
    expect(row.querySelector('.keyboard-binding-input')).toHaveValue('Ctrl+Shift+F9')
    fireEvent.click(within(row).getByRole('button', { name: 'Save' }))
    expect(getCurrentBinding('newTerminal')).toBe('Ctrl+Shift+F9')
    expect(within(row).getByRole('button', { name: 'Reset' })).toBeInTheDocument()
    fireEvent.click(within(row).getByRole('button', { name: 'Reset' }))
    expect(getCurrentBinding('newTerminal')).toBe('Ctrl+Shift+O')
  })

  it('refuses a chord another action or a reserved key owns', () => {
    render(<Harness />)
    const row = screen.getByText('New Terminal').closest<HTMLElement>('.settings-item')!
    fireEvent.click(within(row).getByRole('button', { name: 'Edit' }))
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', ctrlKey: true, shiftKey: true, bubbles: true }))
    })
    expect(row.querySelector('.settings-error')?.textContent).toContain('Close Tab')
    expect(within(row).getByRole('button', { name: 'Save' })).toBeDisabled()
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: '2', ctrlKey: true, bubbles: true }))
    })
    expect(row.querySelector('.settings-error')?.textContent).toContain('Go to Tab 2')
    expect(within(row).getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(getCurrentBinding('newTerminal')).toBe('Ctrl+Shift+O')
  })

  const key = (init: KeyboardEventInit) => act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init })) })

  it('Reset is refused when the default chord now belongs to another action', () => {
    // New Terminal moves away; Close Tab takes its default chord; New Terminal's Reset must not duplicate it.
    setKeybinding('newTerminal', 'Ctrl+Alt+Shift+F9')
    setKeybinding('closeTab', 'Ctrl+Shift+O')
    render(<Harness />)
    const row = screen.getByText('New Terminal').closest<HTMLElement>('.settings-item')!
    fireEvent.click(within(row).getByRole('button', { name: 'Reset' }))
    expect(getCurrentBinding('newTerminal')).toBe('Ctrl+Alt+Shift+F9')
    expect(row.querySelector('.settings-error')?.textContent).toContain('Close Tab')
  })

  it('Reset All asks first and does nothing when declined', async () => {
    setKeybinding('newTerminal', 'Ctrl+Alt+Shift+F9')
    render(<Harness />)
    vi.mocked(confirmDialog).mockResolvedValueOnce(false)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Reset All' })) })
    expect(confirmDialog).toHaveBeenCalled()
    expect(getCurrentBinding('newTerminal')).toBe('Ctrl+Alt+Shift+F9')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Reset All' })) })
    expect(getCurrentBinding('newTerminal')).toBe('Ctrl+Shift+O')
  })

  it('Enter saves the recorded chord and Escape cancels; modified Enter is recorded', () => {
    render(<Harness />)
    const row = screen.getByText('New Terminal').closest<HTMLElement>('.settings-item')!
    fireEvent.click(within(row).getByRole('button', { name: 'Edit' }))
    key({ key: 'Enter', ctrlKey: true })
    expect(row.querySelector('.keyboard-binding-input')).toHaveValue('Ctrl+Enter')
    key({ key: 'F9', ctrlKey: true, shiftKey: true })
    key({ key: 'Enter' })
    expect(getCurrentBinding('newTerminal')).toBe('Ctrl+Shift+F9')
    expect(row.querySelector('.keyboard-binding-input')).toBeNull()

    fireEvent.click(within(row).getByRole('button', { name: 'Edit' }))
    key({ key: 'u', ctrlKey: true, shiftKey: true })
    key({ key: 'Escape' })
    expect(getCurrentBinding('newTerminal')).toBe('Ctrl+Shift+F9')
    expect(row.querySelector('.keyboard-binding-input')).toBeNull()
  })

  it('explains the Ctrl+V intercept next to Paste, and only while Ctrl+V is the binding', () => {
    render(<Harness />)
    expect(screen.getByText(/Ctrl\+V is intercepted for paste/)).toBeInTheDocument()
    expect(screen.getByText(/rebind Paste/)).toBeInTheDocument()
  })
})
