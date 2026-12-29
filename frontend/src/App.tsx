import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { ToastProvider } from './context/ToastContext';
import { AppEventsProvider } from './context/EventsContext';
import { HealthProvider } from './context/HealthContext';
import { DashboardPage } from './pages/DashboardPage';
import { OffersPage } from './pages/OffersPage';
import { FavoritesPage } from './pages/FavoritesPage';
import { ApplicationsPage } from './pages/ApplicationsPage';
import { KanbanPage } from './pages/KanbanPage';
import { StatsPage } from './pages/StatsPage';
import { BotsPage } from './pages/BotsPage';
import { ProfilePage } from './pages/ProfilePage';
import { SettingsPage } from './pages/SettingsPage';
import { Icon } from './components/icons';

function NotFoundPage() {
  return (
    <div className="card-pad py-16 text-center">
      <p className="text-5xl font-extrabold text-primary">404</p>
      <h2 className="mt-2 text-lg font-bold">Página no encontrada</h2>
      <p className="mt-1 text-sm text-muted">La ruta que buscabas no existe.</p>
      <Link to="/" className="btn-primary mt-5"><Icon name="dashboard" className="h-4 w-4" />Volver al dashboard</Link>
    </div>
  );
}

/** Aplicación: proveedores globales y rutas de la interfaz en español. */
export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AppEventsProvider>
          <HealthProvider>
            <Routes>
              <Route element={<Layout />}>
                <Route index element={<DashboardPage />} />
                <Route path="ofertas" element={<OffersPage />} />
                <Route path="favoritos" element={<FavoritesPage />} />
                <Route path="postulaciones" element={<ApplicationsPage />} />
                <Route path="kanban" element={<KanbanPage />} />
                <Route path="estadisticas" element={<StatsPage />} />
                <Route path="bots" element={<BotsPage />} />
                <Route path="perfil" element={<ProfilePage />} />
                <Route path="configuracion" element={<SettingsPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Routes>
          </HealthProvider>
        </AppEventsProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
