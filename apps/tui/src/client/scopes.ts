/**
 * What this client may do on this machine's T3 server: exactly what the desktop app's own window gets
 * (`desktop-bootstrap` in apps/server/src/auth/PairingGrantStore.ts). This is the only place that decides it.
 */
import { AuthAdministrativeClientScopes } from "@t3tools/contracts/auth";

export const LOCAL_SCOPES = AuthAdministrativeClientScopes;
