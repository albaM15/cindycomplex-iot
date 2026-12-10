import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { LoginView } from './components/LoginView';
import { ToastProvider } from './components/Toaster';
import { IconBuilding } from './components/Icons';
import { AppProvider, useApp } from './context/AppContext';
import { AdminUsersPage } from './pages/AdminUsersPage';
import { ControlPage } from './pages/ControlPage';
import { EventsPage } from './pages/EventsPage';
import { ProfilePage } from './pages/ProfilePage';
import { RfidPage } from './pages/RfidPage';

const CameraPage = lazy(() =>
  import('./pages/CameraPage').then((m) => ({ default: m.CameraPage }))
);

function AppRoutes() {
  const { session, authLoading } = useApp();

  if (authLoading) {
    return (
      <div className="boot-screen" role="status">
        <div className="brand-mark boot-mark">
          <IconBuilding width={20} height={20} />
        </div>
        <span>Verificando sesión…</span>
      </div>
    );
  }

  if (!session) {
    return <LoginView />;
  }

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<ControlPage />} />
        <Route
          path="/camera"
          element={
            <Suspense fallback={<div className="card skeleton" style={{ height: 420 }} />}>
              <CameraPage />
            </Suspense>
          }
        />
        <Route path="/rfid" element={<RfidPage />} />
        <Route path="/events" element={<EventsPage />} />
        <Route
          path="/admin"
          element={session.isAdmin ? <AdminUsersPage /> : <Navigate to="/" replace />}
        />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AppProvider>
          <AppRoutes />
        </AppProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
