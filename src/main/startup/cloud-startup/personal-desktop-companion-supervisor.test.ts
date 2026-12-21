import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getName: () => 'Orca Personal', once: vi.fn() } }))

import { parsePersonalDesktopEnv } from './personal-desktop-companion-supervisor'

const VALID_KEY = 'a'.repeat(64)

describe('parsePersonalDesktopEnv', () => {
  it('parses valid desktop relay config and defaults local port', () => {
    expect(
      parsePersonalDesktopEnv(
        `# comment\nDESKTOP_ORIGIN=wss://relay.example.com\nDESKTOP_ID=a\nDESKTOP_KEY="${VALID_KEY}"\n`
      )
    ).toEqual({
      DESKTOP_ORIGIN: 'wss://relay.example.com',
      DESKTOP_ID: 'a',
      DESKTOP_KEY: VALID_KEY,
      ORCA_LOCAL_PORT: '6768'
    })
  })

  it('rejects insecure origins, invalid keys, and conflicting ports', () => {
    expect(() =>
      parsePersonalDesktopEnv(
        `DESKTOP_ORIGIN=ws://relay.example.com\nDESKTOP_ID=a\nDESKTOP_KEY=${VALID_KEY}\n`
      )
    ).toThrow()
    expect(() =>
      parsePersonalDesktopEnv(
        `DESKTOP_ORIGIN=wss://relay.example.com\nDESKTOP_ID=a\nDESKTOP_KEY=short\n`
      )
    ).toThrow()
    expect(() =>
      parsePersonalDesktopEnv(
        `DESKTOP_ORIGIN=wss://relay.example.com\nDESKTOP_ID=a\nDESKTOP_KEY=${VALID_KEY}\nORCA_LOCAL_PORT=16768\n`
      )
    ).toThrow()
  })
})
