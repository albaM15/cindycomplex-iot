import { useEffect } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import type { MqttConnectionState } from '../types';
import {
  IconActivity,
  IconBuilding,
  IconCamera,
  IconCard,
  IconLogout,
  IconShield,
  IconSliders,
  IconUser,
} from './Icons';

const baseNavItems = [
  { to: '/', label: 'Inicio', title: 'Inicio', icon: IconSliders, end: true, adminOnly: false },
  { to: '/camera', label: 'Cámara', title: 'Cámara', icon: IconCamera, end: false, adminOnly: false },
  { to: '/rfid', label: 'Tarjetas', title: 'Tarjetas de acceso', icon: IconCard, end: false, adminOnly: false },
  { to: '/events', label: 'Actividad', title: 'Actividad', icon: IconActivity, end: false, adminOnly: false },
  { to: '/admin', label: 'Admin', title: 'Administración', icon: IconShield, end: false, adminOnly: true },
  { to: '/profile', label: 'Perfil', title: 'Mi perfil', icon: IconUser, end: false, adminOnly: false },
];

function liveStatus(state: MqttConnectionState): { text: string; short: string; dot: string } {
  switch (state) {
    case 'connected':
      return { text: 'Conectado en vivo', short: 'En vivo', dot: 'ok live' };
    case 'connecting':
    case 'reconnecting':
      return { text: 'Conectando…', short: 'Conectando', dot: 'warn' };
    case 'error':
      return { text: 'Sin conexión en vivo', short: 'Sin señal', dot: 'danger' };
    default:
      return { text: 'Actualización periódica', short: 'Periódico', dot: '' };
  }
}

export function Layout() {
  const { session, mqttState, mqttDetail, events, logout } = useApp();
  const { pathname } = useLocation();
  const status = liveStatus(mqttState);
  const navItems = baseNavItems.filter((item) => !item.adminOnly || session?.isAdmin);
  const roleSubtitle = session?.isAdmin
    ? session.department
      ? `Admin · Dpto. ${session.department}`
      : 'Administrador'
    : `Dpto. ${session?.department || '—'}`;
  const alertCount = events.filter(
    (e) => e.severity === 'critical' && Date.now() - new Date(e.timestamp).getTime() < 3600_000
  ).length;

  useEffect(() => {
    const current = navItems.find((item) =>
      item.end ? pathname === item.to : pathname.startsWith(item.to)
    );
    document.title = current ? `${current.title} · Smart Hotel` : 'Smart Hotel';
    window.scrollTo({ top: 0 });
  }, [pathname, session?.isAdmin]);

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        Saltar al contenido
      </a>

      <aside className="sidebar" aria-label="Navegación principal">
        <div className="brand">
          <div className="brand-mark">
            <IconBuilding width={18} height={18} />
          </div>
          <div className="min-w-0">
            <div className="brand-title" translate="no">
              Smart&nbsp;Hotel
            </div>
            <div className="brand-sub tabular">{roleSubtitle}</div>
          </div>
        </div>

        <nav className="nav-list">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
              >
                <Icon />
                <span>{item.label}</span>
                {item.to === '/events' && alertCount > 0 && (
                  <span className="nav-count tabular">{alertCount}</span>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="live-pill" role="status" title={mqttDetail || undefined}>
            <span className={`status-dot ${status.dot}`} aria-hidden="true" />
            <span>{status.text}</span>
          </div>

          <button type="button" className="btn btn-ghost btn-sm" onClick={logout}>
            <IconLogout width={16} height={16} />
            Cerrar sesión
          </button>
        </div>
      </aside>

      <header className="mobile-bar">
        <div className="brand" style={{ padding: 0 }}>
          <div className="brand-mark" style={{ width: 32, height: 32 }}>
            <IconBuilding width={16} height={16} />
          </div>
          <div>
            <div className="brand-title" style={{ fontSize: 14 }} translate="no">
              Smart&nbsp;Hotel
            </div>
            <div className="brand-sub tabular">{roleSubtitle}</div>
          </div>
        </div>

        <div className="row" style={{ gap: 8 }}>
          <span className="badge" role="status">
            <span className={`status-dot ${status.dot}`} aria-hidden="true" />
            {status.short}
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={logout}
            aria-label="Cerrar sesión"
          >
            <IconLogout width={16} height={16} />
          </button>
        </div>
      </header>

      <main id="main-content" className="main-area" tabIndex={-1}>
        <div key={pathname} className="page-transition">
          <Outlet />
        </div>
      </main>

      <nav className="tab-bar" aria-label="Navegación móvil">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `tab-link${isActive ? ' active' : ''}`}
            >
              <span className="tab-icon">
                <Icon width={20} height={20} />
                {item.to === '/events' && alertCount > 0 && <span className="tab-dot" />}
              </span>
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
