import nodemailer from 'nodemailer';
import type { FastifyBaseLogger } from 'fastify';

export interface Mailer {
  send(to: string, subject: string, text: string): Promise<void>;
}

/** Si no hay SMTP configurado, el correo se escribe en el log (útil en desarrollo). */
export function createMailer(smtpUrl: string | undefined, from: string, log: FastifyBaseLogger): Mailer {
  if (!smtpUrl) {
    return {
      async send(to, subject, text) {
        log.warn({ to, subject, text }, 'SMTP no configurado: correo no enviado (contenido en el log)');
      },
    };
  }
  const transport = nodemailer.createTransport(smtpUrl);
  return {
    async send(to, subject, text) {
      await transport.sendMail({ from, to, subject, text });
    },
  };
}
