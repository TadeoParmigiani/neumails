import { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { api, ApiError } from '../api';

type Provider = 'google' | 'microsoft';
type Status = 'connected' | 'syncing' | 'reauth_required' | 'error' | 'disconnected';

interface Account {
  id: string;
  provider: Provider;
  email: string;
  status: Status;
  lastSyncAt: string | null;
  lastError: string | null;
  connectedAt: string;
  messageCount: number;
}

const STATUS: Record<Status, { label: string; cls: string }> = {
  connected: { label: 'Conectada', cls: 'ok' },
  syncing: { label: 'Sincronizando', cls: 'info' },
  reauth_required: { label: 'Requiere reautorización', cls: 'warn' },
  error: { label: 'Con error', cls: 'danger' },
  disconnected: { label: 'Desconectada', cls: '' },
};
const PROVIDER_NAME: Record<Provider, string> = { google: 'Gmail', microsoft: 'Outlook / Microsoft 365' };
const fmt = (d: string | null) =>
  d ? new Date(d).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short', hour12: false }) : '—';

/** Lleva a la página de autorización del proveedor. */
export async function startOAuth(provider: Provider, accountId?: string) {
  const r = await api<{ url: string }>('POST', `/api/oauth/${provider}/start`, accountId ? { accountId } : {});
  window.location.assign(r.url);
}

export function Accounts() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [providers, setProviders] = useState<Record<Provider, boolean>>({ google: false, microsoft: false });
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const location = useLocation();
  const flash = (location.state as { connected?: string } | null)?.connected;

  const load = useCallback(async () => {
    const r = await api<{ accounts: Account[]; providers: Record<Provider, boolean> }>('GET', '/api/accounts');
    setAccounts(r.accounts);
    setProviders(r.providers);
    setLoaded(true);
  }, []);

  useEffect(() => {
    void load();
    // Refresca el estado mientras la pantalla está abierta.
    const t = setInterval(() => void load().catch(() => {}), 15_000);
    return () => clearInterval(t);
  }, [load]);

  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo completar.');
    }
  };

  return (
    <section className="page">
      <h1>Mis cuentas de correo</h1>
      <p className="muted">
        La app solo <strong>lee</strong> tus correos: nunca envía, borra ni mueve nada en tu casilla. Al conectar una
        cuenta se traen solo los correos que lleguen desde ese momento.
      </p>

      {!loaded ? null : (<>
      <div className="row connect">
        {(['google', 'microsoft'] as Provider[]).map((p) => (
          <button
            key={p}
            className="primary"
            disabled={!providers[p]}
            title={providers[p] ? undefined : 'Falta configurar las credenciales de este proveedor en el servidor'}
            onClick={() => act(() => startOAuth(p))}
          >
            Conectar {PROVIDER_NAME[p]}
          </button>
        ))}
      </div>
      {(!providers.google || !providers.microsoft) && (
        <p className="muted small">
          {[!providers.google && 'Gmail', !providers.microsoft && 'Microsoft'].filter(Boolean).join(' y ')}: todavía
          no configurado en el servidor (falta el Client ID y el secret).
        </p>
      )}
      {flash && <p className="ok">Cuenta {flash} conectada.</p>}
      {error && <p className="error" role="alert">{error}</p>}

      {accounts.length === 0 ? (
        <p className="empty">Todavía no conectaste ninguna cuenta.</p>
      ) : (
        <table>
          <thead>
            <tr><th>Cuenta</th><th>Estado</th><th>Última sincronización</th><th>Correos</th><th /></tr>
          </thead>
          <tbody>
            {accounts.map((a) => (
              <tr key={a.id}>
                <td>
                  <div>{a.email}</div>
                  <div className="muted small">{PROVIDER_NAME[a.provider]} · desde {fmt(a.connectedAt)}</div>
                </td>
                <td>
                  <span className={`badge ${STATUS[a.status].cls}`}>{STATUS[a.status].label}</span>
                  {a.lastError && <div className="muted small">{a.lastError}</div>}
                </td>
                <td>{fmt(a.lastSyncAt)}</td>
                <td>{a.messageCount}</td>
                <td>
                  <div className="actions">
                    {(a.status === 'reauth_required' || a.status === 'disconnected') && (
                      <button className="primary" onClick={() => act(() => startOAuth(a.provider, a.id))}>
                        {a.status === 'disconnected' ? 'Reconectar' : 'Reautorizar'}
                      </button>
                    )}
                    {['connected', 'syncing', 'error'].includes(a.status) && (
                      <>
                        <button onClick={() => act(() => api('POST', `/api/accounts/${a.id}/sync`))}>Sincronizar ahora</button>
                        <button
                          onClick={() => {
                            if (confirm(`¿Desconectar ${a.email}? Se deja de sincronizar; los correos ya traídos se conservan.`))
                              void act(() => api('POST', `/api/accounts/${a.id}/disconnect`));
                          }}
                        >
                          Desconectar
                        </button>
                      </>
                    )}
                    <button
                      className="danger"
                      onClick={() => {
                        if (confirm(`¿Eliminar ${a.email} y sus ${a.messageCount} correos de la app? Tu casilla real no se toca.`))
                          void act(() => api('DELETE', `/api/accounts/${a.id}`));
                      }}
                    >
                      Eliminar
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      </>)}
    </section>
  );
}
