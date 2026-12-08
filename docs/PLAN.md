# Plan y estado

## Estado por fase

| Fase | Contenido | Estado |
|---|---|---|
| 0 | Servidor, dominio, Google Cloud, Microsoft Entra | Pendiente (Tadeo) — ver `FASE0.md` |
| 1 | Usuarios y roles | **Hecha** (falta probarla en el servidor real) |
| 2 | Cuentas de correo y sincronización | **Hecha** (falta probarla con cuentas reales: necesita las credenciales de la Fase 0) |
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

## Fase 2: qué quedó hecho

- Vista **Mis cuentas**: conectar Gmail y Outlook / Microsoft 365, varias cuentas por persona, estado (Conectada, Sincronizando, Requiere reautorización, Con error, Desconectada), última sincronización, último error, cantidad de correos. Botones: Sincronizar ahora, Reautorizar, Desconectar, Reconectar y Eliminar.
- OAuth 2.0 con código de autorización, **PKCE (S256)** y `state` de un solo uso, que vence a los 10 min y queda atado a la sesión que lo pidió. Scopes: `gmail.readonly` en Google y `Mail.Read` + `offline_access` en Microsoft (más `openid`/`email`/`User.Read` para saber qué cuenta es).
- El proveedor vuelve a `/oauth/callback/<proveedor>` (página del frontend), que reenvía `code` y `state` a la API. Así la cookie de sesión puede seguir siendo `SameSite=Strict`.
- Tokens cifrados con AES-256-GCM, ligados a la cuenta. Se renuevan solos y se guarda el refresh token nuevo cuando el proveedor lo rota (Microsoft).
- **No se traen correos viejos**: al conectar se toma un cursor que apunta a "ahora" (`historyId` de Gmail, `$deltatoken=latest` de Graph). Además se descarta cualquier correo con fecha anterior a la conexión.
- El worker consulta cada cuenta cada 90 s (`SYNC_INTERVAL_SECONDS`) con `history.list` (Gmail) y delta de la bandeja de entrada (Graph). Guarda solo metadatos y un fragmento, sin duplicados.
- Errores: permiso revocado o vencido → "Requiere reautorización" (deja de consultar). 3 fallos seguidos → "Con error", con espera creciente de hasta 30 min. Cursor vencido → toma uno nuevo y lo avisa.
- Reautorizar conserva el cursor: se recupera lo que llegó mientras tanto. Reautorizar iniciando sesión con otra cuenta se rechaza.
- Desconectar revoca el permiso en Google y borra los tokens. Los correos ya traídos se conservan. Eliminar borra la cuenta y sus correos de la app.
- Privacidad: cada persona ve solo sus cuentas y correos. El Administrador tampoco ve los de otros.
- Dashboard: lista provisoria de "Últimos correos recibidos" (la bandeja real llega en la Fase 3).
- `npm run seed-demo -- <email>`: cuenta de demostración con correos de ejemplo, para ver la interfaz sin credenciales.

### Límites conocidos de esta versión

- **Microsoft**: se sigue solo la carpeta Bandeja de entrada. Los correos que una regla de Outlook mueve directo a otra carpeta no aparecen. Gmail sí ve todo lo que llega, salvo Spam, Enviados y Borradores.
- **Gmail, adjuntos**: con solo metadatos, "tiene adjuntos" es una estimación (`multipart/mixed`). En la Fase 3 se confirma al abrir el correo.
- Microsoft no permite revocar un solo token sin cerrar todas tus sesiones. Al desconectar se borran los tokens locales; el permiso se quita desde la cuenta de Microsoft ("Aplicaciones y servicios").

## Pendientes / a comprobar

- [ ] Dominio de la app (Tadeo).
- [ ] Tokens de Google en "En producción" sin verificar: ¿vencen a los 7 días? (probar en Fase 2).
- [ ] ¿NeuralSoft permite aprobar la app en Microsoft 365? Probablemente haga falta el consentimiento del administrador del tenant (ver `FASE0.md`).
- [ ] ¿El CRM acepta texto e imágenes pegados juntos? (Fase 3).
- [ ] Política de retención de datos de la API de Claude antes de mandar correos de clientes (Fase 3).
- [ ] Dominios, remitentes y palabras clave de Bigware, Batistela y Customaker (Fase 4).
- [ ] SMTP para invitaciones y recuperación (opcional).
