const CLIENTES = ['Bigware', 'Batistela', 'Customaker', 'Atomik', 'Sin clasificar'];

/** Marcador de lugar: el dashboard real llega en la Fase 3. */
export function Home() {
  return (
    <section className="page">
      <h1>Dashboard</h1>
      <p className="muted">
        Las tarjetas por cliente se llenan cuando conectes tus cuentas (Fase 2) y esté el cliente de correo (Fase 3).
      </p>
      <div className="grid">
        {CLIENTES.map((c) => (
          <div key={c} className="tile">
            <h3>{c}</h3>
            <p className="muted">Sin correos todavía</p>
          </div>
        ))}
      </div>
    </section>
  );
}
