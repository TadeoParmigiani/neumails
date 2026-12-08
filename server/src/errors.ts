export class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
  }
}

export const badRequest = (msg: string, code?: string) => new HttpError(400, msg, code);
export const unauthorized = (msg = 'Tenés que iniciar sesión.') => new HttpError(401, msg, 'unauthenticated');
export const forbidden = (msg = 'No tenés permiso para esto.') => new HttpError(403, msg, 'forbidden');
export const notFound = (msg = 'No encontrado.') => new HttpError(404, msg, 'not_found');
