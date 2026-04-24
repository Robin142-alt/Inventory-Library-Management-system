import { useEffect, useState } from 'react';
import { Plus, Trash2, X, Shield } from 'lucide-react';
import { apiFetch } from '../lib/api';

const ROLE_COLORS: Record<string, string> = {
  ADMIN: 'badge-damaged',
  PRINCIPAL: 'badge-blue',
  LIBRARIAN: 'badge-inuse',
  STOREKEEPER: 'badge-available',
  TEACHER: 'badge-gray',
  PREFECT: 'badge-gray',
  AUDITOR: 'badge-blue',
};

const ROLE_DESCRIPTIONS = [
  { role: 'ADMIN', desc: 'Full control over users, data, backups, and system settings.' },
  { role: 'PRINCIPAL', desc: 'School-wide visibility, approvals, exceptions, and oversight reports.' },
  { role: 'LIBRARIAN', desc: 'Manage borrowers, textbook circulation, and overdue follow-up.' },
  { role: 'STOREKEEPER', desc: 'Manage stock receipts, requisitions, counts, and item issues.' },
  { role: 'TEACHER', desc: 'Search stock, request items, and view textbook records.' },
  { role: 'AUDITOR', desc: 'Review counts, discrepancies, assets, and audit trails.' },
];

export default function UsersPage({ currentUser }: any) {
  const [users, setUsers] = useState<any[]>([]);
  const [roles, setRoles] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [form, setForm] = useState({
    name: '',
    username: '',
    password: '',
    role_id: '',
    department_id: ''
  });

  const load = async () => {
    try {
      const [usersRes, rolesRes, departmentsRes] = await Promise.all([
        apiFetch('/users'),
        apiFetch('/roles'),
        apiFetch('/departments')
      ]);

      const [usersData, rolesData, departmentsData] = await Promise.all([
        usersRes.json(),
        rolesRes.json(),
        departmentsRes.json()
      ]);

      setUsers(usersData);
      setRoles(rolesData);
      setDepartments(departmentsData);
    } catch {
      setMsg({ type: 'error', text: 'Could not load user records right now.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const closeModal = () => {
    setModal(false);
    setForm({ name: '', username: '', password: '', role_id: '', department_id: '' });
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);

    try {
      const res = await apiFetch('/users', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          department_id: form.department_id || null
        })
      });
      const data = await res.json();

      if (res.ok) {
        setMsg({ type: 'success', text: `User "${form.name}" created.` });
        await load();
        setTimeout(() => {
          closeModal();
          setMsg(null);
        }, 800);
      } else {
        setMsg({ type: 'error', text: data.error || 'Could not create user.' });
      }
    } catch {
      setMsg({ type: 'error', text: 'Server error.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number, name: string) => {
    if (id === currentUser?.id) {
      alert('Cannot delete your own account.');
      return;
    }
    if (!confirm(`Remove user "${name}"?`)) return;

    const res = await apiFetch(`/users/${id}`, { method: 'DELETE' });
    if (res.ok) {
      await load();
    }
  };

  if (loading) {
    return <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>Loading users...</div>;
  }

  return (
    <div className="animate-in">
      {msg && !modal && (
        <div className={msg.type === 'success' ? 'success-box' : 'error-box'} style={{ marginBottom: 16 }}>
          {msg.text}
        </div>
      )}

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
                <th>Department</th>
                <th>Role</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id} style={{ background: user.id === currentUser?.id ? 'var(--primary-light)' : undefined }}>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div style={{ width: 32, height: 32, borderRadius: '50%', background: 'var(--primary)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 13, flexShrink: 0 }}>
                        {user.name?.charAt(0)}
                      </div>
                      <span style={{ fontWeight: 600 }}>
                        {user.name} {user.id === currentUser?.id && <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>(you)</span>}
                      </span>
                    </div>
                  </td>
                  <td style={{ color: 'var(--text-muted)', fontSize: 13 }}>{user.username}</td>
                  <td style={{ color: 'var(--text-muted)', fontSize: 13 }}>{user.department_name || '-'}</td>
                  <td><span className={`badge ${ROLE_COLORS[user.role] || 'badge-gray'}`}>{user.role}</span></td>
                  <td>
                    {user.username !== 'admin' && user.id !== currentUser?.id && (
                      <button className="btn btn-danger btn-sm" onClick={() => handleDelete(user.id, user.name)}>
                        <Trash2 size={13} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 12 }}>Role Permissions</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {ROLE_DESCRIPTIONS.map((entry) => (
            <div key={entry.role} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
              <span className={`badge ${ROLE_COLORS[entry.role] || 'badge-gray'}`} style={{ minWidth: 90, justifyContent: 'center' }}>{entry.role}</span>
              <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{entry.desc}</span>
            </div>
          ))}
        </div>
      </div>

      {modal && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) closeModal(); }}>
          <div className="modal animate-in">
            <div className="modal-header">
              <div className="modal-title">Add New User</div>
              <button className="icon-btn" onClick={closeModal}><X size={18} /></button>
            </div>

            {msg && <div className={msg.type === 'success' ? 'success-box' : 'error-box'} style={{ marginBottom: 16 }}>{msg.text}</div>}

            <form onSubmit={handleAdd}>
              <div className="form-group">
                <label className="form-label">Full Name *</label>
                <input className="form-control" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Jane Wanjiku" />
              </div>

              <div className="form-group">
                <label className="form-label">Username *</label>
                <input className="form-control" required value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} placeholder="e.g. jane.wanjiku" />
              </div>

              <div className="form-group">
                <label className="form-label">Password *</label>
                <input className="form-control" type="password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="Minimum 6 characters" minLength={6} />
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Role *</label>
                  <select className="form-control" required value={form.role_id} onChange={(e) => setForm({ ...form, role_id: e.target.value })}>
                    <option value="">Select role...</option>
                    {roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">Department</label>
                  <select className="form-control" value={form.department_id} onChange={(e) => setForm({ ...form, department_id: e.target.value })}>
                    <option value="">No department yet</option>
                    {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
                  </select>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
                <button type="button" className="btn btn-ghost" style={{ flex: 1 }} onClick={closeModal}>Cancel</button>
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
