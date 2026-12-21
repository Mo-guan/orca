import { createHash, randomBytes } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, readFile, realpath, type FileHandle } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { basename, dirname, join } from 'node:path'
import { app } from 'electron'
import { stringify } from 'yaml'
import { isValidAppVersion } from '../../../shared/app-lifecycle/identity/app-version'
import type { LocalBuildFeed } from '../../local-builds/local-build-feed-server'
import { compareVersions } from './updater-fallback'
import { getPlatformManifestName } from './updater-release-readiness'

export const PERSONAL_APP_ID = 'dev.moguan.orca.personal'
export const PERSONAL_LOCAL_BUILD_MANIFEST_NAME = 'personal-build.json'

const MAX_METADATA_BYTES = 64 * 1024
const MAX_INSTALLER_BYTES = 2 * 1024 * 1024 * 1024
const SAFE_INSTALLER_NAME = /^[A-Za-z0-9][A-Za-z0-9._ ()+-]*\.exe$/
const SHA512_BASE64_RE = /^[A-Za-z0-9+/]{86}==$/

export type PersonalLocalBuildMetadata = {
  appId: string
  version: string
  installerName: string
  sha512: string
  size: number
  upstreamTag?: string
  builtAt?: string
}

export function getPersonalLocalFeedDir(): string {
  const override = process.env.ORCA_PERSONAL_LOCAL_FEED_DIR?.trim()
  if (override) {
    return override
  }
  const base = process.env.LOCALAPPDATA?.trim() || app.getPath('userData')
  return join(base, 'OrcaPersonalBuild', 'feed')
}

export function parsePersonalLocalBuildMetadata(value: unknown): PersonalLocalBuildMetadata {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Personal local build manifest must be an object.')
  }
  const record = value as Record<string, unknown>
  if (
    record.appId !== PERSONAL_APP_ID ||
    typeof record.version !== 'string' ||
    record.version.length === 0 ||
    record.version.length > 100 ||
    !isValidAppVersion(record.version) ||
    typeof record.installerName !== 'string' ||
    !SAFE_INSTALLER_NAME.test(record.installerName) ||
    basename(record.installerName) !== record.installerName ||
    typeof record.sha512 !== 'string' ||
    !SHA512_BASE64_RE.test(record.sha512) ||
    typeof record.size !== 'number' ||
    !Number.isSafeInteger(record.size) ||
    record.size <= 0 ||
    record.size > MAX_INSTALLER_BYTES
  ) {
    throw new Error('Personal local build manifest contains invalid fields.')
  }
  return {
    appId: PERSONAL_APP_ID,
    version: record.version,
    installerName: record.installerName,
    sha512: record.sha512,
    size: record.size,
    ...(typeof record.upstreamTag === 'string' ? { upstreamTag: record.upstreamTag } : {}),
    ...(typeof record.builtAt === 'string' ? { builtAt: record.builtAt } : {})
  }
}

async function assertContainedRegularFile(rootDir: string, filePath: string): Promise<void> {
  const info = await lstat(filePath)
  if (!info.isFile() || info.isSymbolicLink()) {
    throw new Error('Personal local update artifacts must be regular files.')
  }
  const [resolvedRoot, resolvedFile] = await Promise.all([realpath(rootDir), realpath(filePath)])
  if (dirname(resolvedFile) !== resolvedRoot) {
    throw new Error('Personal local update artifacts must reside inside the feed directory.')
  }
}

async function computeSha512Base64(file: FileHandle): Promise<string> {
  const hash = createHash('sha512')
  await new Promise<void>((resolve, reject) => {
    const stream = file.createReadStream({ autoClose: false, start: 0 })
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', resolve)
  })
  return hash.digest('base64')
}

export async function readNewerPersonalLocalBuildVersion(
  currentVersion: string,
  feedDir: string = getPersonalLocalFeedDir()
): Promise<string | null> {
  const metadataPath = join(feedDir, PERSONAL_LOCAL_BUILD_MANIFEST_NAME)
  try {
    await assertContainedRegularFile(feedDir, metadataPath)
    const raw = await readFile(metadataPath, 'utf8')
    if (Buffer.byteLength(raw, 'utf8') > MAX_METADATA_BYTES) {
      return null
    }
    const metadata = parsePersonalLocalBuildMetadata(JSON.parse(raw))
    return compareVersions(metadata.version, currentVersion) > 0 ? metadata.version : null
  } catch {
    return null
  }
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve())
  })
}

export type PersonalLocalFeedHandle = LocalBuildFeed & {
  version: string
}

export async function tryStartPersonalLocalFeed(
  currentVersion: string,
  feedDir: string = getPersonalLocalFeedDir()
): Promise<PersonalLocalFeedHandle | null> {
  const metadataPath = join(feedDir, PERSONAL_LOCAL_BUILD_MANIFEST_NAME)
  let raw: string
  try {
    await assertContainedRegularFile(feedDir, metadataPath)
    raw = await readFile(metadataPath, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return null
    }
    throw error
  }
  if (Buffer.byteLength(raw, 'utf8') > MAX_METADATA_BYTES) {
    throw new Error('Personal local build manifest exceeds size limit.')
  }
  const metadata = parsePersonalLocalBuildMetadata(JSON.parse(raw))
  if (compareVersions(metadata.version, currentVersion) <= 0) {
    return null
  }

  const installerPath = join(feedDir, metadata.installerName)
  await assertContainedRegularFile(feedDir, installerPath)
  const file = await open(
    installerPath,
    constants.O_RDONLY | (typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0)
  )
  let size: number
  try {
    const stats = await file.stat()
    if (!stats.isFile() || stats.size !== metadata.size) {
      throw new Error(`Size verification failed for ${metadata.installerName}.`)
    }
    if ((await computeSha512Base64(file)) !== metadata.sha512) {
      throw new Error(`SHA-512 verification failed for ${metadata.installerName}.`)
    }
    size = stats.size
  } catch (error) {
    await file.close()
    throw error
  }

  const manifestName = getPlatformManifestName()
  const manifestContent = stringify({
    version: metadata.version,
    files: [{ url: metadata.installerName, sha512: metadata.sha512, size }],
    path: metadata.installerName,
    sha512: metadata.sha512
  })
  const token = randomBytes(24).toString('hex')
  const prefix = `/${token}/`

  const server = createServer((request, response) => {
    if (request.method !== 'GET' || !request.url) {
      response.writeHead(404).end()
      return
    }
    let pathname: string
    try {
      pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname)
    } catch {
      response.writeHead(400).end()
      return
    }
    if (!pathname.startsWith(prefix)) {
      response.writeHead(404).end()
      return
    }
    const filename = pathname.slice(prefix.length)
    if (filename === manifestName) {
      response.writeHead(200, {
        'Cache-Control': 'no-store',
        'Content-Type': 'application/yaml; charset=utf-8'
      })
      response.end(manifestContent)
      return
    }
    if (filename !== metadata.installerName) {
      response.writeHead(404).end()
      return
    }
    response.writeHead(200, {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(size)
    })
    const stream = file.createReadStream({ autoClose: false, start: 0, end: size - 1 })
    stream.on('error', () => response.destroy())
    response.on('error', () => stream.destroy())
    response.on('close', () => stream.destroy())
    stream.pipe(response)
  })

  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => {
        server.off('error', reject)
        server.on('error', (error) => console.warn('[updater] Personal local feed error:', error))
        resolve()
      })
    })
  } catch (error) {
    await file.close()
    throw error
  }

  const address = server.address()
  if (!address || typeof address === 'string') {
    await closeServer(server)
    await file.close()
    throw new Error('Could not bind personal local update feed.')
  }

  let closed = false
  return {
    version: metadata.version,
    url: `http://127.0.0.1:${address.port}${prefix}`,
    close: async () => {
      if (closed) {
        return
      }
      closed = true
      await closeServer(server)
      await file.close()
    }
  }
}
