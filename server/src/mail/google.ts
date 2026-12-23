import { apiGet, tokenRequest } from './http.js';
import {
  CursorExpired,
  parseAddress,
  parseAddressList,
  ProviderError,
  type FetchFn,
  type MailProvider,
  type MessageMeta,
} from './types.js';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';
export const GMAIL_READONLY = 'https://www.googleapis.com/auth/gmail.readonly';

// Etiquetas que no son "correo que llega".
const SKIP_LABELS = new Set(['SENT', 'DRAFT', 'SPAM', 'TRASH', 'CHAT']);

interface HistoryResponse {
  history?: { messagesAdded?: { message: { id: string; labelIds?: string[] } }[] }[];
  historyId: string;
  nextPageToken?: string;
}

interface GmailMessage {
  id: string;
  threadId?: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: { mimeType?: string; headers?: { name: string; value: string }[] };
}

export function googleProvider(clientId: string, clientSecret: string, fetchFn: FetchFn = fetch): MailProvider {
  return {
    id: 'google',

    authUrl({ state, codeChallenge, redirectUri, loginHint }) {
      const u = new URL(AUTH_URL);
      u.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: `openid email ${GMAIL_READONLY}`,
        access_type: 'offline', // para recibir refresh token
        prompt: 'consent',
        state,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
        ...(loginHint ? { login_hint: loginHint } : {}),
      }).toString();
      return u.toString();
    },

    async exchangeCode({ code, codeVerifier, redirectUri }) {
      const t = await tokenRequest(fetchFn, TOKEN_URL, {
        grant_type: 'authorization_code',
        code,
        code_verifier: codeVerifier,
        redirect_uri: redirectUri,
        client_id: clientId,
        client_secret: clientSecret,
      });
      // Con el consentimiento granular la persona puede destildar el permiso de Gmail.
      if (t.scope && !t.scope.split(' ').includes(GMAIL_READONLY)) {
        throw new ProviderError('No se dio permiso para leer el correo. Volvé a conectar y tildá esa casilla.');
      }
      return t;
    },

    refresh(refreshToken) {
      return tokenRequest(fetchFn, TOKEN_URL, {
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: clientId,
        client_secret: clientSecret,
      });
    },

    async profile(accessToken) {
      const p = await apiGet<{ emailAddress: string }>(fetchFn, `${GMAIL}/profile`, accessToken);
      return { email: p.emailAddress.toLowerCase() };
    },

    async initialCursor(accessToken) {
      const p = await apiGet<{ historyId: string }>(fetchFn, `${GMAIL}/profile`, accessToken);
      return p.historyId;
    },

    async changes(accessToken, cursor) {
      const ids = new Set<string>();
      let pageToken: string | undefined;
      let latest = cursor;
      do {
        const u = new URL(`${GMAIL}/history`);
        u.searchParams.set('startHistoryId', cursor);
        u.searchParams.set('historyTypes', 'messageAdded');
        u.searchParams.set('maxResults', '500');
        if (pageToken) u.searchParams.set('pageToken', pageToken);
        let page: HistoryResponse;
        try {
          page = await apiGet<HistoryResponse>(fetchFn, u.toString(), accessToken);
        } catch (err) {
          // 404: el historyId es demasiado viejo.
          if (err instanceof ProviderError && err.status === 404) throw new CursorExpired('historyId vencido');
          throw err;
        }
        for (const h of page.history ?? []) {
          for (const added of h.messagesAdded ?? []) {
            if (!added.message.labelIds?.some((l) => SKIP_LABELS.has(l))) ids.add(added.message.id);
          }
        }
        latest = page.historyId;
        pageToken = page.nextPageToken;
      } while (pageToken);

      const messages: MessageMeta[] = [];
      for (const id of ids) {
        const u = new URL(`${GMAIL}/messages/${encodeURIComponent(id)}`);
        u.searchParams.set('format', 'metadata');
        for (const h of ['From', 'To', 'Subject']) u.searchParams.append('metadataHeaders', h);
        let m: GmailMessage;
        try {
          m = await apiGet<GmailMessage>(fetchFn, u.toString(), accessToken);
        } catch (err) {
          if (err instanceof ProviderError && err.status === 404) continue; // se borró mientras tanto
          throw err;
        }
        if (m.labelIds?.some((l) => SKIP_LABELS.has(l))) continue;
        const header = (name: string) => m.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value;
        const from = parseAddress(header('From'));
        messages.push({
          providerMessageId: m.id,
          threadId: m.threadId,
          fromName: from.name,
          fromEmail: from.email,
          to: parseAddressList(header('To')),
          subject: header('Subject'),
          snippet: m.snippet,
          receivedAt: new Date(Number(m.internalDate ?? Date.now())),
          // Aproximación con los metadatos: multipart/mixed suele indicar adjuntos.
          hasAttachments: m.payload?.mimeType === 'multipart/mixed',
          isRead: !m.labelIds?.includes('UNREAD'),
        });
      }
      return { messages, cursor: latest };
    },

    async revoke(token) {
      await fetchFn(REVOKE_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token }),
      });
    },
  };
}
