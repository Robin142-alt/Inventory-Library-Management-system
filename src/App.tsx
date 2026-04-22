import { useState } from 'react';
import { HashRouter as Router, Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { Package, LayoutDashboard, ArrowRightLeft, Users, ClipboardCheck, LogOut, Bell, X } from 'lucide-react';
import './index.css';

import Dashboard from './pages/Dashboard';
import Inventory from './pages/Inventory';
import Movement from './pages/Movement';
import Audits from './pages/Audits';
import UsersPage from './pages/Users';

const API = 'http://localhost:4000/api';

// ── SIDEBAR ───────────────────────────────────
const Sidebar = ({ user }: any) => {
  const navigate = useNavigate();
  const location = useLocation();
  const path = location.pathname;

  const nav = [
    { label: 'Dashboard', path: '/', icon: <LayoutDashboard size={18} /> },
    { label: 'Issue / Return', path: '/movement', icon: <ArrowRightLeft size={18} /> },
    { label: 'Inventory', path: '/inventory', icon: <Package size={18} /> },
    { label: 'Audits', path: '/audits', icon: <ClipboardCheck size={18} /> },
    { label: 'Users', path: '/users', icon: <Users size={18} />, admin: true },
  ];

  const filtered = nav.filter(n => !n.admin || user?.role === 'ADMIN');

  return (
    <div className="sidebar">
      <div className="sidebar-brand">
        <div className="brand-logo">
          <div className="brand-icon"><Package size={18} /></div>
          <div className="brand-text">
            <h2>St. Clare's</h2>
            <span>Inventory System</span>
          </div>
        </div>
      </div>
      <div className="sidebar-nav">
        <div className="nav-section-label">Menu</div>
        {filtered.map(n => (
          <div
            key={n.path}
            className={`nav-item ${path === n.path ? 'active' : ''}`}
            onClick={() => navigate(n.path)}
          >
            {n.icon}
            <span>{n.label}</span>
          </div>
        ))}
      </div>
      <div className="sidebar-footer">
        <div style={{ padding: '8px 12px', color: 'rgba(255,255,255,0.4)', fontSize: 11 }}>
          v1.0 • Offline Ready
        </div>
      </div>
    </div>
  );
};

// ── TOPBAR ────────────────────────────────────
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

// ── PAGE TITLE MAP ───────────────────────────
const pageTitles: Record<string, string> = {
  '/': 'Dashboard',
  '/movement': 'Issue & Return',
  '/inventory': 'Inventory',
  '/audits': 'Audits',
  '/users': 'User Management',
};

const AppLayout = ({ user, onLogout }: any) => {
  const location = useLocation();
  const title = pageTitles[location.pathname] || 'St. Clare\'s IMS';

  return (
    <div className="app-container">
      <Sidebar user={user} />
      <div className="main-content">
        <Topbar user={user} onLogout={onLogout} pageTitle={title} />
        <div className="page-content">
          <Routes>
            <Route path="/" element={<Dashboard user={user} />} />
            <Route path="/movement" element={<Movement user={user} />} />
            <Route path="/inventory" element={<Inventory user={user} />} />
            <Route path="/audits" element={<Audits user={user} />} />
            <Route path="/users" element={<UsersPage currentUser={user} />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </div>
    </div>
  );
};

// ── LOGIN ─────────────────────────────────────
const Login = ({ onLogin }: { onLogin: (u: any) => void }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
      });
      const data = await res.json();
      if (res.ok) onLogin(data.user);
      else setError(data.error || 'Login failed');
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
        <h2 className="auth-title">St. Clare's IMS</h2>
        <p className="auth-sub">Sign in to manage inventory</p>
        {error && <div className="error-box">{error}</div>}
        <form onSubmit={submit}>
          <div className="form-group">
            <label className="form-label">Username</label>
            <input className="form-control" value={username} onChange={e => setUsername(e.target.value)} required autoFocus />
          </div>
          <div className="form-group">
            <label className="form-label">Password</label>
            <input className="form-control" type="password" value={password} onChange={e => setPassword(e.target.value)} required />
          </div>
          <button className="btn btn-primary btn-full btn-lg" type="submit" disabled={loading} style={{ marginTop: 8 }}>
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
};

// ── APP ───────────────────────────────────────
export default function App() {
  const [user, setUser] = useState<any>(null);

  if (!user) return <Login onLogin={setUser} />;

  return (
    <Router>
      <AppLayout user={user} onLogout={() => setUser(null)} />
    </Router>
  );
}
