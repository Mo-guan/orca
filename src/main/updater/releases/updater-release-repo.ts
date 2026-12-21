import {
  MAIN_RELEASE_REPO,
  PERSONAL_RELEASE_REPO,
  getReleaseRepoForChannel,
  normalizeTagToVersion,
  type ReleaseChannel
} from '../../../shared/updater/release-channel'

let releaseRepoOverride: string | null = null

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function setActiveReleaseRepo(repo: string | null): void {
  releaseRepoOverride = repo
}

export function syncActiveReleaseRepoFromAppName(appName: string | undefined): void {
  setActiveReleaseRepo(appName === 'Orca Personal' ? PERSONAL_RELEASE_REPO : null)
}

export function isPersonalReleaseRepo(): boolean {
  return releaseRepoOverride === PERSONAL_RELEASE_REPO
}

export function getActiveMainReleaseRepo(): string {
  return releaseRepoOverride ?? MAIN_RELEASE_REPO
}

export function getActiveReleaseRepoForChannel(channel: ReleaseChannel): string {
  return isPersonalReleaseRepo() ? PERSONAL_RELEASE_REPO : getReleaseRepoForChannel(channel)
}

export function getActiveReleaseNotesUrlForVersion(version: string | null): string {
  const repo = isPersonalReleaseRepo() ? PERSONAL_RELEASE_REPO : getActiveMainReleaseRepo()
  return version
    ? `https://github.com/${repo}/releases/tag/v${normalizeTagToVersion(version)}`
    : `https://github.com/${repo}/releases`
}

export function getPersonalReleaseUrlForVersion(version: string): string | null {
  return isPersonalReleaseRepo() ? getActiveReleaseNotesUrlForVersion(version) : null
}

export function getPersonalReleaseUrlPatch(version: string): { releaseUrl?: string } {
  const releaseUrl = getPersonalReleaseUrlForVersion(version)
  return releaseUrl ? { releaseUrl } : {}
}

export function getActiveReleaseAtomFeedUrl(): string {
  return `https://github.com/${getActiveMainReleaseRepo()}/releases.atom`
}

export function getActiveReleaseTagHrefRegex(): RegExp {
  const repo = escapeRegExp(getActiveMainReleaseRepo())
  return new RegExp(`href="https://github\\.com/${repo}/releases/tag/([^"]+)"`)
}

export function getActiveLatestReleaseUrl(): string {
  return `https://github.com/${getActiveMainReleaseRepo()}/releases/latest`
}

export function getActiveLatestReleaseRedirectPathRegex(): RegExp {
  const repo = escapeRegExp(getActiveMainReleaseRepo())
  return new RegExp(`^/${repo}/releases/tag/([^/]+)$`)
}

export function getActiveReleasesDownloadBaseUrl(): string {
  return `https://github.com/${getActiveMainReleaseRepo()}/releases/download`
}

export function getActiveReleaseDownloadUrlRegex(): RegExp {
  const repo = escapeRegExp(getActiveMainReleaseRepo())
  return new RegExp(`^https://github\\.com/${repo}/releases/download/`, 'i')
}

export function getActiveLatestDownloadFeedUrl(): string {
  return `https://github.com/${getActiveMainReleaseRepo()}/releases/latest/download`
}
