import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getPlatformUserDataPath, isPersonalCliInstall } from './metadata'

describe('personal CLI default userData path', () => {
  it('resolves Orca Personal data directory across platforms when personal is true', () => {
    expect(getPlatformUserDataPath('darwin', '/Users/alice', true)).toBe(
      join('/Users/alice', 'Library', 'Application Support', 'Orca Personal')
    )
    expect(getPlatformUserDataPath('linux', '/home/alice', true)).toBe(
      join(process.env.XDG_CONFIG_HOME || join('/home/alice', '.config'), 'Orca Personal')
    )
    expect(isPersonalCliInstall({ ORCA_PERSONAL: '1' }, undefined, undefined)).toBe(true)
    expect(isPersonalCliInstall({}, undefined, undefined)).toBe(false)
  })
})
