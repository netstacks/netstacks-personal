import { describe, it, expect, vi } from 'vitest'

const get = vi.fn()
vi.mock('./client', () => ({ getClient: () => ({ http: { get } }) }))

import { sftpDownload } from './sftp'

describe('sftpDownload errors', () => {
  it('reads the agent message out of a Blob error body', async () => {
    get.mockRejectedValueOnce({ response: { data: new Blob([JSON.stringify({ error: 'Permission denied: /etc/shadow' })]) } })
    await expect(sftpDownload('id', '/etc/shadow')).rejects.toThrow('Permission denied: /etc/shadow')
  })

  it('falls back when the body is not JSON', async () => {
    get.mockRejectedValueOnce({ response: { data: new Blob(['<html>']) } })
    await expect(sftpDownload('id', '/x')).rejects.toThrow('Failed to download file')
  })

  it('rethrows aborts untouched', async () => {
    const abort = Object.assign(new Error('canceled'), { name: 'CanceledError' })
    get.mockRejectedValueOnce(abort)
    await expect(sftpDownload('id', '/x')).rejects.toBe(abort)
  })
})
