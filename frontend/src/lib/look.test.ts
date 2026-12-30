import { describe, it, expect, beforeEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { applyAppLook, getAppLook, isAppLook, setAppLook, subscribeAppLook } from './look'
import { MODERN_DARK_THEME, MODERN_LIGHT_THEME, useMonacoTheme } from './monacoThemes'
import { defaultStatusBarTheme } from '../api/statusBarSettings'

const root = document.documentElement

beforeEach(() => {
  localStorage.clear()
  delete root.dataset.look
  delete root.dataset.theme
})

describe('app look', () => {
  it('defaults to Modern', () => {
    expect(getAppLook()).toBe('modern')
  })

  it('treats anything but classic as Modern', () => {
    localStorage.setItem('netstacks.look', 'v2')
    expect(getAppLook()).toBe('modern')
    localStorage.setItem('netstacks.look', 'classic')
    expect(getAppLook()).toBe('classic')
  })

  it('validates values', () => {
    expect(isAppLook('modern')).toBe(true)
    expect(isAppLook('classic')).toBe(true)
    expect(isAppLook('v2')).toBe(false)
  })

  it('persists, applies and notifies', () => {
    const seen: string[] = []
    const stop = subscribeAppLook(look => seen.push(look))
    setAppLook('classic')
    stop()
    expect(localStorage.getItem('netstacks.look')).toBe('classic')
    expect(root.dataset.look).toBe('classic')
    expect(seen).toEqual(['classic'])
  })
})

describe('useMonacoTheme', () => {
  it('keeps vs-dark for Classic in light and dark', async () => {
    applyAppLook('classic')
    root.dataset.theme = 'light'
    const { result } = renderHook(() => useMonacoTheme())
    expect(result.current).toBe('vs-dark')
    await act(async () => { root.dataset.theme = 'dark' })
    expect(result.current).toBe('vs-dark')
  })

  it('follows light/dark in Modern, live', async () => {
    applyAppLook('modern')
    root.dataset.theme = 'dark'
    const { result } = renderHook(() => useMonacoTheme())
    expect(result.current).toBe(MODERN_DARK_THEME)
    await act(async () => { root.dataset.theme = 'light' })
    expect(result.current).toBe(MODERN_LIGHT_THEME)
    await act(async () => { applyAppLook('classic') })
    expect(result.current).toBe('vs-dark')
  })
})

describe('status bar preset per look', () => {
  it('Modern uses the v2 grey; Classic keeps the platform default', () => {
    expect(defaultStatusBarTheme('modern')).toBe('netstacks-v2')
    expect(['minimal', 'accent']).toContain(defaultStatusBarTheme('classic'))
  })
})
