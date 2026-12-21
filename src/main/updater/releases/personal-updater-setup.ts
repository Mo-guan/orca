import { app } from 'electron'
import type { AppUpdater } from 'electron-updater'
import { getGenericUpdateFeedOptions } from '../updater-generic-feed-options'
import { startPersonalLocalFeedMonitor } from './personal-local-feed-watch'
import {
  getActiveLatestDownloadFeedUrl,
  syncActiveReleaseRepoFromAppName
} from './updater-release-repo'

export function syncReleaseFeedOptions() {
  syncActiveReleaseRepoFromAppName(app.getName?.())
  return getGenericUpdateFeedOptions(getActiveLatestDownloadFeedUrl())
}

export function applyReleaseFeed(
  updater: Pick<AppUpdater, 'setFeedURL'>,
  activeUpdateSource: string,
  options: ReturnType<typeof syncReleaseFeedOptions>
): void {
  if (activeUpdateSource === 'release') {
    updater.setFeedURL(options)
  }
}

export function restartMonitor(
  previous: { close: () => void } | null,
  isEnabled: () => boolean,
  triggerCheck: () => boolean
): { close: () => void } | null {
  previous?.close()
  return startPersonalLocalFeedMonitor({
    getCurrentVersion: () => app.getVersion(),
    isEnabled,
    triggerCheck
  })
}
