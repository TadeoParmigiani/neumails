export type ProviderId = 'google' | 'microsoft';
export const PROVIDERS: ProviderId[] = ['google', 'microsoft'];

export interface TokenSet {
  accessToken: string;
  expiresAt: Date;
  /** Algunos proveedores devuelven uno nuevo al renovar (Microsoft lo rota): hay que guardarlo. */
  refreshToken?: string;
  scope?: string;
}

export interface MailboxProfile {
  email: string;
  displayName?: string;
}

export interface MessageMeta {
  providerMessageId: string;
  threadId?: string;
  fromName?: string;
  fromEmail?: string;
  to: string[];
  subject?: string;
  snippet?: string;
  receivedAt: Date;
  hasAttachments: boolean;
  isRead: boolean;
}

export interface Changes {
  messages: MessageMeta[];
  cursor: string;
}

export interface AuthUrlParams {
  state: string;
  codeChallenge: string;
  redirectUri: string;
  loginHint?: string;
}

export interface MailProvider {
  id: ProviderId;
  authUrl(p: AuthUrlParams): string;
  exchangeCode(p: { code: string; codeVerifier: string; redirectUri: string }): Promise<TokenSet>;
  refresh(refreshToken: string): Promise<TokenSet>;
  profile(accessToken: string): Promise<MailboxProfile>;
  /** Cursor que apunta a "ahora": desde acá se sincroniza, sin traer correos viejos. */
  initialCursor(accessToken: string): Promise<string>;
  /** Correos nuevos desde el cursor y el cursor siguiente. */
  changes(accessToken: string, cursor: string): Promise<Changes>;
  /** Revoca el permiso en el proveedor, si el proveedor lo permite. */
  revoke?(token: string): Promise<void>;
}

export type FetchFn = typeof fetch;

/** El usuario tiene que volver a autorizar (token revocado, vencido o contraseña cambiada). */
export class ReauthRequired extends Error {}
/** El cursor ya no sirve (historyId viejo, deltaLink vencido): hay que tomar uno nuevo. */
export class CursorExpired extends Error {}
/** El access token fue rechazado: renovarlo y reintentar una vez. */
export class AccessTokenRejected extends Error {}

export class ProviderError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
  }
}

/** Separa "Nombre <correo@x>" en sus partes. */
export function parseAddress(raw: string | undefined): { name?: string; email?: string } {
  if (!raw) return {};
  const m = raw.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1]?.trim() || undefined, email: m[2]!.trim().toLowerCase() };
  return { email: raw.trim().toLowerCase() };
}

export function parseAddressList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
    .map((a) => parseAddress(a).email)
    .filter((e): e is string => !!e);
}
