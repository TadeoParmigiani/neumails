import { createHash } from 'node:crypto';
import type { AuthUrlParams, MailProvider, MessageMeta, ProviderId, TokenSet } from '../src/mail/types.js';
import { ReauthRequired } from '../src/mail/types.js';

const inOneHour = () => new Date(Date.now() + 3600_000);

/** Proveedor en memoria: el "buzón" es una lista y el cursor es la posición en ella. */
export class FakeProvider implements MailProvider {
  email = 'ana@gmail.com';
  inbox: MessageMeta[] = [];
  refreshCalls = 0;
  refreshFails = false;
  failNext?: Error;
  revoked: string[] = [];
  lastAuth?: AuthUrlParams;
  lastVerifier?: string;
  accessTokensSeen: string[] = [];

  constructor(public id: ProviderId = 'google') {}

  authUrl(p: AuthUrlParams) {
    this.lastAuth = p;
    return `https://proveedor.example/auth?state=${p.state}`;
  }
  async exchangeCode(p: { code: string; codeVerifier: string }): Promise<TokenSet> {
    this.lastVerifier = p.codeVerifier;
    return { accessToken: 'access-1', refreshToken: 'refresh-1', expiresAt: inOneHour() };
  }
  async refresh(): Promise<TokenSet> {
    this.refreshCalls++;
    if (this.refreshFails) throw new ReauthRequired('invalid_grant');
    return { accessToken: `access-r${this.refreshCalls}`, refreshToken: `refresh-r${this.refreshCalls}`, expiresAt: inOneHour() };
  }
  async profile() {
    return { email: this.email, displayName: 'Ana' };
  }
  async initialCursor() {
    return String(this.inbox.length);
  }
  async changes(token: string, cursor: string) {
    this.accessTokensSeen.push(token);
    if (this.failNext) {
      const e = this.failNext;
      this.failNext = undefined;
      throw e;
    }
    return { messages: this.inbox.slice(Number(cursor)), cursor: String(this.inbox.length) };
  }
  async revoke(token: string) {
    this.revoked.push(token);
  }

  /** Simula que llega un correo. */
  receive(subject: string, receivedAt = new Date()) {
    this.inbox.push({
      providerMessageId: `m${this.inbox.length + 1}`,
      fromName: 'Cliente',
      fromEmail: 'soporte@atomik.com.ar',
      to: [this.email],
      subject,
      snippet: `Texto de ${subject}`,
      receivedAt,
      hasAttachments: false,
      isRead: false,
    });
  }
}

export function challengeOf(verifier: string) {
  return createHash('sha256').update(verifier).digest('base64url');
}
