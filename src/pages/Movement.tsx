import { useState, useEffect, useRef, useCallback } from 'react';
import { Search, X, ArrowUpRight, ArrowDownLeft, Package, User, ChevronDown, Check } from 'lucide-react';
import { useLocation } from 'react-router-dom';

const API = 'http://localhost:4000/api';

// ── SMART SEARCH COMPONENT ────────────────────
function SmartSearch({ placeholder, items, onSelect, selectedLabel, onClear }: any) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const filtered = query.length === 0 ? [] : items.filter((item: any) => {
    const q = query.toLowerCase();
    return item.label.toLowerCase().includes(q) || (item.meta || '').toLowerCase().includes(q);
  }).slice(0, 12);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  if (selectedLabel) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', background: 'var(--primary-light)', border: '1.5px solid rgba(26,86,219,0.25)', borderRadius: 'var(--radius-sm)' }}>
        <span style={{ flex: 1, fontWeight: 600, fontSize: 14, color: 'var(--primary-dark)' }}>{selectedLabel}</span>
        <button onClick={onClear} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex', padding: 2 }}>
          <X size={16} />
        </button>
      </div>
    );
  }

  return (
    <div className="search-wrapper" ref={ref}>
      <div className="search-input-wrap">
        <Search size={16} color="var(--text-muted)" />
        <input
          value={query}
          onChange={e => { setQuery(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          placeholder={placeholder}
          autoComplete="off"
        />
        {query && <button onClick={() => { setQuery(''); setOpen(false); }} style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'flex', color: 'var(--text-muted)' }}><X size={14} /></button>}
      </div>
      {open && filtered.length > 0 && (
        <div className="search-dropdown">
          {filtered.map((item: any) => (
            <div key={item.value} className="search-item" onClick={() => { onSelect(item); setQuery(''); setOpen(false); }}>
              <div>
                <div className="search-item-name">{item.label}</div>
                {item.meta && <div className="search-item-meta">{item.meta}</div>}
              </div>
              {item.qty !== undefined && (
                <span className={`search-item-qty ${item.qty > 5 ? 'qty-ok' : item.qty > 0 ? 'qty-low' : 'qty-none'}`}>
                  {item.qty} {item.unit}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
      {open && query.length > 0 && filtered.length === 0 && (
        <div className="search-dropdown">
          <div style={{ padding: '14px', color: 'var(--text-muted)', textAlign: 'center', fontSize: 13 }}>No results for "{query}"</div>
        </div>
      )}
    </div>
  );
}

// ── ISSUE PANEL ───────────────────────────────
function IssuePanel({ user }: any) {
  const [users, setUsers] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [selUser, setSelUser] = useState<any>(null);
  const [selItem, setSelItem] = useState<any>(null);
  const [qty, setQty] = useState(1);
  const [purpose, setPurpose] = useState('');
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    Promise.all([
      fetch(`${API}/users`).then(r => r.json()),
      fetch(`${API}/items`).then(r => r.json()),
    ]).then(([u, i]) => {
      setUsers(u.map((x: any) => ({ value: x.id, label: x.name, meta: x.role })));
      setItems(i.map((x: any) => ({ value: x.id, label: x.name, meta: `${x.location_name} • ${x.category_name}`, qty: x.quantity, unit: x.unit_type })));
    });
  }, []);

  const canIssue = selUser && selItem && qty >= 1;

  const handleIssue = async () => {
    if (!canIssue) return;
    setLoading(true);
    setMsg(null);
    try {
      const res = await fetch(`${API}/movement/issue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ item_id: selItem.value, user_id: selUser.value, issued_by: user?.id, quantity: qty, purpose: purpose || 'General Use' })
      });
      const data = await res.json();
      if (res.ok) {
        setMsg({ type: 'success', text: data.message });
        setSelUser(null); setSelItem(null); setQty(1); setPurpose('');
        // Refresh items qty
        fetch(`${API}/items`).then(r => r.json()).then(i =>
          setItems(i.map((x: any) => ({ value: x.id, label: x.name, meta: `${x.location_name} • ${x.category_name}`, qty: x.quantity, unit: x.unit_type })))
        );
      } else {
        setMsg({ type: 'error', text: data.error });
      }
    } catch {
      setMsg({ type: 'error', text: 'Failed to connect to server.' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      {msg && (
        <div className={msg.type === 'success' ? 'success-box' : 'error-box'} style={{ marginBottom: 16 }}>
          {msg.type === 'success' ? '✅ ' : '❌ '}{msg.text}
        </div>
      )}

      {/* Step 1: User */}
      <div className="form-group">
        <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ background: 'var(--primary)', color: 'white', borderRadius: '50%', width: 20, height: 20, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700 }}>1</span>
          Who is receiving this item?
        </label>
        <SmartSearch
          placeholder="Search name or role..."
          items={users}
          selectedLabel={selUser?.label}
          onSelect={(u: any) => setSelUser(u)}
          onClear={() => setSelUser(null)}
        />
      </div>

      {/* Step 2: Item */}
      <div className="form-group">
        <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ background: selUser ? 'var(--primary)' : 'var(--border)', color: selUser ? 'white' : 'var(--text-muted)', borderRadius: '50%', width: 20, height: 20, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700 }}>2</span>
          Which item?
        </label>
        <SmartSearch
          placeholder="Type item name..."
          items={items}
          selectedLabel={selItem ? `${selItem.label} — ${selItem.qty} available` : null}
          onSelect={(i: any) => { setSelItem(i); setQty(1); }}
          onClear={() => { setSelItem(null); setQty(1); }}
        />
      </div>

      {/* Step 3: Qty */}
      {selItem && (
        <div className="form-group">
          <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ background: 'var(--primary)', color: 'white', borderRadius: '50%', width: 20, height: 20, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700 }}>3</span>
            How many? <span style={{ marginLeft: 'auto', fontWeight: 400, color: 'var(--text-muted)' }}>{selItem.qty} available</span>
          </label>
          <div className="qty-stepper">
            <button className="qty-btn" onClick={() => setQty(q => Math.max(1, q - 1))}>−</button>
            <input className="qty-display" type="number" value={qty} min={1} max={selItem.qty}
              onChange={e => setQty(Math.max(1, Math.min(selItem.qty, parseInt(e.target.value) || 1)))} />
            <button className="qty-btn" onClick={() => setQty(q => Math.min(selItem.qty, q + 1))}>+</button>
          </div>
        </div>
      )}

      {/* Optional purpose */}
      {selUser && selItem && (
        <div className="form-group">
          <label className="form-label" style={{ color: 'var(--text-muted)', fontWeight: 500 }}>Purpose <span style={{ fontWeight: 400 }}>(optional)</span></label>
          <input className="form-control" placeholder="e.g. Form 4 Physics practical" value={purpose} onChange={e => setPurpose(e.target.value)} />
        </div>
      )}

      {/* Issue Button */}
      <button
        className="btn btn-primary btn-full"
        style={{ padding: '14px', fontSize: 15, fontWeight: 700, borderRadius: 10, marginTop: 4,
          background: canIssue ? 'var(--primary)' : 'var(--border)',
          color: canIssue ? 'white' : 'var(--text-muted)',
          cursor: canIssue ? 'pointer' : 'not-allowed' }}
        onClick={handleIssue}
        disabled={!canIssue || loading}
      >
        <ArrowUpRight size={18} />
        {loading ? 'Issuing...' : canIssue ? `Issue ${qty > 1 ? `${qty}× ` : ''}${selItem?.label} to ${selUser?.label}` : 'Select user & item to issue'}
      </button>
    </div>
  );
}

// ── RETURN PANEL ──────────────────────────────
function ReturnPanel({ user }: any) {
  const [users, setUsers] = useState<any[]>([]);
  const [selUser, setSelUser] = useState<any>(null);
  const [heldItems, setHeldItems] = useState<any[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [returning, setReturning] = useState<number | 'all' | null>(null);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    fetch(`${API}/users`).then(r => r.json()).then(u =>
      setUsers(u.map((x: any) => ({ value: x.id, label: x.name, meta: x.role })))
    );
  }, []);

  const loadHeldItems = useCallback(async (userId: number) => {
    setLoadingItems(true);
    try {
      const res = await fetch(`${API}/users/${userId}/items`);
      setHeldItems(await res.json());
    } catch { setHeldItems([]); }
    finally { setLoadingItems(false); }
  }, []);

  const handleSelectUser = (u: any) => {
    setSelUser(u);
    setMsg(null);
    loadHeldItems(u.value);
  };

  const handleReturn = async (txId: number) => {
    setReturning(txId);
    try {
      const res = await fetch(`${API}/movement/return`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transaction_id: txId, returned_by: user?.id })
      });
      const data = await res.json();
      if (res.ok) {
        setMsg({ type: 'success', text: data.message });
        loadHeldItems(selUser.value);
      } else { setMsg({ type: 'error', text: data.error }); }
    } catch { setMsg({ type: 'error', text: 'Server error.' }); }
    finally { setReturning(null); }
  };

  const handleReturnAll = async () => {
    if (!selUser) return;
    setReturning('all');
    try {
      const res = await fetch(`${API}/movement/return-all`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: selUser.value, returned_by: user?.id })
      });
      const data = await res.json();
      if (res.ok) {
        setMsg({ type: 'success', text: data.message });
        setHeldItems([]);
      } else { setMsg({ type: 'error', text: data.error }); }
    } catch { setMsg({ type: 'error', text: 'Server error.' }); }
    finally { setReturning(null); }
  };

  const daysAgo = (ts: string) => {
    const diff = Date.now() - new Date(ts).getTime();
    const days = Math.floor(diff / 86400000);
    if (days === 0) return 'Today';
    if (days === 1) return 'Yesterday';
    return `${days} days ago`;
  };

  return (
    <div>
      {msg && (
        <div className={msg.type === 'success' ? 'success-box' : 'error-box'} style={{ marginBottom: 16 }}>
          {msg.type === 'success' ? '✅ ' : '❌ '}{msg.text}
        </div>
      )}

      <div className="form-group">
        <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <User size={15} /> Who is returning items?
        </label>
        <SmartSearch
          placeholder="Search user name..."
          items={users}
          selectedLabel={selUser?.label}
          onSelect={handleSelectUser}
          onClear={() => { setSelUser(null); setHeldItems([]); setMsg(null); }}
        />
      </div>

      {selUser && (
        <div className="animate-in">
          {loadingItems ? (
            <div style={{ textAlign: 'center', padding: '20px', color: 'var(--text-muted)' }}>Loading items...</div>
          ) : heldItems.length === 0 ? (
            <div className="empty-state" style={{ padding: '24px 0' }}>
              <Package size={32} color="var(--border)" />
              <p>No items currently held by {selUser.label}</p>
            </div>
          ) : (
            <>
              {/* Return All */}
              <button
                className="btn btn-return-all btn-full"
                style={{ marginBottom: 14 }}
                onClick={handleReturnAll}
                disabled={returning === 'all'}
              >
                <Check size={18} />
                {returning === 'all' ? 'Returning...' : `Return All ${heldItems.length} Item${heldItems.length > 1 ? 's' : ''}`}
              </button>

              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10, textAlign: 'center' }}>
                — or return individually —
              </div>

              {/* Individual items */}
              {heldItems.map((it: any) => (
                <div key={it.transaction_id} className="held-item">
                  <div className="held-item-info">
                    <strong>{it.item_name}</strong>
                    <small>Issued {daysAgo(it.timestamp)} • {it.location_name || 'Unknown location'}</small>
                  </div>
                  <button
                    className="btn btn-success btn-sm"
                    onClick={() => handleReturn(it.transaction_id)}
                    disabled={returning === it.transaction_id}
                  >
                    {returning === it.transaction_id ? '...' : 'Return'}
                  </button>
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ── LOGS PANEL ────────────────────────────────
function LogsPanel() {
  const [txs, setTxs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`${API}/transactions`).then(r => r.json()).then(d => { setTxs(d); setLoading(false); }).catch(() => setLoading(false));
  }, []);

  const color = (type: string) => {
    if (type === 'ISSUE') return 'badge-inuse';
    if (type === 'RETURN' || type === 'RETURN_ALL') return 'badge-available';
    if (type === 'TRANSFER') return 'badge-blue';
    return 'badge-gray';
  };

  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
      <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)' }}>
        <div className="section-title">Transaction History</div>
      </div>
      {loading ? <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>Loading...</div> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Action</th>
                <th>Item</th>
                <th>User</th>
                <th>Time</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {txs.length === 0 ? (
                <tr><td colSpan={5} style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>No transactions yet.</td></tr>
              ) : txs.map(tx => (
                <tr key={tx.id}>
                  <td><span className={`badge ${color(tx.action_type)}`}>{tx.action_type}</span></td>
                  <td style={{ fontWeight: 600 }}>{tx.item_name}</td>
                  <td>{tx.user_name}</td>
                  <td style={{ color: 'var(--text-muted)', fontSize: 12 }}>{new Date(tx.timestamp).toLocaleString()}</td>
                  <td><span className={`badge ${tx.status === 'IN USE' ? 'badge-inuse' : tx.status === 'RETURNED' ? 'badge-available' : 'badge-gray'}`}>{tx.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ── MAIN MOVEMENT PAGE ────────────────────────
export default function Movement({ user }: any) {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const defaultTab = params.get('tab') === 'return' ? 'return' : 'issue';
  const [tab, setTab] = useState(defaultTab);

  return (
    <div className="animate-in">
      <div className="tabs" style={{ maxWidth: 480 }}>
        <button className={`tab-btn ${tab === 'issue' ? 'active' : ''}`} onClick={() => setTab('issue')}>
          <ArrowUpRight size={16} /> Issue Item
        </button>
        <button className={`tab-btn ${tab === 'return' ? 'active' : ''}`} onClick={() => setTab('return')}>
          <ArrowDownLeft size={16} /> Return Item
        </button>
        <button className={`tab-btn ${tab === 'logs' ? 'active' : ''}`} onClick={() => setTab('logs')}>
          Logs
        </button>
      </div>

      {tab === 'issue' && (
        <div style={{ maxWidth: 480 }}>
          <div className="card animate-in">
            <IssuePanel user={user} />
          </div>
        </div>
      )}
      {tab === 'return' && (
        <div style={{ maxWidth: 480 }}>
          <div className="card animate-in">
            <ReturnPanel user={user} />
          </div>
        </div>
      )}
      {tab === 'logs' && <LogsPanel />}
    </div>
  );
}
