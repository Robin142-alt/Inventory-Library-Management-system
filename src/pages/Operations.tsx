import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { Download, FileText, HardDriveDownload, Plus, Printer, Router, Smartphone } from 'lucide-react';
import SmartSearch from '../components/SmartSearch';
import { apiFetch, downloadFromApi, hasPermission } from '../lib/api';

function formatDate(value: string | null | undefined) {
  if (!value) return '-';
  return new Date(value).toLocaleDateString();
}

function buildStockSheetHtml(locationName: string, items: any[]) {
  const rows = items.map((item: any, index: number) => `
    <tr>
      <td>${index + 1}</td>
      <td>${item.name}</td>
      <td>${item.quantity}</td>
      <td>${item.unit_type}</td>
      <td></td>
      <td></td>
    </tr>
  `).join('');

  return `
    <html>
      <head>
        <title>${locationName} Stock Count Sheet</title>
        <style>
          body { font-family: Arial, sans-serif; padding: 24px; color: #111827; }
          h1 { margin: 0 0 8px; font-size: 22px; }
          .meta { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 24px; margin: 20px 0; }
          .meta div { font-size: 13px; }
          table { width: 100%; border-collapse: collapse; margin-top: 16px; }
          th, td { border: 1px solid #d1d5db; padding: 8px 10px; font-size: 13px; text-align: left; }
          th { background: #f3f4f6; }
        </style>
      </head>
      <body>
        <h1>St. Clare's Stock Count Sheet</h1>
        <div>${locationName}</div>
        <div class="meta">
          <div><strong>Location:</strong> ${locationName}</div>
          <div><strong>Date:</strong> ________________________</div>
          <div><strong>Counted By:</strong> ________________________</div>
          <div><strong>Verified By:</strong> ________________________</div>
        </div>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Item</th>
              <th>Expected</th>
              <th>Unit</th>
              <th>Counted</th>
              <th>Notes</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </body>
    </html>
  `;
}

export default function Operations({ user }: any) {
  const canCreateBackup = hasPermission(user, 'system:backup:create');
  const canViewBackups = hasPermission(user, 'system:backup:view');
  const canExport = hasPermission(user, 'system:export');
  const canRestore = hasPermission(user, 'system:restore');
  const [tab, setTab] = useState<'count' | 'export'>('count');
  const [items, setItems] = useState<any[]>([]);
  const [locations, setLocations] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [selectedSession, setSelectedSession] = useState<any>(null);
  const [network, setNetwork] = useState<{ hostname: string; addresses: string[] }>({ hostname: '', addresses: [] });
  const [backupInfo, setBackupInfo] = useState<{ backup_directory: string; auto_backup_hours: number; backups: any[] }>({
    backup_directory: '',
    auto_backup_hours: 6,
    backups: []
  });
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [picker, setPicker] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);

  const [countForm, setCountForm] = useState({
    location_id: '',
    counted_by_name: user?.name || '',
    device_label: '',
    count_date: new Date().toISOString().split('T')[0],
    notes: ''
  });
  const [countLines, setCountLines] = useState<any[]>([]);

  const loadSessionDetail = useCallback(async (id: number) => {
    const res = await apiFetch(`/stock-counts/${id}`);
    const data = await res.json();
    setSelectedSession(data);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [itemsRes, locationsRes, sessionsRes, networkRes, backupRes] = await Promise.all([
        apiFetch('/items'),
        apiFetch('/locations'),
        apiFetch('/stock-counts'),
        apiFetch('/system/network'),
        apiFetch('/system/backups')
      ]);

      const [itemsData, locationsData, sessionsData, networkData, backupData] = await Promise.all([
        itemsRes.json(),
        locationsRes.json(),
        sessionsRes.json(),
        networkRes.json(),
        backupRes.json()
      ]);

      setItems(itemsData);
      setLocations(locationsData);
      setSessions(sessionsData);
      setNetwork(networkData);
      setBackupInfo(backupData);

      if (!countForm.location_id && locationsData.length > 0) {
        setCountForm(prev => ({ ...prev, location_id: String(locationsData[0].id) }));
      }

      if (sessionsData.length > 0) {
        const nextId = selectedSession?.id && sessionsData.some((row: any) => row.id === selectedSession.id)
          ? selectedSession.id
          : sessionsData[0].id;
        await loadSessionDetail(nextId);
      } else {
        setSelectedSession(null);
      }
    } catch {
      setMsg({ type: 'error', text: 'Could not load operations tools right now.' });
    } finally {
      setLoading(false);
    }
  }, [countForm.location_id, loadSessionDetail, selectedSession?.id]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const locationItems = useMemo(() => items
    .filter((item: any) => String(item.location_id) === String(countForm.location_id))
    .sort((a: any, b: any) => String(a.name).localeCompare(String(b.name))), [countForm.location_id, items]);

  const itemOptions = useMemo(() => locationItems.map((item: any) => ({
    value: item.id,
    label: item.name,
    meta: [item.category_name, `${item.quantity} ${item.unit_type}`].filter(Boolean).join(' - '),
    qty: item.quantity,
    unit: item.unit_type
  })), [locationItems]);

  const stats = useMemo(() => ({
    sessions: sessions.length,
    openVariances: sessions.reduce((sum: number, row: any) => sum + (row.discrepancy_count || 0), 0),
    lanLinks: network.addresses.length,
    printableLines: locationItems.length
  }), [locationItems.length, network.addresses.length, sessions]);

  const latestBackup = backupInfo.backups[0] || null;

  const loadLocationItems = () => {
    if (!countForm.location_id) return;
    setCountLines(locationItems.map((item: any) => ({
      item_id: item.id,
      item_name: item.name,
      expected_quantity: item.quantity,
      counted_quantity: item.quantity,
      unit_type: item.unit_type,
      note: ''
    })));
  };

  const addLine = () => {
    if (!picker) return;
    if (countLines.some(line => line.item_id === picker.value)) {
      setPicker(null);
      return;
    }

    setCountLines(prev => [...prev, {
      item_id: picker.value,
      item_name: picker.label,
      expected_quantity: picker.qty,
      counted_quantity: picker.qty,
      unit_type: picker.unit,
      note: ''
    }]);
    setPicker(null);
  };

  const saveCount = async () => {
    setSaving(true);
    setMsg(null);
    try {
      const res = await apiFetch('/stock-counts', {
        method: 'POST',
        body: JSON.stringify({
          ...countForm,
          counted_by: user?.id,
          lines: countLines.map(line => ({
            item_id: line.item_id,
            counted_quantity: Number(line.counted_quantity),
            note: line.note
          }))
        })
      });

      const data = await res.json();
      if (res.ok) {
        setMsg({ type: 'success', text: `${data.count_no} saved.` });
        setCountLines([]);
        setCountForm(prev => ({ ...prev, notes: '', device_label: '' }));
        await loadAll();
      } else {
        setMsg({ type: 'error', text: data.error || 'Could not save stock count.' });
      }
    } catch {
      setMsg({ type: 'error', text: 'Could not save stock count.' });
    } finally {
      setSaving(false);
    }
  };

  const createLocalBackup = async () => {
    setBackupBusy(true);
    setMsg(null);
    try {
      const res = await apiFetch('/system/backups', {
        method: 'POST',
        body: JSON.stringify({ created_by: user?.id })
      });
      const data = await res.json();
      if (res.ok) {
        setMsg({ type: 'success', text: `${data.backup?.file_name || 'Backup'} created.` });
        await loadAll();
      } else {
        setMsg({ type: 'error', text: data.error || 'Could not create local backup.' });
      }
    } catch {
      setMsg({ type: 'error', text: 'Could not create local backup.' });
    } finally {
      setBackupBusy(false);
    }
  };

  const restoreStoredBackup = async (fileName: string) => {
    if (!window.confirm(`Restore the whole system from ${fileName}? A safety backup will be created first.`)) return;
    setBackupBusy(true);
    setMsg(null);
    try {
      const res = await apiFetch('/system/restore', {
        method: 'POST',
        body: JSON.stringify({ file_name: fileName, restored_by: user?.id })
      });
      const data = await res.json();
      if (res.ok) {
        setMsg({ type: 'success', text: data.message });
        await loadAll();
      } else {
        setMsg({ type: 'error', text: data.error || 'Could not restore backup.' });
      }
    } catch {
      setMsg({ type: 'error', text: 'Could not restore backup.' });
    } finally {
      setBackupBusy(false);
    }
  };

  const importBackupFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = '';

    if (!window.confirm(`Import and restore from ${file.name}? A safety backup will be created first.`)) return;
    setBackupBusy(true);
    setMsg(null);
    try {
      const text = await file.text();
      const snapshot = JSON.parse(text);
      const res = await apiFetch('/system/import', {
        method: 'POST',
        body: JSON.stringify({ snapshot, restored_by: user?.id })
      });
      const data = await res.json();
      if (res.ok) {
        setMsg({ type: 'success', text: data.message });
        await loadAll();
      } else {
        setMsg({ type: 'error', text: data.error || 'Could not import backup.' });
      }
    } catch {
      setMsg({ type: 'error', text: 'Could not read or import that backup file.' });
    } finally {
      setBackupBusy(false);
    }
  };

  const printSheet = () => {
    if (!countForm.location_id || locationItems.length === 0) return;
    const locationName = locations.find((row: any) => String(row.id) === String(countForm.location_id))?.name || 'Selected Location';
    const popup = window.open('', '_blank', 'width=900,height=700');
    if (!popup) return;
    popup.document.write(buildStockSheetHtml(locationName, locationItems));
    popup.document.close();
    popup.focus();
    popup.print();
  };

  const frontendPort = typeof window !== 'undefined' && window.location.protocol !== 'file:' && window.location.port
    ? window.location.port
    : '4000';
  const frontendProtocol = typeof window !== 'undefined' && window.location.protocol !== 'file:' ? window.location.protocol : 'http:';

  if (loading) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>Loading operations tools...</div>;

  return (
    <div className="animate-in">
      {msg && <div className={msg.type === 'success' ? 'success-box' : 'error-box'} style={{ marginBottom: 16 }}>{msg.text}</div>}

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-icon blue"><FileText size={22} /></div>
          <div className="stat-info"><h3>{stats.sessions}</h3><p>Saved Counts</p></div>
        </div>
        <div className="stat-card">
          <div className="stat-icon amber"><Smartphone size={22} /></div>
          <div className="stat-info"><h3>{stats.printableLines}</h3><p>Items in Selected Room</p></div>
        </div>
        <div className="stat-card">
          <div className="stat-icon red"><Router size={22} /></div>
          <div className="stat-info"><h3>{stats.lanLinks}</h3><p>LAN Address(es)</p></div>
        </div>
        <div className="stat-card">
          <div className="stat-icon purple"><HardDriveDownload size={22} /></div>
          <div className="stat-info"><h3>{stats.openVariances}</h3><p>Saved Variances</p></div>
        </div>
      </div>

      <div className="tabs" style={{ maxWidth: 430 }}>
        <button className={`tab-btn ${tab === 'count' ? 'active' : ''}`} onClick={() => setTab('count')}>Stock Count</button>
        <button className={`tab-btn ${tab === 'export' ? 'active' : ''}`} onClick={() => setTab('export')}>Print & Backup</button>
      </div>

      {tab === 'count' && (
        <div className="two-col">
          <div className="card">
            <div className="section-header">
              <div>
                <div className="section-title">Mobile-Friendly Count Capture</div>
                <div className="section-sub">Load one room, count items, then save the session for office review.</div>
              </div>
            </div>

            <div className="form-row">
              <div className="form-group">
                <label className="form-label">Location</label>
                <select className="form-control" value={countForm.location_id} onChange={e => {
                  setCountForm({ ...countForm, location_id: e.target.value });
                  setCountLines([]);
                }}>
                  <option value="">Select location...</option>
                  {locations.map((location: any) => <option key={location.id} value={location.id}>{location.name}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Counter Name</label>
                <input className="form-control" value={countForm.counted_by_name} onChange={e => setCountForm({ ...countForm, counted_by_name: e.target.value })} placeholder="Teacher or storekeeper" />
              </div>
            </div>

            <div className="form-row">
              <div className="form-group">
                <label className="form-label">Device Label</label>
                <input className="form-control" value={countForm.device_label} onChange={e => setCountForm({ ...countForm, device_label: e.target.value })} placeholder="e.g. Kitchen phone" />
              </div>
              <div className="form-group">
                <label className="form-label">Count Date</label>
                <input className="form-control" type="date" value={countForm.count_date} onChange={e => setCountForm({ ...countForm, count_date: e.target.value })} />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">Session Notes</label>
              <input className="form-control" value={countForm.notes} onChange={e => setCountForm({ ...countForm, notes: e.target.value })} placeholder="Optional note for this count" />
            </div>

            <div style={{ display: 'flex', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
              <button className="btn btn-ghost" type="button" onClick={loadLocationItems} disabled={!countForm.location_id || locationItems.length === 0}>
                <FileText size={16} /> Load Location Items
              </button>
              <button className="btn btn-ghost" type="button" onClick={printSheet} disabled={!countForm.location_id || locationItems.length === 0}>
                <Printer size={16} /> Print Blank Sheet
              </button>
            </div>

            <div className="form-group">
              <label className="form-label">Add Single Item</label>
              <div style={{ display: 'flex', gap: 10 }}>
                <div style={{ flex: 1 }}>
                  <SmartSearch
                    placeholder={countForm.location_id ? 'Search selected location...' : 'Select a location first'}
                    items={itemOptions}
                    selectedLabel={picker ? `${picker.label} - expected ${picker.qty} ${picker.unit}` : null}
                    onSelect={(item: any) => setPicker(item)}
                    onClear={() => setPicker(null)}
                  />
                </div>
                <button className="btn btn-ghost" type="button" onClick={addLine} disabled={!picker}><Plus size={16} /> Add</button>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
              {countLines.length === 0 ? (
                <div className="empty-state" style={{ padding: '18px 12px' }}><p>Load a room or add items one by one to start counting.</p></div>
              ) : countLines.map((line, index) => {
                const variance = Number(line.counted_quantity) - Number(line.expected_quantity);
                return (
                  <div key={line.item_id} className="held-item" style={{ alignItems: 'stretch' }}>
                    <div className="held-item-info">
                      <strong>{line.item_name}</strong>
                      <small>Expected: {line.expected_quantity} {line.unit_type}</small>
                      {variance !== 0 && <small style={{ color: variance < 0 ? 'var(--danger)' : 'var(--primary)' }}>Variance: {variance}</small>}
                    </div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <input
                        className="form-control"
                        style={{ width: 90 }}
                        type="number"
                        min="0"
                        value={line.counted_quantity}
                        onChange={e => {
                          const next = [...countLines];
                          next[index] = { ...next[index], counted_quantity: e.target.value };
                          setCountLines(next);
                        }}
                      />
                      <input
                        className="form-control"
                        style={{ width: 180 }}
                        value={line.note}
                        onChange={e => {
                          const next = [...countLines];
                          next[index] = { ...next[index], note: e.target.value };
                          setCountLines(next);
                        }}
                        placeholder="Note"
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              className="btn btn-primary btn-full"
              disabled={saving || countLines.length === 0 || !countForm.location_id}
              onClick={saveCount}
            >
              {saving ? 'Saving...' : 'Save Stock Count'}
            </button>
          </div>

          <div className="card">
            <div className="section-header">
              <div>
                <div className="section-title">Recent Count Sessions</div>
                <div className="section-sub">{sessions.length} saved session(s)</div>
              </div>
            </div>

            <div className="table-wrap" style={{ marginBottom: 16 }}>
              <table>
                <thead>
                  <tr>
                    <th>No.</th>
                    <th>Room</th>
                    <th>Variances</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.length === 0 ? (
                    <tr><td colSpan={3} style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>No stock counts saved yet.</td></tr>
                  ) : sessions.map((session: any) => (
                    <tr
                      key={session.id}
                      onClick={() => loadSessionDetail(session.id)}
                      style={{ cursor: 'pointer', background: selectedSession?.id === session.id ? 'var(--primary-light)' : undefined }}
                    >
                      <td>
                        <div style={{ fontWeight: 600 }}>{session.count_no || `CNT-${session.id}`}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{formatDate(session.count_date)}</div>
                      </td>
                      <td>{session.location_name || '-'}</td>
                      <td>{session.discrepancy_count || 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {selectedSession ? (
              <>
                <div className="section-header">
                  <div>
                    <div className="section-title">{selectedSession.count_no || `CNT-${selectedSession.id}`}</div>
                    <div className="section-sub">{selectedSession.location_name || '-'} - {selectedSession.counted_by_name || selectedSession.counted_by_user_name || 'Counter not named'}</div>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {(selectedSession.lines || []).map((line: any) => (
                    <div key={line.id} className="held-item">
                      <div className="held-item-info">
                        <strong>{line.item_name_snapshot}</strong>
                        <small>Expected {line.expected_quantity} - Counted {line.counted_quantity} {line.unit_type_snapshot}</small>
                        <small>{line.note || 'No note'}</small>
                      </div>
                      <span className={`badge ${Number(line.variance) === 0 ? 'badge-available' : Number(line.variance) < 0 ? 'badge-damaged' : 'badge-blue'}`}>
                        {line.variance}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="empty-state" style={{ padding: '20px 12px' }}><p>Select a saved count session to review its lines.</p></div>
            )}
          </div>
        </div>
      )}

      {tab === 'export' && (
        <div className="two-col">
          <div className="card">
            <div className="section-header">
              <div>
                <div className="section-title">Print & Backup</div>
                <div className="section-sub">Prepare paper forms and take offline backups to USB or another office PC.</div>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {canCreateBackup && (
                <button className="btn btn-primary" onClick={createLocalBackup} disabled={backupBusy}>
                  <HardDriveDownload size={16} /> {backupBusy ? 'Working...' : 'Create Local Backup'}
                </button>
              )}
              <button className="btn btn-ghost" onClick={printSheet} disabled={!countForm.location_id || locationItems.length === 0}>
                <Printer size={16} /> Print Stock Count Sheet
              </button>
              {canExport && (
                <>
                  <button className="btn btn-ghost" onClick={() => downloadFromApi('/system/export/inventory.csv', 'inventory-register.csv')}>
                    <Download size={16} /> Download Inventory Register CSV
                  </button>
                  <button className="btn btn-ghost" onClick={() => downloadFromApi('/system/export/assets.csv', 'asset-register.csv')}>
                    <Download size={16} /> Download Asset Register CSV
                  </button>
                  <button className="btn btn-primary" onClick={() => downloadFromApi('/system/export/json', 'stclares-backup.json')}>
                    <HardDriveDownload size={16} /> Download Full JSON Backup
                  </button>
                </>
              )}
              {canRestore && (
                <label className="btn btn-ghost" style={{ cursor: backupBusy ? 'not-allowed' : 'pointer' }}>
                  <Download size={16} /> Import Backup File
                  <input type="file" accept=".json,application/json" onChange={importBackupFile} disabled={backupBusy} style={{ display: 'none' }} />
                </label>
              )}
            </div>

            <div className="alert-item info" style={{ marginTop: 18 }}>
              <HardDriveDownload size={18} />
              <div className="alert-item-text">
                <strong>Recommended routine</strong>
                <span>Create a local backup at the end of each day, then also download the JSON copy to USB and a second office machine.</span>
              </div>
            </div>

            {canViewBackups && latestBackup && (
              <div className="held-item" style={{ marginTop: 16 }}>
                <div className="held-item-info">
                  <strong>Latest Backup</strong>
                  <small>{latestBackup.file_name}</small>
                  <small>{formatDate(latestBackup.modified_at)} - {(latestBackup.size_bytes / 1024).toFixed(1)} KB</small>
                </div>
              </div>
            )}
          </div>

          <div className="card">
            <div className="section-header">
              <div>
                <div className="section-title">LAN & Restore</div>
                <div className="section-sub">Share the app locally and keep restore points ready.</div>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {network.addresses.length === 0 ? (
                <div className="empty-state" style={{ padding: '18px 12px' }}><p>No LAN address detected right now.</p></div>
              ) : network.addresses.map(address => {
                const link = `${frontendProtocol}//${address}:${frontendPort}/#/operations`;
                return (
                  <div key={address} className="held-item">
                    <div className="held-item-info">
                      <strong>{address}</strong>
                      <small>{network.hostname || 'School host device'}</small>
                    </div>
                    <a className="btn btn-ghost btn-sm" href={link} target="_blank" rel="noreferrer">Open</a>
                  </div>
                );
              })}
            </div>

            <div className="held-item" style={{ marginTop: 18 }}>
              <div className="held-item-info">
                <strong>Backup Folder</strong>
                <small>{backupInfo.backup_directory || 'Not available'}</small>
                <small>Auto backup every {backupInfo.auto_backup_hours || 6} hour(s)</small>
              </div>
            </div>

            <div className="section-header" style={{ marginTop: 18 }}>
              <div>
                <div className="section-title">Saved Restore Points</div>
                <div className="section-sub">{backupInfo.backups.length} backup file(s) on this machine</div>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {backupInfo.backups.length === 0 ? (
                <div className="empty-state" style={{ padding: '18px 12px' }}><p>No local backups yet.</p></div>
              ) : backupInfo.backups.slice(0, 8).map((backup: any) => (
                <div key={backup.file_name} className="held-item">
                  <div className="held-item-info">
                    <strong>{backup.file_name}</strong>
                    <small>{backup.kind} - {formatDate(backup.modified_at)} - {(backup.size_bytes / 1024).toFixed(1)} KB</small>
                  </div>
                  {canRestore && (
                    <button className="btn btn-ghost btn-sm" onClick={() => restoreStoredBackup(backup.file_name)} disabled={backupBusy}>
                      Restore
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="alert-item warn" style={{ marginTop: 18 }}>
              <Router size={18} />
              <div className="alert-item-text">
                <strong>Low-computer deployment tip</strong>
                <span>Keep entry on one main office machine, use printed count sheets in stores and labs, and let phones or shared PCs open the Operations page only when a quick stock check is needed.</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
