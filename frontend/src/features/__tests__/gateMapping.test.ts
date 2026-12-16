import { describe, expect, it, vi } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { renderHook } from '@testing-library/react'

const env = vi.hoisted(() => ({ mode: 'standalone' as 'standalone' | 'enterprise' }))
vi.mock('../../api/client', () => ({ getCurrentMode: () => env.mode }))

import { setFeaturesForTests } from '../store'
import { useNsoEnabled } from '../../hooks/useNsoEnabled'

const SRC = join(process.cwd(), 'src')

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === '__tests__' || name === 'node_modules' ? [] : sourceFiles(path)
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })
}

describe('one feature check', () => {
  // The old `local_*` names survive only as the enterprise answer handed to
  // featureOn / useFeature (the Controller may still emit them); nothing asks
  // the capability store for them directly, and the NSO settings flag is gone.
  it('nothing asks the capability store for a local feature, or reads the old NSO flag', () => {
    const old = /hasFeature\)?\(\s*'local_|integrations\.nsoEnabled/
    const allowed = new Set(['lib/settingsTabs.ts'])
    const hits = sourceFiles(SRC)
      .filter(f => old.test(readFileSync(f, 'utf8')))
      .map(f => relative(SRC, f))
      .filter(f => !allowed.has(f))
    expect(hits).toEqual([])
  })

  it('useNsoEnabled follows the nso switch', () => {
    setFeaturesForTests('none')
    expect(renderHook(() => useNsoEnabled()).result.current).toBe(false)
    setFeaturesForTests({ nso: true })
    expect(renderHook(() => useNsoEnabled()).result.current).toBe(true)
  })

  it('useNsoEnabled is off in enterprise mode whatever the switch says', () => {
    env.mode = 'enterprise'
    try {
      setFeaturesForTests('all')
      expect(renderHook(() => useNsoEnabled()).result.current).toBe(false)
    } finally {
      env.mode = 'standalone'
    }
  })
})
