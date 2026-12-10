# AGENTS.md — Smart Hotel IoT Web (`albaM15/cindycomplex-iot`)

## 1. Contexto del Proyecto
Aplicación web SPA en **React 19 + TypeScript + Vite** para residentes y administradores del edificio residencial **Smart Hotel** (3 departamentos: `201`, `301`, `401` + áreas comunes, con N usuarios por departamento).
Trabaja integrada con el repositorio de hardware, infraestructura y backend (`devEddu17x/smart-hotel-iot-project`) desplegado en AWS mediante SAM Nested Stacks.

## 2. Roles y Permisos (RBAC)
- **Administrador (`role: "admin"` / grupo Cognito `admin`)**:
  - Único autorizado para crear, editar y eliminar cuentas de usuarios (`/admin`) y asignarles departamento (`201`, `301`, `401`) y tarjetas RFID.
  - Gestión completa de la base de datos de tarjetas RFID (`/rfid`): agregar, asignar a usuario/dpto., **activar/desactivar** (sincronizado automáticamente con el ESP32) y eliminar.
  - Control de iluminación de **todos los departamentos** (`201`, `301`, `401`) desde Inicio (`/`), además de puerta, cochera y alarma.
  - Acceso al registro de auditoría completo (`/events`): todos los eventos del edificio (puerta, RFID, cochera, luces, alarma y creación/edición/borrado de cuentas y tarjetas) con usuario responsable, hora exacta y visor de fotos de **ESP32-CAM** y **Raspberry Pi (KVS)**.
- **Residente (`role: "resident"`)**:
  - Control de la luz de su departamento asignado, puerta principal, cochera, alarma y cámara en vivo.
  - Vista de **solo lectura** de sus tarjetas RFID asignadas (`/rfid`).
  - Historial filtrado a su propia actividad y departamento (`/events`).

## 3. Stack y Canales de Comunicación con AWS
- **Autenticación (`src/services/cognito.ts`)**:
  - **Amazon Cognito User Pool** (`AllowAdminCreateUserOnly: true`, sin auto-registro público; flujos `ALLOW_USER_SRP_AUTH` y `ALLOW_REFRESH_TOKEN_AUTH`). El `idToken` incluye los claims `role`, `department`, `name` y `cognito:groups`.
  - **Amazon Cognito Identity Pool** (`@aws-sdk/client-cognito-identity`): intercambia el `idToken` por credenciales AWS temporales para abrir el canal MQTT over WSS.
- **Canal HTTPS REST (`src/services/api.ts`)**:
  - Consume Amazon API Gateway HTTP API v2 enviando `Authorization: Bearer <idToken>` con refresco automático de sesión si el token vence o responde `401`.
  - Endpoints utilizados:
    - Control y estado: `GET /state`, `POST /commands/lights` (con `departmentId` opcional para admin), `POST /commands/garage`, `POST /commands/door`, `POST /commands/alarm`.
    - Cámara: `GET /camera/stream`, `GET /camera/snapshots`.
    - Perfil y tiempo real: `GET /me`, `PUT /me`, `POST /iot/attach-policy`.
    - Administración (solo admin): `GET/POST /admin/users`, `PUT/DELETE /admin/users/{userId}`, `POST /rfid-cards`, `PUT/DELETE /rfid-cards/{cardUid}`.
    - Consultas: `GET /rfid-cards`, `GET /events`.
- **Canal Tiempo Real — MQTT over WSS (`src/services/mqtt.ts` + `src/services/sigv4.ts`)**:
  - Invoca `POST /iot/attach-policy` antes de conectar el WebSocket firmado con AWS SigV4 (`iotdevicegateway`).
  - **Modo solo lectura**: se suscribe a `building/<env>/events`, `building/<env>/telemetry` y `building/<env>/camera/status`. Todas las acciones físicas pasan por la API HTTP.
  - Polling HTTP de respaldo automático cuando MQTT no está conectado.
- **Video y Capturas (`src/pages/CameraPage.tsx` + `src/pages/EventsPage.tsx`)**:
  - Video en vivo HLS desde Kinesis Video Streams (`hls.js`) con renovación automática antes de expirar.
  - Galería de capturas de ESP32-CAM y fotos adjuntas por evento (ESP32-CAM + fotograma KVS de Raspberry Pi) con visor lightbox en `EventsPage.tsx`.

## 4. Estructura del Proyecto
```text
src/
├── config.ts                 # Lectura de variables VITE_* y tópicos MQTT por entorno
├── types.ts                  # Tipos compartidos (AuthSession, AdminUser, RfidCard, BuildingEvent, EventPhoto)
├── context/
│   └── AppContext.tsx        # Sesión Cognito + rol (/me), estado en vivo, MQTT WSS y polling de respaldo
├── services/
│   ├── cognito.ts            # Login, parsing de rol/grupos, refresco de idToken y credenciales temporales
│   ├── api.ts                # Cliente HTTP API v2, endpoints admin/RFID y normalizadores de eventos con fotos
│   ├── sigv4.ts              # Firma AWS SigV4 para WebSockets de AWS IoT Core
│   └── mqtt.ts               # Attach IoT policy + conexión MQTT WSS con reconexión automática
├── pages/
│   ├── ControlPage.tsx       # Luces (multi-dpto para admin / propio dpto para residente), puerta, cochera y alarma
│   ├── CameraPage.tsx        # Stream HLS en vivo (KVS) y galería de capturas (S3)
│   ├── AdminUsersPage.tsx    # Panel exclusivo de admin: CRUD de usuarios, dptos (N usuarios) y tarjeta inicial
│   ├── RfidPage.tsx          # Base de datos RFID (CRUD + activar/desactivar para admin; solo lectura para residente)
│   ├── EventsPage.tsx        # Auditoría completa con filtros (incluye Cuentas/Tarjetas y Con foto) y lightbox
│   └── ProfilePage.tsx       # Perfil del usuario (/me) y cierre de sesión
└── components/               # Layout (navegación por rol), LoginView, Sparkline, Toaster, Icons
```

## 5. Variables de Entorno y Despliegue (`dev`)
Archivo local `.env.local` (ignorado por Git; plantilla en `.env.example`):
- `VITE_ENV` (`dev` | `qa` | `prod`)
- `VITE_AWS_REGION` (`us-east-1`)
- `VITE_USER_POOL_ID`, `VITE_USER_POOL_CLIENT_ID`, `VITE_IDENTITY_POOL_ID`
- `VITE_API_URL`, `VITE_IOT_ENDPOINT`

Compilación y publicación en S3 + CloudFront (OAC):
```bash
npm run build
aws s3 sync dist s3://smart-hotel-web-dev-933714557798 --delete --profile smart-hotel --region us-east-1
aws cloudfront create-invalidation --distribution-id E1XPZ6NHFE4QY5 --paths '/*' --profile smart-hotel
```
- URL `dev`: `https://d21qnz83sjm0nq.cloudfront.net`

## 6. Convenciones de Trabajo
- **Ramas**: base principal de integración `dev` (`origin/dev`); crear ramas descriptivas (`feat/...`, `fix/...`, `docs/...`) y abrir PR hacia `dev`.
- **Idioma**: textos de interfaz en español; comentarios y mensajes técnicos internos en código en inglés, concisos y sin relleno.
- **Verificación**: ejecutar siempre `npm run build` (`tsc -b && vite build`) antes de hacer commit o desplegar a S3.
