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
  - `https://<dominio>/api/oauth/google/callback`
  - `http://localhost:5173/api/oauth/google/callback`
- [ ] Publicar la app **"En producción"** sin verificar. Cada persona verá el aviso "Google no verificó esta app" y tendrá que entrar en "Avanzado". Límite de 100 usuarios.
- [ ] Pasarme por un canal seguro (no por el chat) el *Client ID* y el *Client secret*; van en el archivo de entorno del servidor.

## Microsoft Entra (Outlook personal y Microsoft 365)

- [ ] Registrar una app en Entra ID. Tipos de cuenta: **cuentas de cualquier directorio organizativo y cuentas personales de Microsoft** (para cubrir Outlook.com y el 365 de NeuralSoft).
- [ ] Plataforma **Web** con URIs de redirección:
  - `https://<dominio>/api/oauth/microsoft/callback`
  - `http://localhost:5173/api/oauth/microsoft/callback`
- [ ] Permisos delegados de Microsoft Graph: `Mail.Read`, `offline_access`, `openid`, `email`, `User.Read`.
- [ ] Crear un *client secret* y anotar su vencimiento (máx. 24 meses: poner un recordatorio para rotarlo).
- [ ] **NeuralSoft (tadeo.parmigiani@neuralsoft.com)**: muchos tenants no dejan que un usuario apruebe por su cuenta apps de editores no verificados que piden `Mail.Read`. Si al conectar aparece "Se necesita aprobación del administrador", hay que pedirle al administrador de NeuralSoft que dé el consentimiento a la app (o que la apruebe desde el flujo de solicitudes de consentimiento). Conviene preguntarle antes.

## Lo que necesito de vos para la Fase 2

1. Client ID y secret de Google y de Microsoft (por canal seguro, o directamente en el servidor).
2. Dominio, o seguimos con `localhost` hasta tenerlo.
3. Repositorio Git donde subir el código (este entorno es temporal).
