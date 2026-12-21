import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { app } from 'electron'

const INITIAL_RESTART_DELAY_MS = 1_000
const MAX_RESTART_DELAY_MS = 30_000
const HEALTHY_UPTIME_MS = 60_000
const ENV_KEYS = ['DESKTOP_ORIGIN', 'DESKTOP_ID', 'DESKTOP_KEY', 'ORCA_LOCAL_PORT'] as const

export type PersonalDesktopCompanionConfig = {
  DESKTOP_ORIGIN: string
  DESKTOP_ID: 'a' | 'b'
  DESKTOP_KEY: string
  ORCA_LOCAL_PORT: string
}

export function parsePersonalDesktopEnv(content: string): PersonalDesktopCompanionConfig {
  const values: Record<string, string> = {}
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) {
      continue
    }
    const eq = line.indexOf('=')
    if (eq <= 0) {
      continue
    }
    const key = line.slice(0, eq).trim()
    if ((ENV_KEYS as readonly string[]).includes(key)) {
      values[key] = line
        .slice(eq + 1)
        .trim()
        .replace(/^(['"])(.*)\1$/, '$2')
    }
  }
  const origin = values.DESKTOP_ORIGIN ?? ''
  const parsed = new URL(origin)
  if (
    parsed.origin !== origin ||
    !(parsed.protocol === 'wss:' || (parsed.protocol === 'ws:' && parsed.hostname === '127.0.0.1'))
  ) {
    throw new Error('DESKTOP_ORIGIN must be a wss:// origin.')
  }
  const id = values.DESKTOP_ID
  if (id !== 'a' && id !== 'b') {
    throw new Error('DESKTOP_ID must be a or b.')
  }
  const key = values.DESKTOP_KEY ?? ''
  if (!/^[a-f0-9]{64}$/.test(key)) {
    throw new Error('DESKTOP_KEY must be a 64-character lowercase hex string.')
  }
  const localPort = values.ORCA_LOCAL_PORT || '6768'
  const portNumber = Number(localPort)
  if (
    !Number.isInteger(portNumber) ||
    portNumber < 1 ||
    portNumber >= 65536 ||
    portNumber === 16768
  ) {
    throw new Error('ORCA_LOCAL_PORT must be a valid port other than 16768.')
  }
  return {
    DESKTOP_ORIGIN: origin,
    DESKTOP_ID: id,
    DESKTOP_KEY: key,
    ORCA_LOCAL_PORT: String(portNumber)
  }
}

function resolveEnvPath(): string {
  return process.env.ORCA_DESKTOP_ENV_FILE?.trim() || join(homedir(), 'orca-desktop.env')
}

function resolveCompanionScriptPath(): string | null {
  const candidates = [
    join(process.resourcesPath ?? '', 'personal-desktop', 'companion.mjs'),
    resolve(
      app.getAppPath?.() ?? process.cwd(),
      'cloud',
      'apps',
      'relay',
      'desktop',
      'companion.mjs'
    )
  ]
  return candidates.find((candidate) => existsSync(candidate)) ?? null
}

let activeStop: (() => void) | null = null

export function startPersonalDesktopCompanionSupervisor(): void {
  if (activeStop || app.getName?.() !== 'Orca Personal') {
    return
  }
  const envPath = resolveEnvPath()
  if (!existsSync(envPath)) {
    return
  }
  const scriptPath = resolveCompanionScriptPath()
  if (!scriptPath) {
    console.warn('[personal-desktop-companion] companion.mjs not found; skipping autostart.')
    return
  }
  let config: PersonalDesktopCompanionConfig
  try {
    config = parsePersonalDesktopEnv(readFileSync(envPath, 'utf8'))
  } catch (error) {
    console.warn(
      '[personal-desktop-companion] invalid config:',
      error instanceof Error ? error.message : error
    )
    return
  }

  let stopped = false
  let child: ChildProcess | null = null
  let restartTimer: ReturnType<typeof setTimeout> | null = null
  let healthyTimer: ReturnType<typeof setTimeout> | null = null
  let delayMs = INITIAL_RESTART_DELAY_MS

  const clearTimers = (): void => {
    if (restartTimer) {
      clearTimeout(restartTimer)
      restartTimer = null
    }
    if (healthyTimer) {
      clearTimeout(healthyTimer)
      healthyTimer = null
    }
  }

  const launch = (): void => {
    if (stopped) {
      return
    }
    const spawned = spawn(process.execPath, [scriptPath], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', ...config },
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true
    })
    child = spawned
    console.info(
      `[personal-desktop-companion] started pid=${spawned.pid ?? 'unknown'} id=${config.DESKTOP_ID} localPort=${config.ORCA_LOCAL_PORT}`
    )
    healthyTimer = setTimeout(() => {
      delayMs = INITIAL_RESTART_DELAY_MS
    }, HEALTHY_UPTIME_MS)
    spawned.stderr?.on('data', (chunk: Buffer) => {
      const line = chunk.toString('utf8').trim()
      if (line) {
        console.warn('[personal-desktop-companion]', line)
      }
    })
    spawned.once('exit', (code, signal) => {
      if (healthyTimer) {
        clearTimeout(healthyTimer)
        healthyTimer = null
      }
      if (child === spawned) {
        child = null
      }
      if (stopped) {
        return
      }
      console.warn(
        `[personal-desktop-companion] exited (code=${code ?? 'null'} signal=${signal ?? 'null'}); retrying in ${delayMs}ms`
      )
      const waitMs = delayMs
      delayMs = Math.min(delayMs * 2, MAX_RESTART_DELAY_MS)
      restartTimer = setTimeout(() => {
        restartTimer = null
        launch()
      }, waitMs)
    })
  }

  const stop = (): void => {
    if (stopped) {
      return
    }
    stopped = true
    clearTimers()
    child?.kill()
    child = null
    activeStop = null
  }
  activeStop = stop
  app.once('before-quit', stop)
  launch()
}
