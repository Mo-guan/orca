const config = require('./electron-builder.config.cjs')
const { sign } = config.win.signtoolOptions ?? {}
const personalDesktopResource = {
  from: 'cloud/apps/relay/desktop',
  to: 'personal-desktop',
  filter: ['companion.mjs', 'link.mjs']
}

module.exports = {
  ...config,
  appId: 'dev.moguan.orca.personal',
  productName: 'Orca Personal',
  extraMetadata: {
    ...config.extraMetadata,
    name: 'orca-personal',
    productName: 'Orca Personal'
  },
  protocols: [],
  publish: {
    provider: 'github',
    owner: 'Mo-guan',
    repo: 'orca',
    releaseType: 'release',
    channel: 'stable'
  },
  win: {
    ...config.win,
    extraResources: [...(config.win.extraResources ?? []), personalDesktopResource],
    // Unsigned personal builds must not inherit upstream publisherName pinning.
    signtoolOptions: sign ? { sign } : undefined
  },
  ...(config.mac
    ? {
        mac: {
          ...config.mac,
          extraResources: [...(config.mac.extraResources ?? []), personalDesktopResource]
        }
      }
    : {}),
  ...(config.linux
    ? {
        linux: {
          ...config.linux,
          extraResources: [...(config.linux.extraResources ?? []), personalDesktopResource]
        }
      }
    : {}),
  nsis: {
    ...config.nsis,
    include: undefined,
    artifactName: 'Orca-Personal-Setup-x64.exe'
  }
}
