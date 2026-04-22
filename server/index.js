const express = require('express');
const cors = require('cors');
const db = require('./database');
const bcrypt = require('bcryptjs');

const app = express();
const PORT = 4000;

app.use(cors());
app.use(express.json());

// ── STATUS ────────────────────────────────────────────────
app.get('/api/status', (req, res) => res.json({ status: 'online' }));

// ── AUTH ──────────────────────────────────────────────────
app.post('/api/login', (req, res) => {
    const { username, password } = req.body;
    db.get(
        'SELECT users.*, roles.name as role FROM users JOIN roles ON users.role_id = roles.id WHERE username = ?',
        [username],
        (err, user) => {
            if (err) return res.status(500).json({ error: err.message });
            if (!user) return res.status(401).json({ error: 'Invalid username or password' });
            bcrypt.compare(password, user.password_hash, (err, ok) => {
                if (err || !ok) return res.status(401).json({ error: 'Invalid username or password' });
                const { password_hash, ...safe } = user;
                res.json({ user: safe });
            });
        }
    );
});

app.post('/api/setup', async (req, res) => {
    const { username, password, name } = req.body;
    db.get('SELECT COUNT(*) as count FROM users', async (err, row) => {
        if (err) return res.status(500).json({ error: err.message });
        if (row.count > 0) return res.status(400).json({ error: 'System already initialized' });
        try {
            const hash = await bcrypt.hash(password, 10);
            db.get("SELECT id FROM roles WHERE name = 'ADMIN'", (err, roleRow) => {
                if (err || !roleRow) return res.status(500).json({ error: 'Roles not initialized' });
                db.run('INSERT INTO users (username, password_hash, role_id, name) VALUES (?,?,?,?)',
                    [username, hash, roleRow.id, name], function(err) {
                        if (err) return res.status(500).json({ error: err.message });
                        res.json({ success: true });
                    });
            });
        } catch (e) { res.status(500).json({ error: e.message }); }
    });
});

// ── REFERENCE DATA ────────────────────────────────────────
app.get('/api/locations', (req, res) => {
    db.all('SELECT * FROM locations ORDER BY name ASC', [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.get('/api/categories', (req, res) => {
    db.all('SELECT * FROM categories ORDER BY name ASC', [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.get('/api/roles', (req, res) => {
    db.all('SELECT * FROM roles', [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// ── USERS ─────────────────────────────────────────────────
app.get('/api/users', (req, res) => {
    db.all(
        'SELECT users.id, users.username, users.name, roles.name as role FROM users JOIN roles ON users.role_id = roles.id ORDER BY users.name ASC',
        [], (err, rows) => {
            if (err) return res.status(500).json({ error: err.message });
            res.json(rows);
        }
    );
});

app.post('/api/users', async (req, res) => {
    const { username, password, name, role_id } = req.body;
    try {
        const hash = await bcrypt.hash(password, 10);
        db.run('INSERT INTO users (username, password_hash, role_id, name) VALUES (?,?,?,?)',
            [username, hash, role_id, name], function(err) {
                if (err) return res.status(500).json({ error: err.message });
                res.json({ id: this.lastID, message: 'User created' });
            });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/users/:id', async (req, res) => {
    const { name, role_id, password } = req.body;
    if (password) {
        const hash = await bcrypt.hash(password, 10);
        db.run('UPDATE users SET name=?, role_id=?, password_hash=? WHERE id=?',
            [name, role_id, hash, req.params.id], (err) => {
                if (err) return res.status(500).json({ error: err.message });
                res.json({ message: 'User updated' });
            });
    } else {
        db.run('UPDATE users SET name=?, role_id=? WHERE id=?',
            [name, role_id, req.params.id], (err) => {
                if (err) return res.status(500).json({ error: err.message });
                res.json({ message: 'User updated' });
            });
    }
});

app.delete('/api/users/:id', (req, res) => {
    db.run("DELETE FROM users WHERE id=? AND username != 'admin'", [req.params.id], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: 'User deleted' });
    });
});

// ── INVENTORY ─────────────────────────────────────────────
app.get('/api/items', (req, res) => {
    const q = `
        SELECT items.*, categories.name as category_name, locations.name as location_name,
               (SELECT COUNT(*) FROM transactions t WHERE t.item_id = items.id AND t.status = 'IN USE') as in_use_count
        FROM items
        LEFT JOIN categories ON items.category_id = categories.id
        LEFT JOIN locations ON items.location_id = locations.id
        WHERE items.is_active = 1
        ORDER BY items.name ASC
    `;
    db.all(q, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// Smart search: fuzzy-rank by name match, then popularity
app.get('/api/items/search', (req, res) => {
    const { q = '', user_id } = req.query;
    const term = `%${q}%`;
    const query = `
        SELECT items.*, categories.name as category_name, locations.name as location_name,
               (SELECT COUNT(*) FROM transactions t WHERE t.item_id = items.id AND t.status = 'IN USE') as in_use_count,
               (SELECT COUNT(*) FROM transactions t2 WHERE t2.item_id = items.id AND t2.user_id = ?) as user_freq,
               (SELECT COUNT(*) FROM transactions t3 WHERE t3.item_id = items.id) as global_freq
        FROM items
        LEFT JOIN categories ON items.category_id = categories.id
        LEFT JOIN locations ON items.location_id = locations.id
        WHERE items.is_active = 1 AND (items.name LIKE ? OR items.sub_category LIKE ? OR categories.name LIKE ?)
        ORDER BY user_freq DESC, global_freq DESC, items.name ASC
        LIMIT 20
    `;
    db.all(query, [user_id || 0, term, term, term], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.post('/api/items', (req, res) => {
    const { name, category_id, sub_category, quantity, unit_type, condition, purchase_date, supplier_id, location_id, min_stock_level, value } = req.body;
    db.run(
        `INSERT INTO items (name, category_id, sub_category, quantity, unit_type, condition, purchase_date, supplier_id, location_id, min_stock_level, value, is_active)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,1)`,
        [name, category_id, sub_category || '', quantity, unit_type || 'pcs', condition || 'Good', purchase_date || null, supplier_id || null, location_id, min_stock_level || 1, value || 0],
        function(err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ id: this.lastID, message: 'Item created' });
        }
    );
});

app.put('/api/items/:id', (req, res) => {
    const { name, category_id, quantity, unit_type, condition, location_id, min_stock_level } = req.body;
    db.run(
        `UPDATE items SET name=?, category_id=?, quantity=?, unit_type=?, condition=?, location_id=?, min_stock_level=? WHERE id=?`,
        [name, category_id, quantity, unit_type, condition, location_id, min_stock_level, req.params.id],
        (err) => {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ message: 'Item updated' });
        }
    );
});

app.delete('/api/items/:id', (req, res) => {
    db.run('UPDATE items SET is_active=0 WHERE id=?', [req.params.id], (err) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: 'Item removed' });
    });
});

// ── ITEM MOVEMENT ─────────────────────────────────────────

// Items currently held by a specific user
app.get('/api/users/:id/items', (req, res) => {
    const q = `
        SELECT transactions.id as transaction_id, transactions.timestamp, transactions.expected_return_date,
               transactions.purpose, items.id as item_id, items.name as item_name,
               items.unit_type, locations.name as location_name
        FROM transactions
        JOIN items ON transactions.item_id = items.id
        LEFT JOIN locations ON items.location_id = locations.id
        WHERE transactions.user_id = ? AND transactions.status = 'IN USE'
        ORDER BY transactions.timestamp DESC
    `;
    db.all(q, [req.params.id], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// All active borrows
app.get('/api/active-borrows', (req, res) => {
    const q = `
        SELECT transactions.id as transaction_id, transactions.timestamp, transactions.expected_return_date,
               transactions.purpose, items.id as item_id, items.name as item_name,
               items.unit_type, users.id as user_id, users.name as user_name,
               locations.name as location_name
        FROM transactions
        JOIN items ON transactions.item_id = items.id
        JOIN users ON transactions.user_id = users.id
        LEFT JOIN locations ON items.location_id = locations.id
        WHERE transactions.status = 'IN USE'
        ORDER BY transactions.expected_return_date ASC
    `;
    db.all(q, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// ISSUE
app.post('/api/movement/issue', (req, res) => {
    const { item_id, user_id, issued_by, purpose, quantity } = req.body;
    const qty = parseInt(quantity) || 1;

    db.get('SELECT * FROM items WHERE id=? AND is_active=1', [item_id], (err, item) => {
        if (err || !item) return res.status(404).json({ error: 'Item not found' });
        if (item.quantity < qty) return res.status(400).json({ error: `Only ${item.quantity} ${item.unit_type} available` });

        db.get('SELECT users.*, roles.name as role FROM users JOIN roles ON users.role_id=roles.id WHERE users.id=?', [user_id], (err, user) => {
            if (err || !user) return res.status(404).json({ error: 'User not found' });

            const timestamp = new Date().toISOString();
            const return_date = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

            db.serialize(() => {
                db.run('BEGIN TRANSACTION');
                db.run(
                    `INSERT INTO transactions (item_id, user_id, user_role, from_location_id, timestamp, action_type, purpose, condition_status, expected_return_date, status)
                     VALUES (?,?,?,?,?,?,?,?,?,?)`,
                    [item_id, user_id, user.role, item.location_id, timestamp, 'ISSUE', purpose || 'General Use', item.condition, return_date, 'IN USE']
                );
                db.run('UPDATE items SET quantity = quantity - ? WHERE id=?', [qty, item_id]);

                // Log activity
                db.run(
                    `INSERT INTO activity_logs (user_id, action, timestamp, details) VALUES (?,?,?,?)`,
                    [issued_by || user_id, 'ISSUE', timestamp, `Issued ${item.name} to ${user.name}`]
                );

                db.run('COMMIT');
                res.json({ success: true, message: `${item.name} issued to ${user.name}` });
            });
        });
    });
});

// RETURN single transaction
app.post('/api/movement/return', (req, res) => {
    const { transaction_id, returned_by } = req.body;

    db.get('SELECT transactions.*, items.name as item_name, items.location_id as orig_loc FROM transactions JOIN items ON transactions.item_id=items.id WHERE transactions.id=? AND transactions.status="IN USE"',
        [transaction_id], (err, tx) => {
            if (err || !tx) return res.status(404).json({ error: 'Active transaction not found' });

            const timestamp = new Date().toISOString();
            db.serialize(() => {
                db.run('BEGIN TRANSACTION');
                db.run(`UPDATE transactions SET status='RETURNED' WHERE id=?`, [transaction_id]);
                db.run(`UPDATE items SET quantity = quantity + 1 WHERE id=?`, [tx.item_id]);
                db.run(
                    `INSERT INTO activity_logs (user_id, action, timestamp, details) VALUES (?,?,?,?)`,
                    [returned_by || tx.user_id, 'RETURN', timestamp, `Returned ${tx.item_name}`]
                );
                db.run('COMMIT');
                res.json({ success: true, message: `${tx.item_name} returned successfully` });
            });
        });
});

// RETURN ALL items for a user
app.post('/api/movement/return-all', (req, res) => {
    const { user_id, returned_by } = req.body;
    const timestamp = new Date().toISOString();

    db.all(
        `SELECT transactions.*, items.name as item_name FROM transactions JOIN items ON transactions.item_id=items.id WHERE transactions.user_id=? AND transactions.status='IN USE'`,
        [user_id], (err, rows) => {
            if (err) return res.status(500).json({ error: err.message });
            if (rows.length === 0) return res.status(400).json({ error: 'No active items for this user' });

            db.serialize(() => {
                db.run('BEGIN TRANSACTION');
                rows.forEach(tx => {
                    db.run(`UPDATE transactions SET status='RETURNED' WHERE id=?`, [tx.id]);
                    db.run(`UPDATE items SET quantity = quantity + 1 WHERE id=?`, [tx.item_id]);
                });
                db.run(
                    `INSERT INTO activity_logs (user_id, action, timestamp, details) VALUES (?,?,?,?)`,
                    [returned_by || user_id, 'RETURN_ALL', timestamp, `Returned ${rows.length} items`]
                );
                db.run('COMMIT');
                res.json({ success: true, message: `${rows.length} item(s) returned successfully` });
            });
        }
    );
});

// TRANSFER
app.post('/api/movement/transfer', (req, res) => {
    const { item_id, user_id, to_location_id, purpose } = req.body;
    db.get('SELECT * FROM items WHERE id=? AND is_active=1', [item_id], (err, item) => {
        if (err || !item) return res.status(404).json({ error: 'Item not found' });
        const timestamp = new Date().toISOString();
        db.serialize(() => {
            db.run('BEGIN TRANSACTION');
            db.run(
                `INSERT INTO transactions (item_id, user_id, user_role, from_location_id, to_location_id, timestamp, action_type, purpose, condition_status, status)
                 VALUES (?,?,?,?,?,?,?,?,?,?)`,
                [item_id, user_id, 'Transfer', item.location_id, to_location_id, timestamp, 'TRANSFER', purpose || 'Location change', item.condition, 'COMPLETED']
            );
            db.run('UPDATE items SET location_id=? WHERE id=?', [to_location_id, item_id]);
            db.run('COMMIT');
            res.json({ success: true, message: 'Item transferred' });
        });
    });
});

// Transaction logs
app.get('/api/transactions', (req, res) => {
    const q = `
        SELECT transactions.*, items.name as item_name, users.name as user_name,
               lf.name as from_location, lt.name as to_location
        FROM transactions
        LEFT JOIN items ON transactions.item_id = items.id
        LEFT JOIN users ON transactions.user_id = users.id
        LEFT JOIN locations lf ON transactions.from_location_id = lf.id
        LEFT JOIN locations lt ON transactions.to_location_id = lt.id
        ORDER BY transactions.id DESC LIMIT 200
    `;
    db.all(q, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// ── CONSUMABLES ───────────────────────────────────────────
app.get('/api/consumables', (req, res) => {
    const q = `
        SELECT items.*, categories.name as category_name, locations.name as location_name
        FROM items
        LEFT JOIN categories ON items.category_id = categories.id
        LEFT JOIN locations ON items.location_id = locations.id
        WHERE items.is_active=1 AND categories.name IN ('Kitchen Consumables','Cleaning Supplies','Stationery')
    `;
    db.all(q, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.post('/api/consumables/consume', (req, res) => {
    const { item_id, user_id, quantity_consumed, purpose } = req.body;
    const qty = parseInt(quantity_consumed) || 1;
    db.get('SELECT * FROM items WHERE id=? AND is_active=1', [item_id], (err, item) => {
        if (err || !item) return res.status(404).json({ error: 'Item not found' });
        if (item.quantity < qty) return res.status(400).json({ error: 'Not enough stock' });
        const timestamp = new Date().toISOString();
        db.serialize(() => {
            db.run('BEGIN TRANSACTION');
            db.run('UPDATE items SET quantity = quantity - ? WHERE id=?', [qty, item_id]);
            db.run(
                `INSERT INTO transactions (item_id, user_id, user_role, from_location_id, timestamp, action_type, purpose, condition_status, status)
                 VALUES (?,?,'Storekeeper',?,?,?,?,?,?)`,
                [item_id, user_id, item.location_id, timestamp, 'CONSUME', purpose || 'Consumed', item.condition, 'COMPLETED']
            );
            db.run('COMMIT');
            res.json({ success: true, new_quantity: item.quantity - qty });
        });
    });
});

// ── AUDITS ────────────────────────────────────────────────
app.get('/api/audits', (req, res) => {
    const q = `SELECT audits.*, users.name as auditor_name FROM audits LEFT JOIN users ON audits.conducted_by=users.id ORDER BY audits.id DESC`;
    db.all(q, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.post('/api/audits', (req, res) => {
    const { term, date, conducted_by, discrepancies } = req.body;
    db.serialize(() => {
        db.run('BEGIN TRANSACTION');
        db.run("INSERT INTO audits (term, date, conducted_by, status) VALUES (?,?,?,'COMPLETED')",
            [term, date, conducted_by], function(err) {
                if (err) { db.run('ROLLBACK'); return res.status(500).json({ error: err.message }); }
                const audit_id = this.lastID;
                (discrepancies || []).forEach(d => {
                    db.run(
                        `INSERT INTO activity_logs (user_id, action, timestamp, details) VALUES (?,?,?,?)`,
                        [conducted_by, 'AUDIT_DISCREPANCY', new Date().toISOString(),
                         `Audit #${audit_id}: ${d.item_name} — Expected ${d.expected}, Found ${d.found}. ${d.note || ''}`]
                    );
                    if (d.update_stock) db.run('UPDATE items SET quantity=? WHERE id=?', [d.found, d.item_id]);
                });
                db.run('COMMIT');
                res.json({ id: audit_id, message: 'Audit recorded' });
            });
    });
});

// ── ACTIVITY LOG ──────────────────────────────────────────
app.get('/api/activity', (req, res) => {
    const q = `
        SELECT activity_logs.*, users.name as user_name
        FROM activity_logs
        LEFT JOIN users ON activity_logs.user_id = users.id
        ORDER BY activity_logs.id DESC LIMIT 100
    `;
    db.all(q, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// ── DASHBOARD STATS ───────────────────────────────────────
app.get('/api/dashboard/stats', (req, res) => {
    const today = new Date().toISOString().split('T')[0];
    const now = new Date().toISOString();

    const stats = {};

    db.get(`SELECT COUNT(*) as c FROM transactions WHERE action_type='ISSUE' AND timestamp LIKE '${today}%'`, (err, r) => {
        stats.todays_issued = r?.c || 0;

        db.get(`SELECT COUNT(*) as c FROM transactions WHERE status='RETURNED' AND timestamp LIKE '${today}%'`, (err, r) => {
            stats.todays_returned = r?.c || 0;

            db.get(`SELECT COUNT(*) as c FROM items WHERE quantity <= min_stock_level AND is_active=1`, (err, r) => {
                stats.low_stock = r?.c || 0;

                db.get(`SELECT COUNT(*) as c FROM transactions WHERE status='IN USE' AND expected_return_date < ?`, [now], (err, r) => {
                    stats.not_returned = r?.c || 0;  // labelled "not returned" not "overdue"

                    db.get(`SELECT COUNT(*) as c FROM transactions WHERE status='IN USE'`, (err, r) => {
                        stats.items_out = r?.c || 0;

                        // Not-returned items list (labelled "not returned yet")
                        db.all(
                            `SELECT transactions.id, transactions.expected_return_date, items.name as item_name, users.name as user_name
                             FROM transactions
                             JOIN items ON transactions.item_id=items.id
                             JOIN users ON transactions.user_id=users.id
                             WHERE transactions.status='IN USE' AND transactions.expected_return_date < ?
                             ORDER BY transactions.expected_return_date ASC LIMIT 10`,
                            [now], (err, alerts) => {
                                stats.not_returned_items = alerts || [];

                                // Low stock items
                                db.all(
                                    `SELECT items.name, items.quantity, items.min_stock_level, items.unit_type
                                     FROM items WHERE quantity <= min_stock_level AND is_active=1 LIMIT 10`,
                                    (err, low) => {
                                        stats.low_stock_items = low || [];

                                        // Recent activity (last 8 actions)
                                        db.all(
                                            `SELECT transactions.id, transactions.action_type, transactions.timestamp, transactions.status,
                                                    items.name as item_name, users.name as user_name
                                             FROM transactions
                                             JOIN items ON transactions.item_id=items.id
                                             JOIN users ON transactions.user_id=users.id
                                             ORDER BY transactions.id DESC LIMIT 8`,
                                            (err, recent) => {
                                                stats.recent_activity = recent || [];
                                                res.json(stats);
                                            }
                                        );
                                    }
                                );
                            }
                        );
                    });
                });
            });
        });
    });
});

app.listen(PORT, () => console.log(`✅ St. Clare's IMS server running on port ${PORT}`));
