import { useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { ErrorBox, Field, useSubmit } from '../components/Form';

export function Account() {
  const { user } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [ok, setOk] = useState(false);
  const { error, busy, onSubmit, setError } = useSubmit(async () => {
    setOk(false);
    if (next !== repeat) return setError('Las contraseñas no coinciden.');
    await api('POST', '/api/auth/password', { currentPassword: current, newPassword: next });
    setCurrent('');
    setNext('');
    setRepeat('');
    setOk(true);
  });

  return (
    <section className="page narrow">
      <h1>Mi perfil</h1>
      <p>{user?.name} · {user?.email} · {user?.role === 'admin' ? 'Administrador' : 'Operador'}</p>
      <h2>Cambiar contraseña</h2>
      <form onSubmit={onSubmit}>
        <Field label="Contraseña actual" type="password" value={current} onChange={setCurrent} autoComplete="current-password" />
        <Field label="Contraseña nueva (mín. 12 caracteres)" type="password" value={next} onChange={setNext} autoComplete="new-password" minLength={12} />
        <Field label="Repetir contraseña nueva" type="password" value={repeat} onChange={setRepeat} autoComplete="new-password" minLength={12} />
        <ErrorBox error={error} />
        {ok && <p className="ok">Contraseña cambiada. Se cerraron tus otras sesiones.</p>}
        <button className="primary" disabled={busy}>Cambiar</button>
      </form>
    </section>
  );
}
