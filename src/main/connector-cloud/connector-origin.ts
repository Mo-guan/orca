import { cleanCloudServiceOrigin } from '../../shared/network/cloud-service-url'
import { requiresExplicitCloudServiceUrl } from '../orca-profiles/cloud-auth/profile-cloud-server-preferences'
import { getOrcaCloudAuthConfig } from '../orca-profiles/cloud-auth/profile-cloud-auth-config'

export function connectorAccountGuard(env: NodeJS.ProcessEnv, packaged: boolean) {
  const explicitOrigin = cleanCloudServiceOrigin(env.ORCA_CONNECTOR_URL, !packaged)
  return (current = getOrcaCloudAuthConfig()) =>
    current.configured && !requiresExplicitCloudServiceUrl(current.config, explicitOrigin)
}

// The connector's canonical host. connector.onorca.dev still serves the same service, so released
// desktops that default to it keep working.
export const DEFAULT_CONNECTOR_ORIGIN = 'https://connector.orca.dev'

export function resolveConnectorOrigin(env: NodeJS.ProcessEnv, packaged: boolean): string {
  return cleanCloudServiceOrigin(env.ORCA_CONNECTOR_URL, !packaged) ?? DEFAULT_CONNECTOR_ORIGIN
}
