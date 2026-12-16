import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

const ai = vi.hoisted(() => ({ sendChatMessage: vi.fn() }))
vi.mock('../../api/ai', async () => {
  const actual = await vi.importActual<typeof import('../../api/ai')>('../../api/ai')
  return { ...actual, sendChatMessage: ai.sendChatMessage }
})
vi.mock('../../hooks/useSettings', () => ({
  useSettings: () => ({ settings: { 'ai.contextualHelp.enabled': true } }),
}))

import AITabInput from '../AITabInput'
import AskAiHelp from '../AskAiHelp'
import { setFeaturesForTests } from '../../features/store'

beforeEach(() => { ai.sendChatMessage.mockReset(); ai.sendChatMessage.mockResolvedValue('generated') })

function renderInput(onChange = vi.fn(), onAIValue = vi.fn()) {
  render(<AITabInput value="" onChange={onChange} aiField="description" onAIValue={onAIValue} placeholder="Describe it" />)
  return { input: screen.getByPlaceholderText('Describe it'), onChange, onAIValue }
}

describe('AITabInput follows the AI switch', () => {
  it('is a plain input when AI is off', () => {
    setFeaturesForTests('none')
    const { input, onChange, onAIValue } = renderInput()
    fireEvent.focus(input)
    expect(document.querySelector('.ai-tab-badge')).toBeNull()
    fireEvent.change(input, { target: { value: 'x' } })
    expect(onChange).toHaveBeenCalledTimes(1)
    // Tab moves focus as usual: not intercepted, nothing generated.
    expect(fireEvent.keyDown(input, { key: 'Tab' })).toBe(true)
    expect(ai.sendChatMessage).not.toHaveBeenCalled()
    expect(onAIValue).not.toHaveBeenCalled()
  })

  it('offers Tab-to-generate when AI is on', async () => {
    setFeaturesForTests({ ai: true })
    const { input } = renderInput()
    fireEvent.focus(input)
    expect(document.querySelector('.ai-tab-badge')).not.toBeNull()
    expect(fireEvent.keyDown(input, { key: 'Tab' })).toBe(false)
    expect(ai.sendChatMessage).toHaveBeenCalledTimes(1)
  })
})

describe('AskAiHelp follows the AI switch', () => {
  it('renders nothing when AI is off', () => {
    setFeaturesForTests('none')
    const { container } = render(<AskAiHelp topic="matchers" prompt="How do matchers work?" />)
    expect(container).toBeEmptyDOMElement()
  })

  it('renders its button when AI is on', () => {
    setFeaturesForTests({ ai: true })
    render(<AskAiHelp topic="matchers" prompt="How do matchers work?" />)
    expect(screen.getByRole('button', { name: 'Ask AI about matchers' })).toBeInTheDocument()
  })
})
