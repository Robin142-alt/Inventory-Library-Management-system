import { useState, useEffect } from 'react';
import { ClipboardCheck, Plus, X, Check, AlertTriangle } from 'lucide-react';
import { apiFetch } from '../lib/api';

export default function Audits({ user }: any) {
  const [audits, setAudits] = useState<any[]>([]);
  const [modal, setModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Audit form
  const [term, setTerm] = useState('Term 1 2025');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [checks, setChecks] = useState<any[]>([]);

  const load = async () => {
    try {
      const [aRes, iRes] = await Promise.all([apiFetch('/audits'), apiFetch('/items')]);
      setAudits(await aRes.json());
      const its = await iRes.json();
      setChecks(its.map((it: any) => ({ item_id: it.id, item_name: it.name, expected: it.quantity, found: it.quantity, status: 'OK', note: '' })));
    } catch { }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const updateCheck = (idx: number, field: string, value: any) => {
    setChecks(prev => {
      const next = [...prev];
      next[idx] = { ...next[idx], [field]: value };
      if (field === 'found') {
        const diff = parseInt(value) - next[idx].expected;
        next[idx].status = diff === 0 ? 'OK' : diff < 0 ? 'Missing' : 'OK';
      }
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    const discrepancies = checks.filter(c => c.status !== 'OK' || parseInt(c.found) !== c.expected);
    try {
      const res = await apiFetch('/audits', {
        method: 'POST',
        body: JSON.stringify({ term, date, conducted_by: user?.id, discrepancies: discrepancies.map(d => ({ ...d, update_stock: false })) })
      });
      const data = await res.json();
      if (res.ok) {
        setMsg({ type: 'success', text: `Audit recorded. ${discrepancies.length} discrepancies found.` });
        load();
        setTimeout(() => { setModal(false); setMsg(null); }, 1500);
      } else { setMsg({ type: 'error', text: data.error }); }
    } catch { setMsg({ type: 'error', text: 'Server error.' }); }
    finally { setSaving(false); }
  };

  const discrepancyCount = checks.filter(c => c.status !== 'OK' || parseInt(String(c.found)) !== c.expected).length;

  if (loading) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>Loading audits...</div>;

  return (
    <div className="animate-in">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <div>
          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>{audits.length} audits completed</div>
        </div>
        <button className="btn btn-primary" onClick={() => { setMsg(null); setModal(true); }}>
          <Plus size={16} /> Start Audit
        </button>
      </div>

      {/* Past audits */}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', fontWeight: 700, fontSize: 14 }}>Audit History</div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Term</th>
                <th>Date</th>
                <th>Conducted By</th>
                <th>Discrepancies</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {audits.length === 0 ? (
                <tr><td colSpan={5} style={{ textAlign: 'center', padding: 28, color: 'var(--text-muted)' }}>No audits yet. Start one above.</td></tr>
              ) : audits.map(a => (
                <tr key={a.id}>
                  <td style={{ fontWeight: 600 }}>{a.term}</td>
                  <td>{a.date}</td>
                  <td>{a.auditor_name}</td>
                  <td>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <span style={{ fontWeight: 700 }}>{a.discrepancy_count || 0}</span>
                      {(a.open_discrepancies || 0) > 0 && <span className="badge badge-missing">{a.open_discrepancies} open</span>}
                    </div>
                  </td>
                  <td><span className="badge badge-available"><Check size={11} /> {a.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit Modal */}
      {modal && (
        <div className="modal-overlay">
          <div className="modal animate-in" style={{ maxWidth: 680, width: '100%' }}>
            <div className="modal-header">
              <div className="modal-title"><ClipboardCheck size={18} style={{ display: 'inline', marginRight: 8 }} />Stock Audit Checklist</div>
              <button className="icon-btn" onClick={() => setModal(false)}><X size={18} /></button>
            </div>

            {msg && <div className={msg.type === 'success' ? 'success-box' : 'error-box'} style={{ marginBottom: 16 }}>{msg.text}</div>}

            <form onSubmit={handleSubmit}>
              <div className="form-row" style={{ marginBottom: 16 }}>
                <div className="form-group">
                  <label className="form-label">Term</label>
                  <input className="form-control" value={term} onChange={e => setTerm(e.target.value)} required />
                </div>
                <div className="form-group">
                  <label className="form-label">Audit Date</label>
                  <input className="form-control" type="date" value={date} onChange={e => setDate(e.target.value)} required />
                </div>
              </div>

              {discrepancyCount > 0 && (
                <div style={{ background: 'var(--warning-light)', border: '1px solid var(--warning)', borderRadius: 8, padding: '10px 14px', marginBottom: 14, fontSize: 13, color: '#92400e', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <AlertTriangle size={16} /><strong>{discrepancyCount} discrepancy detected</strong>
                </div>
              )}

              {/* Checklist */}
              <div style={{ maxHeight: 380, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ position: 'sticky', top: 0, background: 'var(--surface2)', zIndex: 1 }}>
                      <th style={{ padding: '10px 14px', textAlign: 'left', fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Item</th>
                      <th style={{ padding: '10px 14px', textAlign: 'center', fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Expected</th>
                      <th style={{ padding: '10px 14px', textAlign: 'center', fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Found</th>
                      <th style={{ padding: '10px 14px', textAlign: 'center', fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {checks.map((c, idx) => {
                      const diff = parseInt(String(c.found)) - c.expected;
                      const isOk = c.status === 'OK' && diff === 0;
                      return (
                        <tr key={c.item_id} style={{ background: !isOk ? (c.status === 'Damaged' ? '#fff7f7' : '#fffbeb') : 'white' }}>
                          <td style={{ padding: '10px 14px', fontWeight: 500, fontSize: 13 }}>{c.item_name}</td>
                          <td style={{ padding: '10px 14px', textAlign: 'center', color: 'var(--text-muted)' }}>{c.expected}</td>
                          <td style={{ padding: '10px 14px', textAlign: 'center' }}>
                            <input
                              type="number"
                              min={0}
                              value={c.found}
                              onChange={e => updateCheck(idx, 'found', e.target.value)}
                              style={{ width: 70, textAlign: 'center', border: `1.5px solid ${diff !== 0 ? 'var(--warning)' : 'var(--border)'}`, borderRadius: 6, padding: '4px 8px', fontFamily: 'inherit', fontSize: 14, fontWeight: 600 }}
                            />
                          </td>
                          <td style={{ padding: '10px 14px', textAlign: 'center' }}>
                            {isOk ? (
                              <span className="badge badge-available"><Check size={11} /> OK</span>
                            ) : (
                              <select
                                value={c.status}
                                onChange={e => updateCheck(idx, 'status', e.target.value)}
                                style={{ fontSize: 12, border: '1.5px solid var(--warning)', borderRadius: 6, padding: '3px 8px', fontFamily: 'inherit', background: 'var(--warning-light)', color: '#92400e', fontWeight: 600 }}
                              >
                                <option value="Missing">Missing</option>
                                <option value="Damaged">Damaged</option>
                                <option value="OK">OK</option>
                              </select>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
                <button type="button" className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" style={{ flex: 2 }} disabled={saving}>
                  <ClipboardCheck size={16} />
                  {saving ? 'Saving...' : 'Submit Audit'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
