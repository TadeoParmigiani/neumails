import type { Config } from '../config.js';
import type { Db } from '../db.js';
import { Sealer } from '../security/crypto.js';
import { googleProvider } from './google.js';
import { microsoftProvider } from './microsoft.js';
import type { FetchFn, MailProvider, ProviderId } from './types.js';

export interface MailDeps {
  db: Db;
  sealer: Sealer;
  providers: Partial<Record<ProviderId, MailProvider>>;
  syncIntervalSec: number;
}

/** Solo se habilitan los proveedores que tienen Client ID y secret configurados. */
export function createProviders(config: Config, fetchFn: FetchFn = fetch): MailDeps['providers'] {
  const p: MailDeps['providers'] = {};
  if (config.google) p.google = googleProvider(config.google.clientId, config.google.clientSecret, fetchFn);
  if (config.microsoft) p.microsoft = microsoftProvider(config.microsoft.clientId, config.microsoft.clientSecret, fetchFn);
  return p;
}

export function loadSealer(config: Config): Sealer {
  if (!config.masterKeyFile) throw new Error('Falta MASTER_KEY_FILE (clave maestra para cifrar los tokens).');
  return Sealer.fromFile(config.masterKeyFile);
}

export function redirectUri(appOrigin: string, provider: ProviderId) {
  // Vuelve al frontend, que reenvía code y state a la API con la cookie de sesión (SameSite=Strict).
  return `${appOrigin}/oauth/callback/${provider}`;
}
