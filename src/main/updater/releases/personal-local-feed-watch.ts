import { watch, type FSWatcher } from 'node:fs'
import { basename, dirname } from 'node:path'
import { getPersonalLocalFeedDir, readNewerPersonalLocalBuildVersion } from './personal-local-feed'
import { isPersonalReleaseRepo } from './updater-release-repo'

const WATCH_DEBOUNCE_MS = 1500

export function watchPersonalLocalFeed(
  onChanged: () => void,
  feedDir: string = getPersonalLocalFeedDir()
): { close: () => void } {
  let closed = false
  let watcher: FSWatcher | null = null
  let watchingParent = false
  let debounceTimer: ReturnType<typeof setTimeout> | null = null

  const scheduleCheck = (): void => {
    if (closed) {
      return
    }
    if (debounceTimer) {
      clearTimeout(debounceTimer)
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = null
      if (closed) {
        return
      }
      if (watchingParent) {
        attach()
      }
      onChanged()
    }, WATCH_DEBOUNCE_MS)
  }

  const attachParent = (): void => {
    if (closed) {
      return
    }
    watcher?.close()
    watcher = null
    const targetName = basename(feedDir).toLowerCase()
    try {
      watcher = watch(dirname(feedDir), { persistent: false }, (_event, filename) => {
        if (!filename || filename.toLowerCase() === targetName) {
          scheduleCheck()
        }
      })
      watchingParent = true
      watcher.on('error', () => {})
    } catch {
      watchingParent = true
    }
  }

  const attach = (): void => {
    if (closed) {
      return
    }
    watcher?.close()
    watcher = null
    try {
      watcher = watch(feedDir, { persistent: false }, () => scheduleCheck())
      watchingParent = false
      watcher.on('error', () => {
        if (!closed) {
          attachParent()
        }
      })
    } catch {
      attachParent()
    }
  }

  attach()
  return {
    close: () => {
      closed = true
      if (debounceTimer) {
        clearTimeout(debounceTimer)
        debounceTimer = null
      }
      watcher?.close()
      watcher = null
    }
  }
}

export function startPersonalLocalFeedMonitor(opts: {
  getCurrentVersion: () => string
  isEnabled: () => boolean
  triggerCheck: () => boolean
}): { close: () => void } | null {
  if (!isPersonalReleaseRepo() || process.platform !== 'win32') {
    return null
  }
  let lastNotifiedVersion: string | null = null
  const probe = (): void => {
    if (!opts.isEnabled()) {
      return
    }
    void readNewerPersonalLocalBuildVersion(opts.getCurrentVersion()).then((version) => {
      if (!version || version === lastNotifiedVersion) {
        return
      }
      if (opts.triggerCheck()) {
        lastNotifiedVersion = version
      }
    })
  }
  const watcher = watchPersonalLocalFeed(probe)
  probe()
  return watcher
}
