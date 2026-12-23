-- Fase 2: cuentas de correo conectadas y metadatos de los mensajes.

create table mail_accounts (
  id                       uuid primary key default gen_random_uuid(),
  user_id                  uuid not null references users (id) on delete cascade,
  provider                 text not null check (provider in ('google', 'microsoft')),
  email                    text not null,
  display_name             text,
  status                   text not null check (status in ('connected', 'syncing', 'reauth_required', 'error', 'disconnected')),
  -- Tokens cifrados con AES-256-GCM (AAD = id de la cuenta). Nunca se guarda la contraseña del correo.
  refresh_token_enc        text,
  access_token_enc         text,
  access_token_expires_at  timestamptz,
  -- Gmail: historyId. Microsoft Graph: deltaLink de la bandeja de entrada.
  sync_cursor              text,
  -- Solo se guardan correos recibidos desde este momento (no se trae historia).
  connected_at             timestamptz not null default now(),
  next_sync_at             timestamptz not null default now(),
  last_sync_at             timestamptz,
  last_error               text,
  consecutive_errors       int not null default 0,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
create unique index mail_accounts_user_email_key on mail_accounts (user_id, provider, lower(email));
create index mail_accounts_due_idx on mail_accounts (next_sync_at) where status in ('connected', 'syncing', 'error');

-- Estado de un inicio de OAuth (un solo uso, 10 min). Atado a la sesión que lo inició.
create table oauth_states (
  state_hash     text primary key,
  session_id     text not null references sessions (id) on delete cascade,
  user_id        uuid not null references users (id) on delete cascade,
  provider       text not null,
  code_verifier  text not null,
  account_id     uuid references mail_accounts (id) on delete cascade,
  expires_at     timestamptz not null
);

-- Solo metadatos y un fragmento. El cuerpo, las imágenes y los adjuntos se piden al proveedor al abrir el correo.
create table messages (
  id                    uuid primary key default gen_random_uuid(),
  account_id            uuid not null references mail_accounts (id) on delete cascade,
  user_id               uuid not null references users (id) on delete cascade,
  provider_message_id   text not null,
  thread_id             text,
  from_name             text,
  from_email            text,
  to_emails             text[] not null default '{}',
  subject               text,
  snippet               text,
  received_at           timestamptz not null,
  has_attachments       boolean not null default false,
  -- Leído/no leído es interno de la app: la casilla real no se toca.
  is_read               boolean not null default false,
  created_at            timestamptz not null default now(),
  unique (account_id, provider_message_id)
);
create index messages_user_received_idx on messages (user_id, received_at desc);
