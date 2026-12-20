# Correr el proyecto en tu computadora

Funciona en Windows, macOS y Linux. Se hace una sola vez (pasos 1 a 5); después alcanza con el paso 6.

## 1. Instalar lo necesario

- **Node.js 22.22 o más nuevo**: instalá la versión **LTS** de https://nodejs.org (instala encima de la anterior). Para comprobarlo, en una terminal nueva: `node -v`.
- **PostgreSQL 16**: https://www.postgresql.org/download/. En Windows, el instalador pide una contraseña para el usuario `postgres`: anotala. Incluye `psql` y pgAdmin.
- **Git**: https://git-scm.com.

## 2. Bajar el código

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

## 3. Crear la base de datos

Abrí `psql` con el usuario `postgres`. En Windows: menú Inicio → "SQL Shell (psql)" y Enter en todo hasta que pida la contraseña. En macOS o Linux: `psql -U postgres`. Pegá esto:

```sql
create role organizador login password 'dev';
create database organizador owner organizador;
create database organizador_test owner organizador;
```

Salí con `\q`.

## 4. Configurar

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

## 5. (Opcional) Datos de demostración

Para ver la interfaz con correos de ejemplo sin haber conectado una cuenta real:

```bash
npm run seed-demo -- tu@email.com
```

Usá el mismo email del Administrador. Se borra desde **Mis cuentas → Eliminar**.

## 6. Arrancar

Abrí **tres terminales** en la carpeta `neumails`, una para cada proceso.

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

## 7. Conectar tus cuentas de correo reales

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
