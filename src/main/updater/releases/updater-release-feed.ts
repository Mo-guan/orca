import { app } from 'electron'
import { holdForDaemonProtocol } from './updater-daemon-protocol-hold'
import { getReleaseDownloadUrl } from './updater-release-readiness'
import { resolveDefaultReleaseFeed } from './resolve-default-release-feed'
import type { CheckFailureSource } from '../lifecycle/updater-state'
import type { UpdateCheckVariant } from '../lifecycle/updater-types'
import { UpdaterInstallExecution } from '../lifecycle/updater-install-execution'
import { getGenericUpdateFeedOptions } from '../updater-generic-feed-options'
import { isPersonalReleaseRepo } from './updater-release-repo'
import { tryStartPersonalLocalFeed } from './personal-local-feed'

export abstract class UpdaterReleaseFeed extends UpdaterInstallExecution {
  protected async pinDefaultReleaseFeed(
    variant: UpdateCheckVariant = 'default'
  ): Promise<'ready' | 'not-available'> {
    const attemptId = this.checkAttempts.activeId
    // Pin the concrete tag because latest/download can move between check and download; stable checks exclude prereleases.
    const currentVersion = app.getVersion()
    const team = this.getTeamUpdatePolicy?.()
    if (isPersonalReleaseRepo() && process.platform === 'win32' && variant === 'default') {
      this.closePersonalLocalFeed()
      try {
        const localFeed = await tryStartPersonalLocalFeed(currentVersion)
        if (attemptId !== null && !this.isActiveUpdateCheckAttempt(attemptId)) {
          await localFeed?.close()
          return 'not-available'
        }
        if (localFeed) {
          this.activePersonalLocalFeed = localFeed
          this.clearPrereleaseFallbackContext()
          this.clearPublishingWindowLastGoodCheck()
          this.delayedUpdate = null
          this.getAutoUpdater().disableDifferentialDownload = true
          console.info(
            `[updater] personal local feed pinned: current=${currentVersion} target=${localFeed.version} → ${localFeed.url}`
          )
          this.pinTeamApprovedReleaseFeed(localFeed.url, team, [])
          return 'ready'
        }
      } catch (error) {
        console.warn('[updater] ignoring invalid personal local feed:', error)
      }
      this.getAutoUpdater().disableDifferentialDownload = false
    }
    let resolved
    try {
      resolved = await resolveDefaultReleaseFeed({
        currentVersion,
        team,
        variant,
        includePrerelease: this.includePrereleaseActive,
        memberChannel: this.getReleaseChannelOverride?.() ?? null,
        ignoreDelay: this.ignoreUpdateDelayOnce,
        getUpdateDelayDays: this.getUpdateDelayDays,
        isStillActive: () => attemptId !== null && this.checkAttempts.isActive(attemptId),
        onPolicyResolved: ({ includePrerelease }) => {
          this.configureTeamReleaseChannel(team, includePrerelease)
          this.ignoreUpdateDelayOnce = false
        },
        onDelayResolved: (delayedUpdate) => {
          this.delayedUpdate = delayedUpdate
        }
      })
    } catch (error) {
      this.prereleaseFallback.clear()
      this.clearPublishingWindowLastGoodCheck()
      throw error
    }
    if (resolved.kind === 'cancelled') {
      return 'not-available'
    }
    if (resolved.kind === 'not-available') {
      this.prereleaseFallback.clear()
      this.clearPublishingWindowLastGoodCheck()
      return resolved.daemonProtocolHeldTag
        ? holdForDaemonProtocol(resolved.daemonProtocolHeldTag, currentVersion)
        : 'not-available'
    }
    this.prereleaseFallback.arm(resolved.prereleaseFallback)
    if (resolved.lastGoodTag) {
      // While the newest tag publishes, a verified last-good feed lets electron-updater emit a real result.
      this.publishingWindowLastGoodCheck = { lastGoodTag: resolved.lastGoodTag }
      console.info(
        `[updater] release feed pinned to last-good: current=${currentVersion} includePrerelease=${resolved.includePrerelease} → ${resolved.url}`
      )
    } else {
      this.clearPublishingWindowLastGoodCheck()
      const label =
        resolved.source === 'stable-fallback'
          ? `stable fallback feed pinned: current=${currentVersion}`
          : `release feed pinned: current=${currentVersion} includePrerelease=${resolved.includePrerelease}`
      console.info(`[updater] ${label} → ${resolved.url}`)
    }
    this.pinTeamApprovedReleaseFeed(resolved.url, team, resolved.tags)
    return 'ready'
  }

  protected retryPrereleaseFallbackAfterMissingManifest(
    message: string,
    userInitiated: boolean | undefined,
    source: CheckFailureSource,
    failureKey: string,
    sourceError?: unknown
  ): boolean {
    const attemptId = this.checkAttempts.activeId
    if (attemptId === null) {
      return false
    }
    // A published tag may lack its manifest briefly; retry once on the previous feed for normal not-available handling.
    const retry = this.prereleaseFallback.beginRetry({
      message,
      userInitiated: Boolean(userInitiated),
      source,
      failureKey,
      error: sourceError
    })
    if (!retry) {
      return false
    }
    const url = getReleaseDownloadUrl(retry.fallbackTag)
    console.info(
      `[updater] prerelease manifest missing for ${retry.primaryTag}; retrying once against ${url}`
    )
    const autoUpdater = this.getAutoUpdater()
    autoUpdater.setFeedURL(getGenericUpdateFeedOptions(url))
    this.userInitiatedCheck = Boolean(userInitiated)
    this.backgroundCheckLaunchPending = !userInitiated
    this.checkAttempts.armStallTimer(attemptId)
    void this.launchUpdateCheck(attemptId)
      .then(() => this.handleSettledUpdateCheckPromise(attemptId))
      .catch((err) => {
        if (!this.checkAttempts.isActive(attemptId)) {
          return
        }
        const fallbackMessage = String(err?.message ?? err)
        if (userInitiated) {
          this.userInitiatedCheck = false
        } else {
          this.backgroundCheckLaunchPending = false
        }
        this.prereleaseFallback.suppressEventFailure(fallbackMessage)
        this.prereleaseFallback.consumeResult()
        void this.sendCheckFailureStatus(fallbackMessage, userInitiated, 'fallback-promise', err)
      })
    return true
  }
}
