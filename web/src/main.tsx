import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, NavLink, Outlet, Route, Routes } from 'react-router';
import { AuthProvider, useAuth } from './auth';
import { Account } from './pages/Account';
import { Accounts } from './pages/Accounts';
import { OAuthCallback } from './pages/OAuthCallback';
import { AcceptInvite } from './pages/AcceptInvite';
import { AdminUsers } from './pages/AdminUsers';
import { Forgot } from './pages/Forgot';
import { Home } from './pages/Home';
import { Login } from './pages/Login';
import { Reset } from './pages/Reset';
import './styles.css';

function Layout() {
  const { user, logout } = useAuth();
  return (
    <div className="layout">
      <header>
        <strong>Organizador</strong>
        <nav>
          <NavLink to="/" end>Dashboard</NavLink>
          <NavLink to="/cuentas">Mis cuentas</NavLink>
          {user?.role === 'admin' && <NavLink to="/admin/usuarios">Usuarios</NavLink>}
          <NavLink to="/cuenta">Mi perfil</NavLink>
        </nav>
        <span className="spacer" />
        <span className="muted">{user?.name}</span>
        <button onClick={logout}>Salir</button>
      </header>
      <main><Outlet /></main>
    </div>
  );
}

function RequireAuth({ admin, children }: { admin?: boolean; children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (admin && user.role !== 'admin') return <Navigate to="/" replace />;
  return <>{children}</>;
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  return user ? <Navigate to="/" replace /> : <>{children}</>;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<PublicOnly><Login /></PublicOnly>} />
          <Route path="/olvide" element={<PublicOnly><Forgot /></PublicOnly>} />
          <Route path="/restablecer" element={<Reset />} />
          <Route path="/invitacion" element={<PublicOnly><AcceptInvite /></PublicOnly>} />
          <Route element={<RequireAuth><Layout /></RequireAuth>}>
            <Route path="/" element={<Home />} />
            <Route path="/cuentas" element={<Accounts />} />
            <Route path="/oauth/callback/:provider" element={<OAuthCallback />} />
            <Route path="/cuenta" element={<Account />} />
            <Route path="/admin/usuarios" element={<RequireAuth admin><AdminUsers /></RequireAuth>} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  </StrictMode>,
);
