import { useState, type FormEvent, type ReactNode } from 'react';
import { ApiError } from '../api';

/** Maneja envío, estado "enviando" y el mensaje de error. */
export function useSubmit(fn: () => Promise<void>) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const onSubmit = async (e?: FormEvent) => {
    e?.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo completar. Probá de nuevo.');
    } finally {
      setBusy(false);
    }
  };
  return { error, busy, onSubmit, setError };
}

export function Field(props: {
  label: string;
  type?: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete?: string;
  required?: boolean;
  minLength?: number;
}) {
  return (
    <label className="field">
      <span>{props.label}</span>
      <input
        type={props.type ?? 'text'}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        autoComplete={props.autoComplete}
        required={props.required ?? true}
        minLength={props.minLength}
      />
    </label>
  );
}

export function ErrorBox({ error }: { error: string | null }) {
  return error ? <p className="error" role="alert">{error}</p> : null;
}

export function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="auth-page">
      <div className="card">
        <h1>{title}</h1>
        {children}
      </div>
    </div>
  );
}
