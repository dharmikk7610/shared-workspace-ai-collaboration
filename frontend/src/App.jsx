import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { AuthProvider } from './context/AuthContext';
import { GuestRoute, ProtectedRoute } from './components/ProtectedRoute';
import AppLayout from './layouts/AppLayout';
import Login from './pages/Login';
import Register from './pages/Register';
import Dashboard from './pages/Dashboard';
import Workspace from './pages/Workspace';
import Profile from './pages/Profile';
import NotFound from './pages/NotFound';
import { PageLoader } from './components/ui';

// The editor (TipTap + Yjs + Hocuspocus) is the heaviest chunk; load it on demand.
const DocumentEditor = lazy(() => import('./pages/DocumentEditor'));

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<GuestRoute />}>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
          </Route>
          <Route element={<ProtectedRoute />}>
            <Route element={<AppLayout />}>
              <Route path="/" element={<Dashboard />} />
              <Route path="/workspaces/:id" element={<Workspace />} />
              <Route path="/profile" element={<Profile />} />
            </Route>
            <Route
              path="/documents/:id"
              element={
                <Suspense fallback={<PageLoader label="Loading editor…" />}>
                  <DocumentEditor />
                </Suspense>
              }
            />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
      <Toaster position="bottom-right" richColors closeButton />
    </AuthProvider>
  );
}
