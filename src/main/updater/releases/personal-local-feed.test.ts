import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { get as httpGet } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir() } }))
import {
  PERSONAL_APP_ID,
  PERSONAL_LOCAL_BUILD_MANIFEST_NAME,
  parsePersonalLocalBuildMetadata,
  tryStartPersonalLocalFeed
} from './personal-local-feed'

const tempDirs: string[] = []

function makeFeedDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'orca-personal-feed-'))
  tempDirs.push(dir)
  return dir
}

function sha512Base64(data: Buffer): string {
  return createHash('sha512').update(data).digest('base64')
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('personal local update feed', () => {
  it('rejects wrong appId and path traversal names', () => {
    const hash = sha512Base64(Buffer.from('ok'))
    expect(() =>
      parsePersonalLocalBuildMetadata({
        appId: 'com.stably.orca',
        version: '1.4.317',
        installerName: 'Orca-Personal-Setup-x64.exe',
        sha512: hash,
        size: 2
      })
    ).toThrow()

    expect(() =>
      parsePersonalLocalBuildMetadata({
        appId: PERSONAL_APP_ID,
        version: '1.4.317',
        installerName: '..\\evil.exe',
        sha512: hash,
        size: 2
      })
    ).toThrow()
  })

  it('serves a verified newer installer over loopback and ignores older versions', async () => {
    const feedDir = makeFeedDir()
    const payload = Buffer.from('fake-installer-bytes')
    const installerName = 'Orca-Personal-Setup-x64.exe'
    writeFileSync(join(feedDir, installerName), payload)
    writeFileSync(
      join(feedDir, PERSONAL_LOCAL_BUILD_MANIFEST_NAME),
      JSON.stringify({
        appId: PERSONAL_APP_ID,
        version: '1.4.317',
        installerName,
        sha512: sha512Base64(payload),
        size: payload.length
      })
    )

    expect(await tryStartPersonalLocalFeed('1.4.317', feedDir)).toBeNull()

    const feed = await tryStartPersonalLocalFeed('1.4.316', feedDir)
    expect(feed).not.toBeNull()
    try {
      const { status, body } = await new Promise<{ status: number; body: Buffer }>((res, rej) => {
        httpGet(`${feed!.url}${installerName}`, (reply) => {
          const chunks: Buffer[] = []
          reply.on('data', (chunk: Buffer) => chunks.push(chunk))
          reply.on('end', () => res({ status: reply.statusCode ?? 0, body: Buffer.concat(chunks) }))
          reply.on('error', rej)
        }).on('error', rej)
      })
      expect(status).toBe(200)
      expect(body).toEqual(payload)
    } finally {
      await feed?.close()
    }
  })

  it('rejects tampered installer bytes and symlinked artifacts', async () => {
    const feedDir = makeFeedDir()
    const payload = Buffer.from('original-bytes')
    const installerName = 'Orca-Personal-Setup-x64.exe'
    writeFileSync(join(feedDir, installerName), Buffer.from('tampered-bytes'))
    writeFileSync(
      join(feedDir, PERSONAL_LOCAL_BUILD_MANIFEST_NAME),
      JSON.stringify({
        appId: PERSONAL_APP_ID,
        version: '1.4.317',
        installerName,
        sha512: sha512Base64(payload),
        size: payload.length
      })
    )
    await expect(tryStartPersonalLocalFeed('1.4.316', feedDir)).rejects.toThrow(/SHA-512/)

    const outsideDir = makeFeedDir()
    const outsideFile = join(outsideDir, installerName)
    writeFileSync(outsideFile, payload)
    const linkDir = makeFeedDir()
    writeFileSync(
      join(linkDir, PERSONAL_LOCAL_BUILD_MANIFEST_NAME),
      JSON.stringify({
        appId: PERSONAL_APP_ID,
        version: '1.4.317',
        installerName,
        sha512: sha512Base64(payload),
        size: payload.length
      })
    )
    try {
      symlinkSync(outsideFile, join(linkDir, installerName))
    } catch {
      return
    }
    await expect(tryStartPersonalLocalFeed('1.4.316', linkDir)).rejects.toThrow(/regular files/)
  })
})
