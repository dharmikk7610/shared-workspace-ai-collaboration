import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { FolderKanban, LayoutDashboard, LogOut, Menu, Plus, Settings, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useWorkspaces } from '../context/WorkspacesContext';
import { Logo } from '../components/Logo';
import { CreateWorkspaceModal } from '../components/Modals';
import { Avatar, cx, Spinner } from '../components/ui';

function NavItem({ to, icon: Icon, children, end, onClick }) {
  return (
    <NavLink
      to={to}
      end={end}
      onClick={onClick}
      className={({ isActive }) =>
        cx(
          'group flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors',
          isActive ? 'bg-white text-zinc-900 shadow-xs ring-1 ring-zinc-200/70' : 'text-zinc-600 hover:bg-zinc-200/50 hover:text-zinc-900',
        )
      }
    >
      {({ isActive }) => (
        <>
          {Icon && <Icon className={cx('h-4 w-4 shrink-0', isActive ? 'text-brand-600' : 'text-zinc-400')} />}
          <span className="truncate">{children}</span>
        </>
      )}
    </NavLink>
  );
}

export function Sidebar({ onNavigate }) {
  const { user, logout } = useAuth();
  const { workspaces, loading } = useWorkspaces();
  const [creating, setCreating] = useState(false);
  const navigate = useNavigate();

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center px-4">
        <Logo />
      </div>
      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-3 scrollbar-thin">
        <div className="space-y-0.5">
          <NavItem to="/" icon={LayoutDashboard} end onClick={onNavigate}>
            Dashboard
          </NavItem>
          <NavItem to="/profile" icon={Settings} onClick={onNavigate}>
            Profile & settings
          </NavItem>
        </div>
        <div>
          <div className="mb-1.5 flex items-center justify-between px-2.5">
            <span className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">Workspaces</span>
            <button
              onClick={() => setCreating(true)}
              className="rounded-md p-1 text-zinc-400 hover:bg-zinc-200/60 hover:text-zinc-700"
              title="Create workspace"
              aria-label="Create workspace"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="space-y-0.5">
            {loading && !workspaces.length ? (
              <div className="px-2.5 py-2">
                <Spinner className="h-4 w-4" />
              </div>
            ) : workspaces.length === 0 ? (
              <p className="px-2.5 py-1 text-xs text-zinc-400">No workspaces yet</p>
            ) : (
              workspaces.map((w) => (
                <NavItem key={w.id} to={`/workspaces/${w.id}`} icon={FolderKanban} onClick={onNavigate}>
                  {w.name}
                </NavItem>
              ))
            )}
          </div>
        </div>
      </nav>
      <div className="border-t border-zinc-200/70 p-3">
        <div className="flex items-center gap-2.5 rounded-lg px-1.5 py-1">
          <Avatar name={user?.name} id={user?.id} size="sm" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-zinc-800">{user?.name}</p>
            <p className="truncate text-xs text-zinc-500">{user?.email}</p>
          </div>
          <button
            onClick={() => {
              logout();
              navigate('/login');
            }}
            className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-200/60 hover:text-zinc-700"
            title="Log out"
            aria-label="Log out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
      <CreateWorkspaceModal open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}

export default function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  return (
    <div className="flex h-full">
      <aside className="hidden w-64 shrink-0 border-r border-zinc-200/70 bg-zinc-100/60 lg:block">
        <Sidebar />
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-zinc-900/30" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 bg-zinc-50 shadow-xl">
            <button className="absolute top-3.5 right-3 rounded-md p-1.5 text-zinc-500 hover:bg-zinc-200" onClick={() => setMobileOpen(false)} aria-label="Close menu">
              <X className="h-4 w-4" />
            </button>
            <Sidebar onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center gap-3 border-b border-zinc-200/70 bg-white px-4 lg:hidden">
          <button className="rounded-md p-1.5 text-zinc-600 hover:bg-zinc-100" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </button>
          <Logo />
        </header>
        <main className="flex-1 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
