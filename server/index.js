const express = require('express');
const cors = require('cors');
const db = require('./database');
const bcrypt = require('bcryptjs');
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = 4000;
const CLIENT_DIST_DIR = path.join(__dirname, '..', 'dist');

app.use(cors());
app.use(express.json({ limit: '25mb' }));

function getAsync(sql, params = []) {
    return new Promise((resolve, reject) => {
        db.get(sql, params, (err, row) => {
            if (err) reject(err);
            else resolve(row);
        });
    });
}

function allAsync(sql, params = []) {
    return new Promise((resolve, reject) => {
        db.all(sql, params, (err, rows) => {
            if (err) reject(err);
            else resolve(rows);
        });
    });
}

function runAsync(sql, params = []) {
    return new Promise((resolve, reject) => {
        db.run(sql, params, function(err) {
            if (err) reject(err);
            else resolve({ lastID: this.lastID, changes: this.changes });
        });
    });
}

function buildDocumentNumber(prefix, id) {
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    return `${prefix}-${stamp}-${String(id).padStart(4, '0')}`;
}

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const ACCESS_DENIED_MESSAGE = 'You do not have permission to perform this action';
const ROLE_PERMISSIONS = {
    ADMIN: ['*'],
    PRINCIPAL: [
        'dashboard:view',
        'reference:read',
        'departments:view',
        'users:read',
        'inventory:read',
        'movement:view',
        'requisition:view',
        'requisition:approve',
        'stock_receipt:view',
        'borrowers:view',
        'textbooks:view',
        'assets:view',
        'stock_count:view',
        'audits:view',
        'audit_discrepancy:resolve',
        'activity:view',
        'system:network',
        'system:export'
    ],
    LIBRARIAN: [
        'dashboard:view',
        'reference:read',
        'departments:view',
        'inventory:read',
        'requisition:view',
        'requisition:create',
        'borrowers:view',
        'borrowers:manage',
        'students:view',
        'students:manage',
        'textbooks:view',
        'textbooks:manage',
        'activity:view'
    ],
    STOREKEEPER: [
        'dashboard:view',
        'reference:read',
        'departments:view',
        'users:read',
        'inventory:read',
        'inventory:manage',
        'movement:manage',
        'movement:view',
        'requisition:view',
        'requisition:create',
        'requisition:approve',
        'requisition:issue',
        'stock_receipt:view',
        'stock_receipt:create',
        'borrowers:view',
        'borrowers:manage',
        'students:view',
        'students:manage',
        'textbooks:view',
        'textbooks:manage',
        'assets:view',
        'assets:manage',
        'stock_count:view',
        'stock_count:create',
        'audits:view',
        'audits:create',
        'audit_discrepancy:resolve',
        'activity:view',
        'system:network',
        'system:backup:view',
        'system:backup:create',
        'system:export'
    ],
    TEACHER: [
        'dashboard:view',
        'reference:read',
        'inventory:read',
        'requisition:view',
        'requisition:create',
        'textbooks:view',
        'borrowers:view'
    ],
    PREFECT: [
        'dashboard:view',
        'reference:read',
        'inventory:read',
        'requisition:view',
        'requisition:create'
    ],
    AUDITOR: [
        'dashboard:view',
        'reference:read',
        'departments:view',
        'inventory:read',
        'borrowers:view',
        'textbooks:view',
        'assets:view',
        'assets:manage',
        'stock_count:view',
        'stock_count:create',
        'audits:view',
        'audits:create',
        'audit_discrepancy:resolve',
        'activity:view',
        'system:network',
        'system:backup:view',
        'system:export'
    ]
};

function permissionsForRole(roleName = '') {
    return ROLE_PERMISSIONS[String(roleName || '').toUpperCase()] || [];
}

function sanitizeUser(row) {
    return {
        id: row.id,
        username: row.username,
        name: row.name,
        role: row.role,
        department_id: row.department_id || null,
        department_name: row.department_name || '',
        permissions: permissionsForRole(row.role)
    };
}

function hasPermission(user, permission) {
    if (!user) return false;
    const permissions = Array.isArray(user.permissions) ? user.permissions : permissionsForRole(user.role);
    return permissions.includes('*') || permissions.includes(permission);
}

function hashToken(token) {
    return crypto.createHash('sha256').update(token).digest('hex');
}

function getBearerToken(req) {
    const header = String(req.headers.authorization || '');
    if (!header.startsWith('Bearer ')) return '';
    return header.slice('Bearer '.length).trim();
}

async function recordActivity(userId, action, details) {
    try {
        await runAsync(
            `INSERT INTO activity_logs (user_id, action, timestamp, details) VALUES (?,?,?,?)`,
            [userId || null, action, new Date().toISOString(), details]
        );
    } catch (err) {
        console.error('Could not record activity log', err.message);
    }
}

async function createSession(user, req) {
    const token = crypto.randomBytes(32).toString('hex');
    const now = new Date();
    const nowIso = now.toISOString();
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();

    await runAsync(
        `INSERT INTO auth_sessions (user_id, token_hash, created_at, last_seen_at, expires_at, user_agent)
         VALUES (?,?,?,?,?,?)`,
        [
            user.id,
            hashToken(token),
            nowIso,
            nowIso,
            expiresAt,
            String(req.get('user-agent') || '').slice(0, 255)
        ]
    );

    return token;
}

async function revokeSession(token) {
    if (!token) return;
    await runAsync(
        `UPDATE auth_sessions SET revoked_at = COALESCE(revoked_at, ?) WHERE token_hash = ?`,
        [new Date().toISOString(), hashToken(token)]
    );
}

async function pruneAuthSessions() {
    try {
        await runAsync(
            `DELETE FROM auth_sessions WHERE revoked_at IS NOT NULL OR expires_at < ?`,
            [new Date().toISOString()]
        );
    } catch (err) {
        console.error('Could not prune auth sessions', err.message);
    }
}

async function authenticateRequest(req, res, next) {
    const token = getBearerToken(req);
    if (!token) {
        return res.status(401).json({ error: 'Authentication required' });
    }

    try {
        const nowIso = new Date().toISOString();
        const session = await getAsync(
            `SELECT auth_sessions.id as session_id, users.id, users.username, users.name,
                    users.department_id, departments.name as department_name, roles.name as role
             FROM auth_sessions
             JOIN users ON auth_sessions.user_id = users.id
             JOIN roles ON users.role_id = roles.id
             LEFT JOIN departments ON users.department_id = departments.id
             WHERE auth_sessions.token_hash = ?
               AND auth_sessions.revoked_at IS NULL
               AND auth_sessions.expires_at > ?`,
            [hashToken(token), nowIso]
        );

        if (!session) {
            return res.status(401).json({ error: 'Session expired. Please sign in again.' });
        }

        req.user = sanitizeUser(session);
        req.sessionId = session.session_id;

        await runAsync(
            `UPDATE auth_sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?`,
            [nowIso, new Date(Date.now() + SESSION_TTL_MS).toISOString(), session.session_id]
        );

        next();
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
}

function requirePermission(permission) {
    return async (req, res, next) => {
        if (hasPermission(req.user, permission)) {
            return next();
        }

        await recordActivity(req.user?.id || null, 'ACCESS_DENIED', `${req.method} ${req.originalUrl} requires ${permission}`);
        return res.status(403).json({ error: ACCESS_DENIED_MESSAGE });
    };
}

function requireAnyPermission(permissions) {
    return async (req, res, next) => {
        if ((permissions || []).some((permission) => hasPermission(req.user, permission))) {
            return next();
        }

        await recordActivity(req.user?.id || null, 'ACCESS_DENIED', `${req.method} ${req.originalUrl} requires one of ${permissions.join(', ')}`);
        return res.status(403).json({ error: ACCESS_DENIED_MESSAGE });
    };
}

function requireSelfOrPermission(permission, paramName = 'id') {
    return async (req, res, next) => {
        if (String(req.user?.id || '') === String(req.params[paramName] || '') || hasPermission(req.user, permission)) {
            return next();
        }

        await recordActivity(req.user?.id || null, 'ACCESS_DENIED', `${req.method} ${req.originalUrl} requires self access or ${permission}`);
        return res.status(403).json({ error: ACCESS_DENIED_MESSAGE });
    };
}

function csvValue(value) {
    const stringValue = value == null ? '' : String(value);
    return `"${stringValue.replace(/"/g, '""')}"`;
}

async function ensureUniqueAssetIdentifiers(assetTag, serialNumber, excludeId = null) {
    const cleanAssetTag = String(assetTag || '').trim();
    const cleanSerial = String(serialNumber || '').trim();

    if (cleanAssetTag) {
        const existingTag = await getAsync(
            `SELECT id FROM items WHERE is_active = 1 AND asset_tag = ? ${excludeId ? 'AND id != ?' : ''}`,
            excludeId ? [cleanAssetTag, excludeId] : [cleanAssetTag]
        );
        if (existingTag) {
            throw new Error(`Asset tag ${cleanAssetTag} is already assigned to another item`);
        }
    }

    if (cleanSerial) {
        const existingSerial = await getAsync(
            `SELECT id FROM items WHERE is_active = 1 AND serial_number = ? ${excludeId ? 'AND id != ?' : ''}`,
            excludeId ? [cleanSerial, excludeId] : [cleanSerial]
        );
        if (existingSerial) {
            throw new Error(`Serial number ${cleanSerial} is already assigned to another item`);
        }
    }
}

function normalizeDepartmentId(value) {
    const parsed = parseInt(value, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function normalizeBorrowerType(value) {
    const type = String(value || '').trim().toUpperCase();
    if (type === 'STAFF') return 'STAFF';
    return 'STUDENT';
}

function shouldCreateStaffBorrower(roleName = '') {
    const role = String(roleName || '').trim().toUpperCase();
    return !!role && role !== 'PREFECT';
}

async function getRoleById(roleId) {
    return getAsync('SELECT id, name FROM roles WHERE id = ?', [roleId]);
}

async function getBorrowerById(borrowerId) {
    return getAsync(
        `SELECT borrowers.*, departments.name as department_name
         FROM borrowers
         LEFT JOIN departments ON borrowers.department_id = departments.id
         WHERE borrowers.id = ? AND borrowers.is_active = 1`,
        [borrowerId]
    );
}

async function upsertStudentBorrower(student) {
    if (!student?.admission_number) return null;

    const nowIso = new Date().toISOString();
    const existing = await getAsync(
        `SELECT id
         FROM borrowers
         WHERE borrower_type = 'STUDENT' AND code = ?`,
        [student.admission_number]
    );

    if (existing) {
        await runAsync(
            `UPDATE borrowers
             SET full_name = ?, class_name = ?, stream = ?, is_active = 1, updated_at = ?
             WHERE id = ?`,
            [
                String(student.full_name || '').trim(),
                String(student.class_name || '').trim(),
                String(student.stream || '').trim(),
                nowIso,
                existing.id
            ]
        );
        return getBorrowerById(existing.id);
    }

    const created = await runAsync(
        `INSERT INTO borrowers
         (borrower_type, code, full_name, class_name, stream, department_id, linked_user_id, is_active, notes, created_at, updated_at)
         VALUES ('STUDENT', ?, ?, ?, ?, NULL, NULL, 1, '', ?, ?)`,
        [
            String(student.admission_number || '').trim(),
            String(student.full_name || '').trim(),
            String(student.class_name || '').trim(),
            String(student.stream || '').trim(),
            nowIso,
            nowIso
        ]
    );

    return getBorrowerById(created.lastID);
}

async function upsertStaffBorrower(userRecord) {
    if (!userRecord?.id) return null;

    const nowIso = new Date().toISOString();
    if (!shouldCreateStaffBorrower(userRecord.role)) {
        await runAsync(
            `UPDATE borrowers SET is_active = 0, updated_at = ? WHERE linked_user_id = ?`,
            [nowIso, userRecord.id]
        );
        return null;
    }

    const existing = await getAsync(
        `SELECT id FROM borrowers WHERE linked_user_id = ?`,
        [userRecord.id]
    );

    if (existing) {
        await runAsync(
            `UPDATE borrowers
             SET borrower_type = 'STAFF', code = ?, full_name = ?, department_id = ?, is_active = 1, updated_at = ?
             WHERE id = ?`,
            [
                String(userRecord.username || '').trim(),
                String(userRecord.name || '').trim(),
                normalizeDepartmentId(userRecord.department_id),
                nowIso,
                existing.id
            ]
        );
        return getBorrowerById(existing.id);
    }

    const created = await runAsync(
        `INSERT INTO borrowers
         (borrower_type, code, full_name, class_name, stream, department_id, linked_user_id, is_active, notes, created_at, updated_at)
         VALUES ('STAFF', ?, ?, NULL, NULL, ?, ?, 1, '', ?, ?)`,
        [
            String(userRecord.username || '').trim(),
            String(userRecord.name || '').trim(),
            normalizeDepartmentId(userRecord.department_id),
            userRecord.id,
            nowIso,
            nowIso
        ]
    );

    return getBorrowerById(created.lastID);
}

async function resolveBorrowerForLoan({ borrowerId, studentId }) {
    if (borrowerId) {
        return getBorrowerById(borrowerId);
    }

    if (!studentId) return null;

    const student = await getAsync(
        `SELECT * FROM students WHERE id = ? AND is_active = 1`,
        [studentId]
    );

    if (!student) return null;

    return upsertStudentBorrower(student);
}

function buildLibraryCopyCode(titleId, copyNumber) {
    return `BK-${String(titleId).padStart(5, '0')}-${String(copyNumber).padStart(4, '0')}`;
}

async function getLibraryReferenceIds() {
    const category = await getAsync(`SELECT id FROM categories WHERE name = 'Textbooks'`);
    if (!category) {
        throw new Error('Textbooks category is missing');
    }

    let libraryLocation = await getAsync(`SELECT id FROM locations WHERE name = 'Library'`);
    if (!libraryLocation) {
        const created = await runAsync(`INSERT INTO locations (name, type) VALUES (?, 'DEFAULT')`, ['Library']);
        libraryLocation = { id: created.lastID };
    }

    return {
        categoryId: category.id,
        libraryLocationId: libraryLocation.id
    };
}

async function createLibraryCopies({ titleId, count, startCopyNumber = 1, shelfLocation = '', status = 'AVAILABLE' }) {
    const nowIso = new Date().toISOString();
    for (let index = 0; index < count; index += 1) {
        const copyNumber = startCopyNumber + index;
        const copyCode = buildLibraryCopyCode(titleId, copyNumber);
        await runAsync(
            `INSERT OR IGNORE INTO library_copies
             (title_id, copy_number, copy_code, qr_payload, status, condition, shelf_location, current_borrower_id, created_at, updated_at)
             VALUES (?,?,?,?,?,'Good',?,NULL,?,?)`,
            [
                titleId,
                copyNumber,
                copyCode,
                copyCode,
                status,
                shelfLocation,
                nowIso,
                nowIso
            ]
        );
    }
}

async function syncLegacyTextbookCatalog() {
    const legacyItems = await allAsync(
        `SELECT items.id, items.name, items.sub_category, items.class_level, locations.name as location_name,
                items.quantity,
                COALESCE((
                    SELECT SUM(quantity)
                    FROM textbook_loans tl
                    WHERE tl.item_id = items.id AND tl.status = 'OUT'
                ), 0) as legacy_out_count
         FROM items
         JOIN categories ON items.category_id = categories.id
         LEFT JOIN locations ON items.location_id = locations.id
         WHERE items.is_active = 1 AND categories.name = 'Textbooks'
         ORDER BY items.id ASC`
    );

    for (const item of legacyItems) {
        const totalCopies = Number(item.quantity || 0) + Number(item.legacy_out_count || 0);
        if (totalCopies <= 0) continue;

        let title = await getAsync(`SELECT * FROM library_titles WHERE source_item_id = ?`, [item.id]);
        const nowIso = new Date().toISOString();

        if (!title) {
            const created = await runAsync(
                `INSERT INTO library_titles
                 (source_item_id, title, material_type, subject, class_level, author, isbn, shelf_location, default_loan_days, copy_count, created_at, updated_at)
                 VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
                [
                    item.id,
                    item.name,
                    'TEXTBOOK',
                    item.sub_category || '',
                    item.class_level || '',
                    '',
                    '',
                    item.location_name || 'Library',
                    90,
                    totalCopies,
                    nowIso,
                    nowIso
                ]
            );
            title = await getAsync(`SELECT * FROM library_titles WHERE id = ?`, [created.lastID]);
        } else {
            await runAsync(
                `UPDATE library_titles
                 SET title = ?, subject = ?, class_level = ?, shelf_location = ?, copy_count = ?, updated_at = ?
                 WHERE id = ?`,
                [
                    item.name,
                    item.sub_category || '',
                    item.class_level || '',
                    item.location_name || 'Library',
                    totalCopies,
                    nowIso,
                    title.id
                ]
            );
        }

        const existingCopyCount = await getAsync(
            `SELECT COUNT(*) as count FROM library_copies WHERE title_id = ?`,
            [title.id]
        );

        const currentCount = Number(existingCopyCount?.count || 0);
        if (currentCount === 0) {
            const availableCount = Number(item.quantity || 0);
            const legacyOutCount = Number(item.legacy_out_count || 0);
            if (availableCount > 0) {
                await createLibraryCopies({
                    titleId: title.id,
                    count: availableCount,
                    startCopyNumber: 1,
                    shelfLocation: item.location_name || 'Library',
                    status: 'AVAILABLE'
                });
            }
            if (legacyOutCount > 0) {
                await createLibraryCopies({
                    titleId: title.id,
                    count: legacyOutCount,
                    startCopyNumber: availableCount + 1,
                    shelfLocation: item.location_name || 'Library',
                    status: 'LEGACY_OUT'
                });
            }
        }
    }
}

async function getLibraryCopyByCode(code) {
    return getAsync(
        `SELECT library_copies.*, library_titles.title, library_titles.material_type, library_titles.subject, library_titles.class_level,
                library_titles.author, library_titles.isbn, library_titles.shelf_location as title_shelf_location,
                library_titles.default_loan_days, library_titles.source_item_id,
                borrowers.full_name as borrower_name, borrowers.code as borrower_code, borrowers.borrower_type,
                departments.name as borrower_department_name
         FROM library_copies
         JOIN library_titles ON library_copies.title_id = library_titles.id
         LEFT JOIN borrowers ON library_copies.current_borrower_id = borrowers.id
         LEFT JOIN departments ON borrowers.department_id = departments.id
         WHERE library_copies.copy_code = ?`,
        [String(code || '').trim()]
    );
}

async function getActiveLibraryLoanByCopy(copyId) {
    return getAsync(
        `SELECT library_loans.*, borrowers.full_name as borrower_name, borrowers.code as borrower_code,
                borrowers.borrower_type, borrowers.class_name as borrower_class_name, borrowers.stream as borrower_stream,
                departments.name as borrower_department_name
         FROM library_loans
         JOIN borrowers ON library_loans.borrower_id = borrowers.id
         LEFT JOIN departments ON borrowers.department_id = departments.id
         WHERE library_loans.copy_id = ? AND library_loans.status = 'OUT'
         ORDER BY library_loans.id DESC
         LIMIT 1`,
        [copyId]
    );
}

async function createLibraryTitleWithCopies(payload, actorId = null) {
    const refs = await getLibraryReferenceIds();
    const nowIso = new Date().toISOString();
    const copyCount = Math.max(1, parseInt(payload.copy_count, 10) || 1);
    const defaultLoanDays = Math.max(1, parseInt(payload.default_loan_days, 10) || (payload.material_type === 'TEXTBOOK' ? 90 : 14));
    const shelfLocation = String(payload.shelf_location || 'Library Shelf').trim();

    await runAsync('BEGIN TRANSACTION');
    try {
        const item = await runAsync(
            `INSERT INTO items
             (name, category_id, sub_category, quantity, unit_type, condition, purchase_date, supplier_id, location_id, min_stock_level, value, is_active, class_level)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            [
                String(payload.title || '').trim(),
                refs.categoryId,
                String(payload.subject || '').trim(),
                copyCount,
                'copies',
                'Good',
                new Date().toISOString().split('T')[0],
                null,
                refs.libraryLocationId,
                0,
                0,
                1,
                String(payload.class_level || '').trim()
            ]
        );

        const title = await runAsync(
            `INSERT INTO library_titles
             (source_item_id, title, material_type, subject, class_level, author, isbn, shelf_location, default_loan_days, copy_count, created_at, updated_at)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
            [
                item.lastID,
                String(payload.title || '').trim(),
                String(payload.material_type || 'TEXTBOOK').trim().toUpperCase(),
                String(payload.subject || '').trim(),
                String(payload.class_level || '').trim(),
                String(payload.author || '').trim(),
                String(payload.isbn || '').trim(),
                shelfLocation,
                defaultLoanDays,
                copyCount,
                nowIso,
                nowIso
            ]
        );

        await createLibraryCopies({
            titleId: title.lastID,
            count: copyCount,
            startCopyNumber: 1,
            shelfLocation,
            status: 'AVAILABLE'
        });

        await runAsync(
            `INSERT INTO activity_logs (user_id, action, timestamp, details) VALUES (?,?,?,?)`,
            [actorId || null, 'LIBRARY_TITLE_CREATE', nowIso, `Created library title ${payload.title} with ${copyCount} copies`]
        );
        await runAsync('COMMIT');
        return title.lastID;
    } catch (err) {
        try { await runAsync('ROLLBACK'); } catch {}
        throw err;
    }
}

let libraryCatalogReadyPromise = null;

async function ensureLibraryCatalogReady() {
    if (!libraryCatalogReadyPromise) {
        libraryCatalogReadyPromise = syncLegacyTextbookCatalog().catch((err) => {
            libraryCatalogReadyPromise = null;
            throw err;
        });
    }
    return libraryCatalogReadyPromise;
}

function parseCopyCodes(value) {
    return String(value || '')
        .split(/[\s,;\n\r\t]+/)
        .map((entry) => String(entry || '').trim())
        .filter(Boolean)
        .filter((entry, index, list) => list.indexOf(entry) === index);
}

function normalizeLoanContext(value) {
    const cleanValue = String(value || 'GENERAL').trim().toUpperCase();
    return cleanValue === 'CLASS_SET' ? 'CLASS_SET' : 'GENERAL';
}

async function getLibraryCopyForCirculation({ copyCode, copyId }) {
    if (copyCode) {
        return getLibraryCopyByCode(copyCode);
    }

    if (!copyId) return null;

    return getAsync(
        `SELECT library_copies.*, library_titles.title, library_titles.default_loan_days, library_titles.source_item_id
         FROM library_copies
         JOIN library_titles ON library_copies.title_id = library_titles.id
         WHERE library_copies.id = ?`,
        [copyId]
    );
}

async function issueLibraryCopy({ copy, borrower, dueDate, notes, actorId, loanContext, assignedClassName, assignedStream, assignedSubject }) {
    if (!copy) {
        throw new Error('Library copy not found');
    }
    if (!borrower) {
        throw new Error('Borrower not found');
    }
    if (copy.status !== 'AVAILABLE') {
        throw new Error(`This copy is currently ${String(copy.status || '').toLowerCase().replace('_', ' ')}`);
    }

    const normalizedLoanContext = normalizeLoanContext(loanContext);
    const cleanAssignedClassName = String(assignedClassName || '').trim();
    const cleanAssignedStream = String(assignedStream || '').trim();
    const cleanAssignedSubject = String(assignedSubject || '').trim();

    if (normalizedLoanContext === 'CLASS_SET') {
        if (borrower.borrower_type !== 'STAFF') {
            throw new Error('Class sets can only be issued to a teacher or staff borrower');
        }
        if (!cleanAssignedClassName) {
            throw new Error('Class is required for a teacher class set');
        }
        if (!cleanAssignedSubject) {
            throw new Error('Subject is required for a teacher class set');
        }
    }

    const issuedAt = new Date().toISOString();
    const classSetLabel = normalizedLoanContext === 'CLASS_SET'
        ? [cleanAssignedSubject, [cleanAssignedClassName, cleanAssignedStream].filter(Boolean).join(' ')].filter(Boolean).join(' - ')
        : '';

    await runAsync('BEGIN TRANSACTION');
    try {
        const loan = await runAsync(
            `INSERT INTO library_loans
             (copy_id, title_id, borrower_id, issued_by, returned_by, issued_at, due_date, returned_at, status, notes, loan_context, assigned_class_name, assigned_stream, assigned_subject)
             VALUES (?,?,?,?,NULL,?,?,NULL,'OUT',?,?,?,?,?)`,
            [
                copy.id,
                copy.title_id,
                borrower.id,
                actorId || null,
                issuedAt,
                dueDate,
                notes,
                normalizedLoanContext,
                normalizedLoanContext === 'CLASS_SET' ? cleanAssignedClassName : null,
                normalizedLoanContext === 'CLASS_SET' ? cleanAssignedStream : null,
                normalizedLoanContext === 'CLASS_SET' ? cleanAssignedSubject : null
            ]
        );
        await runAsync(
            `UPDATE library_copies
             SET status = 'OUT', current_borrower_id = ?, updated_at = ?
             WHERE id = ?`,
            [borrower.id, issuedAt, copy.id]
        );
        if (copy.source_item_id) {
            await runAsync(
                `UPDATE items
                 SET quantity = CASE WHEN quantity > 0 THEN quantity - 1 ELSE 0 END
                 WHERE id = ?`,
                [copy.source_item_id]
            );
        }
        await runAsync(
            `INSERT INTO activity_logs (user_id, action, timestamp, details) VALUES (?,?,?,?)`,
            [
                actorId || null,
                'LIBRARY_ISSUE',
                issuedAt,
                `Issued ${copy.copy_code} (${copy.title}) to ${borrower.full_name}${classSetLabel ? ` for ${classSetLabel}` : ''}`
            ]
        );
        await runAsync('COMMIT');
        return { loanId: loan.lastID, issuedAt };
    } catch (err) {
        try { await runAsync('ROLLBACK'); } catch {}
        throw err;
    }
}

async function returnLibraryLoan({ activeLoan, condition, notes, actorId }) {
    if (!activeLoan) {
        throw new Error('Active library loan not found');
    }

    const returnedAt = new Date().toISOString();
    const normalizedCondition = String(condition || 'Good').trim();
    const nextStatus = normalizedCondition.toLowerCase() === 'missing'
        ? 'MISSING'
        : normalizedCondition.toLowerCase() === 'damaged'
            ? 'DAMAGED'
            : 'AVAILABLE';

    await runAsync('BEGIN TRANSACTION');
    try {
        await runAsync(
            `UPDATE library_loans
             SET returned_by = ?, returned_at = ?, status = 'RETURNED', notes = ?
             WHERE id = ?`,
            [actorId || null, returnedAt, notes || activeLoan.notes || '', activeLoan.id]
        );
        await runAsync(
            `UPDATE library_copies
             SET status = ?, condition = ?, current_borrower_id = NULL, updated_at = ?
             WHERE id = ?`,
            [nextStatus, normalizedCondition, returnedAt, activeLoan.copy_id]
        );
        if (activeLoan.source_item_id && nextStatus === 'AVAILABLE') {
            await runAsync(`UPDATE items SET quantity = quantity + 1 WHERE id = ?`, [activeLoan.source_item_id]);
        }
        await runAsync(
            `INSERT INTO activity_logs (user_id, action, timestamp, details) VALUES (?,?,?,?)`,
            [actorId || null, 'LIBRARY_RETURN', returnedAt, `Returned ${activeLoan.copy_code} (${activeLoan.title}) as ${nextStatus}`]
        );
        await runAsync('COMMIT');
        return { nextStatus, returnedAt };
    } catch (err) {
        try { await runAsync('ROLLBACK'); } catch {}
        throw err;
    }
}

const BACKUP_DIR = db.backupDir || path.join(__dirname, 'backups');
const AUTO_BACKUP_INTERVAL_MS = 6 * 60 * 60 * 1000;
const MAX_BACKUP_FILES = 30;
const SNAPSHOT_TABLES = [
    'roles',
    'users',
    'departments',
    'borrowers',
    'categories',
    'locations',
    'suppliers',
    'items',
    'transactions',
    'borrow_records',
    'stock_levels',
    'audits',
    'activity_logs',
    'students',
    'textbook_loans',
    'library_titles',
    'library_copies',
    'library_loans',
    'requisitions',
    'requisition_lines',
    'stock_receipts',
    'stock_receipt_lines',
    'asset_events',
    'audit_discrepancies',
    'stock_count_sessions',
    'stock_count_lines'
];

function ensureBackupDir() {
    if (!fs.existsSync(BACKUP_DIR)) {
        fs.mkdirSync(BACKUP_DIR, { recursive: true });
    }
}

function makeBackupFileName(prefix = 'manual') {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    return `${prefix}-backup-${stamp}.json`;
}

async function collectSnapshot() {
    const snapshot = {
        generated_at: new Date().toISOString(),
        source: 'StClaresInventorySystem',
        database_path: db.dbPath || '',
        format_version: 2
    };

    for (const table of SNAPSHOT_TABLES) {
        snapshot[table] = await allAsync(`SELECT * FROM ${table} ORDER BY id ASC`);
    }

    return snapshot;
}

function listStoredBackups() {
    ensureBackupDir();
    return fs.readdirSync(BACKUP_DIR)
        .filter((fileName) => fileName.endsWith('.json'))
        .map((fileName) => {
            const fullPath = path.join(BACKUP_DIR, fileName);
            const stats = fs.statSync(fullPath);
            return {
                file_name: fileName,
                full_path: fullPath,
                size_bytes: stats.size,
                modified_at: stats.mtime.toISOString(),
                kind: fileName.startsWith('auto-') ? 'AUTO' : fileName.startsWith('pre-restore-') ? 'PRE_RESTORE' : 'MANUAL'
            };
        })
        .sort((a, b) => new Date(b.modified_at).getTime() - new Date(a.modified_at).getTime());
}

function pruneStoredBackups() {
    const backups = listStoredBackups();
    backups.slice(MAX_BACKUP_FILES).forEach((backup) => {
        try {
            fs.unlinkSync(backup.full_path);
        } catch (err) {
            console.error('Could not prune backup', backup.full_path, err.message);
        }
    });
}

async function writeSnapshotBackup(prefix = 'manual', providedSnapshot = null) {
    ensureBackupDir();
    const snapshot = providedSnapshot || await collectSnapshot();
    const fileName = makeBackupFileName(prefix);
    const fullPath = path.join(BACKUP_DIR, fileName);
    fs.writeFileSync(fullPath, JSON.stringify(snapshot, null, 2), 'utf8');
    pruneStoredBackups();

    const stats = fs.statSync(fullPath);
    return {
        file_name: fileName,
        full_path: fullPath,
        size_bytes: stats.size,
        modified_at: stats.mtime.toISOString(),
        kind: prefix.toUpperCase()
    };
}

async function ensureUserHashes(snapshotUsers = []) {
    const usersNeedingHashes = snapshotUsers.filter((row) => row && !row.password_hash && row.username);
    if (usersNeedingHashes.length === 0) return snapshotUsers;

    const currentUsers = await allAsync('SELECT username, password_hash FROM users');
    const currentUserMap = new Map(currentUsers.map((row) => [row.username, row.password_hash]));

    return snapshotUsers.map((row) => {
        if (!row || row.password_hash || !row.username) return row;
        const existingHash = currentUserMap.get(row.username);
        if (!existingHash) {
            throw new Error(`Backup is missing a password hash for user ${row.username}`);
        }
        return { ...row, password_hash: existingHash };
    });
}

async function restoreSnapshot(snapshot, restoredBy = null, sourceLabel = 'backup import') {
    if (!snapshot || typeof snapshot !== 'object') {
        throw new Error('Backup snapshot is invalid');
    }

    if (!Array.isArray(snapshot.roles) || !Array.isArray(snapshot.users) || !Array.isArray(snapshot.items)) {
        throw new Error('Backup snapshot is missing required tables');
    }

    const normalizedSnapshot = { ...snapshot };
    normalizedSnapshot.users = await ensureUserHashes(Array.isArray(snapshot.users) ? snapshot.users : []);
    SNAPSHOT_TABLES.forEach((table) => {
        if (!Array.isArray(normalizedSnapshot[table])) {
            normalizedSnapshot[table] = [];
        }
    });

    await writeSnapshotBackup('pre-restore');
    await runAsync('PRAGMA foreign_keys = OFF');

    try {
        await runAsync('BEGIN TRANSACTION');
        for (const table of [...SNAPSHOT_TABLES].reverse()) {
            await runAsync(`DELETE FROM ${table}`);
        }
        await runAsync('DELETE FROM sqlite_sequence');

        for (const table of SNAPSHOT_TABLES) {
            for (const row of normalizedSnapshot[table]) {
                const columns = Object.keys(row || {});
                if (columns.length === 0) continue;
                const placeholders = columns.map(() => '?').join(', ');
                await runAsync(
                    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`,
                    columns.map((column) => row[column])
                );
            }
        }
        await runAsync('COMMIT');
    } catch (err) {
        try { await runAsync('ROLLBACK'); } catch {}
        throw err;
    } finally {
        await runAsync('PRAGMA foreign_keys = ON');
    }

    await runAsync(
        `INSERT INTO activity_logs (user_id, action, timestamp, details) VALUES (?,?,?,?)`,
        [restoredBy || null, 'RESTORE', new Date().toISOString(), `Restored system from ${sourceLabel}`]
    );
}

function isSnapshotValidationError(message = '') {
    return message.startsWith('Backup snapshot') || message.startsWith('Backup is missing a password hash');
}

async function ensureAutomaticBackup() {
    const today = new Date().toISOString().slice(0, 10);
    const hasTodayAutoBackup = listStoredBackups().some(
        (backup) => backup.kind === 'AUTO' && backup.file_name.includes(today)
    );

    if (!hasTodayAutoBackup) {
        try {
            await writeSnapshotBackup('auto');
        } catch (err) {
            console.error('Automatic backup failed', err.message);
        }
    }
}

// ── STATUS ────────────────────────────────────────────────
app.get('/api/status', (req, res) => res.json({ status: 'online' }));

// ── AUTH ──────────────────────────────────────────────────
app.post('/api/login', async (req, res) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');

    try {
        const user = await getAsync(
            `SELECT users.*, roles.name as role, departments.name as department_name
             FROM users
             JOIN roles ON users.role_id = roles.id
             LEFT JOIN departments ON users.department_id = departments.id
             WHERE users.username = ?`,
            [username]
        );

        if (!user) {
            await recordActivity(null, 'LOGIN_FAILED', `Failed sign-in attempt for ${username || 'unknown user'}`);
            return res.status(401).json({ error: 'Invalid username or password' });
        }

        const ok = await bcrypt.compare(password, user.password_hash);
        if (!ok) {
            await recordActivity(user.id, 'LOGIN_FAILED', `Failed sign-in attempt for ${user.username}`);
            return res.status(401).json({ error: 'Invalid username or password' });
        }

        const token = await createSession(user, req);
        await recordActivity(user.id, 'LOGIN', `Signed in as ${user.role}`);
        res.json({ token, user: sanitizeUser(user) });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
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

app.use('/api', authenticateRequest);

app.get('/api/me', (req, res) => {
    res.json({ user: req.user });
});

app.post('/api/logout', async (req, res) => {
    try {
        await revokeSession(getBearerToken(req));
        await recordActivity(req.user?.id || null, 'LOGOUT', 'Signed out');
        res.json({ message: 'Signed out' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ── REFERENCE DATA ────────────────────────────────────────
app.get('/api/locations', requirePermission('reference:read'), (req, res) => {
    db.all('SELECT * FROM locations ORDER BY name ASC', [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.get('/api/categories', requirePermission('reference:read'), (req, res) => {
    db.all('SELECT * FROM categories ORDER BY name ASC', [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.get('/api/departments', requireAnyPermission(['reference:read', 'departments:view']), (req, res) => {
    db.all('SELECT * FROM departments WHERE is_active = 1 ORDER BY name ASC', [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.post('/api/departments', requireAnyPermission(['users:manage', 'departments:manage']), async (req, res) => {
    const name = String(req.body?.name || '').trim();
    const type = String(req.body?.type || 'GENERAL').trim().toUpperCase();

    if (!name) {
        return res.status(400).json({ error: 'Department name is required' });
    }

    try {
        const created = await runAsync(
            'INSERT INTO departments (name, type, is_active) VALUES (?,?,1)',
            [name, type || 'GENERAL']
        );
        await recordActivity(req.user?.id || null, 'DEPARTMENT_CREATE', `Added department ${name}`);
        res.json({ id: created.lastID, message: 'Department created' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/roles', requirePermission('users:manage'), (req, res) => {
    db.all('SELECT * FROM roles', [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.get('/api/borrowers', requirePermission('borrowers:view'), async (req, res) => {
    const q = String(req.query?.q || '').trim();
    const term = `%${q}%`;
    const rawTypes = String(req.query?.types || '')
        .split(',')
        .map((value) => String(value || '').trim().toUpperCase())
        .filter(Boolean);
    const types = rawTypes.filter((value, index) => rawTypes.indexOf(value) === index);
    const filters = ['borrowers.is_active = 1'];
    const params = [];

    if (q) {
        filters.push(`(
            borrowers.full_name LIKE ?
            OR borrowers.code LIKE ?
            OR borrowers.class_name LIKE ?
            OR borrowers.stream LIKE ?
            OR departments.name LIKE ?
        )`);
        params.push(term, term, term, term, term);
    }

    if (types.length > 0) {
        filters.push(`borrowers.borrower_type IN (${types.map(() => '?').join(',')})`);
        params.push(...types);
    }

    try {
        const rows = await allAsync(
            `SELECT borrowers.*, departments.name as department_name,
                    users.username as linked_username, roles.name as linked_role
             FROM borrowers
             LEFT JOIN departments ON borrowers.department_id = departments.id
             LEFT JOIN users ON borrowers.linked_user_id = users.id
             LEFT JOIN roles ON users.role_id = roles.id
             WHERE ${filters.join(' AND ')}
             ORDER BY CASE borrowers.borrower_type WHEN 'STUDENT' THEN 0 ELSE 1 END,
                      borrowers.class_name ASC,
                      borrowers.full_name ASC`,
            params
        );
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/borrowers', requirePermission('borrowers:manage'), async (req, res) => {
    const borrowerType = normalizeBorrowerType(req.body?.borrower_type);
    const code = String(req.body?.code || '').trim();
    const fullName = String(req.body?.full_name || '').trim();
    const className = String(req.body?.class_name || '').trim();
    const stream = String(req.body?.stream || '').trim();
    const departmentId = normalizeDepartmentId(req.body?.department_id);
    const notes = String(req.body?.notes || '').trim();
    const nowIso = new Date().toISOString();

    if (!code || !fullName) {
        return res.status(400).json({ error: 'Borrower code and full name are required' });
    }

    if (borrowerType === 'STUDENT' && !className) {
        return res.status(400).json({ error: 'Student class is required' });
    }

    try {
        const created = await runAsync(
            `INSERT INTO borrowers
             (borrower_type, code, full_name, class_name, stream, department_id, linked_user_id, is_active, notes, created_at, updated_at)
             VALUES (?,?,?,?,?,?,NULL,1,?,?,?)`,
            [
                borrowerType,
                code,
                fullName,
                borrowerType === 'STUDENT' ? className : '',
                borrowerType === 'STUDENT' ? stream : '',
                borrowerType === 'STAFF' ? departmentId : null,
                notes,
                nowIso,
                nowIso
            ]
        );

        if (borrowerType === 'STUDENT') {
            await runAsync(
                `INSERT OR IGNORE INTO students (admission_number, full_name, class_name, stream, is_active)
                 VALUES (?,?,?,?,1)`,
                [code, fullName, className, stream]
            );
        }

        await recordActivity(req.user?.id || null, 'BORROWER_CREATE', `Added ${borrowerType.toLowerCase()} borrower ${fullName}`);
        res.json({ id: created.lastID, message: 'Borrower created' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ── USERS ─────────────────────────────────────────────────
app.get('/api/system/network', requirePermission('system:network'), (req, res) => {
    const interfaces = os.networkInterfaces();
    const addresses = Object.values(interfaces)
        .flat()
        .filter(Boolean)
        .filter((entry) => entry.family === 'IPv4' && !entry.internal)
        .map((entry) => entry.address);

    res.json({
        hostname: os.hostname(),
        addresses: [...new Set(addresses)]
    });
});

app.get('/api/system/backups', requirePermission('system:backup:view'), (req, res) => {
    try {
        res.json({
            backup_directory: BACKUP_DIR,
            auto_backup_hours: AUTO_BACKUP_INTERVAL_MS / (60 * 60 * 1000),
            backups: listStoredBackups().map(({ full_path, ...backup }) => backup)
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/system/backups', requirePermission('system:backup:create'), async (req, res) => {
    try {
        const backup = await writeSnapshotBackup('manual');
        const { full_path, ...safeBackup } = backup;
        await recordActivity(req.user?.id || null, 'BACKUP_CREATE', `Created local backup ${safeBackup.file_name}`);
        res.json({ message: 'Backup created', backup: safeBackup });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/system/restore', requirePermission('system:restore'), async (req, res) => {
    const { file_name } = req.body || {};
    if (!file_name) {
        return res.status(400).json({ error: 'Backup file name is required' });
    }

    try {
        const backup = listStoredBackups().find((entry) => entry.file_name === file_name);
        if (!backup) return res.status(404).json({ error: 'Backup file not found' });

        const snapshot = JSON.parse(fs.readFileSync(backup.full_path, 'utf8'));
        await restoreSnapshot(snapshot, req.user?.id || null, file_name);
        res.json({ message: 'System restored from saved backup' });
    } catch (err) {
        const status = isSnapshotValidationError(err.message) ? 400 : 500;
        res.status(status).json({ error: err.message });
    }
});

app.post('/api/system/import', requirePermission('system:restore'), async (req, res) => {
    const { snapshot } = req.body || {};
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
        return res.status(400).json({ error: 'Backup snapshot is invalid' });
    }

    try {
        await restoreSnapshot(snapshot, req.user?.id || null, 'uploaded backup');
        res.json({ message: 'System restored from uploaded backup' });
    } catch (err) {
        const status = isSnapshotValidationError(err.message) ? 400 : 500;
        res.status(status).json({ error: err.message });
    }
});

app.get('/api/system/export/json', requirePermission('system:export'), async (req, res) => {
    try {
        const snapshot = await collectSnapshot();
        const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="stclares-backup-${stamp}.json"`);
        res.send(JSON.stringify(snapshot, null, 2));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/system/export/inventory.csv', requirePermission('system:export'), async (req, res) => {
    try {
        const rows = await allAsync(`
            SELECT items.name, categories.name as category_name, locations.name as location_name,
                   items.quantity, items.unit_type, items.condition, items.min_stock_level,
                   items.value, items.track_as_asset, items.asset_tag, items.serial_number,
                   items.funding_source, items.asset_status
            FROM items
            LEFT JOIN categories ON items.category_id = categories.id
            LEFT JOIN locations ON items.location_id = locations.id
            WHERE items.is_active = 1
            ORDER BY items.name ASC
        `);

        const headers = ['Item', 'Category', 'Location', 'Quantity', 'Unit', 'Condition', 'Min Stock', 'Value', 'Tracked Asset', 'Asset Tag', 'Serial Number', 'Funding Source', 'Asset Status'];
        const lines = [
            headers.map(csvValue).join(','),
            ...rows.map((row) => [
                row.name,
                row.category_name,
                row.location_name,
                row.quantity,
                row.unit_type,
                row.condition,
                row.min_stock_level,
                row.value,
                row.track_as_asset ? 'Yes' : 'No',
                row.asset_tag,
                row.serial_number,
                row.funding_source,
                row.asset_status
            ].map(csvValue).join(','))
        ];

        const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="inventory-register-${stamp}.csv"`);
        res.send(lines.join('\n'));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/system/export/assets.csv', requirePermission('system:export'), async (req, res) => {
    try {
        const rows = await allAsync(`
            SELECT items.name, categories.name as category_name, locations.name as location_name,
                   items.condition, items.value, items.asset_tag, items.serial_number,
                   items.funding_source, items.asset_status
            FROM items
            LEFT JOIN categories ON items.category_id = categories.id
            LEFT JOIN locations ON items.location_id = locations.id
            WHERE items.is_active = 1 AND items.track_as_asset = 1
            ORDER BY items.asset_tag ASC, items.name ASC
        `);

        const headers = ['Item', 'Category', 'Location', 'Condition', 'Value', 'Asset Tag', 'Serial Number', 'Funding Source', 'Asset Status'];
        const lines = [
            headers.map(csvValue).join(','),
            ...rows.map((row) => [
                row.name,
                row.category_name,
                row.location_name,
                row.condition,
                row.value,
                row.asset_tag,
                row.serial_number,
                row.funding_source,
                row.asset_status
            ].map(csvValue).join(','))
        ];

        const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="asset-register-${stamp}.csv"`);
        res.send(lines.join('\n'));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/users', requirePermission('users:read'), async (req, res) => {
    try {
        const rows = await allAsync(
            `SELECT users.id, users.username, users.name, users.department_id,
                    departments.name as department_name, roles.name as role
             FROM users
             JOIN roles ON users.role_id = roles.id
             LEFT JOIN departments ON users.department_id = departments.id
             ORDER BY users.name ASC`
        );
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/users', requirePermission('users:manage'), async (req, res) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    const name = String(req.body?.name || '').trim();
    const roleId = parseInt(req.body?.role_id, 10);
    const departmentId = normalizeDepartmentId(req.body?.department_id);

    if (!username || !password || !name || !roleId) {
        return res.status(400).json({ error: 'Name, username, password, and role are required' });
    }

    try {
        const role = await getRoleById(roleId);
        if (!role) {
            return res.status(400).json({ error: 'Selected role is invalid' });
        }

        const hash = await bcrypt.hash(password, 10);
        const created = await runAsync(
            'INSERT INTO users (username, password_hash, role_id, name, department_id) VALUES (?,?,?,?,?)',
            [username, hash, roleId, name, departmentId]
        );

        await upsertStaffBorrower({
            id: created.lastID,
            username,
            name,
            department_id: departmentId,
            role: role.name
        });

        await recordActivity(req.user?.id || null, 'USER_CREATE', `Created user ${name} (${role.name})`);
        res.json({ id: created.lastID, message: 'User created' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/users/:id', requirePermission('users:manage'), async (req, res) => {
    const userId = parseInt(req.params.id, 10);
    const name = String(req.body?.name || '').trim();
    const password = String(req.body?.password || '');
    const roleId = parseInt(req.body?.role_id, 10);
    const departmentId = normalizeDepartmentId(req.body?.department_id);

    if (!userId || !name || !roleId) {
        return res.status(400).json({ error: 'Name and role are required' });
    }

    try {
        const existingUser = await getAsync('SELECT * FROM users WHERE id = ?', [userId]);
        if (!existingUser) {
            return res.status(404).json({ error: 'User not found' });
        }

        const role = await getRoleById(roleId);
        if (!role) {
            return res.status(400).json({ error: 'Selected role is invalid' });
        }

        if (password) {
            const hash = await bcrypt.hash(password, 10);
            await runAsync(
                'UPDATE users SET name = ?, role_id = ?, password_hash = ?, department_id = ? WHERE id = ?',
                [name, roleId, hash, departmentId, userId]
            );
        } else {
            await runAsync(
                'UPDATE users SET name = ?, role_id = ?, department_id = ? WHERE id = ?',
                [name, roleId, departmentId, userId]
            );
        }

        await upsertStaffBorrower({
            id: userId,
            username: existingUser.username,
            name,
            department_id: departmentId,
            role: role.name
        });

        await recordActivity(req.user?.id || null, 'USER_UPDATE', `Updated user ${name} (${role.name})`);
        res.json({ message: 'User updated' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/users/:id', requirePermission('users:manage'), async (req, res) => {
    const userId = parseInt(req.params.id, 10);

    try {
        const user = await getAsync('SELECT id, username, name FROM users WHERE id = ?', [userId]);
        if (!user || user.username === 'admin') {
            return res.status(404).json({ error: 'User not found' });
        }

        await runAsync(
            'UPDATE borrowers SET is_active = 0, updated_at = ? WHERE linked_user_id = ?',
            [new Date().toISOString(), userId]
        );
        await runAsync('DELETE FROM users WHERE id = ?', [userId]);
        await recordActivity(req.user?.id || null, 'USER_DELETE', `Deleted user ${user.name || user.username}`);
        res.json({ message: 'User deleted' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ── INVENTORY ─────────────────────────────────────────────
app.get('/api/items', requirePermission('inventory:read'), (req, res) => {
    const q = `
        SELECT items.*, categories.name as category_name, locations.name as location_name,
               (SELECT COUNT(*) FROM transactions t WHERE t.item_id = items.id AND t.status = 'IN USE') as in_use_count,
               (SELECT COUNT(*) FROM audit_discrepancies ad WHERE ad.item_id = items.id AND ad.status = 'OPEN') as open_discrepancies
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
app.get('/api/items/search', requirePermission('inventory:read'), (req, res) => {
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
        WHERE items.is_active = 1 AND (
            items.name LIKE ?
            OR items.sub_category LIKE ?
            OR items.class_level LIKE ?
            OR items.asset_tag LIKE ?
            OR items.serial_number LIKE ?
            OR categories.name LIKE ?
        )
        ORDER BY user_freq DESC, global_freq DESC, items.name ASC
        LIMIT 20
    `;
    db.all(query, [user_id || 0, term, term, term, term, term, term], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.post('/api/items', requirePermission('inventory:manage'), async (req, res) => {
    const {
        name, category_id, sub_category, class_level, quantity, unit_type, condition,
        purchase_date, supplier_id, location_id, min_stock_level, value,
        track_as_asset, asset_tag, serial_number, funding_source, asset_status
    } = req.body;

    try {
        await ensureUniqueAssetIdentifiers(asset_tag, serial_number);
        const created = await runAsync(
            `INSERT INTO items (
                name, category_id, sub_category, class_level, quantity, unit_type, condition,
                purchase_date, supplier_id, location_id, min_stock_level, value,
                track_as_asset, asset_tag, serial_number, funding_source, asset_status, is_active
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)`,
            [
                name,
                category_id,
                sub_category || '',
                class_level || '',
                quantity,
                unit_type || 'pcs',
                condition || 'Good',
                purchase_date || null,
                supplier_id || null,
                location_id,
                min_stock_level || 1,
                value || 0,
                track_as_asset ? 1 : 0,
                String(asset_tag || '').trim(),
                String(serial_number || '').trim(),
                String(funding_source || '').trim(),
                asset_status || 'ACTIVE'
            ]
        );
        res.json({ id: created.lastID, message: 'Item created' });
    } catch (err) {
        res.status(err.message?.includes('already assigned') ? 400 : 500).json({ error: err.message });
    }
});

app.put('/api/items/:id', requirePermission('inventory:manage'), async (req, res) => {
    const {
        name, category_id, sub_category, class_level, quantity, unit_type, condition,
        purchase_date, supplier_id, location_id, min_stock_level, value,
        track_as_asset, asset_tag, serial_number, funding_source, asset_status
    } = req.body;

    try {
        await ensureUniqueAssetIdentifiers(asset_tag, serial_number, req.params.id);
        await runAsync(
            `UPDATE items
             SET name=?, category_id=?, sub_category=?, class_level=?, quantity=?, unit_type=?, condition=?,
                 purchase_date=?, supplier_id=?, location_id=?, min_stock_level=?, value=?,
                 track_as_asset=?, asset_tag=?, serial_number=?, funding_source=?, asset_status=?
             WHERE id=?`,
            [
                name,
                category_id,
                sub_category || '',
                class_level || '',
                quantity,
                unit_type,
                condition,
                purchase_date || null,
                supplier_id || null,
                location_id,
                min_stock_level,
                value || 0,
                track_as_asset ? 1 : 0,
                String(asset_tag || '').trim(),
                String(serial_number || '').trim(),
                String(funding_source || '').trim(),
                asset_status || 'ACTIVE',
                req.params.id
            ]
        );
        res.json({ message: 'Item updated' });
    } catch (err) {
        res.status(err.message?.includes('already assigned') ? 400 : 500).json({ error: err.message });
    }
});

app.delete('/api/items/:id', requirePermission('inventory:manage'), (req, res) => {
    db.run('UPDATE items SET is_active=0 WHERE id=?', [req.params.id], (err) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: 'Item removed' });
    });
});

// ── ITEM MOVEMENT ─────────────────────────────────────────

app.get('/api/assets', requirePermission('assets:view'), async (req, res) => {
    try {
        const rows = await allAsync(`
            SELECT items.*, categories.name as category_name, locations.name as location_name,
                   (SELECT COUNT(*) FROM asset_events ae WHERE ae.item_id = items.id) as event_count,
                   (SELECT MAX(event_date) FROM asset_events ae2 WHERE ae2.item_id = items.id) as last_event_date,
                   (SELECT COUNT(*) FROM audit_discrepancies ad WHERE ad.item_id = items.id AND ad.status = 'OPEN') as open_discrepancies
            FROM items
            LEFT JOIN categories ON items.category_id = categories.id
            LEFT JOIN locations ON items.location_id = locations.id
            WHERE items.is_active = 1 AND items.track_as_asset = 1
            ORDER BY items.asset_tag ASC, items.name ASC
        `);
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/assets/:id/events', requirePermission('assets:view'), async (req, res) => {
    try {
        const asset = await getAsync(`
            SELECT items.*, categories.name as category_name, locations.name as location_name
            FROM items
            LEFT JOIN categories ON items.category_id = categories.id
            LEFT JOIN locations ON items.location_id = locations.id
            WHERE items.id = ? AND items.is_active = 1
        `, [req.params.id]);

        if (!asset) return res.status(404).json({ error: 'Asset not found' });

        const events = await allAsync(`
            SELECT asset_events.*, users.name as reported_by_name, locations.name as location_name
            FROM asset_events
            LEFT JOIN users ON asset_events.reported_by = users.id
            LEFT JOIN locations ON asset_events.location_id = locations.id
            WHERE asset_events.item_id = ?
            ORDER BY asset_events.event_date DESC, asset_events.id DESC
        `, [req.params.id]);

        res.json({ asset, events });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/assets/:id/events', requirePermission('assets:manage'), async (req, res) => {
    const {
        event_type,
        status_after,
        condition_after,
        location_id,
        reference_no,
        note
    } = req.body;

    if (!event_type) {
        return res.status(400).json({ error: 'Event type is required' });
    }

    try {
        const asset = await getAsync('SELECT * FROM items WHERE id = ? AND is_active = 1', [req.params.id]);
        if (!asset) return res.status(404).json({ error: 'Asset not found' });

        const eventDate = new Date().toISOString();
        const nextStatus = status_after || asset.asset_status || 'ACTIVE';
        const nextCondition = condition_after || asset.condition || 'Good';
        const nextLocationId = location_id || asset.location_id;

        await runAsync('BEGIN TRANSACTION');
        await runAsync(
            `INSERT INTO asset_events (item_id, event_type, status_after, condition_after, location_id, reference_no, event_date, reported_by, note)
             VALUES (?,?,?,?,?,?,?,?,?)`,
            [
                req.params.id,
                event_type,
                nextStatus,
                nextCondition,
                nextLocationId || null,
                String(reference_no || '').trim(),
                eventDate,
                req.user?.id || null,
                String(note || '').trim()
            ]
        );
        await runAsync(
            `UPDATE items
             SET asset_status = ?, condition = ?, location_id = ?, track_as_asset = 1
             WHERE id = ?`,
            [nextStatus, nextCondition, nextLocationId || null, req.params.id]
        );
        await runAsync(
            `INSERT INTO activity_logs (user_id, action, timestamp, details) VALUES (?,?,?,?)`,
            [
                req.user?.id || null,
                'ASSET_EVENT',
                eventDate,
                `${event_type} recorded for ${asset.name}${reference_no ? ` (${reference_no})` : ''}`
            ]
        );
        await runAsync('COMMIT');
        res.json({ message: 'Asset event recorded' });
    } catch (err) {
        try { await runAsync('ROLLBACK'); } catch {}
        res.status(500).json({ error: err.message });
    }
});

// STORE OPERATIONS
app.get('/api/requisitions', requirePermission('requisition:view'), async (req, res) => {
    try {
        const rows = await allAsync(`
            SELECT requisitions.*, locations.name as location_name,
                   requester.name as requested_by_name, approver.name as approved_by_name,
                   issuer.name as issued_by_name,
                   (SELECT COUNT(*) FROM requisition_lines rl WHERE rl.requisition_id = requisitions.id) as line_count
            FROM requisitions
            LEFT JOIN locations ON requisitions.requested_for_location_id = locations.id
            LEFT JOIN users requester ON requisitions.requested_by_user_id = requester.id
            LEFT JOIN users approver ON requisitions.approved_by = approver.id
            LEFT JOIN users issuer ON requisitions.issued_by = issuer.id
            ORDER BY requisitions.id DESC
            LIMIT 200
        `);
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/requisitions/:id', requirePermission('requisition:view'), async (req, res) => {
    try {
        const requisition = await getAsync(`
            SELECT requisitions.*, locations.name as location_name,
                   requester.name as requested_by_name, approver.name as approved_by_name,
                   issuer.name as issued_by_name
            FROM requisitions
            LEFT JOIN locations ON requisitions.requested_for_location_id = locations.id
            LEFT JOIN users requester ON requisitions.requested_by_user_id = requester.id
            LEFT JOIN users approver ON requisitions.approved_by = approver.id
            LEFT JOIN users issuer ON requisitions.issued_by = issuer.id
            WHERE requisitions.id = ?
        `, [req.params.id]);

        if (!requisition) return res.status(404).json({ error: 'Requisition not found' });

        const lines = await allAsync(`
            SELECT requisition_lines.*, items.name as item_name, items.unit_type, items.quantity as available_quantity,
                   items.sub_category, items.class_level, categories.name as category_name
            FROM requisition_lines
            JOIN items ON requisition_lines.item_id = items.id
            LEFT JOIN categories ON items.category_id = categories.id
            WHERE requisition_lines.requisition_id = ?
            ORDER BY requisition_lines.id ASC
        `, [req.params.id]);

        res.json({ ...requisition, lines });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/requisitions', requirePermission('requisition:create'), async (req, res) => {
    const { requested_for_location_id, requester_name, needed_by_date, notes, lines } = req.body;
    const cleanLines = Array.isArray(lines) ? lines.filter(line => line.item_id && parseInt(line.quantity_requested, 10) > 0) : [];

    if (!requested_for_location_id || !requester_name || cleanLines.length === 0) {
        return res.status(400).json({ error: 'Department, requester name, and at least one valid line are required' });
    }

    const createdAt = new Date().toISOString();

    try {
        await runAsync('BEGIN TRANSACTION');
        const created = await runAsync(
            `INSERT INTO requisitions (requested_for_location_id, requester_name, requested_by_user_id, status, needed_by_date, notes, created_at)
             VALUES (?,?,?,?,?,?,?)`,
            [
                requested_for_location_id,
                String(requester_name).trim(),
                req.user?.id || null,
                'PENDING',
                needed_by_date || null,
                notes || '',
                createdAt
            ]
        );

        const requestNo = buildDocumentNumber('REQ', created.lastID);
        await runAsync('UPDATE requisitions SET request_no = ? WHERE id = ?', [requestNo, created.lastID]);

        for (const line of cleanLines) {
            await runAsync(
                `INSERT INTO requisition_lines (requisition_id, item_id, quantity_requested, quantity_approved, quantity_issued, note)
                 VALUES (?,?,?,?,?,?)`,
                [
                    created.lastID,
                    line.item_id,
                    parseInt(line.quantity_requested, 10),
                    null,
                    0,
                    line.note || ''
                ]
            );
        }

        await runAsync(
            `INSERT INTO activity_logs (user_id, action, timestamp, details) VALUES (?,?,?,?)`,
            [req.user?.id || null, 'REQUISITION_CREATE', createdAt, `Created requisition ${requestNo} with ${cleanLines.length} line(s)`]
        );
        await runAsync('COMMIT');
        res.json({ id: created.lastID, request_no: requestNo, message: 'Requisition created' });
    } catch (err) {
        try { await runAsync('ROLLBACK'); } catch {}
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/requisitions/:id/approve', requirePermission('requisition:approve'), async (req, res) => {
    const { lines = [] } = req.body;

    try {
        const requisition = await getAsync('SELECT * FROM requisitions WHERE id = ?', [req.params.id]);
        if (!requisition) return res.status(404).json({ error: 'Requisition not found' });
        if (requisition.status !== 'PENDING') return res.status(400).json({ error: 'Only pending requisitions can be approved' });

        const existingLines = await allAsync('SELECT * FROM requisition_lines WHERE requisition_id = ?', [req.params.id]);
        const lineMap = new Map((Array.isArray(lines) ? lines : []).map(line => [Number(line.id), parseInt(line.quantity_approved, 10)]));
        const approvedAt = new Date().toISOString();

        await runAsync('BEGIN TRANSACTION');
        for (const line of existingLines) {
            const approvedQty = lineMap.has(line.id) ? Math.max(0, lineMap.get(line.id) || 0) : (line.quantity_requested || 0);
            await runAsync('UPDATE requisition_lines SET quantity_approved = ? WHERE id = ?', [approvedQty, line.id]);
        }

        await runAsync(
            `UPDATE requisitions
             SET status = 'APPROVED', approved_by = ?, approved_at = ?
             WHERE id = ?`,
            [req.user?.id || null, approvedAt, req.params.id]
        );
        await runAsync(
            `INSERT INTO activity_logs (user_id, action, timestamp, details) VALUES (?,?,?,?)`,
            [req.user?.id || null, 'REQUISITION_APPROVE', approvedAt, `Approved requisition ${requisition.request_no || req.params.id}`]
        );
        await runAsync('COMMIT');
        res.json({ message: 'Requisition approved' });
    } catch (err) {
        try { await runAsync('ROLLBACK'); } catch {}
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/requisitions/:id/reject', requirePermission('requisition:approve'), async (req, res) => {
    const { rejection_reason } = req.body;

    try {
        const requisition = await getAsync('SELECT * FROM requisitions WHERE id = ?', [req.params.id]);
        if (!requisition) return res.status(404).json({ error: 'Requisition not found' });
        if (requisition.status !== 'PENDING') return res.status(400).json({ error: 'Only pending requisitions can be rejected' });

        const rejectedAt = new Date().toISOString();
        await runAsync(
            `UPDATE requisitions
             SET status = 'REJECTED', rejected_by = ?, rejected_at = ?, rejection_reason = ?
             WHERE id = ?`,
            [req.user?.id || null, rejectedAt, rejection_reason || '', req.params.id]
        );
        await runAsync(
            `INSERT INTO activity_logs (user_id, action, timestamp, details) VALUES (?,?,?,?)`,
            [req.user?.id || null, 'REQUISITION_REJECT', rejectedAt, `Rejected requisition ${requisition.request_no || req.params.id}`]
        );
        res.json({ message: 'Requisition rejected' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/requisitions/:id/issue', requirePermission('requisition:issue'), async (req, res) => {
    try {
        const requisition = await getAsync(`
            SELECT requisitions.*, locations.name as location_name
            FROM requisitions
            LEFT JOIN locations ON requisitions.requested_for_location_id = locations.id
            WHERE requisitions.id = ?
        `, [req.params.id]);

        if (!requisition) return res.status(404).json({ error: 'Requisition not found' });
        if (requisition.status !== 'APPROVED') return res.status(400).json({ error: 'Only approved requisitions can be issued' });

        const lines = await allAsync(`
            SELECT requisition_lines.*, items.name as item_name, items.quantity as available_quantity, items.location_id, items.condition
            FROM requisition_lines
            JOIN items ON requisition_lines.item_id = items.id
            WHERE requisition_lines.requisition_id = ?
        `, [req.params.id]);

        if (lines.length === 0) return res.status(400).json({ error: 'Requisition has no lines to issue' });

        for (const line of lines) {
            const qtyToIssue = Number(line.quantity_approved ?? line.quantity_requested ?? 0);
            if (qtyToIssue <= 0) continue;
            if (line.available_quantity < qtyToIssue) {
                return res.status(400).json({ error: `${line.item_name} only has ${line.available_quantity} available` });
            }
        }

        const issuedAt = new Date().toISOString();
        await runAsync('BEGIN TRANSACTION');
        for (const line of lines) {
            const qtyToIssue = Number(line.quantity_approved ?? line.quantity_requested ?? 0);
            if (qtyToIssue <= 0) continue;

            await runAsync('UPDATE items SET quantity = quantity - ? WHERE id = ?', [qtyToIssue, line.item_id]);
            await runAsync('UPDATE requisition_lines SET quantity_issued = ? WHERE id = ?', [qtyToIssue, line.id]);
            await runAsync(
                `INSERT INTO transactions (item_id, user_id, user_role, from_location_id, to_location_id, timestamp, action_type, purpose, condition_status, status)
                 VALUES (?,?,?,?,?,?,?,?,?,?)`,
                [
                    line.item_id,
                    req.user?.id || null,
                    req.user?.role || 'STOREKEEPER',
                    line.location_id,
                    requisition.requested_for_location_id,
                    issuedAt,
                    'TRANSFER',
                    `Requisition ${requisition.request_no || requisition.id} for ${requisition.requester_name}`,
                    line.condition || 'Good',
                    'COMPLETED'
                ]
            );
        }

        await runAsync(
            `UPDATE requisitions
             SET status = 'ISSUED', issued_by = ?, issued_at = ?
             WHERE id = ?`,
            [req.user?.id || null, issuedAt, req.params.id]
        );
        await runAsync(
            `INSERT INTO activity_logs (user_id, action, timestamp, details) VALUES (?,?,?,?)`,
            [req.user?.id || null, 'REQUISITION_ISSUE', issuedAt, `Issued requisition ${requisition.request_no || req.params.id}`]
        );
        await runAsync('COMMIT');
        res.json({ message: 'Requisition issued and stock updated' });
    } catch (err) {
        try { await runAsync('ROLLBACK'); } catch {}
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/stock-receipts', requirePermission('stock_receipt:view'), async (req, res) => {
    try {
        const rows = await allAsync(`
            SELECT stock_receipts.*, users.name as received_by_name,
                   (SELECT COUNT(*) FROM stock_receipt_lines srl WHERE srl.receipt_id = stock_receipts.id) as line_count,
                   (SELECT COALESCE(SUM(line_total), 0) FROM stock_receipt_lines srl WHERE srl.receipt_id = stock_receipts.id) as total_value
            FROM stock_receipts
            LEFT JOIN users ON stock_receipts.received_by = users.id
            ORDER BY stock_receipts.id DESC
            LIMIT 200
        `);
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/stock-receipts/:id', requirePermission('stock_receipt:view'), async (req, res) => {
    try {
        const receipt = await getAsync(`
            SELECT stock_receipts.*, users.name as received_by_name
            FROM stock_receipts
            LEFT JOIN users ON stock_receipts.received_by = users.id
            WHERE stock_receipts.id = ?
        `, [req.params.id]);

        if (!receipt) return res.status(404).json({ error: 'Goods received note not found' });

        const lines = await allAsync(`
            SELECT stock_receipt_lines.*, items.name as item_name, items.unit_type, categories.name as category_name
            FROM stock_receipt_lines
            JOIN items ON stock_receipt_lines.item_id = items.id
            LEFT JOIN categories ON items.category_id = categories.id
            WHERE stock_receipt_lines.receipt_id = ?
            ORDER BY stock_receipt_lines.id ASC
        `, [req.params.id]);

        res.json({ ...receipt, lines });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/stock-receipts', requirePermission('stock_receipt:create'), async (req, res) => {
    const { supplier_name, delivery_note, invoice_ref, received_date, notes, lines } = req.body;
    const cleanLines = Array.isArray(lines) ? lines.filter(line => line.item_id && parseInt(line.quantity_received, 10) > 0) : [];

    if (!supplier_name || !received_date || cleanLines.length === 0) {
        return res.status(400).json({ error: 'Supplier, receipt date, and at least one valid line are required' });
    }

    const createdAt = new Date().toISOString();

    try {
        await runAsync('BEGIN TRANSACTION');
        const created = await runAsync(
            `INSERT INTO stock_receipts (supplier_name, delivery_note, invoice_ref, received_date, received_by, notes, created_at)
             VALUES (?,?,?,?,?,?,?)`,
            [
                String(supplier_name).trim(),
                delivery_note || '',
                invoice_ref || '',
                received_date,
                req.user?.id || null,
                notes || '',
                createdAt
            ]
        );

        const receiptNo = buildDocumentNumber('GRN', created.lastID);
        await runAsync('UPDATE stock_receipts SET receipt_no = ? WHERE id = ?', [receiptNo, created.lastID]);

        for (const line of cleanLines) {
            const qty = parseInt(line.quantity_received, 10);
            const unitCost = Number(line.unit_cost || 0);
            const lineTotal = qty * unitCost;

            await runAsync(
                `INSERT INTO stock_receipt_lines (receipt_id, item_id, quantity_received, unit_cost, line_total, note)
                 VALUES (?,?,?,?,?,?)`,
                [created.lastID, line.item_id, qty, unitCost, lineTotal, line.note || '']
            );
            await runAsync(
                'UPDATE items SET quantity = quantity + ?, value = CASE WHEN ? > 0 THEN ? ELSE value END WHERE id = ?',
                [qty, unitCost, unitCost, line.item_id]
            );
        }

        await runAsync(
            `INSERT INTO activity_logs (user_id, action, timestamp, details) VALUES (?,?,?,?)`,
            [req.user?.id || null, 'STOCK_RECEIPT', createdAt, `Recorded goods received note ${receiptNo} with ${cleanLines.length} line(s)`]
        );
        await runAsync('COMMIT');
        res.json({ id: created.lastID, receipt_no: receiptNo, message: 'Goods received note recorded' });
    } catch (err) {
        try { await runAsync('ROLLBACK'); } catch {}
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/students', requirePermission('students:view'), (req, res) => {
    const { q = '' } = req.query;
    const term = `%${q}%`;
    const query = `
        SELECT *
        FROM students
        WHERE is_active = 1
          AND (? = '' OR admission_number LIKE ? OR full_name LIKE ? OR class_name LIKE ? OR stream LIKE ?)
        ORDER BY class_name ASC, stream ASC, full_name ASC
    `;

    db.all(query, [q, term, term, term, term], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.post('/api/students', requirePermission('students:manage'), (req, res) => {
    const { admission_number, full_name, class_name, stream } = req.body;

    if (!admission_number || !full_name || !class_name) {
        return res.status(400).json({ error: 'Admission number, student name, and class are required' });
    }

    db.run(
        `INSERT INTO students (admission_number, full_name, class_name, stream, is_active)
         VALUES (?,?,?,?,1)`,
        [
            String(admission_number).trim(),
            String(full_name).trim(),
            String(class_name).trim(),
            String(stream || '').trim()
        ],
        async function(err) {
            if (err) return res.status(500).json({ error: err.message });

            try {
                await upsertStudentBorrower({
                    id: this.lastID,
                    admission_number,
                    full_name,
                    class_name,
                    stream
                });
                res.json({ id: this.lastID, message: 'Student added' });
            } catch (syncErr) {
                res.status(500).json({ error: syncErr.message });
            }
        }
    );
});

app.get('/api/library/titles', requirePermission('textbooks:view'), async (req, res) => {
    try {
        await ensureLibraryCatalogReady();
        const rows = await allAsync(
            `SELECT library_titles.*,
                    COUNT(library_copies.id) as total_copies,
                    SUM(CASE WHEN library_copies.status = 'AVAILABLE' THEN 1 ELSE 0 END) as available_copies,
                    SUM(CASE WHEN library_copies.status = 'OUT' THEN 1 ELSE 0 END) as out_copies,
                    SUM(CASE WHEN library_copies.status = 'LEGACY_OUT' THEN 1 ELSE 0 END) as legacy_out_copies
             FROM library_titles
             LEFT JOIN library_copies ON library_titles.id = library_copies.title_id
             GROUP BY library_titles.id
             ORDER BY library_titles.class_level ASC, library_titles.subject ASC, library_titles.title ASC`
        );
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/library/titles', requirePermission('textbooks:manage'), async (req, res) => {
    const title = String(req.body?.title || '').trim();
    if (!title) {
        return res.status(400).json({ error: 'Book title is required' });
    }

    try {
        const titleId = await createLibraryTitleWithCopies(req.body || {}, req.user?.id || null);
        const created = await getAsync(`SELECT * FROM library_titles WHERE id = ?`, [titleId]);
        res.json({ id: titleId, title: created, message: 'Library title created' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/library/titles/:id/copies', requirePermission('textbooks:manage'), async (req, res) => {
    const titleId = parseInt(req.params.id, 10);
    const count = Math.max(1, parseInt(req.body?.count, 10) || 1);
    const shelfLocation = String(req.body?.shelf_location || '').trim();

    try {
        const title = await getAsync(`SELECT * FROM library_titles WHERE id = ?`, [titleId]);
        if (!title) {
            return res.status(404).json({ error: 'Library title not found' });
        }

        const existingCount = await getAsync(`SELECT COUNT(*) as count FROM library_copies WHERE title_id = ?`, [titleId]);
        const nextCopyNumber = Number(existingCount?.count || 0) + 1;

        await runAsync('BEGIN TRANSACTION');
        try {
            await createLibraryCopies({
                titleId,
                count,
                startCopyNumber: nextCopyNumber,
                shelfLocation: shelfLocation || title.shelf_location || 'Library Shelf',
                status: 'AVAILABLE'
            });
            await runAsync(
                `UPDATE library_titles SET copy_count = copy_count + ?, updated_at = ? WHERE id = ?`,
                [count, new Date().toISOString(), titleId]
            );
            if (title.source_item_id) {
                await runAsync(`UPDATE items SET quantity = quantity + ? WHERE id = ?`, [count, title.source_item_id]);
            }
            await runAsync(
                `INSERT INTO activity_logs (user_id, action, timestamp, details) VALUES (?,?,?,?)`,
                [req.user?.id || null, 'LIBRARY_COPY_ADD', new Date().toISOString(), `Added ${count} library copies to ${title.title}`]
            );
            await runAsync('COMMIT');
            res.json({ message: 'Library copies added' });
        } catch (err) {
            try { await runAsync('ROLLBACK'); } catch {}
            res.status(500).json({ error: err.message });
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/library/copies', requirePermission('textbooks:view'), async (req, res) => {
    const titleId = parseInt(req.query?.title_id, 10) || null;
    const status = String(req.query?.status || '').trim().toUpperCase();
    const q = String(req.query?.q || '').trim();
    const filters = ['1 = 1'];
    const params = [];

    if (titleId) {
        filters.push('library_copies.title_id = ?');
        params.push(titleId);
    }

    if (status) {
        filters.push('library_copies.status = ?');
        params.push(status);
    }

    if (q) {
        const term = `%${q}%`;
        filters.push(`(
            library_copies.copy_code LIKE ?
            OR library_titles.title LIKE ?
            OR library_titles.subject LIKE ?
            OR borrowers.full_name LIKE ?
        )`);
        params.push(term, term, term, term);
    }

    try {
        await ensureLibraryCatalogReady();
        const rows = await allAsync(
            `SELECT library_copies.*, library_titles.title, library_titles.material_type, library_titles.subject,
                    library_titles.class_level, library_titles.author, library_titles.isbn,
                    borrowers.full_name as borrower_name, borrowers.code as borrower_code,
                    departments.name as borrower_department_name
             FROM library_copies
             JOIN library_titles ON library_copies.title_id = library_titles.id
             LEFT JOIN borrowers ON library_copies.current_borrower_id = borrowers.id
             LEFT JOIN departments ON borrowers.department_id = departments.id
             WHERE ${filters.join(' AND ')}
             ORDER BY library_titles.title ASC, library_copies.copy_number ASC`,
            params
        );
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/library/copies/lookup', requirePermission('textbooks:view'), async (req, res) => {
    const code = String(req.query?.code || '').trim();
    if (!code) {
        return res.status(400).json({ error: 'Copy code is required' });
    }

    try {
        await ensureLibraryCatalogReady();
        const copy = await getLibraryCopyByCode(code);
        if (!copy) {
            return res.status(404).json({ error: 'Library copy not found' });
        }

        const activeLoan = await getActiveLibraryLoanByCopy(copy.id);
        res.json({ copy, active_loan: activeLoan || null });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/library/loans', requirePermission('textbooks:view'), async (req, res) => {
    const status = String(req.query?.status || 'ALL').trim().toUpperCase();
    const filters = [];
    const params = [];

    if (status !== 'ALL') {
        if (status === 'OVERDUE') {
            filters.push(`library_loans.status = 'OUT' AND library_loans.due_date < ?`);
            params.push(new Date().toISOString().split('T')[0]);
        } else {
            filters.push(`library_loans.status = ?`);
            params.push(status);
        }
    }

    const whereClause = filters.length ? `WHERE ${filters.join(' AND ')}` : '';

    try {
        const rows = await allAsync(
            `SELECT library_loans.*, library_titles.title, library_titles.material_type, library_titles.subject, library_titles.class_level,
                    library_copies.copy_code, borrowers.full_name as borrower_name, borrowers.code as borrower_code,
                    borrowers.borrower_type, borrowers.class_name as borrower_class_name, borrowers.stream as borrower_stream,
                    departments.name as borrower_department_name,
                    issuer.name as issued_by_name, returner.name as returned_by_name
             FROM library_loans
             JOIN library_titles ON library_loans.title_id = library_titles.id
             JOIN library_copies ON library_loans.copy_id = library_copies.id
             JOIN borrowers ON library_loans.borrower_id = borrowers.id
             LEFT JOIN departments ON borrowers.department_id = departments.id
             LEFT JOIN users issuer ON library_loans.issued_by = issuer.id
             LEFT JOIN users returner ON library_loans.returned_by = returner.id
             ${whereClause}
             ORDER BY CASE WHEN library_loans.status = 'OUT' THEN 0 ELSE 1 END, library_loans.issued_at DESC
             LIMIT 400`,
            params
        );
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/library/recovery/summary', requirePermission('textbooks:view'), async (req, res) => {
    const today = new Date().toISOString().split('T')[0];
    const weekAhead = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    const asSortedArray = (valueSet, limit = 999) => Array.from(valueSet).filter(Boolean).sort().slice(0, limit);
    const isOverdue = (dueDate) => Boolean(dueDate) && String(dueDate) < today;
    const isDueSoon = (dueDate) => Boolean(dueDate) && String(dueDate) >= today && String(dueDate) <= weekAhead;

    try {
        await ensureLibraryCatalogReady();

        const activeLoans = await allAsync(
            `SELECT library_loans.id, library_loans.copy_id, library_loans.title_id, library_loans.borrower_id,
                    library_loans.issued_at, library_loans.due_date, library_loans.notes,
                    library_titles.title, library_titles.material_type, library_titles.subject, library_titles.class_level,
                    library_copies.copy_code,
                    borrowers.full_name as borrower_name, borrowers.code as borrower_code, borrowers.borrower_type,
                    borrowers.class_name as borrower_class_name, borrowers.stream as borrower_stream,
                    departments.name as borrower_department_name
             FROM library_loans
             JOIN library_titles ON library_loans.title_id = library_titles.id
             JOIN library_copies ON library_loans.copy_id = library_copies.id
             JOIN borrowers ON library_loans.borrower_id = borrowers.id
             LEFT JOIN departments ON borrowers.department_id = departments.id
             WHERE library_loans.status = 'OUT'
             ORDER BY library_loans.due_date ASC, library_titles.subject ASC, library_titles.title ASC, library_copies.copy_code ASC`
        );

        const copyStatusCounts = await allAsync(
            `SELECT status, COUNT(*) as count
             FROM library_copies
             WHERE status IN ('MISSING', 'DAMAGED')
             GROUP BY status`
        );

        const exceptionCopies = await allAsync(
            `SELECT library_copies.id, library_copies.copy_code, library_copies.status, library_copies.condition,
                    library_copies.shelf_location, library_copies.updated_at,
                    library_titles.title, library_titles.subject, library_titles.class_level,
                    borrowers.full_name as borrower_name, borrowers.code as borrower_code, borrowers.borrower_type,
                    departments.name as borrower_department_name
             FROM library_copies
             JOIN library_titles ON library_copies.title_id = library_titles.id
             LEFT JOIN borrowers ON library_copies.current_borrower_id = borrowers.id
             LEFT JOIN departments ON borrowers.department_id = departments.id
             WHERE library_copies.status IN ('MISSING', 'DAMAGED')
             ORDER BY
                CASE WHEN library_copies.status = 'MISSING' THEN 0 ELSE 1 END,
                library_titles.subject ASC,
                library_titles.title ASC,
                library_copies.copy_code ASC
             LIMIT 80`
        );

        const statusCountMap = Object.fromEntries(copyStatusCounts.map((row) => [row.status, Number(row.count || 0)]));
        const overdueLoans = activeLoans.filter((row) => isOverdue(row.due_date));
        const dueSoonLoans = activeLoans.filter((row) => isDueSoon(row.due_date));
        const studentLoans = activeLoans.filter((row) => row.borrower_type === 'STUDENT');
        const staffLoans = activeLoans.filter((row) => row.borrower_type === 'STAFF');

        const classMap = new Map();
        for (const loan of studentLoans) {
            const className = String(loan.borrower_class_name || 'Unassigned').trim() || 'Unassigned';
            const stream = String(loan.borrower_stream || '').trim();
            const label = [className, stream].filter(Boolean).join(' ');
            const key = `${className}::${stream}`;
            if (!classMap.has(key)) {
                classMap.set(key, {
                    key,
                    class_name: className,
                    stream,
                    label,
                    active_count: 0,
                    overdue_count: 0,
                    due_soon_count: 0,
                    borrowers: new Set(),
                    subjects: new Set(),
                    titles: new Set(),
                    copy_codes: [],
                    overdue_copy_codes: []
                });
            }

            const entry = classMap.get(key);
            entry.active_count += 1;
            entry.borrowers.add(loan.borrower_name);
            entry.subjects.add(loan.subject || 'General');
            entry.titles.add(loan.title);
            entry.copy_codes.push(loan.copy_code);
            if (isOverdue(loan.due_date)) {
                entry.overdue_count += 1;
                entry.overdue_copy_codes.push(loan.copy_code);
            }
            if (isDueSoon(loan.due_date)) {
                entry.due_soon_count += 1;
            }
        }

        const byClass = Array.from(classMap.values())
            .map((entry) => ({
                key: entry.key,
                class_name: entry.class_name,
                stream: entry.stream,
                label: entry.label,
                active_count: entry.active_count,
                overdue_count: entry.overdue_count,
                due_soon_count: entry.due_soon_count,
                borrower_count: entry.borrowers.size,
                subjects: asSortedArray(entry.subjects, 5),
                titles: asSortedArray(entry.titles, 6),
                copy_codes: entry.copy_codes,
                overdue_copy_codes: entry.overdue_copy_codes
            }))
            .sort((a, b) => (
                b.overdue_count - a.overdue_count
                || b.active_count - a.active_count
                || a.label.localeCompare(b.label)
            ));

        const teacherMap = new Map();
        for (const loan of staffLoans) {
            const key = String(loan.borrower_id);
            if (!teacherMap.has(key)) {
                teacherMap.set(key, {
                    borrower_id: loan.borrower_id,
                    borrower_name: loan.borrower_name,
                    borrower_code: loan.borrower_code,
                    department_name: loan.borrower_department_name || 'Staff',
                    active_count: 0,
                    overdue_count: 0,
                    titles: new Set(),
                    subjects: new Set(),
                    copy_codes: [],
                    overdue_copy_codes: []
                });
            }

            const entry = teacherMap.get(key);
            entry.active_count += 1;
            entry.titles.add(loan.title);
            entry.subjects.add(loan.subject || 'General');
            entry.copy_codes.push(loan.copy_code);
            if (isOverdue(loan.due_date)) {
                entry.overdue_count += 1;
                entry.overdue_copy_codes.push(loan.copy_code);
            }
        }

        const teacherHolds = Array.from(teacherMap.values())
            .map((entry) => ({
                borrower_id: entry.borrower_id,
                borrower_name: entry.borrower_name,
                borrower_code: entry.borrower_code,
                department_name: entry.department_name,
                active_count: entry.active_count,
                overdue_count: entry.overdue_count,
                title_count: entry.titles.size,
                subjects: asSortedArray(entry.subjects, 5),
                titles: asSortedArray(entry.titles, 6),
                copy_codes: entry.copy_codes,
                overdue_copy_codes: entry.overdue_copy_codes
            }))
            .sort((a, b) => (
                b.overdue_count - a.overdue_count
                || b.active_count - a.active_count
                || a.borrower_name.localeCompare(b.borrower_name)
            ));

        const subjectMap = new Map();
        for (const loan of overdueLoans) {
            const subject = String(loan.subject || 'General').trim() || 'General';
            const classLevel = String(loan.class_level || '').trim();
            const key = `${subject}::${classLevel}`;
            if (!subjectMap.has(key)) {
                subjectMap.set(key, {
                    key,
                    subject,
                    class_level: classLevel,
                    overdue_count: 0,
                    borrowers: new Set(),
                    titles: new Set(),
                    copy_codes: []
                });
            }

            const entry = subjectMap.get(key);
            entry.overdue_count += 1;
            entry.borrowers.add(loan.borrower_name);
            entry.titles.add(loan.title);
            entry.copy_codes.push(loan.copy_code);
        }

        const overdueBySubject = Array.from(subjectMap.values())
            .map((entry) => ({
                key: entry.key,
                subject: entry.subject,
                class_level: entry.class_level,
                overdue_count: entry.overdue_count,
                borrower_count: entry.borrowers.size,
                titles: asSortedArray(entry.titles, 6),
                copy_codes: entry.copy_codes
            }))
            .sort((a, b) => (
                b.overdue_count - a.overdue_count
                || a.subject.localeCompare(b.subject)
                || a.class_level.localeCompare(b.class_level)
            ));

        res.json({
            overview: {
                active_count: activeLoans.length,
                overdue_count: overdueLoans.length,
                due_soon_count: dueSoonLoans.length,
                student_count: studentLoans.length,
                staff_count: staffLoans.length,
                class_group_count: byClass.length,
                teacher_group_count: teacherHolds.length,
                missing_count: Number(statusCountMap.MISSING || 0),
                damaged_count: Number(statusCountMap.DAMAGED || 0)
            },
            by_class: byClass,
            overdue_by_subject: overdueBySubject,
            teacher_holds: teacherHolds,
            exceptions: {
                missing_count: Number(statusCountMap.MISSING || 0),
                damaged_count: Number(statusCountMap.DAMAGED || 0),
                copies: exceptionCopies
            }
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/library/issue', requirePermission('textbooks:manage'), async (req, res) => {
    const copyCode = String(req.body?.copy_code || '').trim();
    const copyId = parseInt(req.body?.copy_id, 10) || null;
    const borrowerId = parseInt(req.body?.borrower_id, 10) || null;
    const notes = String(req.body?.notes || '').trim();
    const loanContext = normalizeLoanContext(req.body?.loan_context);
    const assignedClassName = String(req.body?.assigned_class_name || '').trim();
    const assignedStream = String(req.body?.assigned_stream || '').trim();
    const assignedSubject = String(req.body?.assigned_subject || '').trim();

    if ((!copyCode && !copyId) || !borrowerId) {
        return res.status(400).json({ error: 'Copy code and borrower are required' });
    }

    try {
        const copy = await getLibraryCopyForCirculation({ copyCode, copyId });
        if (!copy) {
            return res.status(404).json({ error: 'Library copy not found' });
        }

        const borrower = await getBorrowerById(borrowerId);
        if (!borrower) {
            return res.status(404).json({ error: 'Borrower not found' });
        }

        const loanDays = Math.max(1, parseInt(req.body?.loan_days, 10) || copy.default_loan_days || 14);
        const dueDate = req.body?.due_date || new Date(Date.now() + loanDays * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
        try {
            const result = await issueLibraryCopy({
                copy,
                borrower,
                dueDate,
                notes,
                actorId: req.user?.id || null,
                loanContext,
                assignedClassName,
                assignedStream,
                assignedSubject
            });
            const classSetSuffix = loanContext === 'CLASS_SET'
                ? ` for ${[assignedSubject, [assignedClassName, assignedStream].filter(Boolean).join(' ')].filter(Boolean).join(' - ')}`
                : '';
            res.json({ id: result.loanId, message: `${copy.title} issued to ${borrower.full_name}${classSetSuffix}` });
        } catch (err) {
            const status = String(err.message || '').includes('currently') ? 400 : 500;
            res.status(status).json({ error: err.message });
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/library/return', requirePermission('textbooks:manage'), async (req, res) => {
    const loanId = parseInt(req.body?.loan_id, 10) || null;
    const copyCode = String(req.body?.copy_code || '').trim();
    const condition = String(req.body?.condition || 'Good').trim();
    const notes = String(req.body?.notes || '').trim();

    try {
        let activeLoan = null;
        if (loanId) {
            activeLoan = await getAsync(
                `SELECT library_loans.*, library_titles.title, library_titles.source_item_id, library_copies.copy_code
                 FROM library_loans
                 JOIN library_titles ON library_loans.title_id = library_titles.id
                 JOIN library_copies ON library_loans.copy_id = library_copies.id
                 WHERE library_loans.id = ? AND library_loans.status = 'OUT'`,
                [loanId]
            );
        } else if (copyCode) {
            activeLoan = await getAsync(
                `SELECT library_loans.*, library_titles.title, library_titles.source_item_id, library_copies.copy_code
                 FROM library_loans
                 JOIN library_titles ON library_loans.title_id = library_titles.id
                 JOIN library_copies ON library_loans.copy_id = library_copies.id
                 WHERE library_copies.copy_code = ? AND library_loans.status = 'OUT'
                 ORDER BY library_loans.id DESC
                 LIMIT 1`,
                [copyCode]
            );
        }

        if (!activeLoan) {
            return res.status(404).json({ error: 'Active library loan not found' });
        }

        try {
            await returnLibraryLoan({
                activeLoan,
                condition,
                notes,
                actorId: req.user?.id || null
            });
            res.json({ message: `${activeLoan.title} returned successfully` });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/library/batch-issue', requirePermission('textbooks:manage'), async (req, res) => {
    const borrowerId = parseInt(req.body?.borrower_id, 10) || null;
    const copyCodes = Array.isArray(req.body?.copy_codes) ? req.body.copy_codes : parseCopyCodes(req.body?.copy_codes);
    const notes = String(req.body?.notes || '').trim();
    const loanContext = normalizeLoanContext(req.body?.loan_context);
    const assignedClassName = String(req.body?.assigned_class_name || '').trim();
    const assignedStream = String(req.body?.assigned_stream || '').trim();
    const assignedSubject = String(req.body?.assigned_subject || '').trim();

    if (!borrowerId || copyCodes.length === 0) {
        return res.status(400).json({ error: 'Borrower and at least one copy code are required' });
    }

    try {
        const borrower = await getBorrowerById(borrowerId);
        if (!borrower) {
            return res.status(404).json({ error: 'Borrower not found' });
        }

        const results = [];
        for (const code of copyCodes) {
            try {
                const copy = await getLibraryCopyForCirculation({ copyCode: code, copyId: null });
                if (!copy) {
                    results.push({ copy_code: code, ok: false, error: 'Library copy not found' });
                    continue;
                }

                const loanDays = Math.max(1, parseInt(req.body?.loan_days, 10) || copy.default_loan_days || 14);
                const dueDate = req.body?.due_date || new Date(Date.now() + loanDays * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
                await issueLibraryCopy({
                    copy,
                    borrower,
                    dueDate,
                    notes,
                    actorId: req.user?.id || null,
                    loanContext,
                    assignedClassName,
                    assignedStream,
                    assignedSubject
                });
                results.push({ copy_code: code, ok: true });
            } catch (err) {
                results.push({ copy_code: code, ok: false, error: err.message });
            }
        }

        const successCount = results.filter((entry) => entry.ok).length;
        res.json({
            message: successCount > 0
                ? `Issued ${successCount} of ${copyCodes.length} copy/copies to ${borrower.full_name}${loanContext === 'CLASS_SET' ? ` for ${[assignedSubject, [assignedClassName, assignedStream].filter(Boolean).join(' ')].filter(Boolean).join(' - ')}` : ''}`
                : 'No copies were issued',
            borrower_name: borrower.full_name,
            loan_context: loanContext,
            success_count: successCount,
            failure_count: results.length - successCount,
            results
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/library/batch-return', requirePermission('textbooks:manage'), async (req, res) => {
    const copyCodes = Array.isArray(req.body?.copy_codes) ? req.body.copy_codes : parseCopyCodes(req.body?.copy_codes);
    const condition = String(req.body?.condition || 'Good').trim();
    const notes = String(req.body?.notes || '').trim();

    if (copyCodes.length === 0) {
        return res.status(400).json({ error: 'At least one copy code is required' });
    }

    try {
        const results = [];
        for (const code of copyCodes) {
            try {
                const activeLoan = await getAsync(
                    `SELECT library_loans.*, library_titles.title, library_titles.source_item_id, library_copies.copy_code
                     FROM library_loans
                     JOIN library_titles ON library_loans.title_id = library_titles.id
                     JOIN library_copies ON library_loans.copy_id = library_copies.id
                     WHERE library_copies.copy_code = ? AND library_loans.status = 'OUT'
                     ORDER BY library_loans.id DESC
                     LIMIT 1`,
                    [code]
                );

                if (!activeLoan) {
                    results.push({ copy_code: code, ok: false, error: 'Active library loan not found' });
                    continue;
                }

                const result = await returnLibraryLoan({
                    activeLoan,
                    condition,
                    notes,
                    actorId: req.user?.id || null
                });
                results.push({ copy_code: code, ok: true, status: result.nextStatus });
            } catch (err) {
                results.push({ copy_code: code, ok: false, error: err.message });
            }
        }

        const successCount = results.filter((entry) => entry.ok).length;
        res.json({
            message: successCount > 0
                ? `Returned ${successCount} of ${copyCodes.length} copy/copies`
                : 'No copies were returned',
            success_count: successCount,
            failure_count: results.length - successCount,
            results
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/textbooks/catalog', requirePermission('textbooks:view'), (req, res) => {
    const query = `
        SELECT items.*, categories.name as category_name, locations.name as location_name,
               COALESCE((
                   SELECT SUM(quantity)
                   FROM textbook_loans tl
                   WHERE tl.item_id = items.id AND tl.status = 'OUT'
               ), 0) as on_loan_count
        FROM items
        JOIN categories ON items.category_id = categories.id
        LEFT JOIN locations ON items.location_id = locations.id
        WHERE items.is_active = 1 AND categories.name = 'Textbooks'
        ORDER BY items.class_level ASC, items.sub_category ASC, items.name ASC
    `;

    db.all(query, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.get('/api/textbooks/loans', requirePermission('textbooks:view'), (req, res) => {
    const { status = 'ALL' } = req.query;
    const filters = [];
    const params = [];

    if (status !== 'ALL') {
        filters.push('textbook_loans.status = ?');
        params.push(status);
    }

    const whereClause = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const query = `
        SELECT textbook_loans.*, items.name as item_name, items.sub_category as subject_name, items.class_level,
               COALESCE(borrowers.full_name, students.full_name) as borrower_name,
               COALESCE(borrowers.code, students.admission_number) as borrower_code,
               COALESCE(borrowers.class_name, students.class_name) as borrower_class_name,
               COALESCE(borrowers.stream, students.stream) as borrower_stream,
               COALESCE(borrowers.borrower_type, textbook_loans.borrower_type, 'STUDENT') as borrower_type,
               departments.name as borrower_department_name,
               students.full_name as student_name, students.admission_number, students.class_name, students.stream,
               issuer.name as issued_by_name, returner.name as returned_by_name
        FROM textbook_loans
        JOIN items ON textbook_loans.item_id = items.id
        LEFT JOIN borrowers ON textbook_loans.borrower_id = borrowers.id
        LEFT JOIN departments ON borrowers.department_id = departments.id
        LEFT JOIN students ON textbook_loans.student_id = students.id
        LEFT JOIN users issuer ON textbook_loans.issued_by = issuer.id
        LEFT JOIN users returner ON textbook_loans.returned_by = returner.id
        ${whereClause}
        ORDER BY CASE WHEN textbook_loans.status = 'OUT' THEN 0 ELSE 1 END, textbook_loans.issued_date DESC
        LIMIT 400
    `;

    db.all(query, params, (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.post('/api/textbooks/issue', requirePermission('textbooks:manage'), async (req, res) => {
    const itemId = parseInt(req.body?.item_id, 10);
    const borrowerId = parseInt(req.body?.borrower_id, 10) || null;
    const studentId = parseInt(req.body?.student_id, 10) || null;
    const qty = parseInt(req.body?.quantity, 10) || 1;

    if (!itemId || (!borrowerId && !studentId)) {
        return res.status(400).json({ error: 'Borrower and textbook are required' });
    }

    try {
        const item = await getAsync(
            `SELECT items.*, categories.name as category_name
             FROM items
             JOIN categories ON items.category_id = categories.id
             WHERE items.id = ? AND items.is_active = 1`,
            [itemId]
        );

        if (!item || item.category_name !== 'Textbooks') {
            return res.status(404).json({ error: 'Textbook not found' });
        }

        if (item.quantity < qty) {
            return res.status(400).json({ error: `Only ${item.quantity} copies available` });
        }

        const borrower = await resolveBorrowerForLoan({ borrowerId, studentId });
        if (!borrower) {
            return res.status(404).json({ error: 'Borrower not found' });
        }

        let linkedStudentId = studentId;
        if (!linkedStudentId && borrower.borrower_type === 'STUDENT' && borrower.code) {
            const student = await getAsync(
                `SELECT id FROM students WHERE admission_number = ? AND is_active = 1`,
                [borrower.code]
            );
            linkedStudentId = student?.id || null;
        }

        const issuedDate = new Date().toISOString();
        const expectedDate = req.body?.expected_return_date || new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

        await runAsync('BEGIN TRANSACTION');
        try {
            await runAsync(
                `INSERT INTO textbook_loans
                 (item_id, student_id, borrower_id, borrower_type, issued_by, quantity, term, academic_year, issued_date, expected_return_date, condition_on_issue, notes, status)
                 VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'OUT')`,
                [
                    itemId,
                    borrower.borrower_type === 'STUDENT' ? linkedStudentId : null,
                    borrower.id,
                    borrower.borrower_type,
                    req.user?.id || null,
                    qty,
                    req.body?.term || 'Term 1',
                    req.body?.academic_year || new Date().getFullYear(),
                    issuedDate,
                    expectedDate,
                    item.condition || 'Good',
                    req.body?.notes || ''
                ]
            );

            await runAsync('UPDATE items SET quantity = quantity - ? WHERE id = ?', [qty, itemId]);
            await runAsync(
                `INSERT INTO activity_logs (user_id, action, timestamp, details) VALUES (?,?,?,?)`,
                [
                    req.user?.id || null,
                    'TEXTBOOK_ISSUE',
                    issuedDate,
                    `Issued ${qty} copy/copies of ${item.name} to ${borrower.full_name} (${borrower.code || borrower.borrower_type})`
                ]
            );
            await runAsync('COMMIT');
            res.json({ success: true, message: `${item.name} issued to ${borrower.full_name}` });
        } catch (err) {
            try { await runAsync('ROLLBACK'); } catch {}
            res.status(500).json({ error: err.message });
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/textbooks/return', requirePermission('textbooks:manage'), (req, res) => {
    const { loan_id, condition_on_return, notes } = req.body;

    db.get(
        `SELECT textbook_loans.*, items.name as item_name
         FROM textbook_loans
         JOIN items ON textbook_loans.item_id = items.id
         WHERE textbook_loans.id = ? AND textbook_loans.status = 'OUT'`,
        [loan_id],
        (loanErr, loan) => {
            if (loanErr) return res.status(500).json({ error: loanErr.message });
            if (!loan) return res.status(404).json({ error: 'Active textbook loan not found' });

            const returnedDate = new Date().toISOString();

            db.serialize(() => {
                db.run('BEGIN TRANSACTION');
                db.run(
                    `UPDATE textbook_loans
                     SET status = 'RETURNED', returned_by = ?, returned_date = ?, condition_on_return = ?, notes = ?
                     WHERE id = ?`,
                    [
                        req.user?.id || null,
                        returnedDate,
                        condition_on_return || loan.condition_on_issue || 'Good',
                        notes || loan.notes || '',
                        loan_id
                    ],
                    (updateLoanErr) => {
                        if (updateLoanErr) {
                            db.run('ROLLBACK');
                            return res.status(500).json({ error: updateLoanErr.message });
                        }

                        db.run('UPDATE items SET quantity = quantity + ? WHERE id = ?', [loan.quantity, loan.item_id], (updateItemErr) => {
                            if (updateItemErr) {
                                db.run('ROLLBACK');
                                return res.status(500).json({ error: updateItemErr.message });
                            }

                            db.run(
                                `INSERT INTO activity_logs (user_id, action, timestamp, details) VALUES (?,?,?,?)`,
                                [
                                    req.user?.id || null,
                                    'TEXTBOOK_RETURN',
                                    returnedDate,
                                    `Returned ${loan.quantity} copy/copies of ${loan.item_name}`
                                ],
                                (logErr) => {
                                    if (logErr) {
                                        db.run('ROLLBACK');
                                        return res.status(500).json({ error: logErr.message });
                                    }

                                    db.run('COMMIT');
                                    res.json({ success: true, message: `${loan.item_name} returned successfully` });
                                }
                            );
                        });
                    }
                );
            });
        }
    );
});

// Items currently held by a specific user
app.get('/api/users/:id/items', requireSelfOrPermission('movement:view'), (req, res) => {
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
app.get('/api/active-borrows', requirePermission('movement:view'), (req, res) => {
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
app.post('/api/movement/issue', requirePermission('movement:manage'), (req, res) => {
    const { item_id, user_id, purpose, quantity } = req.body;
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
                    [req.user?.id || null, 'ISSUE', timestamp, `Issued ${item.name} to ${user.name}`]
                );

                db.run('COMMIT');
                res.json({ success: true, message: `${item.name} issued to ${user.name}` });
            });
        });
    });
});

// RETURN single transaction
app.post('/api/movement/return', requirePermission('movement:manage'), (req, res) => {
    const { transaction_id } = req.body;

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
                    [req.user?.id || null, 'RETURN', timestamp, `Returned ${tx.item_name}`]
                );
                db.run('COMMIT');
                res.json({ success: true, message: `${tx.item_name} returned successfully` });
            });
        });
});

// RETURN ALL items for a user
app.post('/api/movement/return-all', requirePermission('movement:manage'), (req, res) => {
    const { user_id } = req.body;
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
                    [req.user?.id || null, 'RETURN_ALL', timestamp, `Returned ${rows.length} items`]
                );
                db.run('COMMIT');
                res.json({ success: true, message: `${rows.length} item(s) returned successfully` });
            });
        }
    );
});

// TRANSFER
app.post('/api/movement/transfer', requirePermission('movement:manage'), (req, res) => {
    const { item_id, to_location_id, purpose } = req.body;
    db.get('SELECT * FROM items WHERE id=? AND is_active=1', [item_id], (err, item) => {
        if (err || !item) return res.status(404).json({ error: 'Item not found' });
        const timestamp = new Date().toISOString();
        db.serialize(() => {
            db.run('BEGIN TRANSACTION');
            db.run(
                `INSERT INTO transactions (item_id, user_id, user_role, from_location_id, to_location_id, timestamp, action_type, purpose, condition_status, status)
                 VALUES (?,?,?,?,?,?,?,?,?,?)`,
                [item_id, req.user?.id || null, req.user?.role || 'Transfer', item.location_id, to_location_id, timestamp, 'TRANSFER', purpose || 'Location change', item.condition, 'COMPLETED']
            );
            db.run('UPDATE items SET location_id=? WHERE id=?', [to_location_id, item_id]);
            db.run(
                `INSERT INTO activity_logs (user_id, action, timestamp, details) VALUES (?,?,?,?)`,
                [req.user?.id || null, 'TRANSFER', timestamp, `Transferred ${item.name}`]
            );
            db.run('COMMIT');
            res.json({ success: true, message: 'Item transferred' });
        });
    });
});

// Transaction logs
app.get('/api/transactions', requirePermission('movement:view'), (req, res) => {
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
app.get('/api/consumables', requirePermission('movement:manage'), (req, res) => {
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

app.post('/api/consumables/consume', requirePermission('movement:manage'), (req, res) => {
    const { item_id, quantity_consumed, purpose } = req.body;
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
                 VALUES (?,?,?,?,?,?,?,?,?)`,
                [item_id, req.user?.id || null, req.user?.role || 'STOREKEEPER', item.location_id, timestamp, 'CONSUME', purpose || 'Consumed', item.condition, 'COMPLETED']
            );
            db.run(
                `INSERT INTO activity_logs (user_id, action, timestamp, details) VALUES (?,?,?,?)`,
                [req.user?.id || null, 'CONSUME', timestamp, `Consumed ${qty} ${item.unit_type || 'unit(s)'} of ${item.name}`]
            );
            db.run('COMMIT');
            res.json({ success: true, new_quantity: item.quantity - qty });
        });
    });
});

// ── AUDITS ────────────────────────────────────────────────
app.get('/api/stock-counts', requirePermission('stock_count:view'), async (req, res) => {
    try {
        const rows = await allAsync(`
            SELECT stock_count_sessions.*, locations.name as location_name, users.name as counted_by_user_name,
                   (SELECT COUNT(*) FROM stock_count_lines scl WHERE scl.session_id = stock_count_sessions.id) as line_count,
                   (SELECT COUNT(*) FROM stock_count_lines scl2 WHERE scl2.session_id = stock_count_sessions.id AND scl2.variance != 0) as discrepancy_count
            FROM stock_count_sessions
            LEFT JOIN locations ON stock_count_sessions.location_id = locations.id
            LEFT JOIN users ON stock_count_sessions.counted_by = users.id
            ORDER BY stock_count_sessions.id DESC
            LIMIT 100
        `);
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/stock-counts/:id', requirePermission('stock_count:view'), async (req, res) => {
    try {
        const session = await getAsync(`
            SELECT stock_count_sessions.*, locations.name as location_name, users.name as counted_by_user_name
            FROM stock_count_sessions
            LEFT JOIN locations ON stock_count_sessions.location_id = locations.id
            LEFT JOIN users ON stock_count_sessions.counted_by = users.id
            WHERE stock_count_sessions.id = ?
        `, [req.params.id]);

        if (!session) return res.status(404).json({ error: 'Stock count session not found' });

        const lines = await allAsync(`
            SELECT stock_count_lines.*, items.asset_tag, items.serial_number, items.quantity as current_quantity
            FROM stock_count_lines
            LEFT JOIN items ON stock_count_lines.item_id = items.id
            WHERE stock_count_lines.session_id = ?
            ORDER BY stock_count_lines.item_name_snapshot ASC
        `, [req.params.id]);

        res.json({ ...session, lines });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/stock-counts', requirePermission('stock_count:create'), async (req, res) => {
    const { location_id, counted_by_name, device_label, count_date, notes, lines } = req.body;
    const cleanLines = Array.isArray(lines)
        ? lines.filter((line) => line.item_id && Number.isFinite(Number(line.counted_quantity)))
        : [];

    if (!location_id || cleanLines.length === 0) {
        return res.status(400).json({ error: 'Location and at least one counted item are required' });
    }

    try {
        await runAsync('BEGIN TRANSACTION');
        const createdAt = new Date().toISOString();
        const created = await runAsync(
            `INSERT INTO stock_count_sessions (location_id, counted_by, counted_by_name, device_label, count_date, notes, status, created_at)
             VALUES (?,?,?,?,?,?,?,?)`,
            [
                location_id,
                req.user?.id || null,
                String(counted_by_name || '').trim(),
                String(device_label || '').trim(),
                count_date || createdAt.split('T')[0],
                String(notes || '').trim(),
                'COMPLETED',
                createdAt
            ]
        );

        const countNo = buildDocumentNumber('CNT', created.lastID);
        await runAsync('UPDATE stock_count_sessions SET count_no = ? WHERE id = ?', [countNo, created.lastID]);

        for (const line of cleanLines) {
            const item = await getAsync(
                'SELECT id, name, quantity, unit_type FROM items WHERE id = ? AND is_active = 1',
                [line.item_id]
            );
            if (!item) continue;

            const countedQty = Math.max(0, parseInt(line.counted_quantity, 10) || 0);
            const expectedQty = parseInt(item.quantity, 10) || 0;
            const variance = countedQty - expectedQty;

            await runAsync(
                `INSERT INTO stock_count_lines
                 (session_id, item_id, item_name_snapshot, unit_type_snapshot, expected_quantity, counted_quantity, variance, note)
                 VALUES (?,?,?,?,?,?,?,?)`,
                [
                    created.lastID,
                    item.id,
                    item.name,
                    item.unit_type || 'pcs',
                    expectedQty,
                    countedQty,
                    variance,
                    String(line.note || '').trim()
                ]
            );
        }

        await runAsync(
            `INSERT INTO activity_logs (user_id, action, timestamp, details) VALUES (?,?,?,?)`,
            [
                req.user?.id || null,
                'STOCK_COUNT',
                createdAt,
                `Recorded stock count ${countNo} with ${cleanLines.length} line(s)`
            ]
        );
        await runAsync('COMMIT');
        res.json({ id: created.lastID, count_no: countNo, message: 'Stock count saved' });
    } catch (err) {
        try { await runAsync('ROLLBACK'); } catch {}
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/audits', requirePermission('audits:view'), (req, res) => {
    const q = `
        SELECT audits.*, users.name as auditor_name,
               (SELECT COUNT(*) FROM audit_discrepancies ad WHERE ad.audit_id = audits.id AND ad.status = 'OPEN') as open_discrepancies,
               (SELECT COUNT(*) FROM audit_discrepancies ad2 WHERE ad2.audit_id = audits.id) as discrepancy_count
        FROM audits
        LEFT JOIN users ON audits.conducted_by = users.id
        ORDER BY audits.id DESC
    `;
    db.all(q, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.post('/api/audits', requirePermission('audits:create'), (req, res) => {
    const { term, date, discrepancies } = req.body;
    db.serialize(() => {
        db.run('BEGIN TRANSACTION');
        db.run("INSERT INTO audits (term, date, conducted_by, status) VALUES (?,?,?,'COMPLETED')",
            [term, date, req.user?.id || null], function(err) {
                if (err) { db.run('ROLLBACK'); return res.status(500).json({ error: err.message }); }
                const audit_id = this.lastID;
                (discrepancies || []).forEach(d => {
                    const expected = parseInt(d.expected, 10) || 0;
                    const found = parseInt(d.found, 10) || 0;
                    const variance = found - expected;
                    const discrepancyType = d.status || (variance < 0 ? 'Missing' : variance > 0 ? 'Excess' : 'OK');

                    if (variance !== 0 || discrepancyType !== 'OK') {
                        db.run(
                            `INSERT INTO audit_discrepancies
                             (audit_id, item_id, item_name_snapshot, expected_quantity, found_quantity, variance, discrepancy_type, note, status)
                             VALUES (?,?,?,?,?,?,?,?, 'OPEN')`,
                            [
                                audit_id,
                                d.item_id,
                                d.item_name,
                                expected,
                                found,
                                variance,
                                discrepancyType,
                                d.note || ''
                            ]
                        );
                    }
                    db.run(
                        `INSERT INTO activity_logs (user_id, action, timestamp, details) VALUES (?,?,?,?)`,
                        [req.user?.id || null, 'AUDIT_DISCREPANCY', new Date().toISOString(),
                         `Audit #${audit_id}: ${d.item_name} — Expected ${d.expected}, Found ${d.found}. ${d.note || ''}`]
                    );
                    if (d.update_stock) db.run('UPDATE items SET quantity=? WHERE id=?', [found, d.item_id]);
                });
                db.run('COMMIT');
                res.json({ id: audit_id, message: 'Audit recorded' });
            });
    });
});

// ── ACTIVITY LOG ──────────────────────────────────────────
app.get('/api/audit-discrepancies', requireAnyPermission(['assets:view', 'audits:view']), async (req, res) => {
    const { status = 'OPEN' } = req.query;

    try {
        const filters = [];
        const params = [];
        if (status !== 'ALL') {
            filters.push('audit_discrepancies.status = ?');
            params.push(status);
        }

        const whereClause = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
        const rows = await allAsync(`
            SELECT audit_discrepancies.*, audits.term, audits.date as audit_date,
                   items.name as item_name, items.track_as_asset, items.asset_tag, items.asset_status,
                   resolver.name as resolved_by_name
            FROM audit_discrepancies
            LEFT JOIN audits ON audit_discrepancies.audit_id = audits.id
            LEFT JOIN items ON audit_discrepancies.item_id = items.id
            LEFT JOIN users resolver ON audit_discrepancies.resolved_by = resolver.id
            ${whereClause}
            ORDER BY
                CASE WHEN audit_discrepancies.status = 'OPEN' THEN 0 ELSE 1 END,
                audits.date DESC,
                audit_discrepancies.id DESC
        `, params);
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/audit-discrepancies/:id/resolve', requirePermission('audit_discrepancy:resolve'), async (req, res) => {
    const {
        resolution_action,
        resolution_note,
        update_stock,
        new_quantity,
        condition_after,
        asset_status_after
    } = req.body;

    if (!resolution_action) {
        return res.status(400).json({ error: 'Resolution action is required' });
    }

    try {
        const discrepancy = await getAsync(`
            SELECT audit_discrepancies.*, items.name as item_name, items.quantity, items.condition, items.asset_status, items.location_id, items.track_as_asset
            FROM audit_discrepancies
            LEFT JOIN items ON audit_discrepancies.item_id = items.id
            WHERE audit_discrepancies.id = ?
        `, [req.params.id]);

        if (!discrepancy) return res.status(404).json({ error: 'Audit discrepancy not found' });
        if (discrepancy.status === 'RESOLVED') return res.status(400).json({ error: 'This discrepancy is already resolved' });

        const resolvedAt = new Date().toISOString();
        const quantityToSave = update_stock ? Math.max(0, parseInt(new_quantity, 10) || 0) : discrepancy.quantity;
        const nextCondition = condition_after || discrepancy.condition || 'Good';
        const nextAssetStatus = asset_status_after || discrepancy.asset_status || 'ACTIVE';

        await runAsync('BEGIN TRANSACTION');
        if (discrepancy.item_id) {
            await runAsync(
                `UPDATE items
                 SET quantity = ?, condition = ?, asset_status = ?, track_as_asset = CASE WHEN track_as_asset = 1 OR ? != '' THEN 1 ELSE track_as_asset END
                 WHERE id = ?`,
                [quantityToSave, nextCondition, nextAssetStatus, nextAssetStatus, discrepancy.item_id]
            );

            if (discrepancy.track_as_asset || asset_status_after || condition_after) {
                await runAsync(
                    `INSERT INTO asset_events (item_id, event_type, status_after, condition_after, location_id, reference_no, event_date, reported_by, note)
                     VALUES (?,?,?,?,?,?,?,?,?)`,
                    [
                        discrepancy.item_id,
                        'AUDIT_RESOLUTION',
                        nextAssetStatus,
                        nextCondition,
                        discrepancy.location_id || null,
                        `AUD-${discrepancy.audit_id}`,
                        resolvedAt,
                        req.user?.id || null,
                        `${resolution_action}: ${String(resolution_note || '').trim()}`
                    ]
                );
            }
        }

        await runAsync(
            `UPDATE audit_discrepancies
             SET status = 'RESOLVED', resolution_action = ?, resolution_note = ?, resolved_by = ?, resolved_at = ?
             WHERE id = ?`,
            [resolution_action, String(resolution_note || '').trim(), req.user?.id || null, resolvedAt, req.params.id]
        );
        await runAsync(
            `INSERT INTO activity_logs (user_id, action, timestamp, details) VALUES (?,?,?,?)`,
            [
                req.user?.id || null,
                'AUDIT_RESOLVE',
                resolvedAt,
                `Resolved audit discrepancy for ${discrepancy.item_name || discrepancy.item_name_snapshot} using ${resolution_action}`
            ]
        );
        await runAsync('COMMIT');
        res.json({ message: 'Audit discrepancy resolved' });
    } catch (err) {
        try { await runAsync('ROLLBACK'); } catch {}
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/activity', requirePermission('activity:view'), (req, res) => {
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
app.get('/api/dashboard/stats', requirePermission('dashboard:view'), (req, res) => {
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

if (fs.existsSync(CLIENT_DIST_DIR)) {
    app.use(express.static(CLIENT_DIST_DIR));

    app.get(/^\/(?!api(?:\/|$)).*/, (req, res) => {
        res.sendFile(path.join(CLIENT_DIST_DIR, 'index.html'));
    });
}

app.listen(PORT, () => {
    console.log(`✅ St. Clare's IMS server running on port ${PORT}`);
    pruneAuthSessions();
    ensureAutomaticBackup();
    ensureLibraryCatalogReady().catch((err) => {
        console.error('Could not sync legacy textbook catalog to library engine', err.message);
    });
    setInterval(() => {
        ensureAutomaticBackup();
    }, AUTO_BACKUP_INTERVAL_MS);
    setInterval(() => {
        pruneAuthSessions();
    }, 60 * 60 * 1000);
});
