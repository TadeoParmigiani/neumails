import { apiGet, tokenRequest } from './http.js';
import { CursorExpired, ProviderError, type FetchFn, type MailProvider, type MessageMeta } from './types.js';

// "common" admite cuentas personales (Outlook.com) y de organizaciones (Microsoft 365).
const LOGIN = 'https://login.microsoftonline.com/common/oauth2/v2.0';
const GRAPH = 'https://graph.microsoft.com/v1.0';
const SCOPES = 'openid email offline_access User.Read Mail.Read';
const SELECT = 'id,conversationId,subject,from,toRecipients,receivedDateTime,bodyPreview,hasAttachments,isRead,isDraft';

interface GraphMessage {
  id: string;
  '@removed'?: unknown;
  conversationId?: string;
  subject?: string;
  from?: { emailAddress?: { name?: string; address?: string } };
  toRecipients?: { emailAddress?: { address?: string } }[];
  receivedDateTime?: string;
  bodyPreview?: string;
  hasAttachments?: boolean;
  isRead?: boolean;
  isDraft?: boolean;
}

interface DeltaPage {
  value: GraphMessage[];
  '@odata.nextLink'?: string;
  '@odata.deltaLink'?: string;
}

export function microsoftProvider(clientId: string, clientSecret: string, fetchFn: FetchFn = fetch): MailProvider {
  const pageHeaders = { prefer: 'odata.maxpagesize=50' };

  async function getPage(url: string, accessToken: string): Promise<DeltaPage> {
    try {
      return await apiGet<DeltaPage>(fetchFn, url, accessToken, undefined, pageHeaders);
    } catch (err) {
      // 410 Gone / syncStateNotFound: el deltaLink venció.
      if (err instanceof ProviderError && (err.status === 410 || /syncState/i.test(err.message))) {
        throw new CursorExpired('deltaLink vencido');
      }
      throw err;
    }
  }

  return {
    id: 'microsoft',

    authUrl({ state, codeChallenge, redirectUri, loginHint }) {
      const u = new URL(`${LOGIN}/authorize`);
      u.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        response_mode: 'query',
        scope: SCOPES,
        state,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
        prompt: 'select_account',
        ...(loginHint ? { login_hint: loginHint } : {}),
      }).toString();
      return u.toString();
    },

    exchangeCode({ code, codeVerifier, redirectUri }) {
      return tokenRequest(fetchFn, `${LOGIN}/token`, {
        grant_type: 'authorization_code',
        code,
        code_verifier: codeVerifier,
        redirect_uri: redirectUri,
        client_id: clientId,
        client_secret: clientSecret,
        scope: SCOPES,
      });
    },

    refresh(refreshToken) {
      return tokenRequest(fetchFn, `${LOGIN}/token`, {
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: clientId,
        client_secret: clientSecret,
        scope: SCOPES,
      });
    },

    async profile(accessToken) {
      const me = await apiGet<{ mail?: string | null; userPrincipalName?: string; displayName?: string }>(
        fetchFn,
        `${GRAPH}/me?$select=mail,userPrincipalName,displayName`,
        accessToken,
      );
      const email = (me.mail || me.userPrincipalName || '').toLowerCase();
      if (!email) throw new ProviderError('No se pudo obtener el email de la cuenta de Microsoft.');
      return { email, displayName: me.displayName };
    },

    async initialCursor(accessToken) {
      // Pide un deltaLink que apunta a "ahora" sin devolver los correos existentes.
      try {
        const page = await getPage(
          `${GRAPH}/me/mailFolders/inbox/messages/delta?$select=${SELECT}&$deltatoken=latest`,
          accessToken,
        );
        if (page['@odata.deltaLink']) return page['@odata.deltaLink'];
      } catch (err) {
        if (!(err instanceof ProviderError || err instanceof CursorExpired)) throw err;
      }
      // Alternativa: recorrer la ronda inicial descartando los correos, solo para llegar al deltaLink.
      let url: string | undefined = `${GRAPH}/me/mailFolders/inbox/messages/delta?$select=${SELECT}`;
      while (url) {
        const page = await getPage(url, accessToken);
        if (page['@odata.deltaLink']) return page['@odata.deltaLink'];
        url = page['@odata.nextLink'];
      }
      throw new ProviderError('Microsoft Graph no devolvió un deltaLink.');
    },

    async changes(accessToken, cursor) {
      const messages: MessageMeta[] = [];
      // El deltaLink conserva el $select de la primera llamada (no se modifica).
      let url: string | undefined = cursor;
      while (url) {
        const page = await getPage(url, accessToken);
        for (const m of page.value) {
          // Delta también informa cambios (leído, borrado); solo interesan los correos que llegan.
          if (m['@removed'] || m.isDraft || !m.receivedDateTime) continue;
          messages.push({
            providerMessageId: m.id,
            threadId: m.conversationId,
            fromName: m.from?.emailAddress?.name || undefined,
            fromEmail: m.from?.emailAddress?.address?.toLowerCase(),
            to: (m.toRecipients ?? []).map((r) => r.emailAddress?.address?.toLowerCase()).filter((e): e is string => !!e),
            subject: m.subject,
            snippet: m.bodyPreview?.slice(0, 300),
            receivedAt: new Date(m.receivedDateTime),
            hasAttachments: !!m.hasAttachments,
            isRead: !!m.isRead,
          });
        }
        if (page['@odata.deltaLink']) return { messages, cursor: page['@odata.deltaLink'] };
        url = page['@odata.nextLink'];
      }
      throw new ProviderError('Microsoft Graph no devolvió un deltaLink.');
    },
    // Graph no tiene un endpoint para revocar un solo token sin cerrar todas las sesiones de la persona.
  };
}
