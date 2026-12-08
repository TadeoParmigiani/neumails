import { useState } from 'react';
import { Link } from 'react-router';
import { api, tokenFromHash } from '../api';
import { Card, ErrorBox, Field, useSubmit } from '../components/Form';

export function Reset() {
  const [token] = useState(tokenFromHash);
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [done, setDone] = useState(false);
  const { error, busy, onSubmit, setError } = useSubmit(async () => {
    if (password !== repeat) return setError('Las contraseñas no coinciden.');
    await api('POST', '/api/auth/reset', { token, password });
    history.replaceState(null, '', '/restablecer');
    setDone(true);
  });

  return (
    <Card title="Elegir contraseña nueva">
      {done ? (
        <p>Listo. Ya podés <Link to="/login">entrar</Link> con tu contraseña nueva.</p>
      ) : (
        <form onSubmit={onSubmit}>
          <Field label="Contraseña nueva (mín. 12 caracteres)" type="password" value={password} onChange={setPassword} autoComplete="new-password" minLength={12} />
          <Field label="Repetir contraseña" type="password" value={repeat} onChange={setRepeat} autoComplete="new-password" minLength={12} />
          <ErrorBox error={error} />
          <button className="primary" disabled={busy || !token}>Guardar</button>
        </form>
      )}
    </Card>
  );
}
