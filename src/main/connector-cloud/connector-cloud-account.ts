import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { getOrcaCloudAuthConfig } from '../orca-profiles/cloud-auth/profile-cloud-auth-config'
import type { ConnectorCloudOptions } from './connector-cloud'
import { connectorAccountGuard } from './connector-origin'
import { connectorAccount, desktopConnectorCredentials } from './connector-token-mint'

export function connectorCloudAccountCredentials(
  userDataPath: string
): Pick<ConnectorCloudOptions, 'account' | 'mintFor' | 'signIn'> {
  const canUseCloudAccount = connectorAccountGuard(process.env, getAppEnvironment().isPackaged())
  const cloudConfig = () => {
    const current = getOrcaCloudAuthConfig()
    return current.configured && canUseCloudAccount(current) ? current.config : null
  }
  return {
    account: () => (canUseCloudAccount() ? connectorAccount(userDataPath) : null),
    ...desktopConnectorCredentials(cloudConfig, userDataPath)
  }
}
