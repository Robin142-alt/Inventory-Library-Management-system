import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Clock, Package, Search, Wrench } from 'lucide-react';
import { apiFetch } from '../lib/api';

const ASSET_STATUSES = ['ACTIVE', 'DAMAGED', 'UNDER_REPAIR', 'LOST', 'CONDEMNED', 'RECOVERED'];
const ASSET_EVENTS = [
  'INSPECTION',
  'DAMAGE_REPORTED',
  'SENT_FOR_REPAIR',
  'RETURNED_FROM_REPAIR',
  'LOST',
  'RECOVERED',
  'CONDEMNED',
  'RELOCATED'
];
const CONDITIONS = ['New', 'Good', 'Fair', 'Damaged'];
const RESOLUTION_ACTIONS = ['Investigate', 'Recover', 'Repair', 'Adjust Stock', 'Write Off'];

function formatDate(value: string | null | undefined) {
  if (!value) return '-';
  return new Date(value).toLocaleDateString();
}

function assetBadge(status: string) {
  if (status === 'ACTIVE' || status === 'RECOVERED') return 'badge-available';
  if (status === 'UNDER_REPAIR') return 'badge-blue';
  if (status === 'LOST') return 'badge-missing';
  return 'badge-damaged';
}

function discrepancyBadge(type: string) {
  if (type === 'Missing' || type === 'LOST') return 'badge-missing';
  if (type === 'Damaged') return 'badge-damaged';
  if (type === 'Excess') return 'badge-blue';
  return 'badge-inuse';
}

export default function Assets({ user }: any) {
  const [tab, setTab] = useState<'assets' | 'discrepancies'>('assets');
  const [assets, setAssets] = useState<any[]>([]);
  const [locations, setLocations] = useState<any[]>([]);
  const [discrepancies, setDiscrepancies] = useState<any[]>([]);
  const [selectedAssetId, setSelectedAssetId] = useState<number | null>(null);
  const [selectedAsset, setSelectedAsset] = useState<any>(null);
  const [assetEvents, setAssetEvents] = useState<any[]>([]);
  const [selectedDiscrepancyId, setSelectedDiscrepancyId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [savingEvent, setSavingEvent] = useState(false);
  const [savingResolution, setSavingResolution] = useState(false);

  const [eventForm, setEventForm] = useState({
    event_type: 'INSPECTION',
    status_after: 'ACTIVE',
    condition_after: 'Good',
    location_id: '',
    reference_no: '',
    note: ''
  });

  const [resolutionForm, setResolutionForm] = useState({
    resolution_action: 'Investigate',
    resolution_note: '',
    update_stock: false,
    new_quantity: '',
    condition_after: '',
    asset_status_after: ''
  });

  const loadAssetDetail = useCallback(async (id: number) => {
    const res = await apiFetch(`/assets/${id}/events`);
    const data = await res.json();
    setSelectedAsset(data.asset || null);
    setAssetEvents(data.events || []);
    if (data.asset) {
      setSelectedAssetId(data.asset.id);
      setEventForm(prev => ({
        ...prev,
        status_after: data.asset.asset_status || 'ACTIVE',
        condition_after: data.asset.condition || 'Good',
        location_id: data.asset.location_id ? String(data.asset.location_id) : ''
      }));
    }
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [assetRes, locationRes, discrepancyRes] = await Promise.all([
        apiFetch('/assets'),
        apiFetch('/locations'),
        apiFetch('/audit-discrepancies')
      ]);

      const [assetData, locationData, discrepancyData] = await Promise.all([
        assetRes.json(),
        locationRes.json(),
        discrepancyRes.json()
      ]);

      setAssets(assetData);
      setLocations(locationData);
      setDiscrepancies(discrepancyData);

      const nextAssetId = selectedAssetId && assetData.some((row: any) => row.id === selectedAssetId)
        ? selectedAssetId
        : assetData[0]?.id || null;

      if (nextAssetId) {
        await loadAssetDetail(nextAssetId);
      } else {
        setSelectedAssetId(null);
        setSelectedAsset(null);
        setAssetEvents([]);
      }

      const nextDiscrepancy = discrepancyData.find((row: any) => row.id === selectedDiscrepancyId) || discrepancyData[0] || null;
      setSelectedDiscrepancyId(nextDiscrepancy?.id || null);
    } catch {
      setMsg({ type: 'error', text: 'Could not load asset control data right now.' });
    } finally {
      setLoading(false);
    }
  }, [loadAssetDetail, selectedAssetId, selectedDiscrepancyId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const selectedDiscrepancy = discrepancies.find(row => row.id === selectedDiscrepancyId) || null;

  useEffect(() => {
    if (!selectedDiscrepancy) return;
    setResolutionForm({
      resolution_action: 'Investigate',
      resolution_note: '',
      update_stock: false,
      new_quantity: String(selectedDiscrepancy.found_quantity ?? ''),
      condition_after: selectedDiscrepancy.discrepancy_type === 'Damaged' ? 'Damaged' : '',
      asset_status_after: selectedDiscrepancy.asset_status || ''
    });
  }, [selectedDiscrepancy]);

  const filteredAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return assets;
    return assets.filter((asset: any) =>
      asset.name?.toLowerCase().includes(q) ||
      asset.asset_tag?.toLowerCase().includes(q) ||
      asset.serial_number?.toLowerCase().includes(q) ||
      asset.location_name?.toLowerCase().includes(q)
    );
  }, [assets, search]);

  const stats = useMemo(() => ({
    tracked: assets.length,
    repair: assets.filter((asset: any) => asset.asset_status === 'UNDER_REPAIR').length,
    issues: assets.filter((asset: any) => ['DAMAGED', 'LOST', 'CONDEMNED'].includes(asset.asset_status)).length,
    discrepancies: discrepancies.filter((row: any) => row.status === 'OPEN').length
  }), [assets, discrepancies]);

  const submitAssetEvent = async () => {
    if (!selectedAsset) return;
    setSavingEvent(true);
    setMsg(null);
    try {
      const res = await apiFetch(`/assets/${selectedAsset.id}/events`, {
        method: 'POST',
        body: JSON.stringify({
          ...eventForm,
          reported_by: user?.id,
          location_id: eventForm.location_id || null
        })
      });
      const data = await res.json();
      if (res.ok) {
        setMsg({ type: 'success', text: data.message });
        setEventForm(prev => ({ ...prev, reference_no: '', note: '' }));
        await loadAll();
      } else {
        setMsg({ type: 'error', text: data.error || 'Could not record asset event.' });
      }
    } catch {
      setMsg({ type: 'error', text: 'Could not record asset event.' });
    } finally {
      setSavingEvent(false);
    }
  };

  const resolveDiscrepancy = async () => {
    if (!selectedDiscrepancy) return;
    setSavingResolution(true);
    setMsg(null);
    try {
      const res = await apiFetch(`/audit-discrepancies/${selectedDiscrepancy.id}/resolve`, {
        method: 'POST',
        body: JSON.stringify({
          ...resolutionForm,
          resolved_by: user?.id,
          new_quantity: resolutionForm.new_quantity === '' ? selectedDiscrepancy.found_quantity : resolutionForm.new_quantity
        })
      });
      const data = await res.json();
      if (res.ok) {
        setMsg({ type: 'success', text: data.message });
        await loadAll();
      } else {
        setMsg({ type: 'error', text: data.error || 'Could not resolve discrepancy.' });
      }
    } catch {
      setMsg({ type: 'error', text: 'Could not resolve discrepancy.' });
    } finally {
      setSavingResolution(false);
    }
  };

  if (loading) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>Loading asset controls...</div>;

  return (
    <div className="animate-in">
      {msg && <div className={msg.type === 'success' ? 'success-box' : 'error-box'} style={{ marginBottom: 16 }}>{msg.text}</div>}

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-icon blue"><Package size={22} /></div>
          <div className="stat-info"><h3>{stats.tracked}</h3><p>Tracked Assets</p></div>
        </div>
        <div className="stat-card">
          <div className="stat-icon amber"><Wrench size={22} /></div>
          <div className="stat-info"><h3>{stats.repair}</h3><p>Under Repair</p></div>
        </div>
        <div className="stat-card">
          <div className="stat-icon red"><AlertTriangle size={22} /></div>
          <div className="stat-info"><h3>{stats.issues}</h3><p>Problem Assets</p></div>
        </div>
        <div className="stat-card">
          <div className="stat-icon purple"><Clock size={22} /></div>
          <div className="stat-info"><h3>{stats.discrepancies}</h3><p>Open Audit Issues</p></div>
        </div>
      </div>

      <div className="tabs" style={{ maxWidth: 420 }}>
        <button className={`tab-btn ${tab === 'assets' ? 'active' : ''}`} onClick={() => setTab('assets')}>Asset Register</button>
        <button className={`tab-btn ${tab === 'discrepancies' ? 'active' : ''}`} onClick={() => setTab('discrepancies')}>Audit Follow-up</button>
      </div>

      {tab === 'assets' && (
        <div className="two-col">
          <div className="card">
            <div className="section-header">
              <div>
                <div className="section-title">Tracked Assets</div>
                <div className="section-sub">Tag high-value items in Inventory, then manage their lifecycle here.</div>
              </div>
            </div>

            <div className="search-input-wrap" style={{ marginBottom: 16 }}>
              <Search size={16} color="var(--text-muted)" />
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, tag, serial, location..." />
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Asset</th>
                    <th>Status</th>
                    <th>Location</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAssets.length === 0 ? (
                    <tr><td colSpan={3} style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>No tracked assets yet.</td></tr>
                  ) : filteredAssets.map((asset: any) => (
                    <tr
                      key={asset.id}
                      onClick={() => loadAssetDetail(asset.id)}
                      style={{ cursor: 'pointer', background: selectedAssetId === asset.id ? 'var(--primary-light)' : undefined }}
                    >
                      <td>
                        <div style={{ fontWeight: 600 }}>{asset.name}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                          {[asset.asset_tag || 'No tag', asset.serial_number || 'No serial'].join(' • ')}
                        </div>
                      </td>
                      <td><span className={`badge ${assetBadge(asset.asset_status || 'ACTIVE')}`}>{asset.asset_status || 'ACTIVE'}</span></td>
                      <td>{asset.location_name || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            {selectedAsset ? (
              <>
                <div className="section-header">
                  <div>
                    <div className="section-title">{selectedAsset.name}</div>
                    <div className="section-sub">{selectedAsset.category_name || 'Asset'} • {selectedAsset.location_name || 'No location'}</div>
                  </div>
                  <span className={`badge ${assetBadge(selectedAsset.asset_status || 'ACTIVE')}`}>{selectedAsset.asset_status || 'ACTIVE'}</span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, marginBottom: 16 }}>
                  <div className="held-item" style={{ marginBottom: 0 }}>
                    <div className="held-item-info">
                      <strong>Asset Tag</strong>
                      <small>{selectedAsset.asset_tag || 'Not assigned'}</small>
                    </div>
                  </div>
                  <div className="held-item" style={{ marginBottom: 0 }}>
                    <div className="held-item-info">
                      <strong>Serial Number</strong>
                      <small>{selectedAsset.serial_number || 'Not assigned'}</small>
                    </div>
                  </div>
                  <div className="held-item" style={{ marginBottom: 0 }}>
                    <div className="held-item-info">
                      <strong>Funding Source</strong>
                      <small>{selectedAsset.funding_source || 'Not recorded'}</small>
                    </div>
                  </div>
                  <div className="held-item" style={{ marginBottom: 0 }}>
                    <div className="held-item-info">
                      <strong>Condition</strong>
                      <small>{selectedAsset.condition || 'Good'}</small>
                    </div>
                  </div>
                </div>

                <div style={{ marginBottom: 18 }}>
                  <div className="section-title" style={{ marginBottom: 8 }}>Record Asset Event</div>
                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label">Event Type</label>
                      <select className="form-control" value={eventForm.event_type} onChange={e => setEventForm({ ...eventForm, event_type: e.target.value })}>
                        {ASSET_EVENTS.map(option => <option key={option} value={option}>{option.replaceAll('_', ' ')}</option>)}
                      </select>
                    </div>
                    <div className="form-group">
                      <label className="form-label">Asset Status</label>
                      <select className="form-control" value={eventForm.status_after} onChange={e => setEventForm({ ...eventForm, status_after: e.target.value })}>
                        {ASSET_STATUSES.map(option => <option key={option} value={option}>{option.replaceAll('_', ' ')}</option>)}
                      </select>
                    </div>
                  </div>

                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label">Condition After Event</label>
                      <select className="form-control" value={eventForm.condition_after} onChange={e => setEventForm({ ...eventForm, condition_after: e.target.value })}>
                        {CONDITIONS.map(option => <option key={option} value={option}>{option}</option>)}
                      </select>
                    </div>
                    <div className="form-group">
                      <label className="form-label">Location</label>
                      <select className="form-control" value={eventForm.location_id} onChange={e => setEventForm({ ...eventForm, location_id: e.target.value })}>
                        <option value="">Keep current</option>
                        {locations.map((location: any) => <option key={location.id} value={location.id}>{location.name}</option>)}
                      </select>
                    </div>
                  </div>

                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label">Reference No.</label>
                      <input className="form-control" value={eventForm.reference_no} onChange={e => setEventForm({ ...eventForm, reference_no: e.target.value })} placeholder="Repair note, police OB, memo..." />
                    </div>
                    <div className="form-group">
                      <label className="form-label">Note</label>
                      <input className="form-control" value={eventForm.note} onChange={e => setEventForm({ ...eventForm, note: e.target.value })} placeholder="What changed?" />
                    </div>
                  </div>

                  <button className="btn btn-primary btn-full" disabled={savingEvent} onClick={submitAssetEvent}>
                    {savingEvent ? 'Saving...' : 'Record Event'}
                  </button>
                </div>

                <div className="section-title" style={{ marginBottom: 10 }}>Event History</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {assetEvents.length === 0 ? (
                    <div className="empty-state" style={{ padding: '18px 12px' }}><p>No asset events recorded yet.</p></div>
                  ) : assetEvents.map((event: any) => (
                    <div key={event.id} className="held-item">
                      <div className="held-item-info">
                        <strong>{event.event_type.replaceAll('_', ' ')}</strong>
                        <small>{formatDate(event.event_date)} • {event.reported_by_name || 'System'} • {event.location_name || 'Current location'}</small>
                        <small>{event.note || 'No extra note'}</small>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
                        <span className={`badge ${assetBadge(event.status_after || 'ACTIVE')}`}>{event.status_after || 'ACTIVE'}</span>
                        <span className="badge badge-gray">{event.condition_after || 'Good'}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="empty-state" style={{ padding: '20px 12px' }}>
                <p>Mark an item as a tracked asset in Inventory, then it will appear here.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'discrepancies' && (
        <div className="two-col">
          <div className="card">
            <div className="section-header">
              <div>
                <div className="section-title">Open Audit Discrepancies</div>
                <div className="section-sub">Resolve missing, damaged, and excess counts after stock-take.</div>
              </div>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Variance</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {discrepancies.length === 0 ? (
                    <tr><td colSpan={3} style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>No open discrepancies.</td></tr>
                  ) : discrepancies.map((row: any) => (
                    <tr
                      key={row.id}
                      onClick={() => setSelectedDiscrepancyId(row.id)}
                      style={{ cursor: 'pointer', background: selectedDiscrepancyId === row.id ? 'var(--primary-light)' : undefined }}
                    >
                      <td>
                        <div style={{ fontWeight: 600 }}>{row.item_name || row.item_name_snapshot}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{row.term} • {formatDate(row.audit_date)}</div>
                      </td>
                      <td style={{ fontWeight: 700 }}>{row.variance}</td>
                      <td><span className={`badge ${discrepancyBadge(row.discrepancy_type || 'Missing')}`}>{row.discrepancy_type || 'Missing'}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            {selectedDiscrepancy ? (
              <>
                <div className="section-header">
                  <div>
                    <div className="section-title">{selectedDiscrepancy.item_name || selectedDiscrepancy.item_name_snapshot}</div>
                    <div className="section-sub">{selectedDiscrepancy.term} • {formatDate(selectedDiscrepancy.audit_date)}</div>
                  </div>
                  <span className={`badge ${discrepancyBadge(selectedDiscrepancy.discrepancy_type || 'Missing')}`}>{selectedDiscrepancy.discrepancy_type || 'Missing'}</span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10, marginBottom: 16 }}>
                  <div className="held-item" style={{ marginBottom: 0 }}>
                    <div className="held-item-info">
                      <strong>Expected</strong>
                      <small>{selectedDiscrepancy.expected_quantity}</small>
                    </div>
                  </div>
                  <div className="held-item" style={{ marginBottom: 0 }}>
                    <div className="held-item-info">
                      <strong>Found</strong>
                      <small>{selectedDiscrepancy.found_quantity}</small>
                    </div>
                  </div>
                  <div className="held-item" style={{ marginBottom: 0 }}>
                    <div className="held-item-info">
                      <strong>Variance</strong>
                      <small>{selectedDiscrepancy.variance}</small>
                    </div>
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Resolution Action</label>
                  <select className="form-control" value={resolutionForm.resolution_action} onChange={e => setResolutionForm({ ...resolutionForm, resolution_action: e.target.value })}>
                    {RESOLUTION_ACTIONS.map(option => <option key={option} value={option}>{option}</option>)}
                  </select>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Condition After</label>
                    <select className="form-control" value={resolutionForm.condition_after} onChange={e => setResolutionForm({ ...resolutionForm, condition_after: e.target.value })}>
                      <option value="">Keep current</option>
                      {CONDITIONS.map(option => <option key={option} value={option}>{option}</option>)}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Asset Status After</label>
                    <select className="form-control" value={resolutionForm.asset_status_after} onChange={e => setResolutionForm({ ...resolutionForm, asset_status_after: e.target.value })}>
                      <option value="">Keep current</option>
                      {ASSET_STATUSES.map(option => <option key={option} value={option}>{option.replaceAll('_', ' ')}</option>)}
                    </select>
                  </div>
                </div>

                <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14, fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>
                  <input
                    type="checkbox"
                    checked={resolutionForm.update_stock}
                    onChange={e => setResolutionForm({ ...resolutionForm, update_stock: e.target.checked })}
                  />
                  Update stock quantity during resolution
                </label>

                {resolutionForm.update_stock && (
                  <div className="form-group">
                    <label className="form-label">New Quantity</label>
                    <input className="form-control" type="number" min="0" value={resolutionForm.new_quantity} onChange={e => setResolutionForm({ ...resolutionForm, new_quantity: e.target.value })} />
                  </div>
                )}

                <div className="form-group">
                  <label className="form-label">Resolution Note</label>
                  <input className="form-control" value={resolutionForm.resolution_note} onChange={e => setResolutionForm({ ...resolutionForm, resolution_note: e.target.value })} placeholder="How was it resolved?" />
                </div>

                <button className="btn btn-primary btn-full" disabled={savingResolution} onClick={resolveDiscrepancy}>
                  {savingResolution ? 'Saving...' : 'Resolve Discrepancy'}
                </button>
              </>
            ) : (
              <div className="empty-state" style={{ padding: '20px 12px' }}><p>Select an audit discrepancy to resolve it.</p></div>
            )}
          </div>
        </div>
      )}

      {stats.discrepancies > 0 && tab === 'assets' && (
        <div className="alert-item warn" style={{ marginTop: 18 }}>
          <AlertTriangle size={18} />
          <div className="alert-item-text">
            <strong>{stats.discrepancies} audit issue(s) still open</strong>
            <span>Switch to Audit Follow-up after recording asset events so stock variances are formally closed.</span>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={() => setTab('discrepancies')}>Review</button>
        </div>
      )}

      {stats.discrepancies === 0 && tab === 'discrepancies' && (
        <div className="alert-item info" style={{ marginTop: 18 }}>
          <Check size={18} />
          <div className="alert-item-text">
            <strong>All audit discrepancies are cleared</strong>
            <span>New stock-take issues will appear here once the next audit is submitted.</span>
          </div>
        </div>
      )}
    </div>
  );
}
