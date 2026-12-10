# Control Horario Laboral (Paquete de Producción)

Listo para desplegar sin Docker ni servidor dedicado sobre **Render** (o **Railway**) + **PostgreSQL gestionado** (Neon / Supabase) en la Unión Europea.

## Pasos para desplegar en producción (10 minutos)

### 1. Crear la base de datos PostgreSQL en la UE
1. Crea una cuenta gratuita en [Neon.tech](https://neon.tech) o [Supabase.com](https://supabase.com).
2. Crea un proyecto nuevo seleccionando región **Europe (Frankfurt)**.
3. Copia la cadena de conexión **PostgreSQL Connection String** (`postgresql://...`).

### 2. Subir el código a GitHub
1. Crea un repositorio **privado** en GitHub y sube el contenido de esta carpeta.

### 3. Desplegar el servidor Node.js en Render (o Railway)
1. Entra en [Render.com](https://render.com) -> **New +** -> **Web Service** y conecta tu repositorio privado.
2. Render detectará automáticamente el archivo `render.yaml` incluido (región **Frankfurt**, compilación TypeScript y arranque).
3. En la pestaña **Environment Variables**, añade:
   - `DATABASE_URL`: Pega la URL de PostgreSQL del Paso 1.
   - `INITIAL_ADMIN_EMAIL`: Tu correo de administrador (ej. `rrhh@tuempresa.es`).
   - `INITIAL_ADMIN_PASSWORD`: Una contraseña segura para tu primer acceso.
   - `TZ`: `Europe/Madrid`
4. Pulsa **Deploy**. Al arrancar por primera vez, creará las tablas y tu usuario Administrador automáticamente.

### 4. Instalación como App en los móviles de los 100 trabajadores
1. Abre la URL HTTPS generada por Render (ej. `https://control-horario.onrender.com`) desde Safari (iPhone) o Chrome (Android).
2. Pulsa **Compartir -> Añadir a pantalla de inicio** (iOS) o **Instalar aplicación** (Android).
