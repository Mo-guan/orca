import { createHash } from 'node:crypto'
import {
  createReadStream,
  existsSync,
  mkdirSync,
  renameSync,
  statSync,
  writeFileSync,
  copyFileSync
} from 'node:fs'
import { basename, join, resolve } from 'node:path'

const PERSONAL_APP_ID = 'dev.moguan.orca.personal'
const SAFE_INSTALLER_NAME = /^[A-Za-z0-9][A-Za-z0-9._ ()+-]*\.exe$/

function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i]
    if (!key.startsWith('--')) {
      continue
    }
    args[key.slice(2)] = argv[i + 1]
    i += 1
  }
  return args
}

async function computeSha512Base64(filePath) {
  const hash = createHash('sha512')
  await new Promise((res, rej) => {
    const stream = createReadStream(filePath)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', rej)
    stream.on('end', res)
  })
  return hash.digest('base64')
}

function writeFileAtomic(targetPath, content) {
  const tmpPath = `${targetPath}.tmp-${process.pid}`
  writeFileSync(tmpPath, content, 'utf8')
  renameSync(tmpPath, targetPath)
}

function copyFileAtomic(srcPath, destPath) {
  const tmpPath = `${destPath}.tmp-${process.pid}`
  copyFileSync(srcPath, tmpPath)
  renameSync(tmpPath, destPath)
}

const args = parseArgs(process.argv.slice(2))
const installerPath = args.installer
  ? resolve(args.installer)
  : resolve(import.meta.dirname, '..', '..', '..', 'dist', 'Orca-Personal-Setup-x64.exe')
const repoRoot = resolve(import.meta.dirname, '..', '..', '..')
const defaultVersion = JSON.parse(
  await import('node:fs/promises').then((fs) => fs.readFile(join(repoRoot, 'package.json'), 'utf8'))
).version
const version = (args.version || defaultVersion).trim().replace(/^v/i, '')
const upstreamTag = (args['upstream-tag'] || `v${version}`).trim()
const feedDir = args['feed-dir']
  ? resolve(args['feed-dir'])
  : join(process.env.LOCALAPPDATA || process.cwd(), 'OrcaPersonalBuild', 'feed')

if (!existsSync(installerPath)) {
  throw new Error(`Installer not found: ${installerPath}`)
}

const installerName = basename(installerPath)
if (!SAFE_INSTALLER_NAME.test(installerName)) {
  throw new Error(`Unsafe installer filename: ${installerName}`)
}

const stats = statSync(installerPath)
if (!stats.isFile() || stats.size <= 0) {
  throw new Error(`Installer is not a valid non-empty file: ${installerPath}`)
}

const sha512 = await computeSha512Base64(installerPath)
mkdirSync(feedDir, { recursive: true })

copyFileAtomic(installerPath, join(feedDir, installerName))

const blockmapPath = `${installerPath}.blockmap`
if (existsSync(blockmapPath)) {
  copyFileAtomic(blockmapPath, join(feedDir, `${installerName}.blockmap`))
}

const stableYml = [
  `version: ${version}`,
  'files:',
  `  - url: ${installerName}`,
  `    sha512: ${sha512}`,
  `    size: ${stats.size}`,
  `path: ${installerName}`,
  `sha512: ${sha512}`,
  `releaseDate: '${new Date().toISOString()}'`,
  ''
].join('\n')
writeFileAtomic(join(feedDir, 'stable.yml'), stableYml)

// Write trigger manifest last so Orca Personal's watcher only sees complete artifacts.
const metadata = {
  appId: PERSONAL_APP_ID,
  version,
  installerName,
  sha512,
  size: stats.size,
  upstreamTag,
  builtAt: new Date().toISOString()
}
writeFileAtomic(join(feedDir, 'personal-build.json'), JSON.stringify(metadata, null, 2))

console.log(JSON.stringify({ ok: true, feedDir, ...metadata }, null, 2))
