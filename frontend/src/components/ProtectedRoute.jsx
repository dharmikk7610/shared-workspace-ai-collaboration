import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { PageLoader } from './ui';
import { WorkspacesProvider } from '../context/WorkspacesContext';

export function ProtectedRoute() {
  const { isAuthenticated, loading } = useAuth();
  const location = useLocation();
  if (loading) return <PageLoader label="Restoring your session…" />;
  if (!isAuthenticated) return <Navigate to="/login" replace state={{ from: location }} />;
  return (
    <WorkspacesProvider>
      <Outlet />
    </WorkspacesProvider>
  );
}

export function GuestRoute() {
  const { isAuthenticated, loading } = useAuth();
  if (loading) return <PageLoader label="Restoring your session…" />;
  return isAuthenticated ? <Navigate to="/" replace /> : <Outlet />;
}
