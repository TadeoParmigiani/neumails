# Plan y estado

## Estado por fase

| Fase | Contenido | Estado |
|---|---|---|
| 0 | Servidor, dominio, Google Cloud, Microsoft Entra | Pendiente (Tadeo) — ver `FASE0.md` |
| 1 | Usuarios y roles | **Hecha** (falta probarla en el servidor real) |
| 2 | Cuentas de correo y sincronización | Próxima |
| 3 | Dashboard, visor, Crear caso | — |
| 4 | Reglas | — |
| 5 | Tiempo real y doble factor | — |

## Fase 1: qué quedó hecho

- Login con email y contraseña (argon2id, m=64 MiB, t=3). Mensaje de error único: no revela si el email existe.
- Bloqueo de 15 min tras 5 intentos fallidos. El Administrador puede desbloquear. Límite de 10 intentos/min por IP.
- Sesiones en PostgreSQL (solo se guarda el hash del token). Cookie `__Host-sid` httpOnly, Secure, SameSite=Strict. Vencen con 30 min sin uso o a las 12 h. Sesión nueva en cada login.
- CSRF en dos capas: control de `Origin` en todo lo que modifica (incluye login, invitaciones y recuperación) y token por sesión en la cabecera `X-CSRF-Token`.
- Recuperación de contraseña: enlace de un solo uso, 30 min. Al usarlo se cierran todas las sesiones y se quita el bloqueo.
- Cambio de contraseña: cierra las otras sesiones.
- Invitaciones (solo Administrador): enlace de un solo uso, 72 h, con rol Administrador u Operador. La persona elige nombre y contraseña y queda con sesión iniciada. Se pueden revocar.
- Panel de usuarios: cambiar rol, desactivar/reactivar (cierra sus sesiones), desbloquear, generar enlace de contraseña. No se puede dejar la app sin Administrador activo ni cambiarse a uno mismo.
- Los enlaces llevan el token después de `#`, así no llega a logs del servidor ni al Referer.
- Base para las fases siguientes: cola de trabajos en PostgreSQL (`FOR UPDATE SKIP LOCKED`, reintentos con espera exponencial, sin duplicados) y cifrado AES-256-GCM con clave maestra en archivo (`Sealer`), ligado a la fila con AAD.
- Despliegue: Caddy (HTTPS automático), systemd, copias de PostgreSQL cifradas con `age`.

### Decisiones que tomé y podés cambiar

- **Duración del bloqueo**: 15 min (el pedido decía "bloqueo tras 5 intentos" sin duración). Está en `server/src/config.ts`.
- **Contraseña mínima**: 12 caracteres, sin reglas de símbolos.
- **Invitaciones**: vencen a las 72 h.
- **Enlace de contraseña generado por el Administrador**: existe para cuando no hay SMTP. Si preferís que la recuperación sea solo por correo, se quita.
- **Correo saliente**: opcional (`SMTP_URL`). Sin SMTP, el Administrador copia los enlaces a mano.
- **Rol "Operador"**: por ahora solo no ve la administración de usuarios. Como cuentas, carpetas y reglas son personales, Administrador y Operador usan el correo igual.

## Fase 2: plan

- Tablas `mail_accounts` (proveedor, email, estado, cursor de sincronización: `historyId` de Gmail o `deltaLink` de Graph, tokens cifrados con `Sealer` y AAD = id de cuenta) y `messages` (solo metadatos y fragmento).
- Rutas `/api/oauth/{google,microsoft}/start` y `/callback` con PKCE (S256) y `state` atado a la sesión, guardados en servidor con vencimiento corto.
- Al conectar: se guarda el cursor actual (`users.getProfile().historyId` / delta inicial con `$deltatoken=latest`) para no traer correos viejos.
- Trabajo `sync-account` cada 1–2 min por cuenta; `invalid_grant` → "Requiere reautorización"; errores repetidos → "Con error"; `historyId` vencido (404) → nuevo cursor sin traer historia.
- Desconectar: borra tokens y se revoca en el proveedor.

## Pendientes / a comprobar

- [ ] Dominio de la app (Tadeo).
- [ ] Tokens de Google en "En producción" sin verificar: ¿vencen a los 7 días? (probar en Fase 2).
- [ ] ¿NeuralSoft permite aprobar la app en Microsoft 365? Probablemente haga falta el consentimiento del administrador del tenant (ver `FASE0.md`).
- [ ] ¿El CRM acepta texto e imágenes pegados juntos? (Fase 3).
- [ ] Política de retención de datos de la API de Claude antes de mandar correos de clientes (Fase 3).
- [ ] Dominios, remitentes y palabras clave de Bigware, Batistela y Customaker (Fase 4).
- [ ] SMTP para invitaciones y recuperación (opcional).
