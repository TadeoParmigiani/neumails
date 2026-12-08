import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api';

interface Message {
  id: string;
  accountEmail: string;
  fromName: string | null;
  fromEmail: string | null;
  subject: string | null;
  snippet: string | null;
  receivedAt: string;
  hasAttachments: boolean;
}

const CLIENTES = ['Bigware', 'Batistela', 'Customaker', 'Atomik', 'Sin clasificar'];
const fmt = (d: string) => new Date(d).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short', hour12: false });

/** Provisorio: las tarjetas por cliente y la bandeja completa llegan en la Fase 3. */
export function Home() {
  const [messages, setMessages] = useState<Message[] | null>(null);

  useEffect(() => {
    const load = () => api<{ messages: Message[] }>('GET', '/api/messages?limit=30').then((r) => setMessages(r.messages));
    void load().catch(() => {});
    const t = setInterval(() => void load().catch(() => {}), 30_000);
    return () => clearInterval(t);
  }, []);

  return (
    <section className="page">
      <h1>Dashboard</h1>
      <div className="grid">
        {CLIENTES.map((c) => (
          <div key={c} className="tile">
            <h3>{c}</h3>
            <p className="muted small">Se llena con las carpetas y reglas (Fases 3 y 4)</p>
          </div>
        ))}
      </div>

      <h2>Últimos correos recibidos</h2>
      {messages === null ? null : messages.length === 0 ? (
        <p className="empty">
          Todavía no llegó ningún correo. <Link to="/cuentas">Conectá una cuenta</Link>: se muestran los que lleguen
          desde ese momento.
        </p>
      ) : (
        <table className="messages">
          <thead><tr><th>De</th><th>Asunto</th><th>Cuenta</th><th>Recibido</th></tr></thead>
          <tbody>
            {messages.map((m) => (
              <tr key={m.id}>
                <td title={m.fromEmail ?? ''}>{m.fromName || m.fromEmail}</td>
                <td>
                  <div>{m.subject || '(sin asunto)'}{m.hasAttachments && ' 📎'}</div>
                  <div className="muted small ellipsis">{m.snippet}</div>
                </td>
                <td className="muted small">{m.accountEmail}</td>
                <td className="nowrap">{fmt(m.receivedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
