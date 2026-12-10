# AGENTS.md — Smart Hotel IoT Web (`albaM15/cindycomplex-iot`)

## 1. Contexto del Proyecto
Aplicación web SPA en **React 19 + TypeScript + Vite** para residentes del edificio residencial **Smart Hotel** (3 departamentos: `201`, `301`, `401` + áreas comunes).
Trabaja integrada con el repositorio de hardware, infraestructura y backend (`devEddu17x/smart-hotel-iot-project`) desplegado en AWS mediante SAM Nested Stacks.

## 2. Stack y Canales de Comunicación con AWS
- **Autenticación (`src/services/cognito.ts`)**:
  - **Amazon Cognito User Pool** (`amazon-cognito-identity-js`, flujos `ALLOW_USER_SRP_AUTH` y `ALLOW_REFRESH_TOKEN_AUTH`, soporte `NEW_PASSWORD_REQUIRED`). El `idToken` incluye el claim `department` inyectado por el trigger `PreTokenGeneration`.
  - **Amazon Cognito Identity Pool** (`@aws-sdk/client-cognito-identity`): intercambia el `idToken` por credenciales AWS temporales para abrir el canal MQTT over WSS.
- **Canal HTTPS REST (`src/services/api.ts`)**:
  - Consume Amazon API Gateway HTTP API v2 enviando `Authorization: Bearer <idToken>` con refresco automático de sesión si el token vence o responde `401`.
  - Endpoints utilizados: `GET /state`, `POST /commands/lights`, `POST /commands/garage` (manejo de `409 Conflict` si está en movimiento), `POST /commands/door`, `POST /commands/alarm`, `GET /camera/stream`, `GET /camera/snapshots`, `GET /me`, `PUT /me`, `GET/POST/DELETE /rfid-cards`, `GET /events` y `POST /iot/attach-policy`.
- **Canal Tiempo Real — MQTT over WSS (`src/services/mqtt.ts` + `src/services/sigv4.ts`)**:
  - **Paso obligatorio antes de conectar**: invocar `POST /iot/attach-policy` con el `idToken` para asociar `MobileIoTPolicy` al `IdentityId` del usuario en AWS IoT Core (sin esto, AWS cierra el WebSocket al conectar).
  - Firma la URL `wss://<iot-endpoint>:443/mqtt` con **AWS SigV4** (`AWS4-HMAC-SHA256`, servicio `iotdevicegateway`, `X-Amz-Security-Token` anexado después de firmar) usando Web Crypto API.
  - **Modo solo lectura**: se suscribe a `building/<env>/events`, `building/<env>/telemetry` y `building/<env>/camera/status`. **Nunca publica comandos por MQTT**; todas las acciones físicas pasan por la API HTTP.
  - Si el canal MQTT no está conectado, `AppContext.tsx` activa polling HTTP de respaldo (`GET /state` cada 10 s y `GET /events` cada 30 s).
- **Video y Capturas (`src/pages/CameraPage.tsx`)**:
  - Video en vivo desde Amazon Kinesis Video Streams (`.m3u8`) reproducido con `hls.js`, con renovación automática 15 s antes de los 300 s de expiración.
  - Galería de las últimas 20 capturas JPEG de la ESP32-CAM obtenidas mediante *Presigned URLs* de S3 (300 s).

## 3. Estructura del Proyecto
```text
src/
├── config.ts                 # Lectura de variables VITE_* y tópicos MQTT por entorno
├── types.ts                  # Tipos compartidos (AuthSession, NormalizedBuildingState, etc.)
├── context/
│   └── AppContext.tsx        # Sesión Cognito, estado en vivo, MQTT WSS y polling de respaldo
├── services/
│   ├── cognito.ts            # Login, refresco de idToken y credenciales temporales Identity Pool
│   ├── api.ts                # Cliente HTTP API v2 y normalizadores de Shadow/telemetría/eventos
│   ├── sigv4.ts              # Firma AWS SigV4 para WebSockets de AWS IoT Core
│   └── mqtt.ts               # Attach IoT policy + conexión MQTT WSS con reconexión automática
├── pages/
│   ├── ControlPage.tsx       # Luces del departamento, puerta, cochera, alarma y telemetría
│   ├── CameraPage.tsx        # Stream HLS en vivo (KVS) y galería de capturas (S3)
│   ├── EventsPage.tsx        # Historial unificado (DynamoDB + eventos MQTT en vivo)
│   ├── RfidPage.tsx          # Gestión de tarjetas RFID del departamento
│   └── ProfilePage.tsx       # Perfil del residente (/me) y cierre de sesión
└── components/               # Layout, LoginView, Sparkline, Toaster, Icons
```

## 4. Variables de Entorno y Despliegue (`dev`)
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

## 5. Convenciones de Trabajo
- **Ramas**: base principal de integración `dev` (`origin/dev`); crear ramas descriptivas (`feat/...`, `fix/...`, `docs/...`) y abrir PR hacia `dev`.
- **Idioma**: textos de interfaz orientados al residente en español; comentarios y mensajes técnicos internos en código en inglés, concisos y sin relleno.
- **Verificación**: ejecutar siempre `npm run build` (`tsc -b && vite build`) antes de hacer commit o desplegar a S3.
