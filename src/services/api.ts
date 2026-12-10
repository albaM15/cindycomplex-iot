import { config } from '../config';
import type {
  AdminUser,
  AuthSession,
  BuildingEvent,
  CameraSnapshot,
  CameraStreamResponse,
  EventPhoto,
  EventSeverity,
  GarageAction,
  GarageState,
  NormalizedBuildingState,
  RfidCard,
  SystemState,
  UserProfile,
  UserRole,
} from '../types';
import { getFreshIdToken } from './cognito';

export class ApiError extends Error {
  status: number;
  details?: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function friendlyMessage(status: number, serverMsg: string): string {
  switch (status) {
    case 0:
      return 'No hay conexión con el servidor. Revisa tu red e inténtalo de nuevo.';
    case 400:
      return serverMsg || 'La solicitud no es válida. Revisa los datos e inténtalo otra vez.';
    case 401:
      return 'Tu sesión expiró. Inicia sesión nuevamente.';
    case 403:
      return serverMsg.toLowerCase().includes('department')
        ? 'Tu cuenta aún no tiene un departamento asignado.'
        : serverMsg || 'No tienes permiso para realizar esta acción.';
    case 404:
      return serverMsg || 'No encontramos el recurso solicitado.';
    case 408:
      return 'El servidor tardó demasiado en responder.';
    case 409:
      return serverMsg || 'Conflicto con el estado actual.';
    default:
      return status >= 500
        ? 'El servidor no pudo completar la acción. Inténtalo en unos segundos.'
        : serverMsg || `Error inesperado (HTTP ${status}).`;
  }
}

async function send(path: string, token: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), config.requestTimeoutMs);

  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  try {
    return await fetch(`${config.apiUrl}${path}`, {
      ...init,
      headers,
      signal: controller.signal,
    });
  } catch (err) {
    const aborted = err instanceof DOMException && err.name === 'AbortError';
    const status = aborted ? 408 : 0;
    throw new ApiError(friendlyMessage(status, ''), status);
  } finally {
    window.clearTimeout(timer);
  }
}

async function request<T>(
  session: AuthSession,
  path: string,
  init: RequestInit = {},
  onUnauthorized?: () => void
): Promise<T> {
  if (!config.apiUrl) {
    throw new ApiError('VITE_API_URL no está configurado.', 500);
  }

  let token = session.idToken;
  if (session.exp * 1000 - Date.now() < 60_000) {
    token = await getFreshIdToken();
  }

  let response = await send(path, token, init);

  if (response.status === 401) {
    try {
      token = await getFreshIdToken();
      response = await send(path, token, init);
    } catch {
      onUnauthorized?.();
      throw new ApiError(friendlyMessage(401, ''), 401);
    }
  }

  const text = await response.text();
  let data: unknown;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!response.ok) {
    if (response.status === 401) onUnauthorized?.();
    const serverMsg = isObject(data)
      ? String(data.error ?? data.message ?? '')
      : typeof data === 'string'
      ? data
      : '';
    throw new ApiError(friendlyMessage(response.status, serverMsg), response.status, data);
  }

  return data as T;
}

function toBool(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === 1;
  if (typeof value === 'string') {
    const v = value.toLowerCase();
    return v === 'true' || v === 'on' || v === 'open' || v === '1';
  }
  return false;
}

function toLightsMap(value: unknown): Record<string, boolean> {
  if (!isObject(value)) return {};
  const out: Record<string, boolean> = {};
  for (const [dept, on] of Object.entries(value)) out[dept] = toBool(on);
  return out;
}

export function parseGarageState(value: unknown): GarageState {
  const raw = String(value ?? '').toLowerCase();
  if (raw.startsWith('opening') || raw.startsWith('abriendo')) return 'opening';
  if (raw.startsWith('closing') || raw.startsWith('cerrando')) return 'closing';
  if (raw === 'open' || raw === 'abierta') return 'open';
  if (raw === 'closed' || raw === 'cerrada') return 'closed';
  return 'unknown';
}

function parseSystemState(value: unknown): SystemState {
  const raw = String(value ?? '').toUpperCase();
  return raw === 'CLOSED' || raw === 'ACCESS_GRANTED' || raw === 'DOOR_OPEN_OK' || raw === 'ALARM'
    ? raw
    : 'UNKNOWN';
}

export function buildState(
  reported: Json,
  desired: Json,
  department: string,
  updatedAt?: string
): NormalizedBuildingState {
  const lights = toLightsMap(reported.lights);
  const desiredLights = toLightsMap(desired.lights);
  const lightOn = lights[department] ?? false;
  const wanted = desiredLights[department];
  const garageState = parseGarageState(reported.garage);
  const systemState = parseSystemState(reported.state);

  return {
    lightOn,
    lightPending: wanted !== undefined && wanted !== lightOn,
    lights,
    garageState,
    garageMoving: garageState === 'opening' || garageState === 'closing',
    doorOpen: String(reported.door ?? '').toLowerCase() === 'open',
    doorServoOpen: toBool(reported.doorServoOpen),
    alarmActive: toBool(reported.alarm) || systemState === 'ALARM',
    systemState,
    rssi: typeof reported.rssi === 'number' ? reported.rssi : undefined,
    updatedAt,
    desired,
    reported,
  };
}

export function normalizeShadowState(raw: Json, department: string): NormalizedBuildingState {
  const reported = isObject(raw.reported) ? raw.reported : {};
  const desired = isObject(raw.desired) ? raw.desired : {};
  return buildState(reported, desired, department);
}

export function mergeTelemetry(
  prev: NormalizedBuildingState | null,
  telemetry: Json,
  department: string
): NormalizedBuildingState {
  const reported: Json = { ...(prev?.reported ?? {}), ...telemetry };
  const desired: Json = { ...(prev?.desired ?? {}) };
  if (isObject(telemetry.lights) && isObject(desired.lights)) {
    desired.lights = { ...desired.lights, ...telemetry.lights };
  }
  const ts =
    typeof telemetry.ts === 'number'
      ? new Date(telemetry.ts * 1000).toISOString()
      : new Date().toISOString();
  return buildState(reported, desired, department, ts);
}

function snapshotTimeFromKey(key: string): string | undefined {
  const match = /(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z/.exec(key);
  if (!match) return undefined;
  const [, y, mo, d, h, mi, s] = match;
  return `${y}-${mo}-${d}T${h}:${mi}:${s}Z`;
}

function normalizeSnapshots(raw: unknown): CameraSnapshot[] {
  const list = isObject(raw) && Array.isArray(raw.snapshots) ? raw.snapshots : [];
  return list
    .filter(isObject)
    .map((obj, idx): CameraSnapshot | null => {
      const url = typeof obj.url === 'string' ? obj.url : '';
      if (!url) return null;
      const key = typeof obj.key === 'string' ? obj.key : undefined;
      return {
        id: key ? key.replace(/^snapshots\//, '').replace(/\.\w+$/, '') : `snap-${idx}`,
        url,
        key,
        timestamp:
          typeof obj.lastModified === 'string'
            ? obj.lastModified
            : key
            ? snapshotTimeFromKey(key)
            : undefined,
      };
    })
    .filter((x): x is CameraSnapshot => x !== null);
}

function toRfidCard(obj: Json, fallbackDept?: string): RfidCard {
  return {
    cardUid: String(obj.cardUid ?? ''),
    label: String(obj.label ?? '').trim() || 'Sin nombre',
    departmentId: typeof obj.departmentId === 'string' ? obj.departmentId : fallbackDept,
    userId: typeof obj.userId === 'string' ? obj.userId : undefined,
    userName: typeof obj.userName === 'string' ? obj.userName : undefined,
    userEmail: typeof obj.userEmail === 'string' ? obj.userEmail : undefined,
    active: obj.active === undefined ? true : toBool(obj.active),
    createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : undefined,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : undefined,
  };
}

function toAdminUser(obj: Json): AdminUser {
  const rawCards = Array.isArray(obj.cards) ? obj.cards : [];
  return {
    userId: String(obj.userId ?? ''),
    email: String(obj.email ?? ''),
    name: String(obj.name ?? ''),
    departmentId: String(obj.departmentId ?? ''),
    role: obj.role === 'admin' ? 'admin' : 'resident',
    createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : undefined,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : undefined,
    cards: rawCards.filter(isObject).map((c) => toRfidCard(c)),
  };
}

function normalizeRfidCards(raw: unknown): RfidCard[] {
  const list = isObject(raw) && Array.isArray(raw.cards) ? raw.cards : [];
  return list
    .filter(isObject)
    .map((obj) => toRfidCard(obj))
    .filter((card) => card.cardUid)
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

const garageActionText: Record<string, string> = {
  open: 'abrir',
  close: 'cerrar',
  stop: 'detener',
};

function describeEvent(item: Json): { title: string; message: string; severity: EventSeverity } {
  const type = String(item.eventType ?? 'EVENT').toUpperCase();
  const dept = typeof item.departmentId === 'string' ? item.departmentId : '';
  const deptText = dept && dept !== 'common' && dept !== 'unknown' && dept !== 'admin' ? ` · Dpto. ${dept}` : '';
  const actor =
    (typeof item.actorName === 'string' && item.actorName) ||
    (typeof item.residentName === 'string' && item.residentName) ||
    (typeof item.actorEmail === 'string' && item.actorEmail) ||
    '';

  switch (type) {
    case 'RFID_ACCESS': {
      const allowed = toBool(item.allowed);
      const uid = typeof item.cardUid === 'string' ? item.cardUid : '';
      return allowed
        ? {
            title: 'Acceso con tarjeta RFID',
            message: `${actor ? `${actor} abrió la puerta` : 'Ingreso autorizado'}${deptText}${uid ? ` (${uid})` : ''}`,
            severity: 'info',
          }
        : {
            title: 'Acceso denegado (RFID)',
            message: `Tarjeta no autorizada o inactiva${uid ? ` (${uid})` : ''}`,
            severity: 'critical',
          };
    }
    case 'LIGHT_CMD':
    case 'LIGHT_LOCAL':
      return {
        title: 'Iluminación',
        message: `${actor ? `${actor} ` : ''}${toBool(item.state) ? 'encendió' : 'apagó'} la luz${deptText}`,
        severity: 'info',
      };
    case 'GARAGE_CMD':
    case 'GARAGE_LOCAL': {
      const action = String(item.action ?? '');
      return {
        title: 'Cochera',
        message: `${actor ? `${actor} envió orden para ` : 'Orden para '}${garageActionText[action] ?? action} la cochera${deptText}`,
        severity: action === 'stop' ? 'warning' : 'info',
      };
    }
    case 'DOOR_CMD':
    case 'DOOR_LOCAL':
      return {
        title: 'Puerta principal',
        message: `${actor ? `${actor} abrió` : 'Apertura remota de'} la puerta principal${deptText}`,
        severity: 'info',
      };
    case 'ALARM_CMD':
      return {
        title: 'Alarma silenciada',
        message: `${actor ? `${actor} silenció` : 'Se silenció'} la alarma desde la app`,
        severity: 'warning',
      };
    case 'DOOR_FORCED':
      return {
        title: 'Puerta forzada',
        message: 'Se abrió la puerta principal sin autorización',
        severity: 'critical',
      };
    case 'ALARM_CLEARED':
      return { title: 'Alarma desactivada', message: 'El edificio volvió a la normalidad', severity: 'info' };
    case 'USER_CREATED': {
      const targetName = typeof item.targetUserName === 'string' ? item.targetUserName : '';
      const targetEmail = typeof item.targetUserEmail === 'string' ? item.targetUserEmail : '';
      const targetRole = item.targetRole === 'admin' ? 'administrador' : 'residente';
      const uid = typeof item.cardUid === 'string' ? item.cardUid : '';
      return {
        title: 'Cuenta creada',
        message: `${actor || 'Admin'} creó la cuenta de ${targetName || targetEmail} (${targetRole})${deptText}${
          uid ? ` · Tarjeta ${uid}` : ''
        }`,
        severity: 'info',
      };
    }
    case 'USER_UPDATED': {
      const targetName = typeof item.targetUserName === 'string' ? item.targetUserName : '';
      const targetEmail = typeof item.targetUserEmail === 'string' ? item.targetUserEmail : '';
      return {
        title: 'Cuenta actualizada',
        message: `${actor || 'Admin'} actualizó a ${targetName || targetEmail}${deptText}`,
        severity: 'info',
      };
    }
    case 'USER_DELETED': {
      const targetName = typeof item.targetUserName === 'string' ? item.targetUserName : '';
      const targetEmail = typeof item.targetUserEmail === 'string' ? item.targetUserEmail : '';
      return {
        title: 'Cuenta eliminada',
        message: `${actor || 'Admin'} eliminó la cuenta de ${targetName || targetEmail}${deptText}`,
        severity: 'warning',
      };
    }
    case 'RFID_CARD_CREATED': {
      const uid = typeof item.cardUid === 'string' ? item.cardUid : '';
      const targetName = typeof item.targetUserName === 'string' ? item.targetUserName : '';
      return {
        title: 'Tarjeta RFID registrada',
        message: `${actor || 'Admin'} registró la tarjeta ${uid}${targetName ? ` para ${targetName}` : ''}${deptText}`,
        severity: 'info',
      };
    }
    case 'RFID_CARD_UPDATED': {
      const uid = typeof item.cardUid === 'string' ? item.cardUid : '';
      const active = toBool(item.active);
      return {
        title: active ? 'Tarjeta RFID activada' : 'Tarjeta RFID desactivada',
        message: `${actor || 'Admin'} ${active ? 'activó' : 'desactivó'} la tarjeta ${uid}${deptText}`,
        severity: active ? 'info' : 'warning',
      };
    }
    case 'RFID_CARD_DELETED': {
      const uid = typeof item.cardUid === 'string' ? item.cardUid : '';
      return {
        title: 'Tarjeta RFID eliminada',
        message: `${actor || 'Admin'} eliminó la tarjeta ${uid}${deptText}`,
        severity: 'warning',
      };
    }
    default:
      return {
        title: type.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()),
        message: typeof item.message === 'string' ? item.message : 'Actividad registrada',
        severity: type.includes('ALARM') || type.includes('FORCED') ? 'critical' : 'info',
      };
  }
}

function normalizeEventPhotos(item: Json): EventPhoto[] {
  const list = Array.isArray(item.photos) ? item.photos : [];
  const photos: EventPhoto[] = [];
  for (const raw of list) {
    if (!isObject(raw)) continue;
    const url = typeof raw.url === 'string' ? raw.url : '';
    if (!url) continue;
    photos.push({
      camera: raw.camera === 'rpi' ? 'rpi' : 'esp32',
      label: typeof raw.label === 'string' ? raw.label : raw.camera === 'rpi' ? 'Cámara entrada (RPi)' : 'ESP32-CAM',
      key: typeof raw.key === 'string' ? raw.key : '',
      url,
    });
  }
  return photos;
}

export function normalizeEventItem(
  item: Json,
  source: 'http' | 'mqtt',
  receivedAt?: string
): BuildingEvent {
  const type = String(item.eventType ?? 'EVENT').toUpperCase();
  const timestamp =
    typeof item.timestamp === 'string' && item.timestamp
      ? item.timestamp
      : receivedAt ?? new Date().toISOString();
  const { title, message, severity } = describeEvent(item);
  const photos = normalizeEventPhotos(item);

  return {
    id: `${source}:${type}:${timestamp}:${String(item.eventId ?? item.cardUid ?? item.action ?? '')}`,
    eventId: typeof item.eventId === 'string' ? item.eventId : undefined,
    type,
    title,
    message,
    timestamp,
    departmentId: typeof item.departmentId === 'string' ? item.departmentId : undefined,
    severity,
    source,
    origin: typeof item.source === 'string' ? item.source : undefined,
    cardUid: typeof item.cardUid === 'string' ? item.cardUid : undefined,
    cardLabel: typeof item.cardLabel === 'string' ? item.cardLabel : undefined,
    allowed: item.allowed === undefined ? undefined : toBool(item.allowed),
    actorName:
      (typeof item.actorName === 'string' && item.actorName) ||
      (typeof item.residentName === 'string' && item.residentName) ||
      undefined,
    actorEmail: typeof item.actorEmail === 'string' ? item.actorEmail : undefined,
    actorRole: typeof item.actorRole === 'string' ? item.actorRole : undefined,
    userId: typeof item.userId === 'string' ? item.userId : undefined,
    photos: photos.length > 0 ? photos : undefined,
    esp32PhotoUrl: typeof item.esp32PhotoUrl === 'string' ? item.esp32PhotoUrl : undefined,
    kvsPhotoUrl: typeof item.kvsPhotoUrl === 'string' ? item.kvsPhotoUrl : undefined,
  };
}

function normalizeEvents(raw: unknown): BuildingEvent[] {
  const list = isObject(raw) && Array.isArray(raw.events) ? raw.events : [];
  return list.filter(isObject).map((item) => normalizeEventItem(item, 'http'));
}

export function mergeEvents(live: BuildingEvent[], stored: BuildingEvent[], limit = 60): BuildingEvent[] {
  const byId = new Map<string, BuildingEvent>();
  for (const evt of stored) byId.set(evt.id, evt);

  for (const evt of live) {
    const t = new Date(evt.timestamp).getTime();
    const duplicate = stored.some(
      (s) =>
        s.type === evt.type &&
        s.cardUid === evt.cardUid &&
        Math.abs(new Date(s.timestamp).getTime() - t) < 8000
    );
    if (!duplicate) byId.set(evt.id, evt);
  }

  return Array.from(byId.values())
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, limit);
}

function toProfile(data: Json, session: AuthSession): UserProfile {
  const profile = isObject(data.profile) ? data.profile : data;
  const isAdmin =
    data.isAdmin === true ||
    data.role === 'admin' ||
    profile.role === 'admin' ||
    session.isAdmin;
  return {
    name:
      (typeof data.name === 'string' && data.name) ||
      (typeof profile.name === 'string' ? profile.name : ''),
    email:
      typeof data.email === 'string'
        ? data.email
        : typeof profile.email === 'string'
        ? profile.email
        : session.email,
    departmentId: String(data.departmentId ?? profile.departmentId ?? session.department ?? ''),
    role: isAdmin ? 'admin' : 'resident',
    isAdmin,
    userId: typeof data.userId === 'string' ? data.userId : session.sub,
    updatedAt: typeof profile.updatedAt === 'string' ? profile.updatedAt : undefined,
  };
}

export function createApiClient(session: AuthSession, onUnauthorized?: () => void) {
  const call = <T,>(path: string, init?: RequestInit) =>
    request<T>(session, path, init, onUnauthorized);
  const post = (path: string, body: unknown) =>
    call<Json>(path, { method: 'POST', body: JSON.stringify(body) });

  return {
    async getState(): Promise<NormalizedBuildingState> {
      const raw = await call<Json>('/state');
      return normalizeShadowState(isObject(raw) ? raw : {}, session.department);
    },

    async setLights(state: boolean, departmentId?: string): Promise<void> {
      await post('/commands/lights', departmentId ? { state, departmentId } : { state });
    },

    async sendGarageCommand(action: GarageAction): Promise<void> {
      await post('/commands/garage', { action });
    },

    async openMainDoor(): Promise<void> {
      await post('/commands/door', { action: 'open' });
    },

    async silenceAlarm(): Promise<void> {
      await post('/commands/alarm', { action: 'silence' });
    },

    async getCameraStream(): Promise<CameraStreamResponse> {
      const data = await call<Json>('/camera/stream');
      const hlsUrl = typeof data?.hlsUrl === 'string' ? data.hlsUrl : '';
      if (!hlsUrl) throw new ApiError('La cámara no está transmitiendo en este momento.', 404);
      return { hlsUrl, expiresIn: 300, fetchedAt: Date.now() };
    },

    async getCameraSnapshots(): Promise<CameraSnapshot[]> {
      return normalizeSnapshots(await call<unknown>('/camera/snapshots'));
    },

    async getMe(): Promise<UserProfile> {
      const data = await call<Json>('/me');
      return toProfile(isObject(data) ? data : {}, session);
    },

    async updateMe(name: string): Promise<UserProfile> {
      const data = await call<Json>('/me', {
        method: 'PUT',
        body: JSON.stringify({ name: name.trim() }),
      });
      return toProfile(isObject(data) ? data : {}, session);
    },

    async getRfidCards(): Promise<RfidCard[]> {
      return normalizeRfidCards(await call<unknown>('/rfid-cards'));
    },

    async createRfidCard(payload: {
      cardUid: string;
      label: string;
      departmentId: string;
      userId?: string;
      active?: boolean;
    }): Promise<RfidCard> {
      const uid = payload.cardUid.trim().toUpperCase().replace(/[\s:-]+/g, '');
      const data = await post('/rfid-cards', {
        cardUid: uid,
        label: payload.label.trim(),
        departmentId: payload.departmentId,
        userId: payload.userId || undefined,
        active: payload.active ?? true,
      });
      return toRfidCard(isObject(data) ? data : { cardUid: uid, label: payload.label }, payload.departmentId);
    },

    async updateRfidCard(
      cardUid: string,
      payload: { active?: boolean; label?: string; departmentId?: string; userId?: string | null }
    ): Promise<RfidCard> {
      const data = await call<Json>(`/rfid-cards/${encodeURIComponent(cardUid)}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      return toRfidCard(isObject(data) ? data : { cardUid });
    },

    async deleteRfidCard(cardUid: string): Promise<void> {
      await call(`/rfid-cards/${encodeURIComponent(cardUid)}`, { method: 'DELETE' });
    },

    async getAdminUsers(): Promise<AdminUser[]> {
      const raw = await call<Json>('/admin/users');
      const list = Array.isArray(raw?.users) ? raw.users : [];
      return list.filter(isObject).map(toAdminUser);
    },

    async createAdminUser(payload: {
      email: string;
      name: string;
      password: string;
      departmentId: string;
      role: UserRole;
      cardUid?: string;
      cardLabel?: string;
    }): Promise<AdminUser> {
      const data = await post('/admin/users', payload);
      return toAdminUser(isObject(data) ? data : {});
    },

    async updateAdminUser(
      userId: string,
      payload: { name: string; departmentId: string; role: UserRole }
    ): Promise<AdminUser> {
      const data = await call<Json>(`/admin/users/${encodeURIComponent(userId)}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      return toAdminUser(isObject(data) ? data : {});
    },

    async deleteAdminUser(userId: string): Promise<void> {
      await call(`/admin/users/${encodeURIComponent(userId)}`, { method: 'DELETE' });
    },

    async getEvents(limit = 100): Promise<BuildingEvent[]> {
      return normalizeEvents(await call<unknown>(`/events?limit=${limit}`));
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
