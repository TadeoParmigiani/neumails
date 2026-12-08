-- Fase 1: usuarios, sesiones, invitaciones, recuperación de contraseña y cola de trabajos.

create table users (
  id              uuid primary key default gen_random_uuid(),
  email           text not null,
  name            text not null,
  role            text not null check (role in ('admin', 'operator')),
  password_hash   text not null,
  status          text not null default 'active' check (status in ('active', 'disabled')),
  failed_logins   int not null default 0,
  locked_until    timestamptz,
  last_login_at   timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create unique index users_email_key on users (lower(email));

-- El navegador guarda un token aleatorio; aquí solo se guarda su SHA-256.
create table sessions (
  id            text primary key,
  user_id       uuid not null references users (id) on delete cascade,
  csrf_token    text not null,
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  ip            text,
  user_agent    text
);
create index sessions_user_idx on sessions (user_id);

create table invitations (
  id           uuid primary key default gen_random_uuid(),
  email        text not null,
  role         text not null check (role in ('admin', 'operator')),
  token_hash   text not null unique,
  invited_by   uuid references users (id) on delete set null,
  expires_at   timestamptz not null,
  accepted_at  timestamptz,
  revoked_at   timestamptz,
  created_at   timestamptz not null default now()
);
create index invitations_email_idx on invitations (lower(email));

create table password_resets (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users (id) on delete cascade,
  token_hash  text not null unique,
  expires_at  timestamptz not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);

-- Cola de trabajos en PostgreSQL (sin Redis). El worker toma trabajos con FOR UPDATE SKIP LOCKED.
create table jobs (
  id            bigserial primary key,
  kind          text not null,
  payload       jsonb not null default '{}',
  -- Si se indica, no puede haber dos trabajos pendientes con la misma clave.
  dedupe_key    text,
  run_at        timestamptz not null default now(),
  attempts      int not null default 0,
  max_attempts  int not null default 5,
  locked_at     timestamptz,
  locked_by     text,
  last_error    text,
  done_at       timestamptz,
  failed_at     timestamptz,
  created_at    timestamptz not null default now()
);
create index jobs_pending_idx on jobs (run_at) where done_at is null and failed_at is null;
create unique index jobs_dedupe_idx on jobs (dedupe_key) where done_at is null and failed_at is null;
