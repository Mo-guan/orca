import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { cleanCloudServiceOrigin } from '../../shared/network/cloud-service-url'
import { getOrcaCloudAuthConfig } from '../orca-profiles/cloud-auth/profile-cloud-auth-config'
import { requiresExplicitCloudServiceUrl } from '../orca-profiles/cloud-auth/profile-cloud-server-preferences'
import type { ConnectorCloudOptions } from './connector-cloud'
import { connectorAccount, desktopConnectorCredentials } from './connector-token-mint'

export function connectorCloudAccountCredentials(
  userDataPath: string
): Pick<ConnectorCloudOptions, 'account' | 'mintFor' | 'signIn'> {
  const explicitOrigin = cleanCloudServiceOrigin(
    process.env.ORCA_CONNECTOR_URL,
    !getAppEnvironment().isPackaged()
  )
  const cloudConfig = () => {
    const current = getOrcaCloudAuthConfig()
    return current.configured && !requiresExplicitCloudServiceUrl(current.config, explicitOrigin)
      ? current.config
      : null
  }
  return {
    account: () => (cloudConfig() ? connectorAccount(userDataPath) : null),
    ...desktopConnectorCredentials(cloudConfig, userDataPath)
  }
}
