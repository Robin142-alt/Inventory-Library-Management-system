import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';

export default function SmartSearch({ placeholder, items, onSelect, selectedLabel, onClear }: any) {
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
