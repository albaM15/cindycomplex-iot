import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useToast } from '../components/Toaster';
import { config, mqttTopics } from '../config';
import {
  buildState,
  createApiClient,
  mergeEvents,
  mergeTelemetry,
  normalizeEventItem,
  parseGarageState,
  type ApiClient,
} from '../services/api';
import { getExistingCognitoSession, signOutCognito } from '../services/cognito';
import { connectAwsIoTMqtt } from '../services/mqtt';
import type {
  AuthSession,
  BuildingEvent,
  CameraStatus,
  GarageState,
  MqttConnectionState,
  NormalizedBuildingState,
  TelemetrySample,
} from '../types';

interface AppContextValue {
  session: AuthSession | null;
  authLoading: boolean;
  api: ApiClient | null;
  buildingState: NormalizedBuildingState | null;
  stateLoading: boolean;
  stateError: string;
  setOptimisticLight: (on: boolean, departmentId?: string) => void;
  refreshBuildingState: () => Promise<void>;
  mqttState: MqttConnectionState;
  mqttDetail: string;
  events: BuildingEvent[];
  eventsLoading: boolean;
  eventsError: string;
  refreshEvents: () => Promise<void>;
  telemetry: TelemetrySample[];
  lastTelemetryAt: number | null;
  deviceOnline: boolean;
  cameraStatus: CameraStatus | null;
  loginWithSession: (session: AuthSession) => void;
  logout: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

const MAX_SAMPLES = 40;
const MAX_LIVE_EVENTS = 40;

const garageToast: Partial<Record<GarageState, string>> = {
  open: 'La cochera terminó de abrirse',
  closed: 'La cochera terminó de cerrarse',
};

export function AppProvider({ children }: { children: ReactNode }) {
  const toast = useToast();

  const [session, setSession] = useState<AuthSession | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  const [buildingState, setBuildingState] = useState<NormalizedBuildingState | null>(null);
  const [stateLoading, setStateLoading] = useState(false);
  const [stateError, setStateError] = useState('');

  const [mqttState, setMqttState] = useState<MqttConnectionState>('disconnected');
  const [mqttDetail, setMqttDetail] = useState('');

  const [liveEvents, setLiveEvents] = useState<BuildingEvent[]>([]);
  const [storedEvents, setStoredEvents] = useState<BuildingEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [eventsError, setEventsError] = useState('');

  const [telemetry, setTelemetry] = useState<TelemetrySample[]>([]);
  const [lastTelemetryAt, setLastTelemetryAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [cameraStatus, setCameraStatus] = useState<CameraStatus | null>(null);

  const garageRef = useRef<GarageState | null>(null);
  const toastRef = useRef(toast);
  toastRef.current = toast;

  useEffect(() => {
    let active = true;
    getExistingCognitoSession()
      .then((existing) => {
        if (active && existing) setSession(existing);
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const logout = useCallback(() => {
    signOutCognito();
    setSession(null);
  }, []);

  const handleUnauthorized = useCallback(() => {
    toastRef.current.warning('Tu sesión expiró', {
      description: 'Inicia sesión nuevamente para continuar.',
    });
    signOutCognito();
    setSession(null);
  }, []);

  const api = useMemo(
    () => (session ? createApiClient(session, handleUnauthorized) : null),
    [session, handleUnauthorized]
  );

  // Sync role, department, and name from /me on sign-in
  useEffect(() => {
    if (!api || !session) return;
    let cancelled = false;
    api
      .getMe()
      .then((me) => {
        if (cancelled) return;
        const nextDept = me.departmentId || session.department;
        const nextAdmin = Boolean(me.isAdmin || session.isAdmin);
        const nextRole = nextAdmin ? 'admin' : 'resident';
        const nextName = me.name || session.name;
        if (
          nextDept !== session.department ||
          nextAdmin !== session.isAdmin ||
          nextName !== session.name
        ) {
          setSession((prev) =>
            prev
              ? {
                  ...prev,
                  department: nextDept,
                  role: nextRole,
                  isAdmin: nextAdmin,
                  name: nextName,
                }
              : prev
          );
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [api, session?.sub]);

  const refreshBuildingState = useCallback(async () => {
    if (!api || !session) return;
    setStateLoading(true);
    try {
      const next = await api.getState();
      setBuildingState((prev) =>
        prev
          ? buildState(
              { ...prev.reported, ...next.reported },
              next.desired,
              session.department,
              prev.updatedAt
            )
          : next
      );
      garageRef.current = next.garageState;
      setStateError('');
    } catch (err) {
      setStateError(err instanceof Error ? err.message : 'No pudimos leer el estado del edificio.');
    } finally {
      setStateLoading(false);
    }
  }, [api, session]);

  const refreshEvents = useCallback(async () => {
    if (!api) return;
    setEventsLoading(true);
    try {
      const list = await api.getEvents();
      setStoredEvents(list);
      setEventsError('');
    } catch (err) {
      setEventsError(err instanceof Error ? err.message : 'No pudimos cargar la actividad.');
    } finally {
      setEventsLoading(false);
    }
  }, [api]);

  const setOptimisticLight = useCallback(
    (on: boolean, targetDepartment?: string) => {
      if (!session) return;
      const dept = targetDepartment || session.department;
      if (!dept) return;
      setBuildingState((prev) => {
        if (!prev) return prev;
        const lights = { ...prev.lights, [dept]: on };
        const desiredLights =
          typeof prev.desired.lights === 'object' && prev.desired.lights !== null
            ? (prev.desired.lights as Record<string, unknown>)
            : {};
        return {
          ...prev,
          lightOn: dept === session.department ? on : prev.lightOn,
          lightPending: dept === session.department ? true : prev.lightPending,
          lights,
          desired: { ...prev.desired, lights: { ...desiredLights, [dept]: on } },
        };
      });
    },
    [session]
  );

  // Hydrate on sign-in
  useEffect(() => {
    if (!api || !session) {
      setBuildingState(null);
      setLiveEvents([]);
      setStoredEvents([]);
      setTelemetry([]);
      setLastTelemetryAt(null);
      setCameraStatus(null);
      setStateError('');
      setEventsError('');
      garageRef.current = null;
      return;
    }
    void refreshBuildingState();
    void refreshEvents();
  }, [api, session, refreshBuildingState, refreshEvents]);

  // Clock used to detect when the controller stops sending telemetry
  useEffect(() => {
    if (!session) return;
    const id = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, [session]);

  // Fallback polling while the realtime channel is not available
  useEffect(() => {
    if (!api || mqttState === 'connected') return;
    const stateTimer = window.setInterval(() => void refreshBuildingState(), config.statePollMs);
    const eventsTimer = window.setInterval(() => void refreshEvents(), config.statePollMs * 3);
    return () => {
      window.clearInterval(stateTimer);
      window.clearInterval(eventsTimer);
    };
  }, [api, mqttState, refreshBuildingState, refreshEvents]);

  // Realtime MQTT over WSS
  useEffect(() => {
    if (!session) {
      setMqttState('disconnected');
      setMqttDetail('');
      return;
    }

    const department = session.department;

    const handleTelemetry = (payload: Record<string, unknown>) => {
      const at = Date.now();
      setLastTelemetryAt(at);
      setNow(at);
      setTelemetry((prev) =>
        [...prev, { at, rssi: typeof payload.rssi === 'number' ? payload.rssi : undefined }].slice(
          -MAX_SAMPLES
        )
      );
      setBuildingState((prev) => mergeTelemetry(prev, payload, department));

      if (payload.garage !== undefined) {
        const garage = parseGarageState(payload.garage);
        const prev = garageRef.current;
        if (prev && prev !== garage && (prev === 'opening' || prev === 'closing')) {
          const message = garageToast[garage];
          if (message) toastRef.current.success(message);
        }
        garageRef.current = garage;
      }
    };

    const handleEvent = (payload: Record<string, unknown>, receivedAt: string) => {
      const event = normalizeEventItem(payload, 'mqtt', receivedAt);
      setLiveEvents((prev) => [event, ...prev.filter((e) => e.id !== event.id)].slice(0, MAX_LIVE_EVENTS));

      if (event.type === 'DOOR_FORCED') {
        toastRef.current.error('Puerta forzada', {
          description: 'La alarma del edificio se activó.',
          duration: 9000,
        });
      } else if (event.type === 'RFID_ACCESS' && event.allowed === false) {
        toastRef.current.warning('Acceso denegado', { description: event.message });
      } else if (event.type === 'RFID_ACCESS' && event.departmentId === department) {
        toastRef.current.info('Ingreso a tu departamento', { description: event.message });
      } else if (event.type === 'ALARM_CLEARED') {
        toastRef.current.success('Alarma desactivada');
      }
    };

    const handleCameraStatus = (payload: Record<string, unknown>) => {
      const online =
        typeof payload.online === 'boolean'
          ? payload.online
          : String(payload.status ?? '').toLowerCase() === 'online';
      setCameraStatus({
        online,
        streaming: typeof payload.streaming === 'boolean' ? payload.streaming : online,
        fps: typeof payload.fps === 'number' ? payload.fps : undefined,
        resolution: typeof payload.resolution === 'string' ? payload.resolution : undefined,
        lastSeen: new Date().toISOString(),
      });
    };

    const conn = connectAwsIoTMqtt(session.idToken, {
      onStateChange: (nextState, detail) => {
        setMqttState(nextState);
        setMqttDetail(detail ?? '');
      },
      onMessage: ({ topic, payload, receivedAt }) => {
        if (topic === mqttTopics.telemetry) handleTelemetry(payload);
        else if (topic === mqttTopics.events) handleEvent(payload, receivedAt);
        else if (topic === mqttTopics.cameraStatus) handleCameraStatus(payload);
      },
    });

    return () => conn.disconnect();
  }, [session]);

  const events = useMemo(() => mergeEvents(liveEvents, storedEvents), [liveEvents, storedEvents]);

  const deviceOnline =
    lastTelemetryAt !== null && now - lastTelemetryAt < config.telemetryStaleMs;

  const loginWithSession = useCallback((nextSession: AuthSession) => {
    setSession(nextSession);
  }, []);

  const value = useMemo<AppContextValue>(
    () => ({
      session,
      authLoading,
      api,
      buildingState,
      stateLoading,
      stateError,
      setOptimisticLight,
      refreshBuildingState,
      mqttState,
      mqttDetail,
      events,
      eventsLoading,
      eventsError,
      refreshEvents,
      telemetry,
      lastTelemetryAt,
      deviceOnline,
      cameraStatus,
      loginWithSession,
      logout,
    }),
    [
      session,
      authLoading,
      api,
      buildingState,
      stateLoading,
      stateError,
      setOptimisticLight,
      refreshBuildingState,
      mqttState,
      mqttDetail,
      events,
      eventsLoading,
      eventsError,
      refreshEvents,
      telemetry,
      lastTelemetryAt,
      deviceOnline,
      cameraStatus,
      loginWithSession,
      logout,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp debe usarse dentro de AppProvider');
  return ctx;
}
