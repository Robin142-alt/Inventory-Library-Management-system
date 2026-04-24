import { useEffect, useMemo, useState } from 'react';
import { Edit2, Plus, Search, Shield, Trash2, X } from 'lucide-react';
import { apiFetch, hasPermission } from '../lib/api';

const CONDITIONS = ['New', 'Good', 'Fair', 'Damaged'];
const UNIT_TYPES = ['pcs', 'sets', 'boxes', 'liters', 'kg', 'bales', 'reams', 'gallons', 'jerricans', 'bags'];
const ASSET_STATUSES = ['ACTIVE', 'DAMAGED', 'UNDER_REPAIR', 'LOST', 'CONDEMNED', 'RECOVERED'];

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

function assetBadge(status: string) {
  if (status === 'ACTIVE' || status === 'RECOVERED') return 'badge-available';
  if (status === 'UNDER_REPAIR') return 'badge-blue';
  if (status === 'LOST') return 'badge-missing';
  return 'badge-damaged';
}

function defaultForm(categories: any[], locations: any[]) {
  return {
    id: null,
    name: '',
    category_id: categories[0]?.id || '',
    quantity: 1,
    unit_type: 'pcs',
    sub_category: '',
    class_level: '',
    condition: 'Good',
    location_id: locations[0]?.id || '',
    min_stock_level: 1,
    value: '',
    purchase_date: '',
    track_as_asset: false,
    asset_tag: '',
    serial_number: '',
    funding_source: '',
    asset_status: 'ACTIVE'
  };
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
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [form, setForm] = useState<any>(defaultForm([], []));
  const canManage = hasPermission(user, 'inventory:manage');

  const textbookCategoryId = categories.find(c => c.name === 'Textbooks')?.id;
  const isTextbookForm = String(form.category_id) === String(textbookCategoryId || '');

  const load = async () => {
    try {
      const [iRes, lRes, cRes] = await Promise.all([
        apiFetch('/items'),
        apiFetch('/locations'),
        apiFetch('/categories')
      ]);
      setItems(await iRes.json());
      setLocations(await lRes.json());
      setCategories(await cRes.json());
    } catch {
      setMsg({ type: 'error', text: 'Could not load inventory.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openAdd = () => {
    setForm(defaultForm(categories, locations));
    setMsg(null);
    setModal(true);
  };

  const openEdit = (item: any) => {
    setForm({
      ...item,
      value: item.value || '',
      purchase_date: item.purchase_date || '',
      track_as_asset: !!item.track_as_asset,
      asset_tag: item.asset_tag || '',
      serial_number: item.serial_number || '',
      funding_source: item.funding_source || '',
      asset_status: item.asset_status || 'ACTIVE'
    });
    setMsg(null);
    setModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    const method = form.id ? 'PUT' : 'POST';
    try {
      const payload = {
        ...form,
        track_as_asset: !!form.track_as_asset,
        asset_tag: form.track_as_asset ? form.asset_tag : '',
        serial_number: form.track_as_asset ? form.serial_number : '',
        funding_source: form.track_as_asset ? form.funding_source : '',
        asset_status: form.track_as_asset ? form.asset_status : 'ACTIVE'
      };
      const res = await apiFetch(form.id ? `/items/${form.id}` : '/items', {
        method,
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (res.ok) {
        setMsg({ type: 'success', text: form.id ? 'Item updated.' : 'Item added.' });
        await load();
        setTimeout(() => setModal(false), 800);
      } else {
        setMsg({ type: 'error', text: data.error || 'Could not save item.' });
      }
    } catch {
      setMsg({ type: 'error', text: 'Server error.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number, name: string) => {
    if (!confirm(`Remove "${name}" from inventory?`)) return;
    await apiFetch(`/items/${id}`, { method: 'DELETE' });
    load();
  };

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return items.filter(i => {
      const matchSearch = !search || (
        i.name.toLowerCase().includes(q) ||
        (i.category_name || '').toLowerCase().includes(q) ||
        (i.location_name || '').toLowerCase().includes(q) ||
        (i.asset_tag || '').toLowerCase().includes(q) ||
        (i.serial_number || '').toLowerCase().includes(q)
      );
      const matchCat = !filterCat || String(i.category_id) === filterCat;
      return matchSearch && matchCat;
    });
  }, [filterCat, items, search]);

  const lowStock = items.filter(i => i.quantity <= i.min_stock_level).length;
  const trackedAssets = items.filter(i => !!i.track_as_asset).length;

  if (loading) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>Loading inventory...</div>;

  return (
    <div className="animate-in">
      <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
        <div className="search-input-wrap" style={{ flex: 1, minWidth: 220 }}>
          <Search size={16} color="var(--text-muted)" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search items, tags, serials, category, location..." />
          {search && <button onClick={() => setSearch('')} style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'flex', color: 'var(--text-muted)' }}><X size={14} /></button>}
        </div>
        <select className="form-control" style={{ width: 180 }} value={filterCat} onChange={e => setFilterCat(e.target.value)}>
          <option value="">All Categories</option>
          {categories.map(c => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
        </select>
        {canManage && <button className="btn btn-primary" onClick={openAdd}><Plus size={16} /> Add Item</button>}
      </div>

      <div style={{ display: 'flex', gap: 12, marginBottom: 16, fontSize: 13, color: 'var(--text-muted)', flexWrap: 'wrap' }}>
        <span><strong style={{ color: 'var(--text)' }}>{filtered.length}</strong> items shown</span>
        <span><strong style={{ color: 'var(--text)' }}>{trackedAssets}</strong> tracked asset records</span>
        {lowStock > 0 && <span style={{ color: 'var(--danger)', fontWeight: 600 }}>Low stock: {lowStock}</span>}
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Item</th>
                <th>Category</th>
                <th>Location</th>
                <th>Asset</th>
                <th>Stock</th>
                <th>Condition</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr><td colSpan={8} style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)' }}>
                  {search ? `No items match "${search}"` : 'No items in inventory.'}
                </td></tr>
              ) : filtered.map(item => {
                const st = statusBadge(item.quantity, item.in_use_count || 0);
                const isLow = item.quantity <= item.min_stock_level;
                return (
                  <tr key={item.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{item.name}</div>
                      {(item.sub_category || item.class_level) && (
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                          {[item.sub_category, item.class_level].filter(Boolean).join(' - ')}
                        </div>
                      )}
                    </td>
                    <td style={{ color: 'var(--text-muted)', fontSize: 13 }}>{item.category_name}</td>
                    <td style={{ color: 'var(--text-muted)', fontSize: 13 }}>{item.location_name}</td>
                    <td>
                      {item.track_as_asset ? (
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4, flexWrap: 'wrap' }}>
                            <Shield size={13} color="var(--primary)" />
                            <span className={`badge ${assetBadge(item.asset_status || 'ACTIVE')}`}>{item.asset_status || 'ACTIVE'}</span>
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            {item.asset_tag || 'No tag'}{item.serial_number ? ` • ${item.serial_number}` : ''}
                          </div>
                        </div>
                      ) : (
                        <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>Not tracked</span>
                      )}
                    </td>
                    <td>
                      <span style={{ fontWeight: 700, color: isLow ? 'var(--danger)' : 'var(--text)' }}>{item.quantity}</span>
                      <span style={{ color: 'var(--text-muted)', fontSize: 12 }}> {item.unit_type}</span>
                      {isLow && <div style={{ fontSize: 11, color: 'var(--danger)', fontWeight: 600 }}>LOW</div>}
                    </td>
                    <td><span className={`badge ${conditionBadge(item.condition)}`}>{item.condition}</span></td>
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
                        <span className={`badge ${st.cls}`}>{st.label}</span>
                        {item.open_discrepancies > 0 && <span className="badge badge-missing">{item.open_discrepancies} audit issue(s)</span>}
                      </div>
                    </td>
                    <td>
                      {canManage ? (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button className="btn btn-ghost btn-sm" onClick={() => openEdit(item)}><Edit2 size={13} /></button>
                          <button className="btn btn-danger btn-sm" onClick={() => handleDelete(item.id, item.name)}><Trash2 size={13} /></button>
                        </div>
                      ) : (
                        <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>Read only</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {modal && (
        <div className="modal-overlay" onClick={e => { if (e.target === e.currentTarget) setModal(false); }}>
          <div className="modal animate-in" style={{ maxWidth: 640 }}>
            <div className="modal-header">
              <div className="modal-title">{form.id ? 'Edit Item' : 'Add New Item'}</div>
              <button className="icon-btn" onClick={() => setModal(false)}><X size={18} /></button>
            </div>

            {msg && <div className={msg.type === 'success' ? 'success-box' : 'error-box'} style={{ marginBottom: 16 }}>{msg.text}</div>}

            <form onSubmit={handleSave}>
              <div className="form-group">
                <label className="form-label">Item Name *</label>
                <input className="form-control" required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="e.g. Office Printer" />
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Category *</label>
                  <select
                    className="form-control"
                    required
                    value={form.category_id}
                    onChange={e => {
                      const nextCategoryId = e.target.value;
                      const nextCategory = categories.find(c => String(c.id) === String(nextCategoryId));
                      setForm({
                        ...form,
                        category_id: nextCategoryId,
                        class_level: nextCategory?.name === 'Textbooks' ? form.class_level : ''
                      });
                    }}
                  >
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
                  <label className="form-label">{isTextbookForm ? 'Subject' : 'Sub-category'}</label>
                  <input
                    className="form-control"
                    value={form.sub_category || ''}
                    onChange={e => setForm({ ...form, sub_category: e.target.value })}
                    placeholder={isTextbookForm ? 'e.g. Mathematics' : 'Optional sub-category'}
                  />
                </div>
                {isTextbookForm && (
                  <div className="form-group">
                    <label className="form-label">Class Level</label>
                    <select className="form-control" value={form.class_level || ''} onChange={e => setForm({ ...form, class_level: e.target.value })}>
                      <option value="">Select class...</option>
                      <option value="Form 1">Form 1</option>
                      <option value="Form 2">Form 2</option>
                      <option value="Form 3">Form 3</option>
                      <option value="Form 4">Form 4</option>
                    </select>
                  </div>
                )}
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

              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Purchase Date</label>
                  <input className="form-control" type="date" value={form.purchase_date || ''} onChange={e => setForm({ ...form, purchase_date: e.target.value })} />
                </div>
                <div className="form-group">
                  <label className="form-label">Value (KES)</label>
                  <input className="form-control" type="number" min="0" value={form.value} onChange={e => setForm({ ...form, value: e.target.value })} />
                </div>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16, fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>
                <input
                  type="checkbox"
                  checked={!!form.track_as_asset}
                  onChange={e => setForm({
                    ...form,
                    track_as_asset: e.target.checked,
                    asset_status: e.target.checked ? (form.asset_status || 'ACTIVE') : 'ACTIVE'
                  })}
                />
                Track this item as a tagged asset
              </label>

              {form.track_as_asset && (
                <>
                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label">Asset Tag</label>
                      <input className="form-control" value={form.asset_tag || ''} onChange={e => setForm({ ...form, asset_tag: e.target.value })} placeholder="e.g. STL-ICT-001" />
                    </div>
                    <div className="form-group">
                      <label className="form-label">Serial Number</label>
                      <input className="form-control" value={form.serial_number || ''} onChange={e => setForm({ ...form, serial_number: e.target.value })} placeholder="Manufacturer serial" />
                    </div>
                  </div>

                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label">Funding Source</label>
                      <input className="form-control" value={form.funding_source || ''} onChange={e => setForm({ ...form, funding_source: e.target.value })} placeholder="Capitation, donor, PTA..." />
                    </div>
                    <div className="form-group">
                      <label className="form-label">Asset Status</label>
                      <select className="form-control" value={form.asset_status || 'ACTIVE'} onChange={e => setForm({ ...form, asset_status: e.target.value })}>
                        {ASSET_STATUSES.map(status => <option key={status} value={status}>{status.replaceAll('_', ' ')}</option>)}
                      </select>
                    </div>
                  </div>
                </>
              )}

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
