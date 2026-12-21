import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const repoRoot = resolve(import.meta.dirname, '..', '..', '..')
const upstreamRepo = process.env.ORCA_UPSTREAM_REPO?.trim() || 'stablyai/orca'

function parseVersion(raw) {
  const cleaned = String(raw).trim().replace(/^v/i, '')
  const [core] = cleaned.split('-', 1)
  const parts = core.split('.').map((part) => Number.parseInt(part, 10))
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n) || n < 0)) {
    throw new Error(`Invalid version: ${raw}`)
  }
  return parts
}

function compareVersions(a, b) {
  const pa = parseVersion(a)
  const pb = parseVersion(b)
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) {
      return pa[i] - pb[i]
    }
  }
  return 0
}

const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'))
const currentVersion = String(pkg.version)

const response = await fetch(`https://api.github.com/repos/${upstreamRepo}/releases/latest`, {
  headers: {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'orca-personal-upstream-check'
  }
})
if (!response.ok) {
  throw new Error(`GitHub API HTTP ${response.status} checking ${upstreamRepo}`)
}

const release = await response.json()
const latestTag = String(release.tag_name ?? '')
const latestVersion = latestTag.replace(/^v/i, '')
const hasUpdate = compareVersions(latestVersion, currentVersion) > 0

console.log(
  JSON.stringify(
    {
      upstreamRepo,
      currentVersion,
      latestTag,
      latestVersion,
      hasUpdate,
      publishedAt: release.published_at ?? null,
      url: release.html_url ?? null
    },
    null,
    2
  )
)
