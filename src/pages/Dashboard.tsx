import { useState, useEffect } from 'react';
import { ArrowUpRight, ArrowDownLeft, AlertTriangle, Clock } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { apiFetch, hasPermission } from '../lib/api';

export default function Dashboard({ user }: any) {
  const [stats, setStats] = useState<any>(null);
  const navigate = useNavigate();
  const canManageMovement = hasPermission(user, 'movement:manage');

  useEffect(() => {
    apiFetch('/dashboard/stats').then(r => r.json()).then(setStats).catch(() => {});
  }, []);

  if (!stats) return <div className="loading" style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>Loading dashboard...</div>;

  const timeAgo = (ts: string) => {
    const diff = Date.now() - new Date(ts).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    return `${Math.floor(hrs / 24)}d ago`;
  };

  return (
    <div className="animate-in">
      {/* Quick Actions */}
      {canManageMovement && (
        <div className="quick-actions">
          <button className="quick-btn issue" onClick={() => navigate('/movement')}>
            <ArrowUpRight size={20} /> Issue Item
          </button>
          <button className="quick-btn return" onClick={() => navigate('/movement?tab=return')}>
            <ArrowDownLeft size={20} /> Return Item
          </button>
        </div>
      )}

      {/* Stats */}
      <div className="stats-grid">
        <div className="stat-card" onClick={() => canManageMovement && navigate('/movement')} style={{ cursor: canManageMovement ? 'pointer' : 'default' }}>
          <div className="stat-icon blue"><ArrowUpRight size={22} /></div>
          <div className="stat-info">
            <h3>{stats.todays_issued}</h3>
            <p>Issued Today</p>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon green"><ArrowDownLeft size={22} /></div>
          <div className="stat-info">
            <h3>{stats.todays_returned}</h3>
            <p>Returned Today</p>
          </div>
        </div>
        <div className="stat-card" onClick={() => canManageMovement && navigate('/movement?tab=return')} style={{ cursor: canManageMovement ? 'pointer' : 'default' }}>
          <div className="stat-icon amber"><Clock size={22} /></div>
          <div className="stat-info">
            <h3>{stats.items_out}</h3>
            <p>Items Out</p>
          </div>
        </div>
        <div className="stat-card" onClick={() => navigate('/inventory')}>
          <div className="stat-icon red"><AlertTriangle size={22} /></div>
          <div className="stat-info">
            <h3>{stats.low_stock}</h3>
            <p>Low Stock</p>
          </div>
        </div>
      </div>

      <div className="two-col">
        {/* Alerts */}
        <div className="card">
          <div className="section-header">
            <div>
              <div className="section-title">⚠️ Needs Attention</div>
              <div className="section-sub">{stats.not_returned + stats.low_stock} alerts</div>
            </div>
          </div>

          <div className="alert-list">
            {stats.not_returned_items.map((a: any) => (
              <div className="alert-item warn" key={a.id}>
                <div className="alert-item-text">
                  <strong>{a.item_name}</strong>
                  <span>Held by {a.user_name} • Not returned yet</span>
                </div>
              </div>
            ))}
            {stats.low_stock_items.map((a: any, i: number) => (
              <div className="alert-item danger" key={`ls-${i}`}>
                <div className="alert-item-text">
                  <strong>{a.name}</strong>
                  <span>Only {a.quantity} {a.unit_type} left (min: {a.min_stock_level})</span>
                </div>
              </div>
            ))}
            {stats.not_returned_items.length === 0 && stats.low_stock_items.length === 0 && (
              <div className="empty-state"><p>All clear! No alerts right now.</p></div>
            )}
          </div>
        </div>

        {/* Recent Activity */}
        <div className="card">
          <div className="section-header">
            <div>
              <div className="section-title">📋 Recent Activity</div>
              <div className="section-sub">Latest transactions</div>
            </div>
          </div>

          <div className="alert-list">
            {stats.recent_activity.map((a: any) => (
              <div className={`alert-item ${a.action_type === 'ISSUE' ? 'warn' : a.action_type === 'RETURN' ? 'info' : 'info'}`} key={a.id}>
                <div className="alert-item-text">
                  <strong>
                    {a.action_type === 'ISSUE' && '↗ '}
                    {a.action_type === 'RETURN' && '↙ '}
                    {a.action_type === 'CONSUME' && '📦 '}
                    {a.action_type === 'TRANSFER' && '🔄 '}
                    {a.item_name}
                  </strong>
                  <span>
                    {a.action_type === 'ISSUE' ? `Issued to ${a.user_name}` : 
                     a.action_type === 'RETURN' ? `Returned by ${a.user_name}` : 
                     `${a.action_type.toLowerCase()} by ${a.user_name}`}
                    {' • '}{timeAgo(a.timestamp)}
                  </span>
                </div>
                <span className={`badge ${a.status === 'IN USE' ? 'badge-inuse' : 'badge-available'}`}>
                  {a.status === 'IN USE' ? 'In Use' : a.status === 'RETURNED' ? 'Returned' : 'Done'}
                </span>
              </div>
            ))}
            {stats.recent_activity.length === 0 && (
              <div className="empty-state"><p>No activity yet today.</p></div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
