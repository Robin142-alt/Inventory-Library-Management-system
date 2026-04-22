import { useState, useEffect } from 'react';
import { Plus, Trash2, X, Shield } from 'lucide-react';

const API = 'http://localhost:4000/api';

const ROLE_COLORS: Record<string, string> = {
  ADMIN: 'badge-damaged',
  STOREKEEPER: 'badge-inuse',
  TEACHER: 'badge-available',
  AUDITOR: 'badge-blue',
};

export default function UsersPage({ currentUser }: any) {
  const [users, setUsers] = useState<any[]>([]);
  const [roles, setRoles] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [form, setForm] = useState({ name: '', username: '', password: '', role_id: '' });

  const load = async () => {
    try {
      const [uRes, rRes] = await Promise.all([fetch(`${API}/users`), fetch(`${API}/roles`)]);
      setUsers(await uRes.json());
      setRoles(await rRes.json());
    } catch { }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch(`${API}/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form)
      });
      const data = await res.json();
      if (res.ok) {
        setMsg({ type: 'success', text: `User "${form.name}" created.` });
        setForm({ name: '', username: '', password: '', role_id: '' });
        load();
        setTimeout(() => { setModal(false); setMsg(null); }, 800);
      } else { setMsg({ type: 'error', text: data.error }); }
    } catch { setMsg({ type: 'error', text: 'Server error.' }); }
    finally { setSaving(false); }
  };

  const handleDelete = async (id: number, name: string) => {
    if (id === currentUser?.id) return alert('Cannot delete your own account.');
    if (!confirm(`Remove user "${name}"?`)) return;
    await fetch(`${API}/users/${id}`, { method: 'DELETE' });
    load();
  };

  if (loading) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>Loading users...</div>;

  return (
    <div className="animate-in">
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 16 }}>
        <button className="btn btn-primary" onClick={() => { setMsg(null); setModal(true); }}>
          <Plus size={16} /> Add User
        </button>
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', fontWeight: 700, fontSize: 14 }}>
          <Shield size={16} style={{ display: 'inline', marginRight: 8 }} />System Users ({users.length})
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Username</th>
                <th>Role</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map(u => (
                <tr key={u.id} style={{ background: u.id === currentUser?.id ? 'var(--primary-light)' : undefined }}>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div style={{ width: 32, height: 32, borderRadius: '50%', background: 'var(--primary)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 13, flexShrink: 0 }}>
                        {u.name?.charAt(0)}
                      </div>
                      <span style={{ fontWeight: 600 }}>{u.name} {u.id === currentUser?.id && <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>(you)</span>}</span>
                    </div>
                  </td>
                  <td style={{ color: 'var(--text-muted)', fontSize: 13 }}>{u.username}</td>
                  <td><span className={`badge ${ROLE_COLORS[u.role] || 'badge-gray'}`}>{u.role}</span></td>
                  <td>
                    {u.username !== 'admin' && u.id !== currentUser?.id && (
                      <button className="btn btn-danger btn-sm" onClick={() => handleDelete(u.id, u.name)}><Trash2 size={13} /></button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Role descriptions */}
      <div className="card" style={{ marginTop: 16 }}>
        <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 12 }}>Role Permissions</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {[
            { role: 'ADMIN', desc: 'Full control — manage users, inventory, and settings' },
            { role: 'STOREKEEPER', desc: 'Issue, return, and audit items' },
            { role: 'TEACHER', desc: 'View inventory and request items only' },
            { role: 'AUDITOR', desc: 'Conduct audits and view reports' },
          ].map(r => (
            <div key={r.role} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
              <span className={`badge ${ROLE_COLORS[r.role] || 'badge-gray'}`} style={{ minWidth: 90, justifyContent: 'center' }}>{r.role}</span>
              <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{r.desc}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Add User Modal */}
      {modal && (
        <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) setModal(false); }}>
          <div className="modal animate-in">
            <div className="modal-header">
              <div className="modal-title">Add New User</div>
              <button className="icon-btn" onClick={() => setModal(false)}><X size={18} /></button>
            </div>

            {msg && <div className={msg.type === 'success' ? 'success-box' : 'error-box'} style={{ marginBottom: 16 }}>{msg.text}</div>}

            <form onSubmit={handleAdd}>
              <div className="form-group">
                <label className="form-label">Full Name *</label>
                <input className="form-control" required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="e.g. Jane Wanjiku" />
              </div>
              <div className="form-group">
                <label className="form-label">Username *</label>
                <input className="form-control" required value={form.username} onChange={e => setForm({ ...form, username: e.target.value })} placeholder="e.g. jane.wanjiku" />
              </div>
              <div className="form-group">
                <label className="form-label">Password *</label>
                <input className="form-control" type="password" required value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} placeholder="Minimum 6 characters" minLength={6} />
              </div>
              <div className="form-group">
                <label className="form-label">Role *</label>
                <select className="form-control" required value={form.role_id} onChange={e => setForm({ ...form, role_id: e.target.value })}>
                  <option value="">Select role...</option>
                  {roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              </div>
              <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
                <button type="button" className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" style={{ flex: 2 }} disabled={saving}>
                  {saving ? 'Creating...' : 'Create User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
