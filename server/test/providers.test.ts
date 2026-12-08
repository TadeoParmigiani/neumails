import { describe, expect, it } from 'vitest';
import { GMAIL_READONLY, googleProvider } from '../src/mail/google.js';
import { microsoftProvider } from '../src/mail/microsoft.js';
import { CursorExpired, parseAddress, ProviderError, ReauthRequired, type FetchFn } from '../src/mail/types.js';

type Route = (url: URL, init?: RequestInit) => { status?: number; body: unknown } | undefined;

/** fetch falso: cada ruta devuelve una respuesta JSON; registra las llamadas. */
function fakeFetch(routes: Route[]) {
  const calls: { url: URL; init?: RequestInit }[] = [];
  const fn: FetchFn = async (input, init) => {
    const url = new URL(String(input));
    calls.push({ url, init });
    for (const r of routes) {
      const res = r(url, init);
      if (res) return new Response(JSON.stringify(res.body), { status: res.status ?? 200 });
    }
    return new Response('{}', { status: 599 });
  };
  return { fn, calls };
}

describe('Gmail', () => {
  it('arma la URL de autorización con PKCE, acceso offline y solo lectura', () => {
    const g = googleProvider('cid', 'secret');
    const u = new URL(g.authUrl({ state: 's', codeChallenge: 'c', redirectUri: 'https://app/cb', loginHint: 'a@b.com' }));
    expect(u.origin).toBe('https://accounts.google.com');
    expect(Object.fromEntries(u.searchParams)).toMatchObject({
      client_id: 'cid', state: 's', code_challenge: 'c', code_challenge_method: 'S256',
      access_type: 'offline', prompt: 'consent', login_hint: 'a@b.com',
    });
    expect(u.searchParams.get('scope')).toContain(GMAIL_READONLY);
    expect(u.searchParams.get('scope')).not.toMatch(/gmail\.(modify|send|compose)|mail\.google\.com/);
  });

  it('rechaza si la persona no dio el permiso de Gmail', async () => {
    const { fn } = fakeFetch([
      (u) => u.pathname === '/token' ? { body: { access_token: 'a', expires_in: 3600, refresh_token: 'r', scope: 'openid email' } } : undefined,
    ]);
    await expect(googleProvider('c', 's', fn).exchangeCode({ code: 'x', codeVerifier: 'v', redirectUri: 'r' }))
      .rejects.toThrow(/permiso/);
  });

  it('invalid_grant al renovar => reautorizar', async () => {
    const { fn } = fakeFetch([(u) => u.pathname === '/token' ? { status: 400, body: { error: 'invalid_grant' } } : undefined]);
    await expect(googleProvider('c', 's', fn).refresh('r')).rejects.toBeInstanceOf(ReauthRequired);
  });

  it('lee el historial: ignora enviados/spam, pagina y devuelve el nuevo historyId', async () => {
    const msg = (id: string, labels: string[], subject: string) => ({
      id, threadId: `t${id}`, labelIds: labels, snippet: `snip ${id}`, internalDate: '1765000000000',
      payload: { mimeType: 'multipart/mixed', headers: [
        { name: 'From', value: '"Soporte Atomik" <Soporte@Atomik.com.ar>' },
        { name: 'To', value: 'yo@gmail.com, "Otro, Nombre" <otro@x.com>' },
        { name: 'Subject', value: subject },
      ] },
    });
    const { fn, calls } = fakeFetch([
      (u) => u.pathname.endsWith('/history') && !u.searchParams.get('pageToken')
        ? { body: { historyId: '150', nextPageToken: 'p2', history: [
            { messagesAdded: [{ message: { id: '1', labelIds: ['INBOX', 'UNREAD'] } }] },
            { messagesAdded: [{ message: { id: '2', labelIds: ['SENT'] } }] },
          ] } } : undefined,
      (u) => u.pathname.endsWith('/history')
        ? { body: { historyId: '160', history: [{ messagesAdded: [{ message: { id: '3', labelIds: ['INBOX'] } }, { message: { id: '1' } }] }] } }
        : undefined,
      (u) => u.pathname.endsWith('/messages/1') ? { body: msg('1', ['INBOX', 'UNREAD'], 'Uno') } : undefined,
      (u) => u.pathname.endsWith('/messages/3') ? { body: msg('3', ['INBOX'], 'Tres') } : undefined,
    ]);
    const r = await googleProvider('c', 's', fn).changes('tok', '100');
    expect(r.cursor).toBe('160');
    expect(r.messages.map((m) => m.subject)).toEqual(['Uno', 'Tres']);
    expect(r.messages[0]).toMatchObject({
      fromName: 'Soporte Atomik', fromEmail: 'soporte@atomik.com.ar', to: ['yo@gmail.com', 'otro@x.com'],
      isRead: false, hasAttachments: true, threadId: 't1',
    });
    expect(r.messages[1]!.isRead).toBe(true);
    // Solo pide metadatos, nunca el cuerpo.
    for (const c of calls.filter((c) => c.url.pathname.includes('/messages/'))) {
      expect(c.url.searchParams.get('format')).toBe('metadata');
    }
    expect(calls.every((c) => !c.init?.method || c.init.method === 'GET')).toBe(true);
  });

  it('historyId vencido (404) => CursorExpired', async () => {
    const { fn } = fakeFetch([(u) => u.pathname.endsWith('/history') ? { status: 404, body: {} } : undefined]);
    await expect(googleProvider('c', 's', fn).changes('t', '1')).rejects.toBeInstanceOf(CursorExpired);
  });
});

describe('Microsoft Graph', () => {
  it('arma la URL de autorización con los permisos mínimos', () => {
    const u = new URL(microsoftProvider('cid', 's').authUrl({ state: 's', codeChallenge: 'c', redirectUri: 'https://app/cb' }));
    expect(u.pathname).toBe('/common/oauth2/v2.0/authorize');
    expect(u.searchParams.get('scope')!.split(' ').sort()).toEqual(['Mail.Read', 'User.Read', 'email', 'offline_access', 'openid']);
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
  });

  it('el cursor inicial usa $deltatoken=latest para no traer correos viejos', async () => {
    const { fn, calls } = fakeFetch([
      (u) => u.pathname.endsWith('/delta') ? { body: { value: [], '@odata.deltaLink': 'https://graph.microsoft.com/v1.0/delta?$deltatoken=AAA' } } : undefined,
    ]);
    expect(await microsoftProvider('c', 's', fn).initialCursor('t')).toContain('AAA');
    expect(calls[0]!.url.searchParams.get('$deltatoken')).toBe('latest');
  });

  it('lee los cambios: ignora borrados y borradores y sigue nextLink hasta el deltaLink', async () => {
    const { fn } = fakeFetch([
      (u) => u.searchParams.get('$deltatoken') === 'A' ? { body: { value: [
        { id: 'x1', subject: 'Hola', receivedDateTime: '2026-12-08T10:00:00Z', bodyPreview: 'texto',
          from: { emailAddress: { name: 'Bigware', address: 'Info@Bigware.com' } },
          toRecipients: [{ emailAddress: { address: 'yo@outlook.com' } }], hasAttachments: true, isRead: false },
        { id: 'x2', '@removed': { reason: 'deleted' } },
      ], '@odata.nextLink': 'https://graph.microsoft.com/v1.0/delta?$skiptoken=S' } } : undefined,
      (u) => u.searchParams.get('$skiptoken') === 'S' ? { body: { value: [
        { id: 'x3', subject: 'Borrador', isDraft: true, receivedDateTime: '2026-12-08T10:01:00Z' },
      ], '@odata.deltaLink': 'https://graph.microsoft.com/v1.0/delta?$deltatoken=B' } } : undefined,
    ]);
    const r = await microsoftProvider('c', 's', fn).changes('t', 'https://graph.microsoft.com/v1.0/delta?$deltatoken=A');
    expect(r.cursor).toContain('deltatoken=B');
    expect(r.messages).toHaveLength(1);
    expect(r.messages[0]).toMatchObject({ providerMessageId: 'x1', fromEmail: 'info@bigware.com', fromName: 'Bigware', hasAttachments: true });
  });

  it('deltaLink vencido (410) => CursorExpired', async () => {
    const { fn } = fakeFetch([() => ({ status: 410, body: { error: { code: 'SyncStateNotFound' } } })]);
    await expect(microsoftProvider('c', 's', fn).changes('t', 'https://graph.microsoft.com/v1.0/delta?$deltatoken=A'))
      .rejects.toBeInstanceOf(CursorExpired);
  });

  it('otros errores del proveedor no se confunden con reautorización', async () => {
    const { fn } = fakeFetch([() => ({ status: 503, body: {} })]);
    await expect(microsoftProvider('c', 's', fn).profile('t')).rejects.toBeInstanceOf(ProviderError);
  });
});

describe('direcciones', () => {
  it('separa nombre y email', () => {
    expect(parseAddress('Juan Pérez <JUAN@x.com>')).toEqual({ name: 'Juan Pérez', email: 'juan@x.com' });
    expect(parseAddress('juan@x.com')).toEqual({ email: 'juan@x.com' });
  });
});
