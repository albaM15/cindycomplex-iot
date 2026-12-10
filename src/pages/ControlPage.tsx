import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  IconBellOff,
  IconBulb,
  IconDoor,
  IconGarage,
  IconRefresh,
  IconShield,
  IconWifi,
} from '../components/Icons';
import { Sparkline } from '../components/Sparkline';
import { useToast } from '../components/Toaster';
import { useApp } from '../context/AppContext';
import type { GarageAction, GarageState, SystemState } from '../types';
import { describeSignal, formatFriendlyTime, formatSince } from '../utils/format';

const garageInfo: Record<GarageState, { label: string; badge: string }> = {
  open: { label: 'Abierta', badge: 'badge-ok' },
  closed: { label: 'Cerrada', badge: '' },
  opening: { label: 'Abriendo…', badge: 'badge-warn' },
  closing: { label: 'Cerrando…', badge: 'badge-warn' },
  unknown: { label: 'Sin datos', badge: '' },
};

const securityInfo: Record<SystemState, { label: string; tone: 'ok' | 'warn' | 'danger' | '' }> = {
  CLOSED: { label: 'Edificio asegurado', tone: 'ok' },
  ACCESS_GRANTED: { label: 'Acceso concedido', tone: 'warn' },
  DOOR_OPEN_OK: { label: 'Puerta abierta con permiso', tone: 'warn' },
  ALARM: { label: 'Alarma activa', tone: 'danger' },
  UNKNOWN: { label: 'Esperando datos', tone: '' },
};

function useTicker(ms: number) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), ms);
    return () => window.clearInterval(id);
  }, [ms]);
}

export function ControlPage() {
  const {
    session,
    api,
    buildingState,
    stateLoading,
    stateError,
    setOptimisticLight,
    refreshBuildingState,
    events,
    telemetry,
    lastTelemetryAt,
    deviceOnline,
  } = useApp();
  const toast = useToast();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  useTicker(1000);

  if (!api || !session) return null;

  const isInitialLoad = !buildingState && (stateLoading || !stateError);
  const lightOn = buildingState?.lightOn ?? false;
  const lightPending = buildingState?.lightPending ?? false;
  const garageState = buildingState?.garageState ?? 'unknown';
  const garageMoving = buildingState?.garageMoving ?? false;
  const doorOpen = buildingState?.doorOpen ?? false;
  const doorServoOpen = buildingState?.doorServoOpen ?? false;
  const alarmActive = buildingState?.alarmActive ?? false;
  const security = securityInfo[alarmActive ? 'ALARM' : buildingState?.systemState ?? 'UNKNOWN'];
  const signal = describeSignal(buildingState?.rssi);
  const rssiValues = telemetry.flatMap((t) => (t.rssi === undefined ? [] : [t.rssi]));
  const garage = garageInfo[garageState];

  const runAction = async (key: string, fn: () => Promise<void>, okMessage: string, description?: string) => {
    setBusyKey(key);
    try {
      await fn();
      toast.success(okMessage, { description });
      window.setTimeout(() => void refreshBuildingState(), 1200);
    } catch (err) {
      toast.error('No se pudo completar la acción', {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleLight = async (targetDepartment?: string) => {
    const dept = targetDepartment || session.department;
    if (!dept) return;
    const previous = buildingState?.lights[dept] ?? false;
    const next = !previous;
    const key = `lights-${dept}`;
    setOptimisticLight(next, dept);
    setBusyKey(key);
    try {
      await api.setLights(next, targetDepartment);
      toast.success(next ? 'Luz encendida' : 'Luz apagada', {
        description: `Departamento ${dept}`,
      });
      window.setTimeout(() => void refreshBuildingState(), 1500);
    } catch (err) {
      setOptimisticLight(previous, dept);
      toast.error('No pudimos cambiar la luz', {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleGarage = (action: GarageAction) => {
    const labels: Record<GarageAction, string> = {
      open: 'Abriendo la cochera',
      close: 'Cerrando la cochera',
      stop: 'Cochera detenida',
    };
    void runAction(`garage-${action}`, () => api.sendGarageCommand(action), labels[action]);
  };

  return (
    <div className="stack-6">
      <div className="page-header">
        <div>
          <div className="page-eyebrow tabular">
            {session.isAdmin ? 'Panel de administración' : `Departamento ${session.department || '—'}`}
          </div>
          <h1 className="page-title">
            {session.name ? `Hola, ${session.name.split(' ')[0]}` : 'Tu departamento'}
          </h1>
          <p className="page-subtitle">
            Controla la iluminación, los accesos y el estado del edificio en tiempo real.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => void refreshBuildingState()}
          disabled={stateLoading}
        >
          <IconRefresh width={15} height={15} className={stateLoading ? 'spin' : undefined} />
          Actualizar
        </button>
      </div>

      {stateError && !buildingState && (
        <div className="alert alert-danger" role="alert">
          <span>{stateError}</span>
          <button type="button" className="btn btn-sm" onClick={() => void refreshBuildingState()}>
            Reintentar
          </button>
        </div>
      )}

      {alarmActive && (
        <div className="alert alert-danger alarm-banner" role="alert">
          <div className="row" style={{ gap: 12, flexWrap: 'nowrap' }}>
            <span className="alarm-beacon" aria-hidden="true" />
            <div>
              <strong>Alerta de seguridad activa</strong>
              <div style={{ marginTop: 2, fontSize: 13 }}>
                Se detectó una apertura no autorizada de la puerta principal.
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            onClick={() => void runAction('alarm', () => api.silenceAlarm(), 'Alarma silenciada')}
            disabled={busyKey === 'alarm'}
          >
            {busyKey === 'alarm' ? (
              <span className="spinner" aria-hidden="true" />
            ) : (
              <IconBellOff width={15} height={15} />
            )}
            Silenciar ahora
          </button>
        </div>
      )}

      <section className="stat-strip" aria-label="Estado del edificio">
        <div className="stat-tile">
          <span className="stat-label">Controlador</span>
          <span className="stat-value">
            <span className={`status-dot ${deviceOnline ? 'ok live' : lastTelemetryAt ? 'danger' : ''}`} />
            {deviceOnline ? 'En línea' : lastTelemetryAt ? 'Sin señal' : 'Esperando'}
          </span>
          <span className="stat-foot tabular">{formatSince(lastTelemetryAt)}</span>
        </div>
        <div className="stat-tile">
          <span className="stat-label">Seguridad</span>
          <span className={`stat-value tone-${security.tone}`}>
            <IconShield width={16} height={16} />
            {security.label}
          </span>
          <span className="stat-foot">{doorOpen ? 'Puerta abierta' : 'Puerta cerrada'}</span>
        </div>
        <div className="stat-tile">
          <span className="stat-label">Señal Wi-Fi</span>
          <span className="stat-value">
            <span className={`signal-bars level-${signal.level}`} aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            {signal.label}
          </span>
          <span className="stat-foot tabular">
            {buildingState?.rssi !== undefined ? `${buildingState.rssi} dBm` : '—'}
          </span>
        </div>
        <div className="stat-tile">
          <span className="stat-label">Actividad hoy</span>
          <span className="stat-value tabular">
            {
              events.filter((e) => new Date(e.timestamp).toDateString() === new Date().toDateString())
                .length
            }
            <small>eventos</small>
          </span>
          <span className="stat-foot">
            {events[0] ? `Último: ${formatFriendlyTime(events[0].timestamp)}` : 'Sin actividad'}
          </span>
        </div>
      </section>

      {isInitialLoad ? (
        <div className="grid-asymmetric" aria-label="Cargando controles…">
          <div className="stack-4">
            <div className="grid-controls">
              <div className="card skeleton" style={{ height: 206 }} />
              <div className="card skeleton" style={{ height: 206 }} />
            </div>
            <div className="card skeleton" style={{ height: 230 }} />
          </div>
          <div className="stack-4">
            <div className="card skeleton" style={{ height: 180 }} />
            <div className="card skeleton" style={{ height: 260 }} />
          </div>
        </div>
      ) : (
        <div className="grid-asymmetric">
          <div className="stack-4">
            <div className="grid-controls">
              {session.isAdmin ? (
                <article className="card card-interactive">
                  <div className="card-header">
                    <div className="row" style={{ gap: 12 }}>
                      <div className="icon-chip warm">
                        <IconBulb width={20} height={20} />
                      </div>
                      <div>
                        <h2 className="card-title">Iluminación del edificio</h2>
                        <p className="card-desc">Control de todos los departamentos</p>
                      </div>
                    </div>
                  </div>
                  <div className="stack-3">
                    {(['201', '301', '401'] as const).map((dept) => {
                      const on = buildingState?.lights[dept] ?? false;
                      const busy = busyKey === `lights-${dept}`;
                      return (
                        <button
                          key={dept}
                          type="button"
                          role="switch"
                          aria-checked={on}
                          className="light-toggle"
                          style={{ padding: '10px 14px' }}
                          disabled={busy}
                          onClick={() => void handleToggleLight(dept)}
                        >
                          <span className="light-toggle-text">
                            <strong>Dpto. {dept}</strong>
                            <span>{on ? 'Encendida' : 'Apagada'}</span>
                          </span>
                          <span className="switch-btn" aria-hidden="true" data-on={on}>
                            <span className="switch-thumb" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </article>
              ) : (
                <article className={`card card-interactive light-card${lightOn ? ' is-on' : ''}`}>
                  <div className="card-header">
                    <div className="row" style={{ gap: 12 }}>
                      <div className={`icon-chip ${lightOn ? 'warm' : ''}`}>
                        <IconBulb width={20} height={20} />
                      </div>
                      <div>
                        <h2 className="card-title">Iluminación</h2>
                        <p className="card-desc">Dpto.&nbsp;{session.department || '—'}</p>
                      </div>
                    </div>
                    <span className={`badge ${lightPending ? 'badge-accent' : lightOn ? 'badge-warm' : ''}`}>
                      {lightPending ? (
                        <>
                          <span className="spinner spinner-xs" aria-hidden="true" />
                          Sincronizando
                        </>
                      ) : lightOn ? (
                        'Encendida'
                      ) : (
                        'Apagada'
                      )}
                    </span>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={lightOn}
                    aria-label="Luz principal del departamento"
                    className="light-toggle"
                    disabled={busyKey === `lights-${session.department}`}
                    onClick={() => void handleToggleLight()}
                  >
                    <span className="light-orb" aria-hidden="true">
                      <IconBulb width={26} height={26} />
                    </span>
                    <span className="light-toggle-text">
                      <strong>Luz principal</strong>
                      <span>Toca para {lightOn ? 'apagar' : 'encender'}</span>
                    </span>
                    <span className="switch-btn" aria-hidden="true" data-on={lightOn}>
                      <span className="switch-thumb" />
                    </span>
                  </button>
                </article>
              )}

              <article className={`card card-interactive${doorOpen ? ' door-open' : ''}`}>
                <div className="card-header">
                  <div className="row" style={{ gap: 12 }}>
                    <div className={`icon-chip ${doorOpen ? 'accent' : ''}`}>
                      <IconDoor width={20} height={20} />
                    </div>
                    <div>
                      <h2 className="card-title">Puerta principal</h2>
                      <p className="card-desc">
                        {doorServoOpen ? 'Cerradura liberada' : 'Cerradura asegurada'}
                      </p>
                    </div>
                  </div>
                  <span className={`badge ${doorOpen ? 'badge-ok' : ''}`}>
                    {doorOpen ? 'Abierta' : 'Cerrada'}
                  </span>
                </div>

                <div className="door-visual" data-open={doorOpen || doorServoOpen} aria-hidden="true">
                  <span className="door-leaf" />
                </div>

                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ width: '100%' }}
                  disabled={busyKey === 'door'}
                  onClick={() =>
                    void runAction('door', () => api.openMainDoor(), 'Puerta principal abierta', 'Se cerrará automáticamente.')
                  }
                >
                  {busyKey === 'door' ? (
                    <span className="spinner" aria-hidden="true" />
                  ) : (
                    <IconDoor width={16} height={16} />
                  )}
                  Abrir puerta
                </button>
              </article>
            </div>

            <article className="card card-interactive">
              <div className="card-header">
                <div className="row" style={{ gap: 12 }}>
                  <div className={`icon-chip ${garageMoving ? 'warm' : ''}`}>
                    <IconGarage width={20} height={20} />
                  </div>
                  <div>
                    <h2 className="card-title">Cochera</h2>
                    <p className="card-desc">Portón vehicular compartido</p>
                  </div>
                </div>
                <span className={`badge ${garage.badge}`}>{garage.label}</span>
              </div>

              <div className="garage-visual" data-state={garageState} aria-hidden="true">
                <div className="garage-door">
                  {Array.from({ length: 5 }, (_, i) => (
                    <span key={i} />
                  ))}
                </div>
              </div>

              <div className="segmented">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busyKey !== null || garageMoving || garageState === 'open'}
                  onClick={() => handleGarage('open')}
                >
                  {busyKey === 'garage-open' && <span className="spinner" aria-hidden="true" />}
                  Abrir
                </button>
                <button
                  type="button"
                  className={`btn ${garageMoving ? 'btn-soft-danger' : ''}`}
                  disabled={busyKey !== null}
                  onClick={() => handleGarage('stop')}
                >
                  {busyKey === 'garage-stop' && <span className="spinner" aria-hidden="true" />}
                  Detener
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={busyKey !== null || garageMoving || garageState === 'closed'}
                  onClick={() => handleGarage('close')}
                >
                  {busyKey === 'garage-close' && <span className="spinner" aria-hidden="true" />}
                  Cerrar
                </button>
              </div>
            </article>

            <article className="card">
              <div className="row-between">
                <div className="row" style={{ gap: 12 }}>
                  <div className={`icon-chip ${alarmActive ? 'danger' : 'accent'}`}>
                    <IconBellOff width={19} height={19} />
                  </div>
                  <div>
                    <h2 className="card-title">Alarma del edificio</h2>
                    <p className="card-desc">
                      {alarmActive ? 'Requiere atención inmediata' : 'Todo funciona con normalidad'}
                    </p>
                  </div>
                </div>

                <div className="row" style={{ gap: 8 }}>
                  <span className={`badge ${alarmActive ? 'badge-danger' : 'badge-ok'}`}>
                    {alarmActive ? 'Activa' : 'Normal'}
                  </span>
                  <button
                    type="button"
                    className={`btn btn-sm ${alarmActive ? 'btn-danger' : ''}`}
                    disabled={busyKey === 'alarm' || !alarmActive}
                    onClick={() => void runAction('alarm', () => api.silenceAlarm(), 'Alarma silenciada')}
                  >
                    {busyKey === 'alarm' && <span className="spinner" aria-hidden="true" />}
                    Silenciar
                  </button>
                </div>
              </div>
            </article>
          </div>

          <div className="stack-4">
            <section className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Conexión del controlador</h2>
                  <p className="card-desc">Intensidad de señal en vivo (dBm)</p>
                </div>
                <div className="icon-chip accent">
                  <IconWifi width={18} height={18} />
                </div>
              </div>
              <Sparkline values={rssiValues} min={-95} max={-35} label="Historial de señal Wi-Fi" />
              <div className="row-between telemetry-foot">
                <span>{rssiValues.length} lecturas</span>
                <span className="tabular">
                  {rssiValues.length
                    ? `Prom. ${Math.round(rssiValues.reduce((a, b) => a + b, 0) / rssiValues.length)} dBm`
                    : 'Sin datos aún'}
                </span>
              </div>
            </section>

            <section className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Últimos movimientos</h2>
                  <p className="card-desc">Actualización automática</p>
                </div>
                <Link to="/events" className="btn btn-ghost btn-sm">
                  Ver todo
                </Link>
              </div>

              {events.length === 0 ? (
                <p className="empty-text">Aún no hay actividad reciente.</p>
              ) : (
                <ul className="timeline">
                  {events.slice(0, 5).map((evt) => (
                    <li key={evt.id} className={`timeline-item sev-${evt.severity}`}>
                      <span className="timeline-dot" aria-hidden="true" />
                      <div className="min-w-0">
                        <div className="timeline-title">{evt.title}</div>
                        <div className="timeline-meta">
                          {evt.message} · {formatFriendlyTime(evt.timestamp)}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
