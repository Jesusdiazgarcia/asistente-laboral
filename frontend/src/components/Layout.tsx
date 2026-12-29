import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Icon, type IconName } from './icons';
import { useTheme } from '../hooks/useTheme';
import { useNotifications } from '../hooks/useNotifications';
import { useHealth } from '../context/HealthContext';
import { useToast } from '../context/ToastContext';
import { cx, formatDateTime, timeAgo } from '../utils/format';

interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  end?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: 'dashboard', end: true },
  { to: '/ofertas', label: 'Ofertas', icon: 'briefcase' },
  { to: '/favoritos', label: 'Favoritos', icon: 'heart' },
  { to: '/postulaciones', label: 'Postulaciones', icon: 'send' },
  { to: '/kanban', label: 'Tablero Kanban', icon: 'kanban' },
  { to: '/estadisticas', label: 'Estadísticas', icon: 'chart' },
  { to: '/bots', label: 'Bots', icon: 'bot' },
  { to: '/perfil', label: 'Mi perfil', icon: 'user' },
  { to: '/configuracion', label: 'Configuración', icon: 'settings' },
];

const PAGE_TITLES: Record<string, { title: string; subtitle: string }> = {
  '/': { title: 'Dashboard', subtitle: 'Resumen de tu búsqueda laboral' },
  '/ofertas': { title: 'Ofertas', subtitle: 'Explora, filtra y evalúa ofertas de empleo' },
  '/favoritos': { title: 'Favoritos', subtitle: 'Ofertas que guardaste para revisar después' },
  '/postulaciones': { title: 'Postulaciones', subtitle: 'Sigue el estado de tus postulaciones' },
  '/kanban': { title: 'Tablero Kanban', subtitle: 'Organiza tu proceso con arrastrar y soltar' },
  '/estadisticas': { title: 'Estadísticas', subtitle: 'Analiza tu búsqueda y tus postulaciones' },
  '/bots': { title: 'Bots de búsqueda', subtitle: 'Controla la recolección automática de ofertas' },
  '/perfil': { title: 'Mi perfil', subtitle: 'Tus datos, CV y preferencias de búsqueda' },
  '/configuracion': { title: 'Configuración', subtitle: 'IA, respaldos, notificaciones y mantenimiento' },
};

/** Estructura principal: sidebar plegable, cabecera, notificaciones y contenido. */
export function Layout() {
  const location = useLocation();
  const navigate = useNavigate();
  const { theme, toggleTheme } = useTheme();
  const { health } = useHealth();
  const { items, unread, loading: notifLoading, markRead, markAllRead, generate, generating } = useNotifications();
  const { toast } = useToast();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try { return localStorage.getItem('sidebar-collapsed') === '1'; } catch { return false; }
  });
  const [bellOpen, setBellOpen] = useState(false);
  const bellRef = useRef<HTMLDivElement>(null);

  useEffect(() => { setMobileOpen(false); setBellOpen(false); }, [location.pathname]);

  useEffect(() => {
    try { localStorage.setItem('sidebar-collapsed', collapsed ? '1' : '0'); } catch { /* ignorar */ }
  }, [collapsed]);

  useEffect(() => {
    if (!bellOpen) return;
    const onDown = (e: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) setBellOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setBellOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [bellOpen]);

  const page = PAGE_TITLES[location.pathname] || { title: 'Asistente Laboral', subtitle: '' };
  const aiReady = !!health?.ai?.ready;
  const aiLabel = health?.ai ? `${health.ai.provider === 'gemini' ? 'Gemini' : 'OpenAI-compatible'}${health.ai.model ? ` · ${health.ai.model}` : ''}` : 'Sin conexión';

  const handleGenerateNotifications = async () => {
    try {
      const created = await generate();
      toast(created > 0 ? `Se generaron ${created} notificación(es) nueva(s).` : 'No hay novedades para notificar.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudieron generar las notificaciones.', 'error');
    }
  };

  const openNotification = async (id: number, link?: string | null) => {
    await markRead(id);
    setBellOpen(false);
    if (link) navigate(link);
  };

  const sidebarContent = (isMobile: boolean) => (
    <div className="flex h-full flex-col">
      <div className={cx('flex items-center gap-2.5 px-4 py-5', collapsed && !isMobile && 'justify-center px-2')}>
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-white shadow-md shadow-primary/30">
          <Icon name="briefcase" className="h-5 w-5" />
        </div>
        {(!collapsed || isMobile) && (
          <div className="min-w-0">
            <p className="truncate text-sm font-bold leading-tight">Asistente Laboral</p>
            <p className="truncate text-[11px] text-muted">Búsqueda de empleo en Chile</p>
          </div>
        )}
      </div>

      <nav className="flex-1 space-y-0.5 overflow-y-auto px-2.5 pb-3" aria-label="Navegación principal">
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            title={collapsed && !isMobile ? item.label : undefined}
            className={({ isActive }) => cx(
              'group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
              collapsed && !isMobile && 'justify-center px-2',
              isActive ? 'bg-primary/10 text-primary' : 'text-muted hover:bg-surface2 hover:text-fg',
            )}
          >
            <Icon name={item.icon} className="h-5 w-5 shrink-0" />
            {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
          </NavLink>
        ))}
      </nav>

      <div className="border-t border-border p-3">
        <div className={cx('flex items-center gap-2 rounded-lg bg-surface2 px-2.5 py-2', collapsed && !isMobile && 'justify-center px-1')} title={`IA: ${aiReady ? 'disponible' : 'no disponible'} (${aiLabel})`}>
          <span className={cx('h-2 w-2 shrink-0 rounded-full', aiReady ? 'bg-emerald-500' : 'bg-amber-500')} />
          {(!collapsed || isMobile) && (
            <div className="min-w-0">
              <p className="text-[11px] font-semibold leading-tight">{aiReady ? 'IA disponible' : 'IA no disponible'}</p>
              <p className="truncate text-[10px] text-muted">{aiLabel}</p>
            </div>
          )}
        </div>
        {!isMobile && (
          <button
            onClick={() => setCollapsed((c) => !c)}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-muted transition-colors hover:bg-surface2 hover:text-fg"
            aria-label={collapsed ? 'Expandir menú' : 'Plegar menú'}
          >
            <Icon name={collapsed ? 'chevronRight' : 'chevronLeft'} className="h-4 w-4" />
            {!collapsed && 'Plegar menú'}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-app">
      {/* Sidebar escritorio */}
      <aside className={cx('fixed inset-y-0 left-0 z-30 hidden border-r border-border bg-surface transition-all duration-200 lg:block', collapsed ? 'w-[76px]' : 'w-64')}>
        {sidebarContent(false)}
      </aside>

      {/* Drawer móvil */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm animate-fade-in" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] border-r border-border bg-surface shadow-2xl animate-slide-up">
            <button onClick={() => setMobileOpen(false)} className="absolute right-3 top-4 rounded-lg p-1.5 text-muted hover:bg-surface2 hover:text-fg" aria-label="Cerrar menú">
              <Icon name="close" className="h-5 w-5" />
            </button>
            {sidebarContent(true)}
          </aside>
        </div>
      )}

      <div className={cx('flex min-w-0 flex-1 flex-col transition-all duration-200', collapsed ? 'lg:pl-[76px]' : 'lg:pl-64')}>
        <header className="sticky top-0 z-20 border-b border-border bg-surface/85 backdrop-blur">
          <div className="flex h-16 items-center gap-3 px-4 sm:px-6">
            <button onClick={() => setMobileOpen(true)} className="rounded-lg p-2 text-muted hover:bg-surface2 hover:text-fg lg:hidden" aria-label="Abrir menú">
              <Icon name="menu" className="h-5 w-5" />
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-lg font-bold leading-tight">{page.title}</h1>
              <p className="hidden truncate text-xs text-muted sm:block">{page.subtitle}</p>
            </div>

            <button onClick={toggleTheme} className="rounded-lg p-2 text-muted transition-colors hover:bg-surface2 hover:text-fg" aria-label={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'} title={theme === 'dark' ? 'Modo claro' : 'Modo oscuro'}>
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} className="h-5 w-5" />
            </button>

            <div className="relative" ref={bellRef}>
              <button
                onClick={() => setBellOpen((o) => !o)}
                className="relative rounded-lg p-2 text-muted transition-colors hover:bg-surface2 hover:text-fg"
                aria-label={`Notificaciones${unread ? `: ${unread} sin leer` : ''}`}
                aria-expanded={bellOpen}
              >
                <Icon name="bell" className="h-5 w-5" />
                {unread > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
                    {unread > 99 ? '99+' : unread}
                  </span>
                )}
              </button>

              {bellOpen && (
                <div className="absolute right-0 top-12 z-50 w-[min(92vw,380px)] overflow-hidden rounded-xl border border-border bg-surface shadow-2xl animate-slide-up">
                  <div className="flex items-center justify-between border-b border-border px-4 py-3">
                    <p className="text-sm font-semibold">Notificaciones</p>
                    <div className="flex items-center gap-1">
                      <button onClick={handleGenerateNotifications} disabled={generating} className="rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10 disabled:opacity-50">
                        {generating ? 'Revisando…' : 'Actualizar'}
                      </button>
                      {unread > 0 && (
                        <button onClick={() => markAllRead()} className="rounded-md px-2 py-1 text-xs font-medium text-muted hover:bg-surface2 hover:text-fg">
                          Marcar leídas
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="max-h-[420px] overflow-y-auto">
                    {notifLoading ? (
                      <div className="space-y-2 p-4"><div className="skeleton h-12 w-full" /><div className="skeleton h-12 w-full" /></div>
                    ) : items.length === 0 ? (
                      <div className="px-4 py-10 text-center">
                        <Icon name="bell" className="mx-auto mb-2 h-8 w-8 text-muted/50" />
                        <p className="text-sm text-muted">No tienes notificaciones.</p>
                        <p className="mt-1 text-xs text-muted">Usa «Actualizar» para revisar vencimientos y novedades.</p>
                      </div>
                    ) : (
                      items.map((n) => (
                        <button
                          key={n.id}
                          onClick={() => openNotification(n.id, n.link)}
                          className={cx('flex w-full items-start gap-3 border-b border-border/60 px-4 py-3 text-left transition-colors last:border-0 hover:bg-surface2', !n.read && 'bg-primary/[0.04]')}
                        >
                          <span className={cx('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.priority === 'alta' ? 'bg-red-500' : n.priority === 'baja' ? 'bg-slate-400' : 'bg-primary', n.read ? 'opacity-30' : '')} />
                          <span className="min-w-0 flex-1">
                            <span className={cx('block text-sm leading-snug', !n.read ? 'font-semibold' : 'font-medium text-muted')}>{n.title}</span>
                            <span className="mt-0.5 block text-xs leading-relaxed text-muted">{n.message}</span>
                            <span className="mt-1 block text-[11px] text-muted/80" title={formatDateTime(n.created_at)}>{timeAgo(n.created_at)}</span>
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button onClick={() => navigate('/perfil')} className="hidden h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-primary transition-colors hover:bg-primary/20 sm:flex" aria-label="Ir a mi perfil">
              <Icon name="user" className="h-5 w-5" />
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
