const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');

const isPackaged = __dirname.includes('app.asar');
const dbPath = isPackaged 
    ? path.join(process.env.APPDATA || process.env.USERPROFILE, 'StClaresInventorySystem', 'database.sqlite')
    : path.join(__dirname, 'database.sqlite');

if (isPackaged) {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
}

const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('Error opening database', err.message);
    } else {
        console.log('Connected to the SQLite database.');
        initializeDatabase();
    }
});

function initializeDatabase() {
    db.serialize(() => {
        db.run(`CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE,
            password_hash TEXT,
            role_id INTEGER,
            name TEXT
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS roles (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT UNIQUE
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS categories (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT UNIQUE
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS locations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT UNIQUE,
            type TEXT
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT,
            category_id INTEGER,
            sub_category TEXT,
            quantity INTEGER,
            unit_type TEXT,
            condition TEXT,
            purchase_date TEXT,
            supplier_id INTEGER,
            location_id INTEGER,
            min_stock_level INTEGER,
            value REAL,
            is_active INTEGER DEFAULT 1,
            FOREIGN KEY(category_id) REFERENCES categories(id),
            FOREIGN KEY(location_id) REFERENCES locations(id)
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS transactions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            item_id INTEGER,
            user_id INTEGER,
            user_role TEXT,
            from_location_id INTEGER,
            to_location_id INTEGER,
            timestamp TEXT,
            action_type TEXT,
            purpose TEXT,
            condition_status TEXT,
            expected_return_date TEXT,
            status TEXT,
            FOREIGN KEY(item_id) REFERENCES items(id),
            FOREIGN KEY(user_id) REFERENCES users(id)
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS suppliers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT,
            contact TEXT
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS borrow_records (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            transaction_id INTEGER,
            returned_date TEXT,
            return_condition TEXT,
            FOREIGN KEY(transaction_id) REFERENCES transactions(id)
        )`);
        
        db.run(`CREATE TABLE IF NOT EXISTS stock_levels (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            item_id INTEGER,
            quantity INTEGER,
            date_logged TEXT,
            FOREIGN KEY(item_id) REFERENCES items(id)
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS audits (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            term TEXT,
            date TEXT,
            conducted_by INTEGER,
            status TEXT,
            FOREIGN KEY(conducted_by) REFERENCES users(id)
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS activity_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            action TEXT,
            timestamp TEXT,
            details TEXT,
            FOREIGN KEY(user_id) REFERENCES users(id)
        )`);

        db.get("SELECT COUNT(*) as count FROM roles", (err, row) => {
            if (row && row.count === 0) {
                db.run("INSERT INTO roles (name) VALUES ('ADMIN'), ('STOREKEEPER'), ('TEACHER'), ('PREFECT'), ('AUDITOR')");
            }
        });
        
        db.get("SELECT COUNT(*) as count FROM locations", (err, row) => {
            if (row && row.count === 0) {
                const locs = [
                    "Administration block", "Staffroom", "Dormitory - Block A", "Dormitory - Block B",
                    "Physics Lab", "Chemistry Lab", "Biology Lab", "Kitchen Store", "Food Store",
                    "Library", "Classroom - Form 1", "Classroom - Form 2", "Classroom - Form 3",
                    "Classroom - Form 4", "Maintenance Store", "Sports Store"
                ];
                locs.forEach(loc => {
                    db.run("INSERT INTO locations (name, type) VALUES (?, 'DEFAULT')", [loc]);
                });
            }
        });

        db.get("SELECT COUNT(*) as count FROM users", (err, row) => {
            if (row && row.count === 0) {
                db.get("SELECT id FROM roles WHERE name = 'ADMIN'", (err, roleRow) => {
                    if (roleRow) {
                        const bcrypt = require('bcryptjs');
                        const hash = bcrypt.hashSync('admin', 10);
                        db.run("INSERT INTO users (username, password_hash, role_id, name) VALUES (?, ?, ?, ?)", 
                            ['admin', hash, roleRow.id, 'System Administrator']);
                    }
                });
            }
        });

        db.get("SELECT COUNT(*) as count FROM categories", (err, row) => {
            if (row && row.count === 0) {
                const cats = [
                    "Stationery", "Lab Equipment", "Electronics", "Furniture", 
                    "Textbooks", "Cleaning Supplies", "Kitchen Consumables", "Sports Gear"
                ];
                cats.forEach(cat => {
                    db.run("INSERT INTO categories (name) VALUES (?)", [cat]);
                });
            }
        });
    });
}

module.exports = db;
