import { useEffect, useMemo, useState } from 'react';
import { HashRouter as Router, Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { Package, LayoutDashboard, ArrowRightLeft, Users, ClipboardCheck, LogOut, Bell, BookOpen } from 'lucide-react';
import './index.css';
import { apiFetch, clearAuthToken, getAuthToken, hasAnyPermission, setAuthToken } from './lib/api';

import Dashboard from './pages/Dashboard';
import Inventory from './pages/Inventory';
import Movement from './pages/Movement';
import Audits from './pages/Audits';
import Assets from './pages/Assets';
import Operations from './pages/Operations';
import Stores from './pages/Stores';
import Textbooks from './pages/Textbooks';
import UsersPage from './pages/Users';

const NAV_ITEMS = [
  { label: 'Dashboard', path: '/', icon: <LayoutDashboard size={18} />, permissions: ['dashboard:view'] },
  { label: 'Stores', path: '/stores', icon: <Package size={18} />, permissions: ['requisition:view', 'requisition:create', 'stock_receipt:view', 'stock_receipt:create'] },
  { label: 'Issue / Return', path: '/movement', icon: <ArrowRightLeft size={18} />, permissions: ['movement:manage', 'movement:view'] },
  { label: 'Inventory', path: '/inventory', icon: <Package size={18} />, permissions: ['inventory:read'] },
  { label: 'Assets', path: '/assets', icon: <Package size={18} />, permissions: ['assets:view'] },
  { label: 'Operations', path: '/operations', icon: <ClipboardCheck size={18} />, permissions: ['stock_count:view', 'system:backup:view', 'system:export'] },
  { label: 'Library', path: '/library', icon: <BookOpen size={18} />, permissions: ['textbooks:view'] },
  { label: 'Audits', path: '/audits', icon: <ClipboardCheck size={18} />, permissions: ['audits:view'] },
  { label: 'Users', path: '/users', icon: <Users size={18} />, permissions: ['users:manage'] },
];

const pageTitles: Record<string, string> = {
  '/': 'Dashboard',
  '/stores': 'Stores Control',
  '/movement': 'Issue & Return',
  '/inventory': 'Inventory',
  '/assets': 'Asset Control',
  '/operations': 'Operations',
  '/library': 'Library',
  '/textbooks': 'Library',
  '/audits': 'Audits',
  '/users': 'User Management',
};

function defaultPathForUser(user: any) {
  return NAV_ITEMS.find((item) => hasAnyPermission(user, item.permissions))?.path || '/';
}

const Sidebar = ({ user }: any) => {
  const navigate = useNavigate();
  const location = useLocation();
  const filtered = NAV_ITEMS.filter((item) => hasAnyPermission(user, item.permissions));

  return (
    <div className="sidebar">
      <div className="sidebar-brand">
        <div className="brand-logo">
          <div className="brand-icon"><Package size={18} /></div>
          <div className="brand-text">
            <h2>St. Clare&apos;s</h2>
            <span>Inventory System</span>
          </div>
        </div>
      </div>
      <div className="sidebar-nav">
        <div className="nav-section-label">Menu</div>
        {filtered.map((item) => (
          <div
            key={item.path}
            className={`nav-item ${location.pathname === item.path ? 'active' : ''}`}
            onClick={() => navigate(item.path)}
          >
            {item.icon}
            <span>{item.label}</span>
          </div>
        ))}
      </div>
      <div className="sidebar-footer">
        <div style={{ padding: '8px 12px', color: 'rgba(255,255,255,0.4)', fontSize: 11 }}>
          v1.0.0 • Offline Ready
        </div>
      </div>
    </div>
  );
};

const Topbar = ({ user, onLogout, pageTitle }: any) => (
  <div className="topbar">
    <div className="topbar-title">{pageTitle}</div>
    <div className="topbar-right">
      <button className="icon-btn" title="Notifications">
        <Bell size={18} />
      </button>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, borderLeft: '1px solid var(--border)', paddingLeft: 12 }}>
        <div className="topbar-avatar">{user?.name?.charAt(0) || 'U'}</div>
        <div className="topbar-user">
          <strong>{user?.name || 'User'}</strong>
          <small>{user?.role || 'Role'}</small>
        </div>
        <button className="icon-btn" onClick={onLogout} title="Sign Out">
          <LogOut size={16} />
        </button>
      </div>
    </div>
  </div>
);

const ProtectedRoute = ({ user, permissions, children }: any) => {
  if (!hasAnyPermission(user, permissions)) {
    return <Navigate to={defaultPathForUser(user)} replace />;
  }
  return children;
};

const AppLayout = ({ user, onLogout }: any) => {
  const location = useLocation();
  const title = pageTitles[location.pathname] || "St. Clare's IMS";
  const fallbackPath = useMemo(() => defaultPathForUser(user), [user]);

  return (
    <div className="app-container">
      <Sidebar user={user} />
      <div className="main-content">
        <Topbar user={user} onLogout={onLogout} pageTitle={title} />
        <div className="page-content">
          <Routes>
            <Route path="/" element={<ProtectedRoute user={user} permissions={['dashboard:view']}><Dashboard user={user} /></ProtectedRoute>} />
            <Route path="/stores" element={<ProtectedRoute user={user} permissions={['requisition:view', 'requisition:create', 'stock_receipt:view', 'stock_receipt:create']}><Stores user={user} /></ProtectedRoute>} />
            <Route path="/movement" element={<ProtectedRoute user={user} permissions={['movement:manage', 'movement:view']}><Movement user={user} /></ProtectedRoute>} />
            <Route path="/inventory" element={<ProtectedRoute user={user} permissions={['inventory:read']}><Inventory user={user} /></ProtectedRoute>} />
            <Route path="/assets" element={<ProtectedRoute user={user} permissions={['assets:view']}><Assets user={user} /></ProtectedRoute>} />
            <Route path="/operations" element={<ProtectedRoute user={user} permissions={['stock_count:view', 'system:backup:view', 'system:export']}><Operations user={user} /></ProtectedRoute>} />
            <Route path="/library" element={<ProtectedRoute user={user} permissions={['textbooks:view']}><Textbooks user={user} /></ProtectedRoute>} />
            <Route path="/textbooks" element={<Navigate to="/library" replace />} />
            <Route path="/audits" element={<ProtectedRoute user={user} permissions={['audits:view']}><Audits user={user} /></ProtectedRoute>} />
            <Route path="/users" element={<ProtectedRoute user={user} permissions={['users:manage']}><UsersPage currentUser={user} /></ProtectedRoute>} />
            <Route path="*" element={<Navigate to={fallbackPath} replace />} />
          </Routes>
        </div>
      </div>
    </div>
  );
};

const Login = ({ onLogin }: { onLogin: (user: any, token: string) => void }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const res = await apiFetch('/login', {
        method: 'POST',
        body: JSON.stringify({ username, password })
      });
      const data = await res.json();
      if (res.ok) {
        onLogin(data.user, data.token);
      } else {
        setError(data.error || 'Login failed');
      }
    } catch {
      setError('Cannot connect to server.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-wrap">
      <div className="auth-card animate-in">
        <div className="auth-logo"><Package size={28} /></div>
        <h2 className="auth-title">St. Clare&apos;s IMS</h2>
        <p className="auth-sub">Sign in to manage inventory</p>
        {error && <div className="error-box">{error}</div>}
        <form onSubmit={submit}>
          <div className="form-group">
            <label className="form-label">Username</label>
            <input className="form-control" value={username} onChange={(e) => setUsername(e.target.value)} required autoFocus />
          </div>
          <div className="form-group">
            <label className="form-label">Password</label>
            <input className="form-control" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>
          <button className="btn btn-primary btn-full btn-lg" type="submit" disabled={loading} style={{ marginTop: 8 }}>
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
};

export default function App() {
  const [user, setUser] = useState<any>(null);
  const [booting, setBooting] = useState(true);

  useEffect(() => {
    const restoreSession = async () => {
      const token = getAuthToken();
      if (!token) {
        setBooting(false);
        return;
      }

      try {
        const res = await apiFetch('/me');
        if (res.ok) {
          const data = await res.json();
          setUser(data.user);
        } else {
          clearAuthToken();
        }
      } catch {
        clearAuthToken();
      } finally {
        setBooting(false);
      }
    };

    const handleUnauthorized = () => {
      setUser(null);
    };

    restoreSession();
    window.addEventListener('stclares:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('stclares:unauthorized', handleUnauthorized);
  }, []);

  const handleLogin = (nextUser: any, token: string) => {
    setAuthToken(token);
    setUser(nextUser);
  };

  const handleLogout = async () => {
    try {
      if (getAuthToken()) {
        await apiFetch('/logout', { method: 'POST' });
      }
    } catch {
      // best effort logout
    } finally {
      clearAuthToken();
      setUser(null);
    }
  };

  if (booting) {
    return <div className="loading" style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>Loading session...</div>;
  }

  if (!user) {
    return <Login onLogin={handleLogin} />;
  }

  return (
    <Router>
      <AppLayout user={user} onLogout={handleLogout} />
    </Router>
  );
}
