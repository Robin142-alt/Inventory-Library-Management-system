const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');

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

db.dbPath = dbPath;
db.backupDir = isPackaged
    ? path.join(path.dirname(dbPath), 'backups')
    : path.join(__dirname, 'backups');

function ensureColumn(table, column, definition) {
    db.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`, (alterErr) => {
        if (!alterErr) return;
        if (String(alterErr.message || '').includes('duplicate column name')) return;
        console.error(`Error adding ${column} to ${table}`, alterErr.message);
    });
}

function initializeDatabase() {
    db.serialize(() => {
        db.run(`CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE,
            password_hash TEXT,
            role_id INTEGER,
            name TEXT
        )`);
        ensureColumn('users', 'department_id', 'INTEGER');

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

        db.run(`CREATE TABLE IF NOT EXISTS departments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT UNIQUE,
            type TEXT DEFAULT 'GENERAL',
            is_active INTEGER DEFAULT 1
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

        ensureColumn('items', 'class_level', 'TEXT');
        ensureColumn('items', 'track_as_asset', 'INTEGER DEFAULT 0');
        ensureColumn('items', 'asset_tag', 'TEXT');
        ensureColumn('items', 'serial_number', 'TEXT');
        ensureColumn('items', 'funding_source', 'TEXT');
        ensureColumn('items', 'asset_status', "TEXT DEFAULT 'ACTIVE'");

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

        db.run(`CREATE TABLE IF NOT EXISTS auth_sessions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            token_hash TEXT UNIQUE NOT NULL,
            created_at TEXT NOT NULL,
            last_seen_at TEXT NOT NULL,
            expires_at TEXT NOT NULL,
            revoked_at TEXT,
            user_agent TEXT,
            FOREIGN KEY(user_id) REFERENCES users(id)
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS students (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            admission_number TEXT UNIQUE,
            full_name TEXT,
            class_name TEXT,
            stream TEXT,
            is_active INTEGER DEFAULT 1
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS borrowers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            borrower_type TEXT NOT NULL,
            code TEXT,
            full_name TEXT NOT NULL,
            class_name TEXT,
            stream TEXT,
            department_id INTEGER,
            linked_user_id INTEGER UNIQUE,
            is_active INTEGER DEFAULT 1,
            notes TEXT,
            created_at TEXT,
            updated_at TEXT,
            UNIQUE(borrower_type, code),
            FOREIGN KEY(department_id) REFERENCES departments(id),
            FOREIGN KEY(linked_user_id) REFERENCES users(id)
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS textbook_loans (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            item_id INTEGER,
            student_id INTEGER,
            issued_by INTEGER,
            returned_by INTEGER,
            quantity INTEGER DEFAULT 1,
            term TEXT,
            academic_year INTEGER,
            issued_date TEXT,
            expected_return_date TEXT,
            returned_date TEXT,
            condition_on_issue TEXT,
            condition_on_return TEXT,
            notes TEXT,
            status TEXT DEFAULT 'OUT',
            FOREIGN KEY(item_id) REFERENCES items(id),
            FOREIGN KEY(student_id) REFERENCES students(id),
            FOREIGN KEY(issued_by) REFERENCES users(id),
            FOREIGN KEY(returned_by) REFERENCES users(id)
        )`);
        ensureColumn('textbook_loans', 'borrower_id', 'INTEGER');
        ensureColumn('textbook_loans', 'borrower_type', "TEXT DEFAULT 'STUDENT'");

        db.run(`CREATE TABLE IF NOT EXISTS library_titles (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            source_item_id INTEGER UNIQUE,
            title TEXT NOT NULL,
            material_type TEXT DEFAULT 'TEXTBOOK',
            subject TEXT,
            class_level TEXT,
            author TEXT,
            isbn TEXT,
            shelf_location TEXT,
            default_loan_days INTEGER DEFAULT 90,
            copy_count INTEGER DEFAULT 0,
            created_at TEXT,
            updated_at TEXT,
            FOREIGN KEY(source_item_id) REFERENCES items(id)
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS library_copies (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title_id INTEGER NOT NULL,
            copy_number INTEGER NOT NULL,
            copy_code TEXT UNIQUE NOT NULL,
            qr_payload TEXT NOT NULL,
            status TEXT DEFAULT 'AVAILABLE',
            condition TEXT DEFAULT 'Good',
            shelf_location TEXT,
            current_borrower_id INTEGER,
            created_at TEXT,
            updated_at TEXT,
            UNIQUE(title_id, copy_number),
            FOREIGN KEY(title_id) REFERENCES library_titles(id),
            FOREIGN KEY(current_borrower_id) REFERENCES borrowers(id)
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS library_loans (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            copy_id INTEGER NOT NULL,
            title_id INTEGER NOT NULL,
            borrower_id INTEGER NOT NULL,
            issued_by INTEGER,
            returned_by INTEGER,
            issued_at TEXT NOT NULL,
            due_date TEXT,
            returned_at TEXT,
            status TEXT DEFAULT 'OUT',
            notes TEXT,
            FOREIGN KEY(copy_id) REFERENCES library_copies(id),
            FOREIGN KEY(title_id) REFERENCES library_titles(id),
            FOREIGN KEY(borrower_id) REFERENCES borrowers(id),
            FOREIGN KEY(issued_by) REFERENCES users(id),
            FOREIGN KEY(returned_by) REFERENCES users(id)
        )`);
        ensureColumn('library_loans', 'loan_context', "TEXT DEFAULT 'GENERAL'");
        ensureColumn('library_loans', 'assigned_class_name', 'TEXT');
        ensureColumn('library_loans', 'assigned_stream', 'TEXT');
        ensureColumn('library_loans', 'assigned_subject', 'TEXT');

        db.run(`CREATE TABLE IF NOT EXISTS requisitions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            request_no TEXT UNIQUE,
            requested_for_location_id INTEGER,
            requester_name TEXT,
            requested_by_user_id INTEGER,
            status TEXT DEFAULT 'PENDING',
            needed_by_date TEXT,
            notes TEXT,
            created_at TEXT,
            approved_by INTEGER,
            approved_at TEXT,
            issued_by INTEGER,
            issued_at TEXT,
            rejected_by INTEGER,
            rejected_at TEXT,
            rejection_reason TEXT,
            FOREIGN KEY(requested_for_location_id) REFERENCES locations(id),
            FOREIGN KEY(requested_by_user_id) REFERENCES users(id),
            FOREIGN KEY(approved_by) REFERENCES users(id),
            FOREIGN KEY(issued_by) REFERENCES users(id),
            FOREIGN KEY(rejected_by) REFERENCES users(id)
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS requisition_lines (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            requisition_id INTEGER,
            item_id INTEGER,
            quantity_requested INTEGER,
            quantity_approved INTEGER,
            quantity_issued INTEGER,
            note TEXT,
            FOREIGN KEY(requisition_id) REFERENCES requisitions(id),
            FOREIGN KEY(item_id) REFERENCES items(id)
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS stock_receipts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            receipt_no TEXT UNIQUE,
            supplier_name TEXT,
            delivery_note TEXT,
            invoice_ref TEXT,
            received_date TEXT,
            received_by INTEGER,
            notes TEXT,
            created_at TEXT,
            FOREIGN KEY(received_by) REFERENCES users(id)
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS stock_receipt_lines (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            receipt_id INTEGER,
            item_id INTEGER,
            quantity_received INTEGER,
            unit_cost REAL,
            line_total REAL,
            note TEXT,
            FOREIGN KEY(receipt_id) REFERENCES stock_receipts(id),
            FOREIGN KEY(item_id) REFERENCES items(id)
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS asset_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            item_id INTEGER,
            event_type TEXT,
            status_after TEXT,
            condition_after TEXT,
            location_id INTEGER,
            reference_no TEXT,
            event_date TEXT,
            reported_by INTEGER,
            note TEXT,
            FOREIGN KEY(item_id) REFERENCES items(id),
            FOREIGN KEY(location_id) REFERENCES locations(id),
            FOREIGN KEY(reported_by) REFERENCES users(id)
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS audit_discrepancies (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            audit_id INTEGER,
            item_id INTEGER,
            item_name_snapshot TEXT,
            expected_quantity INTEGER,
            found_quantity INTEGER,
            variance INTEGER,
            discrepancy_type TEXT,
            note TEXT,
            status TEXT DEFAULT 'OPEN',
            resolution_action TEXT,
            resolution_note TEXT,
            resolved_by INTEGER,
            resolved_at TEXT,
            FOREIGN KEY(audit_id) REFERENCES audits(id),
            FOREIGN KEY(item_id) REFERENCES items(id),
            FOREIGN KEY(resolved_by) REFERENCES users(id)
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS stock_count_sessions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            count_no TEXT UNIQUE,
            location_id INTEGER,
            counted_by INTEGER,
            counted_by_name TEXT,
            device_label TEXT,
            count_date TEXT,
            notes TEXT,
            status TEXT DEFAULT 'COMPLETED',
            created_at TEXT,
            FOREIGN KEY(location_id) REFERENCES locations(id),
            FOREIGN KEY(counted_by) REFERENCES users(id)
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS stock_count_lines (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id INTEGER,
            item_id INTEGER,
            item_name_snapshot TEXT,
            unit_type_snapshot TEXT,
            expected_quantity INTEGER,
            counted_quantity INTEGER,
            variance INTEGER,
            note TEXT,
            FOREIGN KEY(session_id) REFERENCES stock_count_sessions(id),
            FOREIGN KEY(item_id) REFERENCES items(id)
        )`);

        const roles = ['ADMIN', 'PRINCIPAL', 'LIBRARIAN', 'STOREKEEPER', 'TEACHER', 'PREFECT', 'AUDITOR'];
        roles.forEach((role) => {
            db.run("INSERT OR IGNORE INTO roles (name) VALUES (?)", [role]);
        });

        const departments = [
            ['Administration', 'ADMIN'],
            ['Library', 'LIBRARY'],
            ['Main Store', 'STORE'],
            ['Kitchen', 'OPERATIONS'],
            ['Boarding', 'RESIDENTIAL'],
            ['Science Department', 'ACADEMIC'],
            ['Mathematics Department', 'ACADEMIC'],
            ['Languages Department', 'ACADEMIC'],
            ['Humanities Department', 'ACADEMIC'],
            ['ICT Department', 'OPERATIONS'],
            ['Games Department', 'OPERATIONS'],
            ['Maintenance Department', 'OPERATIONS']
        ];
        departments.forEach(([name, type]) => {
            db.run('INSERT OR IGNORE INTO departments (name, type, is_active) VALUES (?,?,1)', [name, type]);
        });

        const locs = [
            "Administration block", "Staffroom", "Dormitory - Block A", "Dormitory - Block B",
            "Physics Lab", "Chemistry Lab", "Biology Lab", "Kitchen Store", "Food Store",
            "Library", "Classroom - Form 1", "Classroom - Form 2", "Classroom - Form 3",
            "Classroom - Form 4", "Maintenance Store", "Sports Store"
        ];
        locs.forEach((loc) => {
            db.run("INSERT OR IGNORE INTO locations (name, type) VALUES (?, 'DEFAULT')", [loc]);
        });

        const cats = [
            "Stationery", "Lab Equipment", "Electronics", "Furniture",
            "Textbooks", "Cleaning Supplies", "Kitchen Consumables", "Sports Gear"
        ];
        cats.forEach((cat) => {
            db.run("INSERT OR IGNORE INTO categories (name) VALUES (?)", [cat]);
        });

        const defaultAdminHash = bcrypt.hashSync('admin', 10);
        db.run(
            `INSERT OR IGNORE INTO users (username, password_hash, role_id, name)
             SELECT ?, ?, roles.id, ?
             FROM roles
             WHERE roles.name = 'ADMIN'`,
            ['admin', defaultAdminHash, 'System Administrator']
        );

        db.run(
            `INSERT OR IGNORE INTO borrowers
             (borrower_type, code, full_name, class_name, stream, department_id, linked_user_id, is_active, notes, created_at, updated_at)
             SELECT
                'STUDENT',
                students.admission_number,
                students.full_name,
                students.class_name,
                students.stream,
                NULL,
                NULL,
                students.is_active,
                '',
                datetime('now'),
                datetime('now')
             FROM students
             WHERE students.admission_number IS NOT NULL AND TRIM(students.admission_number) != ''`
        );

        db.run(
            `INSERT OR IGNORE INTO borrowers
             (borrower_type, code, full_name, class_name, stream, department_id, linked_user_id, is_active, notes, created_at, updated_at)
             SELECT
                'STAFF',
                users.username,
                users.name,
                NULL,
                NULL,
                users.department_id,
                users.id,
                1,
                '',
                datetime('now'),
                datetime('now')
             FROM users
             JOIN roles ON users.role_id = roles.id
             WHERE roles.name != 'PREFECT'
               AND users.username IS NOT NULL
               AND TRIM(users.username) != ''`
        );

        db.run(
            `UPDATE textbook_loans
             SET borrower_type = 'STUDENT'
             WHERE borrower_type IS NULL OR TRIM(borrower_type) = ''`
        );

        db.run(
            `UPDATE textbook_loans
             SET borrower_id = (
                SELECT borrowers.id
                FROM students
                JOIN borrowers
                  ON borrowers.borrower_type = 'STUDENT'
                 AND borrowers.code = students.admission_number
                WHERE students.id = textbook_loans.student_id
                LIMIT 1
             )
             WHERE borrower_id IS NULL
               AND student_id IS NOT NULL`
        );
    });
}

module.exports = db;
