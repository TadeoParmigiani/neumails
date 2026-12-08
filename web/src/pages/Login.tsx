import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../api';
import { useAuth } from '../auth';
import { Card, ErrorBox, Field, useSubmit } from '../components/Form';

export function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const { error, busy, onSubmit } = useSubmit(async () => {
    await api('POST', '/api/auth/login', { email, password });
    await refresh();
    navigate('/', { replace: true });
  });

  return (
    <Card title="Organizador de correo">
      <form onSubmit={onSubmit}>
        <Field label="Email" type="email" value={email} onChange={setEmail} autoComplete="username" />
        <Field label="Contraseña" type="password" value={password} onChange={setPassword} autoComplete="current-password" />
        <ErrorBox error={error} />
        <button className="primary" disabled={busy}>Entrar</button>
      </form>
      <p className="muted"><Link to="/olvide">Olvidé mi contraseña</Link></p>
    </Card>
  );
}
