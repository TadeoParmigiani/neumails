import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { useAuth } from '../auth';
import { ErrorBox, useSubmit } from '../components/Form';

interface UserRow {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'operator';
  status: 'active' | 'disabled';
  locked: boolean;
  lastLoginAt: string | null;
}
interface InvitationRow {
  id: string;
  email: string;
  role: 'admin' | 'operator';
  expiresAt: string;
  expired: boolean;
  invitedBy: string | null;
}

const roleName = (r: string) => (r === 'admin' ? 'Administrador' : 'Operador');
const fmt = (d: string | null) =>
  d ? new Date(d).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short', hour12: false }) : '—';

function CopyLink({ label, link, onClose }: { label: string; link: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="notice">
      <p>{label}</p>
      <div className="row">
        <input readOnly value={link} onFocus={(e) => e.target.select()} />
        <button onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true))}>
          {copied ? 'Copiado' : 'Copiar'}
        </button>
        <button onClick={onClose}>Cerrar</button>
      </div>
    </div>
  );
}

export function AdminUsers() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState<UserRow[]>([]);
  const [invitations, setInvitations] = useState<InvitationRow[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'operator' | 'admin'>('operator');
  const [link, setLink] = useState<{ label: string; link: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [u, i] = await Promise.all([
      api<{ users: UserRow[] }>('GET', '/api/admin/users'),
      api<{ invitations: InvitationRow[] }>('GET', '/api/admin/invitations'),
    ]);
    setUsers(u.users);
    setInvitations(i.invitations);
  }, []);
  useEffect(() => void load(), [load]);

  const invite = useSubmit(async () => {
    const r = await api<{ link: string }>('POST', '/api/admin/invitations', { email, role });
    setLink({ label: `Invitación para ${email} (vale 72 h). Si no hay correo configurado, pasale este enlace:`, link: r.link });
    setEmail('');
    await load();
  });

  const act = async (fn: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : 'No se pudo completar.');
    }
  };

  return (
    <section className="page">
      <h1>Usuarios</h1>

      <h2>Invitar</h2>
      <form className="row" onSubmit={invite.onSubmit}>
        <input type="email" placeholder="email@ejemplo.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <select value={role} onChange={(e) => setRole(e.target.value as 'operator' | 'admin')}>
          <option value="operator">Operador</option>
          <option value="admin">Administrador</option>
        </select>
        <button className="primary" disabled={invite.busy}>Invitar</button>
      </form>
      <ErrorBox error={invite.error} />
      {link && <CopyLink {...link} onClose={() => setLink(null)} />}

      {invitations.length > 0 && (
        <>
          <h2>Invitaciones pendientes</h2>
          <table>
            <thead><tr><th>Email</th><th>Rol</th><th>Vence</th><th>Invitó</th><th /></tr></thead>
            <tbody>
              {invitations.map((i) => (
                <tr key={i.id}>
                  <td>{i.email}</td>
                  <td>{roleName(i.role)}</td>
                  <td>{i.expired ? <span className="badge warn">Vencida</span> : fmt(i.expiresAt)}</td>
                  <td>{i.invitedBy ?? '—'}</td>
                  <td><button onClick={() => act(() => api('DELETE', `/api/admin/invitations/${i.id}`))}>Revocar</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <h2>Cuentas</h2>
      <ErrorBox error={actionError} />
      <table>
        <thead><tr><th>Nombre</th><th>Email</th><th>Rol</th><th>Estado</th><th>Último ingreso</th><th /></tr></thead>
        <tbody>
          {users.map((u) => {
            const self = u.id === me?.id;
            return (
              <tr key={u.id}>
                <td>{u.name}{self && ' (vos)'}</td>
                <td>{u.email}</td>
                <td>
                  <select
                    value={u.role}
                    disabled={self}
                    onChange={(e) => act(() => api('PATCH', `/api/admin/users/${u.id}`, { role: e.target.value }))}
                  >
                    <option value="operator">Operador</option>
                    <option value="admin">Administrador</option>
                  </select>
                </td>
                <td>
                  {u.status === 'disabled' ? <span className="badge">Desactivado</span> : <span className="badge ok">Activo</span>}
                  {u.locked && <span className="badge warn">Bloqueado</span>}
                </td>
                <td>{fmt(u.lastLoginAt)}</td>
                <td><div className="actions">
                  {u.locked && <button onClick={() => act(() => api('POST', `/api/admin/users/${u.id}/unlock`))}>Desbloquear</button>}
                  {!self && u.status === 'active' && (
                    <button onClick={() => act(async () => {
                      const r = await api<{ link: string }>('POST', `/api/admin/users/${u.id}/reset-link`);
                      setLink({ label: `Enlace para que ${u.name} elija contraseña nueva (30 min, un solo uso):`, link: r.link });
                    })}>Enlace de contraseña</button>
                  )}
                  {!self && (
                    <button
                      onClick={() => {
                        const next = u.status === 'active' ? 'disabled' : 'active';
                        if (next === 'disabled' && !confirm(`¿Desactivar a ${u.name}? Se cerrarán sus sesiones.`)) return;
                        void act(() => api('PATCH', `/api/admin/users/${u.id}`, { status: next }));
                      }}
                    >
                      {u.status === 'active' ? 'Desactivar' : 'Reactivar'}
                    </button>
                  )}
                </div></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
