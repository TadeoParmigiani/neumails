import { AccessTokenRejected, ProviderError, ReauthRequired, type FetchFn, type TokenSet } from './types.js';

/** POST de formulario al endpoint de tokens. invalid_grant => hay que reautorizar. */
export async function tokenRequest(fetchFn: FetchFn, url: string, form: Record<string, string>): Promise<TokenSet> {
  const res = await fetchFn(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams(form),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const code = String(data.error ?? '');
    if (code === 'invalid_grant' || code === 'interaction_required' || code === 'consent_required') {
      throw new ReauthRequired(String(data.error_description ?? code));
    }
    throw new ProviderError(`Error del proveedor al pedir el token (${res.status}): ${code || 'desconocido'}`, res.status);
  }
  return {
    accessToken: String(data.access_token),
    expiresAt: new Date(Date.now() + Number(data.expires_in ?? 3600) * 1000),
    refreshToken: typeof data.refresh_token === 'string' ? data.refresh_token : undefined,
    scope: typeof data.scope === 'string' ? data.scope : undefined,
  };
}

/** GET a la API del proveedor con el access token. */
export async function apiGet<T>(
  fetchFn: FetchFn,
  url: string,
  accessToken: string,
  onStatus?: (status: number) => void,
  headers: Record<string, string> = {},
): Promise<T> {
  const res = await fetchFn(url, { headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json', ...headers } });
  if (res.status === 401) throw new AccessTokenRejected('Token de acceso rechazado');
  if (!res.ok) {
    onStatus?.(res.status);
    const body = await res.text().catch(() => '');
    throw new ProviderError(`Error del proveedor (${res.status}): ${body.slice(0, 200)}`, res.status);
  }
  return (await res.json()) as T;
}
