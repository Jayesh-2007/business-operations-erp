import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  Command,
  Factory,
  FileText,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Search,
  ShoppingCart,
  Truck,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { fetchHealth } from '../../api/client.js';
import { globalSearchApi } from '../../api/dashboard.js';
import { useAuth } from '../../context/AuthContext.jsx';

const MASTER_MENU_ITEMS = [
  { label: 'App Dashboard', to: '/', icon: LayoutDashboard, module: null },
  { label: 'Sale Orders', to: '/sales', icon: ShoppingCart, module: 'sales' },
  { label: 'Purchase Orders', to: '/purchases', icon: Truck, module: 'purchase' },
  { label: 'Manufacturing Orders', to: '/manufacturing', icon: Factory, module: 'manufacturing' },
  { label: 'Bills of Materials', to: '/boms', icon: Layers, module: 'bom' },
  { label: 'Products', to: '/products', icon: Package, module: 'product' },
  { label: 'Audit Logs', to: '/audit-logs', icon: FileText, module: 'auditLogs' },
];

export function AppShell({ children }) {
  const { user, isSystemAdmin, canAccessModule, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
      if (e.key === 'Escape') {
        setPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const { data: searchData } = useQuery({
    queryKey: ['global-search', paletteQuery],
    queryFn: () => globalSearchApi(paletteQuery),
    enabled: paletteOpen && paletteQuery.trim().length > 0,
  });

  const { data: health, isError, isLoading } = useQuery({
    queryKey: ['health'],
    queryFn: fetchHealth,
    retry: false,
    refetchInterval: 15000,
  });

  const apiOnline = Boolean(health?.ok);

  const visibleMenuItems = MASTER_MENU_ITEMS.filter(
    (item) => !item.module || canAccessModule(item.module, 'view')
  );

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Header Bar (matches Excalidraw Master Layout) */}
      <header className="h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between sticky top-0 z-30">
        {/* Left: Hamburger Menu Button */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            className="p-2 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700"
            aria-label="Open Master Menu"
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>

        {/* Center: App Logo and Name Pill */}
        <Link
          to="/"
          className="px-4 py-1.5 rounded-full bg-slate-900 text-white text-xs sm:text-sm font-semibold tracking-tight hover:bg-slate-800 transition flex items-center gap-2"
        >
          <span className="text-amber-400 font-bold">SF</span>
          <span>Shiv Furniture Works</span>
        </Link>

        {/* Right: Command Palette, API Status Pill & User Login Avatar */}
        <div className="flex items-center gap-3 relative">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-500 transition"
          >
            <Search className="w-3.5 h-3.5" />
            <span>Quick jump...</span>
            <kbd className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-mono text-slate-500">
              <Command className="w-2.5 h-2.5" />K
            </kbd>
          </button>
          <span
            className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${
              isLoading
                ? 'bg-slate-100 text-slate-600'
                : apiOnline && !isError
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-amber-50 text-amber-700 border border-amber-200'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            {isLoading
              ? 'Checking API...'
              : apiOnline && !isError
                ? `Online (${health.db?.state ?? 'db'})`
                : 'API Offline'}
          </span>

          <button
            type="button"
            onClick={() => setAvatarMenuOpen((prev) => !prev)}
            className="flex items-center gap-2 pl-1 pr-2.5 py-1 rounded-full border border-slate-200 hover:bg-slate-50 transition"
          >
            <div className="w-7 h-7 rounded-full bg-amber-500 text-slate-950 font-bold text-xs flex items-center justify-center overflow-hidden">
              {user?.avatarDataUrl ? (
                <img src={user.avatarDataUrl} alt={user.name} className="w-full h-full object-cover" />
              ) : (
                (user?.name || user?.loginId || 'U').slice(0, 2).toUpperCase()
              )}
            </div>
            <span className="hidden sm:inline text-xs font-medium text-slate-700">
              {user?.name || user?.loginId}
            </span>
          </button>

          {avatarMenuOpen && (
            <div className="absolute right-0 top-12 w-56 bg-white rounded-xl border border-slate-200 shadow-lg py-2 z-40">
              <div className="px-4 py-2 border-b border-slate-100">
                <div className="text-xs font-semibold text-slate-900">
                  {user?.name || user?.loginId}
                </div>
                <div className="text-[11px] text-slate-500">{user?.position}</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAvatarMenuOpen(false);
                  navigate('/profile');
                }}
                className="w-full text-left px-4 py-2 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2"
              >
                <UserIcon className="w-3.5 h-3.5" />
                User Login Detail Management
              </button>
              {isSystemAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setAvatarMenuOpen(false);
                    navigate('/admin/users');
                  }}
                  className="w-full text-left px-4 py-2 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                >
                  <Users className="w-3.5 h-3.5" />
                  Users & Access Rights
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setAvatarMenuOpen(false);
                  logout();
                  navigate('/login');
                }}
                className="w-full text-left px-4 py-2 text-xs text-rose-600 hover:bg-rose-50 flex items-center gap-2"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Slide-over Master Menu Drawer */}
      {menuOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-slate-950/40"
            onClick={() => setMenuOpen(false)}
          />
          <aside className="relative w-72 bg-slate-900 text-slate-100 flex flex-col shadow-xl z-10">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-400">
                  Master Menu
                </div>
                <div className="text-sm font-bold">Shiv Furniture Works</div>
              </div>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {visibleMenuItems.map((item) => {
                const Icon = item.icon;
                const active = location.pathname === item.to;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setMenuOpen(false)}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition ${
                      active
                        ? 'bg-amber-500/20 text-amber-300 font-medium'
                        : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </Link>
                );
              })}

              {isSystemAdmin && (
                <Link
                  to="/admin/users"
                  onClick={() => setMenuOpen(false)}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition ${
                    location.pathname === '/admin/users'
                      ? 'bg-indigo-500/25 text-indigo-200 font-medium'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Users className="w-4 h-4" />
                  User Management (Admin)
                </Link>
              )}
            </nav>

            <div className="p-4 border-t border-slate-800 text-xs text-slate-400">
              Signed in as <span className="text-slate-200 font-medium">{user?.position}</span>
            </div>
          </aside>
        </div>
      )}

      <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">{children}</main>

      {/* Global Ctrl+K Command Palette */}
      {paletteOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-20 p-4">
          <div
            className="fixed inset-0 bg-slate-950/45"
            onClick={() => setPaletteOpen(false)}
          />
          <div className="relative w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden z-10">
            <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-200">
              <Search className="w-4 h-4 text-slate-400" />
              <input
                type="text"
                autoFocus
                value={paletteQuery}
                onChange={(e) => setPaletteQuery(e.target.value)}
                placeholder="Search SO-, PO-, MO-, BOM-, or Product name..."
                className="flex-1 text-sm focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setPaletteOpen(false)}
                className="text-xs text-slate-400 hover:text-slate-600"
              >
                ESC
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
              {!paletteQuery.trim() ? (
                <div className="p-4 space-y-1">
                  <div className="text-[11px] font-semibold uppercase text-slate-400 mb-2">
                    Quick Navigation
                  </div>
                  {visibleMenuItems.map((item) => (
                    <button
                      key={item.to}
                      type="button"
                      onClick={() => {
                        setPaletteOpen(false);
                        navigate(item.to);
                      }}
                      className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-50 text-xs font-medium text-slate-700 flex items-center justify-between"
                    >
                      <span>{item.label}</span>
                      <span className="text-[11px] text-slate-400">{item.to}</span>
                    </button>
                  ))}
                </div>
              ) : (searchData?.results || []).length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  No matching records found for &ldquo;{paletteQuery}&rdquo;.
                </div>
              ) : (
                (searchData?.results || []).map((r, idx) => (
                  <button
                    key={`${r.type}-${r.title}-${idx}`}
                    type="button"
                    onClick={() => {
                      setPaletteOpen(false);
                      setPaletteQuery('');
                      navigate(r.to);
                    }}
                    className="w-full text-left px-4 py-3 hover:bg-amber-50/60 flex items-center justify-between text-xs"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">{r.title}</div>
                      <div className="text-slate-500">{r.subtitle}</div>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[11px] font-medium">
                      {r.type}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
