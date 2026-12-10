import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { IconActivity, IconCamera, IconClose, IconRefresh } from '../components/Icons';
import { ActivityBars } from '../components/Sparkline';
import { useApp } from '../context/AppContext';
import type { BuildingEvent, EventPhoto } from '../types';
import { formatClock, formatFriendlyTime } from '../utils/format';

type EventFilter = 'todo' | 'accesos' | 'cochera' | 'luces' | 'admin' | 'alertas' | 'con-foto';

const filters: { key: EventFilter; label: string; match: (e: BuildingEvent) => boolean }[] = [
  { key: 'todo', label: 'Todo', match: () => true },
  { key: 'accesos', label: 'Puerta / RFID', match: (e) => e.type === 'RFID_ACCESS' || e.type.startsWith('DOOR') },
  { key: 'cochera', label: 'Cochera', match: (e) => e.type.startsWith('GARAGE') },
  { key: 'luces', label: 'Luces', match: (e) => e.type.startsWith('LIGHT') },
  { key: 'admin', label: 'Cuentas / Tarjetas', match: (e) => e.type.startsWith('USER_') || e.type.startsWith('RFID_CARD_') },
  { key: 'alertas', label: 'Alertas', match: (e) => e.severity !== 'info' },
  { key: 'con-foto', label: 'Con foto', match: (e) => Boolean(e.photos && e.photos.length > 0) },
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
  const { session, events, eventsLoading, eventsError, refreshEvents, mqttState } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [lightbox, setLightbox] = useState<{ photo: EventPhoto; event: BuildingEvent } | null>(null);

  const isAdmin = Boolean(session?.isAdmin);
  const rawFilter = searchParams.get('filtro');
  const filter: EventFilter = filters.some((f) => f.key === rawFilter) ? (rawFilter as EventFilter) : 'todo';

  const setFilter = (next: EventFilter) => {
    const params = new URLSearchParams(searchParams);
    if (next === 'todo') params.delete('filtro');
    else params.set('filtro', next);
    setSearchParams(params, { replace: true });
  };

  const deptScopedEvents = useMemo(() => {
    if (!isAdmin || deptFilter === 'all') return events;
    return events.filter((e) => e.departmentId === deptFilter);
  }, [events, isAdmin, deptFilter]);

  const counts = useMemo(
    () => Object.fromEntries(filters.map((f) => [f.key, deptScopedEvents.filter(f.match).length])),
    [deptScopedEvents]
  );

  const visibleEvents = useMemo(() => {
    const active = filters.find((f) => f.key === filter) ?? filters[0];
    return deptScopedEvents.filter(active.match);
  }, [deptScopedEvents, filter]);

  const bars = useMemo(() => buildHourlyBars(deptScopedEvents), [deptScopedEvents]);
  const critical = deptScopedEvents.filter((e) => e.severity === 'critical').length;
  const withPhotos = deptScopedEvents.filter((e) => e.photos && e.photos.length > 0).length;

  return (
    <div className="stack-6">
      <div className="page-header">
        <div>
          <div className="page-eyebrow">{isAdmin ? 'Auditoría completa · Administrador' : 'Historial personal'}</div>
          <h1 className="page-title">Actividad y registros</h1>
          <p className="page-subtitle">
            {isAdmin
              ? 'Registro completo de accesos con foto, apertura de cochera, luces y alertas con usuario y fecha exacta.'
              : 'Accesos, órdenes enviadas y avisos de tu departamento actualizados al instante.'}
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
            <span className="kpi tabular">{deptScopedEvents.length}</span>
          </div>
          <div>
            <span className="stat-label">Con foto</span>
            <span className="kpi tabular">{withPhotos}</span>
          </div>
          <div>
            <span className="stat-label">Alertas</span>
            <span className={`kpi tabular${critical ? ' tone-danger' : ''}`}>{critical}</span>
          </div>
        </div>
      </section>

      <section className="card stack-4">
        <div className="row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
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

          {isAdmin && (
            <select
              className="input"
              style={{ width: 'auto', minWidth: 160 }}
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              aria-label="Filtrar por departamento"
            >
              <option value="all">Todos los dptos.</option>
              <option value="201">Dpto. 201</option>
              <option value="301">Dpto. 301</option>
              <option value="401">Dpto. 401</option>
              <option value="common">Áreas comunes</option>
            </select>
          )}
        </div>

        {eventsLoading && events.length === 0 ? (
          <div className="stack-3">
            {[1, 2, 3, 4, 5].map((n) => (
              <div key={n} className="skeleton" style={{ height: 68 }} />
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
                style={{ animationDelay: `${Math.min(index, 10) * 25}ms`, alignItems: 'flex-start' }}
              >
                <span className="timeline-dot" aria-hidden="true" style={{ marginTop: 6 }} />
                <div className="min-w-0" style={{ flex: 1 }}>
                  <div className="row" style={{ gap: 8, marginBottom: 3, flexWrap: 'wrap' }}>
                    <span className="timeline-title">{evt.title}</span>
                    {evt.source === 'mqtt' && <span className="badge badge-accent">Nuevo</span>}
                    {evt.departmentId && /^\d+$/.test(evt.departmentId) && (
                      <span className="badge tabular">Dpto.&nbsp;{evt.departmentId}</span>
                    )}
                    {evt.origin && (
                      <span className="badge" style={{ fontSize: 11 }}>
                        {evt.origin === 'api' ? 'Web/App' : 'Dispositivo'}
                      </span>
                    )}
                  </div>
                  <div className="timeline-meta">{evt.message}</div>

                  {/* Actor & technical metadata */}
                  {(evt.actorName || evt.actorEmail || evt.cardUid) && (
                    <div
                      style={{
                        fontSize: 12,
                        color: 'var(--text-secondary)',
                        marginTop: 4,
                        display: 'flex',
                        gap: 10,
                        flexWrap: 'wrap',
                      }}
                    >
                      {evt.actorName && <span>Usuario: <strong>{evt.actorName}</strong></span>}
                      {isAdmin && evt.actorEmail && <span>({evt.actorEmail})</span>}
                      {evt.cardUid && (
                        <span>
                          RFID: <span className="mono">{evt.cardUid}</span>
                        </span>
                      )}
                    </div>
                  )}

                  {/* Event Photos (ESP32-CAM + Raspberry Pi KVS) */}
                  {evt.photos && evt.photos.length > 0 && (
                    <div className="row" style={{ gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
                      {evt.photos.map((photo) => (
                        <button
                          key={photo.key || photo.url}
                          type="button"
                          onClick={() => setLightbox({ photo, event: evt })}
                          style={{
                            border: '1px solid var(--border-subtle)',
                            borderRadius: 10,
                            overflow: 'hidden',
                            background: 'var(--bg-elevated)',
                            padding: 0,
                            cursor: 'pointer',
                            textAlign: 'left',
                            width: 148,
                          }}
                        >
                          <img
                            src={photo.url}
                            alt={photo.label}
                            loading="lazy"
                            style={{ width: '100%', height: 88, objectFit: 'cover', display: 'block' }}
                          />
                          <div
                            style={{
                              padding: '5px 8px',
                              fontSize: 11,
                              color: 'var(--text-secondary)',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 4,
                            }}
                          >
                            <IconCamera width={12} height={12} />
                            <span className="truncate">{photo.label}</span>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <time
                    className="tabular timeline-time"
                    dateTime={evt.timestamp}
                    title={formatClock(evt.timestamp)}
                    style={{ display: 'block' }}
                  >
                    {formatFriendlyTime(evt.timestamp)}
                  </time>
                  <span
                    className="tabular"
                    style={{ fontSize: 11, color: 'var(--text-tertiary)', display: 'block', marginTop: 2 }}
                  >
                    {formatClock(evt.timestamp)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Photo Lightbox Modal */}
      {lightbox && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setLightbox(null)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            background: 'rgba(0, 0, 0, 0.78)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}
        >
          <div
            className="card stack-3"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 780, width: '100%', padding: 16 }}
          >
            <div className="row-between">
              <div>
                <div style={{ fontWeight: 600 }}>{lightbox.event.title}</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {lightbox.photo.label} · {formatClock(lightbox.event.timestamp)}
                  {lightbox.event.actorName ? ` · ${lightbox.event.actorName}` : ''}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setLightbox(null)}
                aria-label="Cerrar foto"
              >
                <IconClose width={18} height={18} />
              </button>
            </div>
            <img
              src={lightbox.photo.url}
              alt={lightbox.photo.label}
              style={{
                width: '100%',
                maxHeight: '72vh',
                objectFit: 'contain',
                borderRadius: 10,
                background: '#000',
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
