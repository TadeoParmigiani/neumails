import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { api, ApiError, tokenFromHash } from '../api';
import { useAuth } from '../auth';
import { Card, ErrorBox, Field, useSubmit } from '../components/Form';

export function AcceptInvite() {
  const [token] = useState(tokenFromHash);
  const [email, setEmail] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const { refresh } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    api<{ email: string }>('POST', '/api/invitations/inspect', { token })
      .then((r) => setEmail(r.email))
      .catch((e) => setInvalid(e instanceof ApiError ? e.message : 'No se pudo verificar la invitación.'));
  }, [token]);

  const { error, busy, onSubmit, setError } = useSubmit(async () => {
    if (password !== repeat) return setError('Las contraseñas no coinciden.');
    await api('POST', '/api/invitations/accept', { token, name, password });
    history.replaceState(null, '', '/');
    await refresh();
    navigate('/', { replace: true });
  });

  return (
    <Card title="Crear tu cuenta">
      {invalid && <p className="error">{invalid}</p>}
      {email && (
        <form onSubmit={onSubmit}>
          <p className="muted">Cuenta para <strong>{email}</strong></p>
          <Field label="Tu nombre" value={name} onChange={setName} autoComplete="name" />
          <Field label="Contraseña (mín. 12 caracteres)" type="password" value={password} onChange={setPassword} autoComplete="new-password" minLength={12} />
          <Field label="Repetir contraseña" type="password" value={repeat} onChange={setRepeat} autoComplete="new-password" minLength={12} />
          <ErrorBox error={error} />
          <button className="primary" disabled={busy}>Crear cuenta</button>
        </form>
      )}
    </Card>
  );
}
