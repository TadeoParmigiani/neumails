import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api';
import { Card, ErrorBox, Field, useSubmit } from '../components/Form';

export function Forgot() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const { error, busy, onSubmit } = useSubmit(async () => {
    const r = await api<{ message: string }>('POST', '/api/auth/forgot', { email });
    setMessage(r.message);
  });

  return (
    <Card title="Recuperar contraseña">
      {message ? (
        <p>{message}</p>
      ) : (
        <form onSubmit={onSubmit}>
          <Field label="Email" type="email" value={email} onChange={setEmail} autoComplete="username" />
          <ErrorBox error={error} />
          <button className="primary" disabled={busy}>Enviar enlace</button>
        </form>
      )}
      <p className="muted"><Link to="/login">Volver</Link></p>
    </Card>
  );
}
