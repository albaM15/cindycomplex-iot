import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { IconActivity, IconRefresh } from '../components/Icons';
import { ActivityBars } from '../components/Sparkline';
import { useApp } from '../context/AppContext';
import type { BuildingEvent } from '../types';
import { formatClock, formatFriendlyTime } from '../utils/format';

type EventFilter = 'todo' | 'alertas' | 'accesos' | 'en-vivo';

const filters: { key: EventFilter; label: string; match: (e: BuildingEvent) => boolean }[] = [
  { key: 'todo', label: 'Todo', match: () => true },
  { key: 'alertas', label: 'Alertas', match: (e) => e.severity !== 'info' },
  { key: 'accesos', label: 'Accesos', match: (e) => e.type === 'RFID_ACCESS' || e.type.startsWith('DOOR') },
  { key: 'en-vivo', label: 'En vivo', match: (e) => e.source === 'mqtt' },
];

const HOURS = 12;

function buildHourlyBars(events: BuildingEvent[]) {
  const now = new Date();
  now.setMinutes(0, 0, 0);
  const start = now.getTime() - (HOURS - 1) * 3600_000;
  const bars = Array.from({ length: HOURS }, (_, i) => {
    const hour = new Date(start + i * 3600_000).getHours();
    return { label: `${String(hour).padStart(2, '0')}h`, value: 0, alert: 0 };
  });
  for (const evt of events) {
    const idx = Math.floor((new Date(evt.timestamp).getTime() - start) / 3600_000);
    if (idx < 0 || idx >= HOURS) continue;
    bars[idx].value += 1;
    if (evt.severity === 'critical') bars[idx].alert += 1;
  }
  return bars;
}

export function EventsPage() {
  const { events, eventsLoading, eventsError, refreshEvents, mqttState } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();

  const rawFilter = searchParams.get('filtro');
  const filter: EventFilter = filters.some((f) => f.key === rawFilter) ? (rawFilter as EventFilter) : 'todo';

  const setFilter = (next: EventFilter) => {
    const params = new URLSearchParams(searchParams);
    if (next === 'todo') params.delete('filtro');
    else params.set('filtro', next);
    setSearchParams(params, { replace: true });
  };

  const counts = useMemo(
    () => Object.fromEntries(filters.map((f) => [f.key, events.filter(f.match).length])),
    [events]
  );
  const visibleEvents = useMemo(() => {
    const active = filters.find((f) => f.key === filter) ?? filters[0];
    return events.filter(active.match);
  }, [events, filter]);
  const bars = useMemo(() => buildHourlyBars(events), [events]);
  const critical = events.filter((e) => e.severity === 'critical').length;
  const accesses = events.filter((e) => e.type === 'RFID_ACCESS' && e.allowed).length;

  return (
    <div className="stack-6">
      <div className="page-header">
        <div>
          <h1 className="page-title">Actividad</h1>
          <p className="page-subtitle">
            Accesos, órdenes enviadas y avisos del edificio actualizados al instante.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => void refreshEvents()}
          disabled={eventsLoading}
        >
          <IconRefresh width={15} height={15} className={eventsLoading ? 'spin' : undefined} />
          Actualizar
        </button>
      </div>

      {eventsError && (
        <div className="alert alert-danger" role="alert">
          <span>{eventsError}</span>
          <button type="button" className="btn btn-sm" onClick={() => void refreshEvents()}>
            Reintentar
          </button>
        </div>
      )}

      <section className="card activity-summary">
        <div className="stack-3">
          <div className="row-between">
            <div>
              <h2 className="card-title">Últimas {HOURS} horas</h2>
              <p className="card-desc">Eventos registrados por hora</p>
            </div>
            <span className="badge" role="status">
              <span className={`status-dot ${mqttState === 'connected' ? 'ok live' : 'warn'}`} aria-hidden="true" />
              {mqttState === 'connected' ? 'Escuchando en vivo' : 'Actualización periódica'}
            </span>
          </div>
          {eventsLoading && events.length === 0 ? (
            <div className="skeleton" style={{ height: 96 }} />
          ) : (
            <ActivityBars bars={bars} />
          )}
        </div>
        <div className="summary-kpis">
          <div>
            <span className="stat-label">Total</span>
            <span className="kpi tabular">{events.length}</span>
          </div>
          <div>
            <span className="stat-label">Accesos</span>
            <span className="kpi tabular">{accesses}</span>
          </div>
          <div>
            <span className="stat-label">Alertas</span>
            <span className={`kpi tabular${critical ? ' tone-danger' : ''}`}>{critical}</span>
          </div>
        </div>
      </section>

      <section className="card stack-4">
        <div className="chip-tabs" role="tablist" aria-label="Filtrar actividad">
          {filters.map((f) => (
            <button
              key={f.key}
              type="button"
              role="tab"
              aria-selected={filter === f.key}
              className={`chip-tab${filter === f.key ? ' active' : ''}`}
              onClick={() => setFilter(f.key)}
            >
              {f.label}
              <span className="chip-count tabular">{counts[f.key]}</span>
            </button>
          ))}
        </div>

        {eventsLoading && events.length === 0 ? (
          <div className="stack-3">
            {[1, 2, 3, 4, 5].map((n) => (
              <div key={n} className="skeleton" style={{ height: 58 }} />
            ))}
          </div>
        ) : visibleEvents.length === 0 ? (
          <div className="empty-state">
            <div className="icon-chip">
              <IconActivity width={20} height={20} />
            </div>
            <p className="empty-text">No hay movimientos para este filtro por ahora.</p>
          </div>
        ) : (
          <ul className="timeline timeline-lg">
            {visibleEvents.map((evt, index) => (
              <li
                key={evt.id}
                className={`timeline-item list-enter sev-${evt.severity}`}
                style={{ animationDelay: `${Math.min(index, 10) * 25}ms` }}
              >
                <span className="timeline-dot" aria-hidden="true" />
                <div className="min-w-0" style={{ flex: 1 }}>
                  <div className="row" style={{ gap: 8, marginBottom: 2 }}>
                    <span className="timeline-title">{evt.title}</span>
                    {evt.source === 'mqtt' && <span className="badge badge-accent">Nuevo</span>}
                    {evt.departmentId && /^\d+$/.test(evt.departmentId) && (
                      <span className="badge tabular">Dpto.&nbsp;{evt.departmentId}</span>
                    )}
                  </div>
                  <div className="timeline-meta">{evt.message}</div>
                </div>
                <time
                  className="tabular timeline-time"
                  dateTime={evt.timestamp}
                  title={formatClock(evt.timestamp)}
                >
                  {formatFriendlyTime(evt.timestamp)}
                </time>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
