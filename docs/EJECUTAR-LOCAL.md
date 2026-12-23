# Correr el proyecto

Hay dos formas:

- **A. Sin instalar nada: GitHub Codespaces.** Corre en una máquina de GitHub y se usa desde el navegador. Sirve en una PC sin permisos de administrador.
- **B. En tu computadora.** Hay que instalar Node.js y PostgreSQL.

## A. GitHub Codespaces (desde el navegador)

1. Entrá a https://github.com/TadeoParmigiani/neumails con tu cuenta de GitHub.
2. Elegí la rama en el selector de arriba a la izquierda (mientras la Fase 2 no esté en `main`: `claude/fase-2-cuentas`).
3. Botón verde **Code** → pestaña **Codespaces** → **Create codespace on …**.
4. Esperá unos minutos la primera vez. Se abre un editor (VS Code) en el navegador y se prepara todo solo: Node, PostgreSQL, la base de datos, un usuario de prueba y correos de ejemplo.
5. Cuando la terminal de abajo muestre `[api]`, `[worker]` y `[web]`, se abre la app en otra pestaña. Si no se abre, andá a la pestaña **PORTS**, buscá el puerto **5173** y tocá el ícono del globo.
6. Entrá con **demo@demo.local** / **demo-demo-1234**.

Notas:

- El puerto es privado: solo lo abre quien inició sesión en GitHub con tu cuenta.
- El Codespace se apaga solo tras 30 minutos sin uso. Para volver: https://github.com/codespaces → abrir el mismo Codespace (la terminal arranca la app sola). Si no arranca: `bash .devcontainer/start.sh`.
- Las cuentas personales de GitHub tienen horas gratis por mes (a la fecha, 120 "core-hours": unas 60 h con la máquina de 2 núcleos). Cuando no lo uses, borralo desde https://github.com/codespaces.
- Si la red de tu trabajo bloquea `github.dev`, esta opción no va a cargar.
- Para conectar cuentas reales desde un Codespace, registrá también su dirección de retorno en Google y Microsoft: `https://<nombre-del-codespace>-5173.app.github.dev/oauth/callback/google` (y `/microsoft`). El nombre se ve en la barra de direcciones de la app. Las credenciales se cargan en el `.env` del Codespace; después corré `bash .devcontainer/start.sh` de nuevo.

## B. En tu computadora

Funciona en Windows, macOS y Linux. Se hace una sola vez (pasos 1 a 5); después alcanza con el paso 6.

### 1. Instalar lo necesario

- **Node.js 22.22 o más nuevo**: instalá la versión **LTS** de https://nodejs.org (instala encima de la anterior). Para comprobarlo, en una terminal nueva: `node -v`.
- **PostgreSQL 16**: https://www.postgresql.org/download/. En Windows, el instalador pide una contraseña para el usuario `postgres`: anotala. Incluye `psql` y pgAdmin.
- **Git**: https://git-scm.com.

### 2. Bajar el código

> **Windows: no lo pongas dentro de OneDrive** (por ejemplo `Documentos` o `Escritorio` cuando están sincronizados). OneDrive bloquea los miles de archivos de `node_modules` mientras los sube y `npm install` falla con `EPERM`. Usá una carpeta fuera, como `C:\dev`:
>
> ```powershell
> mkdir C:\dev; cd C:\dev
> ```

```bash
git clone https://github.com/TadeoParmigiani/neumails.git
cd neumails
npm install
```

### 3. Crear la base de datos

Abrí `psql` con el usuario `postgres`. En Windows: menú Inicio → "SQL Shell (psql)" y Enter en todo hasta que pida la contraseña. En macOS o Linux: `psql -U postgres`. Pegá esto:

```sql
create role organizador login password 'dev';
create database organizador owner organizador;
create database organizador_test owner organizador;
```

Salí con `\q`.

### 4. Configurar

Copiá el archivo de ejemplo de configuración. Windows (PowerShell):

```powershell
Copy-Item .env.example .env
```

macOS o Linux:

```bash
cp .env.example .env
```

Los valores de `.env` ya sirven para desarrollo. Si en el paso 3 usaste otra contraseña, cambiala en `DATABASE_URL` y `TEST_DATABASE_URL`.

Generá la clave maestra de desarrollo (cifra los tokens de las cuentas):

```bash
npm run gen-key -w server -- dev-master.key
```

Prepará la base y creá tu usuario Administrador (te pide email, nombre y contraseña de 12 o más caracteres; la contraseña se ve al escribirla):

```bash
npm run migrate
```

```bash
npm run create-admin
```

### 5. (Opcional) Datos de demostración

Para ver la interfaz con correos de ejemplo sin haber conectado una cuenta real:

```bash
npm run seed-demo -- tu@email.com
```

Usá el mismo email del Administrador. Se borra desde **Mis cuentas → Eliminar**.

### 6. Arrancar

Todo junto en una sola terminal:

```bash
npm run dev
```

O, si preferís ver cada proceso por separado, **tres terminales** en la carpeta `neumails`:

API:

```bash
npm run dev:api
```

Worker (sincroniza los correos):

```bash
npm run dev:worker
```

Frontend:

```bash
npm run dev:web
```

Entrá a **http://localhost:5173** y logueate. Para frenar todo, `Ctrl+C` en cada terminal.

### 7. Conectar tus cuentas de correo reales

Hace falta la Fase 0 (`docs/FASE0.md`): crear las credenciales en Google Cloud y Microsoft Entra, con `http://localhost:5173/oauth/callback/google` y `http://localhost:5173/oauth/callback/microsoft` como direcciones de retorno. Copiá los valores en `.env`:

```
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
MICROSOFT_CLIENT_ID=...
MICROSOFT_CLIENT_SECRET=...
```

Reiniciá la API y el worker. En **Mis cuentas** se habilitan los botones de conectar. Mandate un correo: aparece en el Dashboard en 1 o 2 minutos (o al tocar "Sincronizar ahora").

## Probar invitaciones sin correo saliente

Sin SMTP configurado, al invitar a alguien el enlace aparece en pantalla para copiarlo. Abrilo en una ventana de incógnito para crear la segunda cuenta.

## Tests

```bash
npm test
```

Usan la base `organizador_test`, que se borra y se recrea en cada corrida.

## Problemas comunes

- **`EBADENGINE Unsupported engine` / `required: { node: '>=22.22.0' }`**: tu Node es viejo. Instalá la LTS de nodejs.org, cerrá y abrí la terminal, y repetí `npm install`.
- **`EPERM: operation not permitted, rmdir ... node_modules`** (Windows): la carpeta está en OneDrive o un antivirus/editor tiene archivos abiertos. Mové el proyecto fuera de OneDrive, borrá `node_modules` y repetí `npm install`.

- **`password authentication failed` / `ECONNREFUSED 5432`**: PostgreSQL no está corriendo o la contraseña de `DATABASE_URL` no coincide.
- **`ENOENT ... dev-master.key`**: falta el paso de `gen-key`.
- **El frontend muestra errores 500 o "proxy error"**: la API no está corriendo (terminal 1).
- **Los botones de conectar están grises**: faltan las credenciales del paso 7, o no reiniciaste la API después de cargarlas.
