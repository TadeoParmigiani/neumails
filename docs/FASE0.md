# Fase 0: preparación (checklist)

Reemplazar `<dominio>` por el dominio definitivo. Para desarrollo local se usa `http://localhost:5173`.

## Servidor

- [ ] VPS Linux (Ubuntu 24.04 alcanza; 2 GB de RAM, 1–2 vCPU).
- [ ] Node 22, PostgreSQL 16, Caddy, `age`. Firewall: solo 22, 80 y 443.
- [ ] Registro DNS `A`/`AAAA` del dominio apuntando al VPS.
- [ ] Lugar externo para copias (otro proveedor u objeto S3) y par de claves `age` (la privada fuera del servidor).

## Google Cloud (Gmail)

- [ ] Crear proyecto y habilitar **Gmail API**.
- [ ] Pantalla de consentimiento OAuth: tipo **Externo**, nombre de la app, email de soporte, dominio autorizado `<dominio>`.
- [ ] Scope: `https://www.googleapis.com/auth/gmail.readonly` (es un scope *restringido*). Agregar también `openid` y `email` para saber qué cuenta se conectó.
- [ ] Credencial **ID de cliente OAuth → Aplicación web**, con URIs de redirección:
  - `https://<dominio>/oauth/callback/google`
  - `http://localhost:5173/oauth/callback/google`
- [ ] Publicar la app **"En producción"** sin verificar. Cada persona verá el aviso "Google no verificó esta app" y tendrá que entrar en "Avanzado". Límite de 100 usuarios.
- [ ] Mientras la app esté en "Prueba" (antes de publicarla), agregar en "Usuarios de prueba" las cuentas de Gmail que se van a conectar.
- [ ] Copiar el *Client ID* y el *Client secret* en `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` del `.env` (en tu computadora y luego en el servidor). No los pegues en el chat ni los subas a GitHub.

## Microsoft Entra (Outlook personal y Microsoft 365)

- [ ] Registrar una app en Entra ID. Tipos de cuenta: **cuentas de cualquier directorio organizativo y cuentas personales de Microsoft** (para cubrir Outlook.com y el 365 de NeuralSoft).
- [ ] Plataforma **Web** con URIs de redirección:
  - `https://<dominio>/oauth/callback/microsoft`
  - `http://localhost:5173/oauth/callback/microsoft`
- [ ] Permisos delegados de Microsoft Graph: `Mail.Read`, `offline_access`, `openid`, `email`, `User.Read`.
- [ ] Crear un *client secret* y anotar su vencimiento (máx. 24 meses: poner un recordatorio para rotarlo).
- [ ] Copiar el *Application (client) ID* y el **valor** del secret (no su ID) en `MICROSOFT_CLIENT_ID` y `MICROSOFT_CLIENT_SECRET` del `.env`.
- [ ] **NeuralSoft (tadeo.parmigiani@neuralsoft.com)**: muchos tenants no dejan que un usuario apruebe por su cuenta apps de editores no verificados que piden `Mail.Read`. Si al conectar aparece "Se necesita aprobación del administrador", hay que pedirle al administrador de NeuralSoft que dé el consentimiento a la app (o que la apruebe desde el flujo de solicitudes de consentimiento). Conviene preguntarle antes.

## Después de cargar las credenciales

Reiniciá la API y el worker. En **Mis cuentas** se habilitan los botones de conectar. Si al conectar la cuenta de NeuralSoft aparece "Tu organización exige que un administrador apruebe esta app", ese es el paso que falta del lado de NeuralSoft.
