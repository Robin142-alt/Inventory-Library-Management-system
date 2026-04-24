import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowUpRight, Check, Clock, Package, Plus, Trash2 } from 'lucide-react';
import SmartSearch from '../components/SmartSearch';
import { apiFetch, hasPermission } from '../lib/api';

function asNumber(value: any) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatDate(value: string | null | undefined) {
  if (!value) return '-';
  return new Date(value).toLocaleDateString();
}

function money(value: any) {
  return new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES', maximumFractionDigits: 0 }).format(asNumber(value));
}

function statusBadge(status: string) {
  if (status === 'ISSUED') return 'badge-available';
  if (status === 'APPROVED') return 'badge-blue';
  if (status === 'REJECTED') return 'badge-damaged';
  return 'badge-inuse';
}

function buildPrintSlip(requisition: any) {
  const lines = (requisition?.lines || []).map((line: any, index: number) => `
    <tr>
      <td>${index + 1}</td>
      <td>${line.item_name}</td>
      <td>${line.quantity_requested ?? 0}</td>
      <td>${line.quantity_approved ?? 0}</td>
      <td>${line.quantity_issued ?? 0}</td>
    </tr>
  `).join('');

  return `
    <html>
      <head>
        <title>${requisition.request_no}</title>
        <style>
          body { font-family: Arial, sans-serif; padding: 24px; color: #111827; }
          h1 { margin: 0 0 8px; font-size: 22px; }
          h2 { margin: 24px 0 8px; font-size: 16px; }
          .meta { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 20px; margin: 16px 0 20px; }
          .meta div { font-size: 13px; }
          table { width: 100%; border-collapse: collapse; margin-top: 12px; }
          th, td { border: 1px solid #d1d5db; padding: 8px 10px; text-align: left; font-size: 13px; }
          th { background: #f3f4f6; }
          .sign { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 24px; margin-top: 40px; }
          .sign div { padding-top: 32px; border-top: 1px solid #9ca3af; font-size: 12px; }
        </style>
      </head>
      <body>
        <h1>St. Clare's Store Requisition Slip</h1>
        <div>${requisition.request_no || ''}</div>
        <div class="meta">
          <div><strong>Requester:</strong> ${requisition.requester_name || '-'}</div>
          <div><strong>Department:</strong> ${requisition.location_name || '-'}</div>
          <div><strong>Status:</strong> ${requisition.status || '-'}</div>
          <div><strong>Needed By:</strong> ${formatDate(requisition.needed_by_date)}</div>
          <div><strong>Created:</strong> ${formatDate(requisition.created_at)}</div>
          <div><strong>Approved:</strong> ${formatDate(requisition.approved_at)}</div>
        </div>
        <h2>Items</h2>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Item</th>
              <th>Requested</th>
              <th>Approved</th>
              <th>Issued</th>
            </tr>
          </thead>
          <tbody>${lines}</tbody>
        </table>
        <div class="sign">
          <div>Requested By</div>
          <div>Approved By</div>
          <div>Issued By</div>
        </div>
      </body>
    </html>
  `;
}

export default function Stores({ user }: any) {
  const canCreateRequisition = hasPermission(user, 'requisition:create');
  const canApproveRequisition = hasPermission(user, 'requisition:approve');
  const canIssueRequisition = hasPermission(user, 'requisition:issue');
  const canViewReceipts = hasPermission(user, 'stock_receipt:view');
  const canCreateReceipt = hasPermission(user, 'stock_receipt:create');
  const showReceiptsTab = canViewReceipts || canCreateReceipt;

  const [tab, setTab] = useState<'requisitions' | 'receipts'>('requisitions');
  const [items, setItems] = useState<any[]>([]);
  const [locations, setLocations] = useState<any[]>([]);
  const [requisitions, setRequisitions] = useState<any[]>([]);
  const [receipts, setReceipts] = useState<any[]>([]);
  const [selectedRequisition, setSelectedRequisition] = useState<any>(null);
  const [selectedReceipt, setSelectedReceipt] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [reqForm, setReqForm] = useState({
    requested_for_location_id: '',
    requester_name: '',
    needed_by_date: '',
    notes: ''
  });
  const [reqLines, setReqLines] = useState<any[]>([]);
  const [reqPicker, setReqPicker] = useState<any>(null);
  const [creatingReq, setCreatingReq] = useState(false);
  const [approvalDraft, setApprovalDraft] = useState<Record<number, number>>({});
  const [rejectReason, setRejectReason] = useState('');
  const [actingOnReq, setActingOnReq] = useState(false);

  const [receiptForm, setReceiptForm] = useState({
    supplier_name: '',
    delivery_note: '',
    invoice_ref: '',
    received_date: new Date().toISOString().split('T')[0],
    notes: ''
  });
  const [receiptLines, setReceiptLines] = useState<any[]>([]);
  const [receiptPicker, setReceiptPicker] = useState<any>(null);
  const [creatingReceipt, setCreatingReceipt] = useState(false);

  const loadRequisitionDetail = useCallback(async (id: number) => {
    const res = await apiFetch(`/requisitions/${id}`);
    const data = await res.json();
    setSelectedRequisition(data);
    const draft: Record<number, number> = {};
    (data.lines || []).forEach((line: any) => {
      draft[line.id] = asNumber(line.quantity_approved || line.quantity_requested);
    });
    setApprovalDraft(draft);
  }, []);

  const loadReceiptDetail = useCallback(async (id: number) => {
    const res = await apiFetch(`/stock-receipts/${id}`);
    const data = await res.json();
    setSelectedReceipt(data);
  }, []);

  useEffect(() => {
    if (tab === 'receipts' && !showReceiptsTab) {
      setTab('requisitions');
    }
  }, [showReceiptsTab, tab]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [itemsRes, locationsRes, reqsRes, receiptsRes] = await Promise.all([
        apiFetch('/items'),
        apiFetch('/locations'),
        apiFetch('/requisitions'),
        showReceiptsTab ? apiFetch('/stock-receipts') : Promise.resolve(null)
      ]);

      const [itemsData, locationsData, reqsData, receiptsData] = await Promise.all([
        itemsRes.json(),
        locationsRes.json(),
        reqsRes.json(),
        receiptsRes ? receiptsRes.json() : Promise.resolve([])
      ]);

      setItems(itemsData);
      setLocations(locationsData);
      setRequisitions(reqsData);
      setReceipts(receiptsData);

      if (reqsData.length > 0) {
        const targetReqId = selectedRequisition?.id && reqsData.some((row: any) => row.id === selectedRequisition.id)
          ? selectedRequisition.id
          : reqsData[0].id;
        await loadRequisitionDetail(targetReqId);
      } else {
        setSelectedRequisition(null);
      }

      if (showReceiptsTab && receiptsData.length > 0) {
        const targetReceiptId = selectedReceipt?.id && receiptsData.some((row: any) => row.id === selectedReceipt.id)
          ? selectedReceipt.id
          : receiptsData[0].id;
        await loadReceiptDetail(targetReceiptId);
      } else {
        setSelectedReceipt(null);
      }
    } catch {
      setMsg({ type: 'error', text: 'Could not load store records right now.' });
    } finally {
      setLoading(false);
    }
  }, [loadReceiptDetail, loadRequisitionDetail, selectedReceipt?.id, selectedRequisition?.id, showReceiptsTab]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const itemOptions = useMemo(() => items.map((item: any) => ({
    value: item.id,
    label: item.name,
    meta: [item.category_name, item.location_name].filter(Boolean).join(' - '),
    qty: item.quantity,
    unit: item.unit_type
  })), [items]);

  const reqStats = useMemo(() => ({
    pending: requisitions.filter((row: any) => row.status === 'PENDING').length,
    approved: requisitions.filter((row: any) => row.status === 'APPROVED').length,
    issued: requisitions.filter((row: any) => row.status === 'ISSUED').length,
    receipts: receipts.length
  }), [receipts.length, requisitions]);

  const totalReceiptValue = receipts.reduce((sum: number, row: any) => sum + asNumber(row.total_value), 0);

  const addReqLine = () => {
    if (!reqPicker) return;
    if (reqLines.some(line => line.item_id === reqPicker.value)) {
      setReqPicker(null);
      return;
    }
    setReqLines(prev => [...prev, {
      item_id: reqPicker.value,
      item_name: reqPicker.label,
      meta: reqPicker.meta,
      available_quantity: reqPicker.qty,
      unit_type: reqPicker.unit,
      quantity_requested: 1,
      note: ''
    }]);
    setReqPicker(null);
  };

  const addReceiptLine = () => {
    if (!receiptPicker) return;
    if (receiptLines.some(line => line.item_id === receiptPicker.value)) {
      setReceiptPicker(null);
      return;
    }
    setReceiptLines(prev => [...prev, {
      item_id: receiptPicker.value,
      item_name: receiptPicker.label,
      meta: receiptPicker.meta,
      unit_type: receiptPicker.unit,
      quantity_received: 1,
      unit_cost: '',
      note: ''
    }]);
    setReceiptPicker(null);
  };

  const createRequisition = async () => {
    setCreatingReq(true);
    setMsg(null);
    try {
      const res = await apiFetch('/requisitions', {
        method: 'POST',
        body: JSON.stringify({
          ...reqForm,
          requested_by_user_id: user?.id,
          lines: reqLines.map(line => ({
            item_id: line.item_id,
            quantity_requested: asNumber(line.quantity_requested),
            note: line.note
          }))
        })
      });
      const data = await res.json();
      if (res.ok) {
        setMsg({ type: 'success', text: `${data.request_no} created.` });
        setReqForm({ requested_for_location_id: '', requester_name: '', needed_by_date: '', notes: '' });
        setReqLines([]);
        await loadAll();
      } else {
        setMsg({ type: 'error', text: data.error || 'Could not create requisition.' });
      }
    } catch {
      setMsg({ type: 'error', text: 'Could not create requisition.' });
    } finally {
      setCreatingReq(false);
    }
  };

  const approveRequisition = async () => {
    if (!selectedRequisition) return;
    setActingOnReq(true);
    setMsg(null);
    try {
      const res = await apiFetch(`/requisitions/${selectedRequisition.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({
          approved_by: user?.id,
          lines: (selectedRequisition.lines || []).map((line: any) => ({
            id: line.id,
            quantity_approved: approvalDraft[line.id]
          }))
        })
      });
      const data = await res.json();
      if (res.ok) {
        setMsg({ type: 'success', text: data.message });
        await loadAll();
      } else {
        setMsg({ type: 'error', text: data.error || 'Approval failed.' });
      }
    } catch {
      setMsg({ type: 'error', text: 'Approval failed.' });
    } finally {
      setActingOnReq(false);
    }
  };

  const rejectRequisition = async () => {
    if (!selectedRequisition) return;
    setActingOnReq(true);
    setMsg(null);
    try {
      const res = await apiFetch(`/requisitions/${selectedRequisition.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({
          rejected_by: user?.id,
          rejection_reason: rejectReason
        })
      });
      const data = await res.json();
      if (res.ok) {
        setMsg({ type: 'success', text: data.message });
        setRejectReason('');
        await loadAll();
      } else {
        setMsg({ type: 'error', text: data.error || 'Rejection failed.' });
      }
    } catch {
      setMsg({ type: 'error', text: 'Rejection failed.' });
    } finally {
      setActingOnReq(false);
    }
  };

  const issueRequisition = async () => {
    if (!selectedRequisition) return;
    setActingOnReq(true);
    setMsg(null);
    try {
      const res = await apiFetch(`/requisitions/${selectedRequisition.id}/issue`, {
        method: 'POST',
        body: JSON.stringify({ issued_by: user?.id })
      });
      const data = await res.json();
      if (res.ok) {
        setMsg({ type: 'success', text: data.message });
        await loadAll();
      } else {
        setMsg({ type: 'error', text: data.error || 'Issue failed.' });
      }
    } catch {
      setMsg({ type: 'error', text: 'Issue failed.' });
    } finally {
      setActingOnReq(false);
    }
  };

  const createReceipt = async () => {
    setCreatingReceipt(true);
    setMsg(null);
    try {
      const res = await apiFetch('/stock-receipts', {
        method: 'POST',
        body: JSON.stringify({
          ...receiptForm,
          received_by: user?.id,
          lines: receiptLines.map(line => ({
            item_id: line.item_id,
            quantity_received: asNumber(line.quantity_received),
            unit_cost: asNumber(line.unit_cost),
            note: line.note
          }))
        })
      });
      const data = await res.json();
      if (res.ok) {
        setMsg({ type: 'success', text: `${data.receipt_no} recorded.` });
        setReceiptForm({
          supplier_name: '',
          delivery_note: '',
          invoice_ref: '',
          received_date: new Date().toISOString().split('T')[0],
          notes: ''
        });
        setReceiptLines([]);
        await loadAll();
      } else {
        setMsg({ type: 'error', text: data.error || 'Could not save goods received note.' });
      }
    } catch {
      setMsg({ type: 'error', text: 'Could not save goods received note.' });
    } finally {
      setCreatingReceipt(false);
    }
  };

  const printSelectedRequisition = () => {
    if (!selectedRequisition) return;
    const popup = window.open('', '_blank', 'width=900,height=700');
    if (!popup) return;
    popup.document.write(buildPrintSlip(selectedRequisition));
    popup.document.close();
    popup.focus();
    popup.print();
  };

  if (loading) return <div className="loading" style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>Loading stores...</div>;

  return (
    <div className="animate-in">
      {msg && <div className={msg.type === 'success' ? 'success-box' : 'error-box'} style={{ marginBottom: 16 }}>{msg.text}</div>}

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-icon amber"><Clock size={22} /></div>
          <div className="stat-info"><h3>{reqStats.pending}</h3><p>Pending Requests</p></div>
        </div>
        <div className="stat-card">
          <div className="stat-icon blue"><Check size={22} /></div>
          <div className="stat-info"><h3>{reqStats.approved}</h3><p>Approved to Issue</p></div>
        </div>
        <div className="stat-card">
          <div className="stat-icon green"><ArrowUpRight size={22} /></div>
          <div className="stat-info"><h3>{reqStats.issued}</h3><p>Issued Requests</p></div>
        </div>
        <div className="stat-card">
          <div className="stat-icon red"><Package size={22} /></div>
          <div className="stat-info"><h3>{money(totalReceiptValue)}</h3><p>Received Value</p></div>
        </div>
      </div>

      <div className="tabs" style={{ maxWidth: 420 }}>
        <button className={`tab-btn ${tab === 'requisitions' ? 'active' : ''}`} onClick={() => setTab('requisitions')}>Requisitions</button>
        {showReceiptsTab && <button className={`tab-btn ${tab === 'receipts' ? 'active' : ''}`} onClick={() => setTab('receipts')}>Goods Received</button>}
      </div>

      {tab === 'requisitions' && (
        <div className="two-col">
          <div className="card">
            <div className="section-header">
              <div>
                <div className="section-title">New Requisition</div>
                <div className="section-sub">Capture paper or verbal requests from departments.</div>
              </div>
            </div>

            {!canCreateRequisition && (
              <div className="alert-item info" style={{ marginBottom: 16 }}>
                <Package size={18} />
                <div className="alert-item-text">
                  <strong>Review only</strong>
                  <span>Your account can review requisitions but cannot create new ones.</span>
                </div>
              </div>
            )}

            <div className="form-row">
              <div className="form-group">
                <label className="form-label">Department / Location</label>
                <select className="form-control" value={reqForm.requested_for_location_id} disabled={!canCreateRequisition} onChange={e => setReqForm({ ...reqForm, requested_for_location_id: e.target.value })}>
                  <option value="">Select department...</option>
                  {locations.map((location: any) => <option key={location.id} value={location.id}>{location.name}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Requester Name</label>
                <input className="form-control" value={reqForm.requester_name} disabled={!canCreateRequisition} onChange={e => setReqForm({ ...reqForm, requester_name: e.target.value })} placeholder="e.g. Matron Agnes" />
              </div>
            </div>

            <div className="form-row">
              <div className="form-group">
                <label className="form-label">Needed By</label>
                <input className="form-control" type="date" value={reqForm.needed_by_date} disabled={!canCreateRequisition} onChange={e => setReqForm({ ...reqForm, needed_by_date: e.target.value })} />
              </div>
              <div className="form-group">
                <label className="form-label">Notes</label>
                <input className="form-control" value={reqForm.notes} disabled={!canCreateRequisition} onChange={e => setReqForm({ ...reqForm, notes: e.target.value })} placeholder="Optional slip note" />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">Add Item</label>
              <div style={{ display: 'flex', gap: 10 }}>
                <div style={{ flex: 1 }}>
                  <SmartSearch
                    placeholder={canCreateRequisition ? 'Search inventory...' : 'Requisition creation is disabled for this role'}
                    items={itemOptions}
                    selectedLabel={reqPicker ? `${reqPicker.label} - ${reqPicker.qty} ${reqPicker.unit} available` : null}
                    onSelect={(item: any) => setReqPicker(item)}
                    onClear={() => setReqPicker(null)}
                  />
                </div>
                <button className="btn btn-ghost" type="button" onClick={addReqLine} disabled={!canCreateRequisition}><Plus size={16} /> Add</button>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
              {reqLines.length === 0 && <div className="empty-state" style={{ padding: '18px 12px' }}><p>No lines added yet.</p></div>}
              {reqLines.map((line, index) => {
                const low = asNumber(line.quantity_requested) > asNumber(line.available_quantity);
                return (
                  <div key={line.item_id} className="held-item">
                    <div className="held-item-info">
                      <strong>{line.item_name}</strong>
                      <small>{line.meta} - {line.available_quantity} {line.unit_type} available</small>
                      {low && <small style={{ color: 'var(--danger)' }}><AlertTriangle size={12} style={{ verticalAlign: 'text-bottom' }} /> Requested quantity is above current stock.</small>}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input className="form-control" style={{ width: 86 }} type="number" min="1" disabled={!canCreateRequisition} value={line.quantity_requested} onChange={e => {
                        const next = [...reqLines];
                        next[index] = { ...next[index], quantity_requested: e.target.value };
                        setReqLines(next);
                      }} />
                      <button className="btn btn-danger btn-sm" type="button" disabled={!canCreateRequisition} onClick={() => setReqLines(reqLines.filter(row => row.item_id !== line.item_id))}><Trash2 size={14} /></button>
                    </div>
                  </div>
                );
              })}
            </div>

            <button className="btn btn-primary btn-full" disabled={!canCreateRequisition || creatingReq || reqLines.length === 0 || !reqForm.requested_for_location_id || !reqForm.requester_name} onClick={createRequisition}>
              {creatingReq ? 'Saving...' : 'Create Requisition'}
            </button>
          </div>

          <div className="card">
            <div className="section-header">
              <div>
                <div className="section-title">Request Queue</div>
                <div className="section-sub">{requisitions.length} requisition(s) recorded</div>
              </div>
            </div>

            <div className="table-wrap" style={{ marginBottom: 16 }}>
              <table>
                <thead>
                  <tr>
                    <th>No.</th>
                    <th>Department</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {requisitions.length === 0 ? (
                    <tr><td colSpan={3} style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>No requisitions yet.</td></tr>
                  ) : requisitions.map((row: any) => (
                    <tr key={row.id} onClick={() => loadRequisitionDetail(row.id)} style={{ cursor: 'pointer', background: selectedRequisition?.id === row.id ? 'var(--primary-light)' : undefined }}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{row.request_no || `REQ-${row.id}`}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{row.requester_name}</div>
                      </td>
                      <td>{row.location_name || '-'}</td>
                      <td><span className={`badge ${statusBadge(row.status)}`}>{row.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {selectedRequisition ? (
              <>
                <div className="section-header">
                  <div>
                    <div className="section-title">{selectedRequisition.request_no || `REQ-${selectedRequisition.id}`}</div>
                    <div className="section-sub">{selectedRequisition.requester_name} - {selectedRequisition.location_name || '-'}</div>
                  </div>
                  <button className="btn btn-ghost btn-sm" onClick={printSelectedRequisition}>Print Slip</button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 14 }}>
                  {(selectedRequisition.lines || []).map((line: any) => (
                    <div key={line.id} className="held-item">
                      <div className="held-item-info">
                        <strong>{line.item_name}</strong>
                        <small>{line.available_quantity} {line.unit_type} available - requested {line.quantity_requested}</small>
                        <small>{line.category_name || 'Inventory item'}</small>
                      </div>
                      <input
                        className="form-control"
                        style={{ width: 92 }}
                        type="number"
                        min="0"
                        value={approvalDraft[line.id] ?? asNumber(line.quantity_approved || line.quantity_requested)}
                        disabled={selectedRequisition.status !== 'PENDING' || !canApproveRequisition}
                        onChange={e => setApprovalDraft({ ...approvalDraft, [line.id]: asNumber(e.target.value) })}
                      />
                    </div>
                  ))}
                </div>

                {selectedRequisition.status === 'PENDING' && canApproveRequisition && (
                  <>
                    <div className="form-group">
                      <label className="form-label">Reject Reason</label>
                      <input className="form-control" value={rejectReason} onChange={e => setRejectReason(e.target.value)} placeholder="Optional reason if rejecting" />
                    </div>
                    <div style={{ display: 'flex', gap: 10 }}>
                      <button className="btn btn-primary" style={{ flex: 2 }} disabled={actingOnReq} onClick={approveRequisition}>{actingOnReq ? 'Saving...' : 'Approve'}</button>
                      <button className="btn btn-danger" style={{ flex: 1 }} disabled={actingOnReq} onClick={rejectRequisition}>Reject</button>
                    </div>
                  </>
                )}

                {selectedRequisition.status === 'APPROVED' && canIssueRequisition && (
                  <button className="btn btn-success btn-full" disabled={actingOnReq} onClick={issueRequisition}>
                    {actingOnReq ? 'Issuing...' : 'Issue from Store'}
                  </button>
                )}
              </>
            ) : (
              <div className="empty-state" style={{ padding: '20px 12px' }}><p>Select a requisition to review it.</p></div>
            )}
          </div>
        </div>
      )}

      {tab === 'receipts' && showReceiptsTab && (
        <div className="two-col">
          <div className="card">
            <div className="section-header">
              <div>
                <div className="section-title">Goods Received Note</div>
                <div className="section-sub">Record incoming stock before it goes out to departments.</div>
              </div>
            </div>

            {!canCreateReceipt && (
              <div className="alert-item info" style={{ marginBottom: 16 }}>
                <Package size={18} />
                <div className="alert-item-text">
                  <strong>Read only</strong>
                  <span>Your account can review goods received notes but cannot record a new one.</span>
                </div>
              </div>
            )}

            <div className="form-row">
              <div className="form-group">
                <label className="form-label">Supplier</label>
                <input className="form-control" value={receiptForm.supplier_name} disabled={!canCreateReceipt} onChange={e => setReceiptForm({ ...receiptForm, supplier_name: e.target.value })} placeholder="e.g. Mombasa Stationers" />
              </div>
              <div className="form-group">
                <label className="form-label">Receipt Date</label>
                <input className="form-control" type="date" value={receiptForm.received_date} disabled={!canCreateReceipt} onChange={e => setReceiptForm({ ...receiptForm, received_date: e.target.value })} />
              </div>
            </div>

            <div className="form-row">
              <div className="form-group">
                <label className="form-label">Delivery Note</label>
                <input className="form-control" value={receiptForm.delivery_note} disabled={!canCreateReceipt} onChange={e => setReceiptForm({ ...receiptForm, delivery_note: e.target.value })} placeholder="DN-1044" />
              </div>
              <div className="form-group">
                <label className="form-label">Invoice Ref</label>
                <input className="form-control" value={receiptForm.invoice_ref} disabled={!canCreateReceipt} onChange={e => setReceiptForm({ ...receiptForm, invoice_ref: e.target.value })} placeholder="INV-889" />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">Notes</label>
              <input className="form-control" value={receiptForm.notes} disabled={!canCreateReceipt} onChange={e => setReceiptForm({ ...receiptForm, notes: e.target.value })} placeholder="Optional delivery note" />
            </div>

            <div className="form-group">
              <label className="form-label">Add Item</label>
              <div style={{ display: 'flex', gap: 10 }}>
                <div style={{ flex: 1 }}>
                  <SmartSearch
                    placeholder={canCreateReceipt ? 'Search inventory item...' : 'Goods receipt entry is disabled for this role'}
                    items={itemOptions}
                    selectedLabel={receiptPicker ? `${receiptPicker.label} - current ${receiptPicker.qty} ${receiptPicker.unit}` : null}
                    onSelect={(item: any) => setReceiptPicker(item)}
                    onClear={() => setReceiptPicker(null)}
                  />
                </div>
                <button className="btn btn-ghost" type="button" onClick={addReceiptLine} disabled={!canCreateReceipt}><Plus size={16} /> Add</button>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
              {receiptLines.length === 0 && <div className="empty-state" style={{ padding: '18px 12px' }}><p>No receipt lines added yet.</p></div>}
              {receiptLines.map((line, index) => (
                <div key={line.item_id} className="held-item">
                  <div className="held-item-info">
                    <strong>{line.item_name}</strong>
                    <small>{line.meta}</small>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input className="form-control" style={{ width: 82 }} type="number" min="1" disabled={!canCreateReceipt} value={line.quantity_received} onChange={e => {
                      const next = [...receiptLines];
                      next[index] = { ...next[index], quantity_received: e.target.value };
                      setReceiptLines(next);
                    }} />
                    <input className="form-control" style={{ width: 110 }} type="number" min="0" placeholder="Unit cost" disabled={!canCreateReceipt} value={line.unit_cost} onChange={e => {
                      const next = [...receiptLines];
                      next[index] = { ...next[index], unit_cost: e.target.value };
                      setReceiptLines(next);
                    }} />
                    <button className="btn btn-danger btn-sm" type="button" disabled={!canCreateReceipt} onClick={() => setReceiptLines(receiptLines.filter(row => row.item_id !== line.item_id))}><Trash2 size={14} /></button>
                  </div>
                </div>
              ))}
            </div>

            <button className="btn btn-primary btn-full" disabled={!canCreateReceipt || creatingReceipt || receiptLines.length === 0 || !receiptForm.supplier_name} onClick={createReceipt}>
              {creatingReceipt ? 'Saving...' : 'Record Goods Received'}
            </button>
          </div>

          <div className="card">
            <div className="section-header">
              <div>
                <div className="section-title">Recent Receipts</div>
                <div className="section-sub">{receipts.length} goods received note(s)</div>
              </div>
            </div>

            <div className="table-wrap" style={{ marginBottom: 16 }}>
              <table>
                <thead>
                  <tr>
                    <th>No.</th>
                    <th>Supplier</th>
                    <th>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {receipts.length === 0 ? (
                    <tr><td colSpan={3} style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>No receipts yet.</td></tr>
                  ) : receipts.map((row: any) => (
                    <tr key={row.id} onClick={() => loadReceiptDetail(row.id)} style={{ cursor: 'pointer', background: selectedReceipt?.id === row.id ? 'var(--primary-light)' : undefined }}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{row.receipt_no || `GRN-${row.id}`}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{formatDate(row.received_date)}</div>
                      </td>
                      <td>{row.supplier_name}</td>
                      <td>{money(row.total_value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {selectedReceipt ? (
              <>
                <div className="section-header">
                  <div>
                    <div className="section-title">{selectedReceipt.receipt_no || `GRN-${selectedReceipt.id}`}</div>
                    <div className="section-sub">{selectedReceipt.supplier_name} - {formatDate(selectedReceipt.received_date)}</div>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {(selectedReceipt.lines || []).map((line: any) => (
                    <div key={line.id} className="held-item">
                      <div className="held-item-info">
                        <strong>{line.item_name}</strong>
                        <small>{line.quantity_received} {line.unit_type} received</small>
                        <small>{line.category_name || 'Inventory item'}</small>
                      </div>
                      <div style={{ fontWeight: 700 }}>{money(line.line_total)}</div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="empty-state" style={{ padding: '20px 12px' }}><p>Select a goods received note to review it.</p></div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
