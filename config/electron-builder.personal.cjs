const config = require('./electron-builder.config.cjs')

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
  publish: null,
  nsis: {
    ...config.nsis,
    include: undefined,
    artifactName: 'Orca-Personal-Setup-x64.exe'
  }
}
