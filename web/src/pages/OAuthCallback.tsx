import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, ApiError } from '../api';

/**
 * El proveedor vuelve acá con ?code y ?state. Reenviamos ambos a la API con un fetch del mismo sitio,
 * así viaja la cookie de sesión (SameSite=Strict no se envía en la redirección desde Google/Microsoft).
 */
export function OAuthCallback() {
  const { provider } = useParams();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const sent = useRef(false);

  useEffect(() => {
    if (sent.current) return; // StrictMode ejecuta el efecto dos veces en desarrollo; el state es de un solo uso.
    sent.current = true;
    const q = new URLSearchParams(window.location.search);
    // Saca el código de la barra de direcciones y del historial.
    history.replaceState(null, '', window.location.pathname);
    api<{ account: { email: string } }>('POST', `/api/oauth/${provider}/callback`, {
      state: q.get('state') ?? '',
      code: q.get('code') ?? undefined,
      error: q.get('error') ?? undefined,
      errorDescription: q.get('error_description') ?? undefined,
    })
      .then((r) => navigate('/cuentas', { replace: true, state: { connected: r.account.email } }))
      .catch((e) => setError(e instanceof ApiError ? e.message : 'No se pudo conectar la cuenta.'));
  }, [provider, navigate]);

  return (
    <section className="page narrow">
      <h1>Conectando cuenta…</h1>
      {error && (
        <>
          <p className="error">{error}</p>
          <Link to="/cuentas">Volver a Mis cuentas</Link>
        </>
      )}
    </section>
  );
}
