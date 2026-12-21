const config = require('./electron-builder.config.cjs')
const { sign } = config.win.signtoolOptions ?? {}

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
    // Unsigned personal builds must not inherit upstream publisherName pinning.
    signtoolOptions: sign ? { sign } : undefined
  },
  nsis: {
    ...config.nsis,
    include: undefined,
    artifactName: 'Orca-Personal-Setup-x64.exe'
  }
}
