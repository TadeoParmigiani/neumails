import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Config } from '../config.js';
import type { Db } from '../db.js';
import { forbidden, HttpError, unauthorized } from '../errors.js';
import { safeEqual } from '../security/tokens.js';
import { loadSession, type Role, type Session } from './sessions.js';

declare module 'fastify' {
  interface FastifyRequest {
    session: Session | null;
  }
}

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function sessionCookieName(config: Config) {
  // El prefijo __Host- obliga a Secure, Path=/ y sin Domain.
  return config.cookieSecure ? '__Host-sid' : 'sid';
}

export function setSessionCookie(reply: FastifyReply, config: Config, token: string) {
  reply.setCookie(sessionCookieName(config), token, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'strict',
    path: '/',
    maxAge: config.security.sessionAbsoluteMs / 1000,
  });
}

export function clearSessionCookie(reply: FastifyReply, config: Config) {
  reply.clearCookie(sessionCookieName(config), { path: '/', secure: config.cookieSecure, sameSite: 'strict', httpOnly: true });
}

function requestOrigin(req: FastifyRequest): string | null {
  const origin = req.headers.origin;
  if (origin) return origin;
  const referer = req.headers.referer;
  if (!referer) return null;
  try {
    return new URL(referer).origin;
  } catch {
    return null;
  }
}

/**
 * - Carga la sesión desde la cookie.
 * - Protección CSRF en dos capas para métodos que modifican:
 *   1) el Origin debe ser el de la app (también protege login, invitaciones y recuperación);
 *   2) con sesión, la cabecera X-CSRF-Token debe coincidir con el token de la sesión.
 *   Además la cookie es SameSite=Strict.
 */
export function registerAuth(app: FastifyInstance, db: Db, config: Config) {
  app.decorateRequest('session', null);

  app.addHook('onRequest', async (req, reply) => {
    if (!req.url.startsWith('/api/')) return;

    if (MUTATING.has(req.method)) {
      if (requestOrigin(req) !== config.appOrigin) {
        throw new HttpError(403, 'Origen no permitido.', 'bad_origin');
      }
    }

    const token = req.cookies[sessionCookieName(config)];
    if (token) {
      req.session = await loadSession(db, token, config.security);
      if (!req.session) clearSessionCookie(reply, config);
    }

    if (req.session && MUTATING.has(req.method)) {
      const header = req.headers['x-csrf-token'];
      if (typeof header !== 'string' || !safeEqual(header, req.session.csrfToken)) {
        throw new HttpError(403, 'Token CSRF inválido. Recargá la página.', 'bad_csrf');
      }
    }
  });
}

export function requireUser(req: FastifyRequest): Session {
  if (!req.session) throw unauthorized();
  return req.session;
}

export function requireRole(req: FastifyRequest, role: Role): Session {
  const s = requireUser(req);
  if (s.user.role !== role) throw forbidden();
  return s;
}
