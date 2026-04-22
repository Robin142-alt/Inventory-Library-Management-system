import { useState, useEffect } from 'react';
import { Search, Plus, Edit2, Trash2, X, Package } from 'lucide-react';

const API = 'http://localhost:4000/api';

const CONDITIONS = ['New', 'Good', 'Fair', 'Damaged'];
const UNIT_TYPES = ['pcs', 'sets', 'boxes', 'liters', 'kg', 'bales', 'reams', 'gallons', 'jerricans', 'bags'];

function conditionBadge(c: string) {
  if (c === 'New' || c === 'Good') return 'badge-available';
  if (c === 'Damaged') return 'badge-damaged';
  return 'badge-inuse';
}

function statusBadge(qty: number, inUse: number) {
  if (qty === 0) return { cls: 'badge-damaged', label: 'Out of Stock' };
  if (inUse > 0) return { cls: 'badge-inuse', label: 'In Use' };
  return { cls: 'badge-available', label: 'Available' };
}

export default function Inventory({ user }: any) {
  const [items, setItems] = useState<any[]>([]);
  const [locations, setLocations] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterCat, setFilterCat] = useState('');
  const [modal, setModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<any>({
    id: null, name: '', category_id: '', quantity: 1, unit_type: 'pcs',
    condition: 'Good', location_id: '', min_stock_level: 1, value: ''
  });
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const load = async () => {
    try {
      const [iRes, lRes, cRes] = await Promise.all([
        fetch(`${API}/items`), fetch(`${API}/locations`), fetch(`${API}/categories`)
      ]);
      setItems(await iRes.json());
      setLocations(await lRes.json());
      setCategories(await cRes.json());
    } catch { }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const openAdd = () => {
    setForm({ id: null, name: '', category_id: categories[0]?.id || '', quantity: 1, unit_type: 'pcs', condition: 'Good', location_id: locations[0]?.id || '', min_stock_level: 1, value: '' });
    setMsg(null);
    setModal(true);
  };

  const openEdit = (item: any) => {
    setForm({ ...item, value: item.value || '' });
    setMsg(null);
    setModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    const url = form.id ? `${API}/items/${form.id}` : `${API}/items`;
    const method = form.id ? 'PUT' : 'POST';
    try {
      const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
      const data = await res.json();
      if (res.ok) {
        setMsg({ type: 'success', text: form.id ? 'Item updated.' : 'Item added.' });
        load();
        setTimeout(() => setModal(false), 800);
      } else { setMsg({ type: 'error', text: data.error }); }
    } catch { setMsg({ type: 'error', text: 'Server error.' }); }
    finally { setSaving(false); }
  };

  const handleDelete = async (id: number, name: string) => {
    if (!confirm(`Remove "${name}" from inventory?`)) return;
    await fetch(`${API}/items/${id}`, { method: 'DELETE' });
    load();
  };

  const filtered = items.filter(i => {
    const q = search.toLowerCase();
    const matchSearch = !search || i.name.toLowerCase().includes(q) || (i.category_name || '').toLowerCase().includes(q) || (i.location_name || '').toLowerCase().includes(q);
    const matchCat = !filterCat || String(i.category_id) === filterCat;
    return matchSearch && matchCat;
  });

  const lowStock = items.filter(i => i.quantity <= i.min_stock_level).length;

  if (loading) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>Loading inventory...</div>;

  return (
    <div className="animate-in">
      {/* Top bar */}
      <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
        <div className="search-input-wrap" style={{ flex: 1, minWidth: 220 }}>
          <Search size={16} color="var(--text-muted)" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search items, category, location..." />
          {search && <button onClick={() => setSearch('')} style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'flex', color: 'var(--text-muted)' }}><X size={14} /></button>}
        </div>
        <select className="form-control" style={{ width: 180 }} value={filterCat} onChange={e => setFilterCat(e.target.value)}>
          <option value="">All Categories</option>
          {categories.map(c => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
        </select>
        <button className="btn btn-primary" onClick={openAdd}><Plus size={16} /> Add Item</button>
      </div>

      {/* Summary */}
      <div style={{ display: 'flex', gap: 12, marginBottom: 16, fontSize: 13, color: 'var(--text-muted)' }}>
        <span><strong style={{ color: 'var(--text)' }}>{filtered.length}</strong> items shown</span>
        {lowStock > 0 && <span style={{ color: 'var(--danger)', fontWeight: 600 }}>⚠️ {lowStock} low stock</span>}
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Item</th>
                <th>Category</th>
                <th>Location</th>
                <th>Stock</th>
                <th>Condition</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr><td colSpan={7} style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)' }}>
                  {search ? `No items match "${search}"` : 'No items in inventory.'}
                </td></tr>
              ) : filtered.map(item => {
                const st = statusBadge(item.quantity, item.in_use_count || 0);
                const isLow = item.quantity <= item.min_stock_level;
                return (
                  <tr key={item.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{item.name}</div>
                      {item.sub_category && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{item.sub_category}</div>}
                    </td>
                    <td style={{ color: 'var(--text-muted)', fontSize: 13 }}>{item.category_name}</td>
                    <td style={{ color: 'var(--text-muted)', fontSize: 13 }}>{item.location_name}</td>
                    <td>
                      <span style={{ fontWeight: 700, color: isLow ? 'var(--danger)' : 'var(--text)' }}>
                        {item.quantity}
                      </span>
                      <span style={{ color: 'var(--text-muted)', fontSize: 12 }}> {item.unit_type}</span>
                      {isLow && <div style={{ fontSize: 11, color: 'var(--danger)', fontWeight: 600 }}>LOW</div>}
                    </td>
                    <td><span className={`badge ${conditionBadge(item.condition)}`}>{item.condition}</span></td>
                    <td><span className={`badge ${st.cls}`}>{st.label}</span></td>
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button className="btn btn-ghost btn-sm" onClick={() => openEdit(item)}><Edit2 size={13} /></button>
                        <button className="btn btn-danger btn-sm" onClick={() => handleDelete(item.id, item.name)}><Trash2 size={13} /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal */}
      {modal && (
        <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) setModal(false); }}>
          <div className="modal animate-in">
            <div className="modal-header">
              <div className="modal-title">{form.id ? 'Edit Item' : 'Add New Item'}</div>
              <button className="icon-btn" onClick={() => setModal(false)}><X size={18} /></button>
            </div>

            {msg && <div className={msg.type === 'success' ? 'success-box' : 'error-box'} style={{ marginBottom: 16 }}>{msg.text}</div>}

            <form onSubmit={handleSave}>
              <div className="form-group">
                <label className="form-label">Item Name *</label>
                <input className="form-control" required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="e.g. Bunsen Burner" />
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Category *</label>
                  <select className="form-control" required value={form.category_id} onChange={e => setForm({ ...form, category_id: e.target.value })}>
                    <option value="">Select...</option>
                    {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Location *</label>
                  <select className="form-control" required value={form.location_id} onChange={e => setForm({ ...form, location_id: e.target.value })}>
                    <option value="">Select...</option>
                    {locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                </div>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Quantity *</label>
                  <input className="form-control" type="number" min="0" required value={form.quantity} onChange={e => setForm({ ...form, quantity: parseInt(e.target.value) || 0 })} />
                </div>
                <div className="form-group">
                  <label className="form-label">Unit</label>
                  <select className="form-control" value={form.unit_type} onChange={e => setForm({ ...form, unit_type: e.target.value })}>
                    {UNIT_TYPES.map(u => <option key={u} value={u}>{u}</option>)}
                  </select>
                </div>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Condition</label>
                  <select className="form-control" value={form.condition} onChange={e => setForm({ ...form, condition: e.target.value })}>
                    {CONDITIONS.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Min Stock Level</label>
                  <input className="form-control" type="number" min="0" value={form.min_stock_level} onChange={e => setForm({ ...form, min_stock_level: parseInt(e.target.value) || 0 })} />
                </div>
              </div>
              <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
                <button type="button" className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" style={{ flex: 2 }} disabled={saving}>
                  {saving ? 'Saving...' : form.id ? 'Save Changes' : 'Add Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
