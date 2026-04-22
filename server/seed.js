const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const bcrypt = require('bcryptjs');

const dbPath = path.join(__dirname, 'database.sqlite');
const db = new sqlite3.Database(dbPath);

console.log('Seeding database with MORE sample data...');

db.serialize(() => {
    db.run("PRAGMA foreign_keys = ON");

    // 1. Add extra users
    const hashPrincipal = bcrypt.hashSync('password123', 10);
    const hashKitchen = bcrypt.hashSync('password123', 10);
    const hashSports = bcrypt.hashSync('password123', 10);

    db.run("INSERT OR IGNORE INTO users (id, username, password_hash, role_id, name) VALUES (5, 'sarah.principal', ?, 1, 'Sarah Wanjiku (Principal)')", [hashPrincipal]);
    db.run("INSERT OR IGNORE INTO users (id, username, password_hash, role_id, name) VALUES (6, 'peter.kitchen', ?, 2, 'Peter Chef (Kitchen Head)')", [hashKitchen]);
    db.run("INSERT OR IGNORE INTO users (id, username, password_hash, role_id, name) VALUES (7, 'david.sports', ?, 3, 'David Kipchoge (Sports Master)')", [hashSports]);

    // 2. Add extra suppliers
    db.run("INSERT OR IGNORE INTO suppliers (id, name, contact) VALUES (4, 'Furniture World Ltd', '0711122233')");
    db.run("INSERT OR IGNORE INTO suppliers (id, name, contact) VALUES (5, 'Mombasa Stationers', '0744555666')");
    db.run("INSERT OR IGNORE INTO suppliers (id, name, contact) VALUES (6, 'Champion Sports Gear', '0788999000')");

    // 3. Add a ton of sample items
    const items = [
        // Lab Equipment
        { name: 'Bunsen Burners', category_id: 2, sub_category: 'Chemistry', quantity: 40, unit_type: 'pcs', condition: 'Fair', purchase_date: '2021-04-10', supplier_id: 2, location_id: 6, min_stock_level: 10, value: 1200 },
        { name: 'Test Tubes', category_id: 2, sub_category: 'Chemistry', quantity: 500, unit_type: 'pcs', condition: 'Good', purchase_date: '2024-01-15', supplier_id: 2, location_id: 6, min_stock_level: 50, value: 50 },
        { name: 'Voltmeters', category_id: 2, sub_category: 'Physics', quantity: 25, unit_type: 'pcs', condition: 'New', purchase_date: '2023-11-05', supplier_id: 2, location_id: 5, min_stock_level: 5, value: 2500 },
        { name: 'Ammeters', category_id: 2, sub_category: 'Physics', quantity: 25, unit_type: 'pcs', condition: 'New', purchase_date: '2023-11-05', supplier_id: 2, location_id: 5, min_stock_level: 5, value: 2500 },
        
        // Electronics
        { name: 'Desktop Computers', category_id: 3, sub_category: 'Computers', quantity: 45, unit_type: 'pcs', condition: 'Good', purchase_date: '2020-08-20', supplier_id: 3, location_id: 10, min_stock_level: 5, value: 45000 },
        { name: 'Printers (LaserJet)', category_id: 3, sub_category: 'Office Equipment', quantity: 4, unit_type: 'pcs', condition: 'Good', purchase_date: '2022-03-12', supplier_id: 3, location_id: 1, min_stock_level: 1, value: 35000 },
        { name: 'PA System', category_id: 3, sub_category: 'Audio', quantity: 1, unit_type: 'set', condition: 'Good', purchase_date: '2019-10-10', supplier_id: 3, location_id: 1, min_stock_level: 1, value: 120000 },

        // Furniture
        { name: 'Staff Desks', category_id: 4, sub_category: 'Administration', quantity: 30, unit_type: 'pcs', condition: 'Good', purchase_date: '2021-02-10', supplier_id: 4, location_id: 2, min_stock_level: 2, value: 15000 },
        { name: 'Library Shelves', category_id: 4, sub_category: 'Library', quantity: 15, unit_type: 'pcs', condition: 'Good', purchase_date: '2018-05-15', supplier_id: 4, location_id: 10, min_stock_level: 1, value: 25000 },
        { name: 'Dining Tables', category_id: 4, sub_category: 'Dining', quantity: 50, unit_type: 'pcs', condition: 'Fair', purchase_date: '2020-01-20', supplier_id: 4, location_id: 8, min_stock_level: 5, value: 8500 },
        
        // Textbooks
        { name: 'KLB Mathematics Form 1', category_id: 5, sub_category: 'Mathematics', quantity: 200, unit_type: 'pcs', condition: 'Good', purchase_date: '2023-01-05', supplier_id: 5, location_id: 10, min_stock_level: 20, value: 850 },
        { name: 'KLB Chemistry Form 2', category_id: 5, sub_category: 'Chemistry', quantity: 180, unit_type: 'pcs', condition: 'Fair', purchase_date: '2022-01-10', supplier_id: 5, location_id: 10, min_stock_level: 20, value: 750 },
        { name: 'English Dictionary (Oxford)', category_id: 5, sub_category: 'Languages', quantity: 50, unit_type: 'pcs', condition: 'Good', purchase_date: '2021-03-15', supplier_id: 5, location_id: 10, min_stock_level: 10, value: 1500 },

        // Cleaning Supplies
        { name: 'Floor Disinfectant (5L)', category_id: 6, sub_category: 'Detergents', quantity: 15, unit_type: 'gallons', condition: 'New', purchase_date: '2024-03-01', supplier_id: 1, location_id: 15, min_stock_level: 5, value: 800 },
        { name: 'Mops with handles', category_id: 6, sub_category: 'Tools', quantity: 30, unit_type: 'pcs', condition: 'Good', purchase_date: '2024-02-15', supplier_id: 1, location_id: 15, min_stock_level: 10, value: 450 },

        // Kitchen Consumables
        { name: 'Maize Flour (Bales)', category_id: 7, sub_category: 'Foodstuffs', quantity: 45, unit_type: 'bales', condition: 'New', purchase_date: '2024-04-01', supplier_id: 1, location_id: 9, min_stock_level: 10, value: 2400 },
        { name: 'Cooking Oil (20L)', category_id: 7, sub_category: 'Foodstuffs', quantity: 12, unit_type: 'jerricans', condition: 'New', purchase_date: '2024-04-01', supplier_id: 1, location_id: 9, min_stock_level: 5, value: 4500 },
        { name: 'Sugar (50kg)', category_id: 7, sub_category: 'Foodstuffs', quantity: 8, unit_type: 'bags', condition: 'New', purchase_date: '2024-04-01', supplier_id: 1, location_id: 9, min_stock_level: 3, value: 7500 },

        // Sports Gear
        { name: 'Volleyballs', category_id: 8, sub_category: 'Outdoor Games', quantity: 8, unit_type: 'pcs', condition: 'Good', purchase_date: '2023-09-12', supplier_id: 6, location_id: 16, min_stock_level: 3, value: 2000 },
        { name: 'Basketballs', category_id: 8, sub_category: 'Outdoor Games', quantity: 5, unit_type: 'pcs', condition: 'Fair', purchase_date: '2022-05-10', supplier_id: 6, location_id: 16, min_stock_level: 2, value: 3500 },
        { name: 'Athletics Cones', category_id: 8, sub_category: 'Training', quantity: 50, unit_type: 'pcs', condition: 'Good', purchase_date: '2023-01-15', supplier_id: 6, location_id: 16, min_stock_level: 10, value: 150 }
    ];

    const insertItem = db.prepare(`INSERT INTO items (name, category_id, sub_category, quantity, unit_type, condition, purchase_date, supplier_id, location_id, min_stock_level, value, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`);
    
    items.forEach(item => {
        insertItem.run(item.name, item.category_id, item.sub_category, item.quantity, item.unit_type, item.condition, item.purchase_date, item.supplier_id, item.location_id, item.min_stock_level, item.value);
    });
    insertItem.finalize();

    // 4. Add more transactions
    const timestamp = new Date().toISOString();
    const pastTimestamp1 = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    const pastTimestamp2 = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
    const pastTimestamp3 = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
    const futureTimestamp1 = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();

    // ISSUE: David borrows 5 Basketballs
    db.run(`INSERT INTO transactions (item_id, user_id, user_role, from_location_id, to_location_id, timestamp, action_type, purpose, condition_status, expected_return_date, status)
            VALUES ((SELECT id FROM items WHERE name='Basketballs' LIMIT 1), 7, 'Sports Master', 16, NULL, ?, 'ISSUE', 'Inter-house tournament', 'Fair', ?, 'BORROWED')`, 
            [pastTimestamp1, futureTimestamp1]);

    // TRANSFER: Peter moves 2 bags of Sugar to Kitchen
    db.run(`INSERT INTO transactions (item_id, user_id, user_role, from_location_id, to_location_id, timestamp, action_type, purpose, condition_status, status)
            VALUES ((SELECT id FROM items WHERE name='Sugar (50kg)' LIMIT 1), 6, 'Kitchen Head', 9, 8, ?, 'TRANSFER', 'Weekly kitchen supplies', 'New', 'COMPLETED')`, 
            [pastTimestamp2]);

    // CONSUME: Consumed printing paper
    db.run(`INSERT INTO transactions (item_id, user_id, user_role, from_location_id, to_location_id, timestamp, action_type, purpose, condition_status, status)
            VALUES ((SELECT id FROM items WHERE name='A4 Printing Paper' LIMIT 1), 1, 'System Administrator', 1, NULL, ?, 'CONSUME', 'End of term exams printing', 'New', 'COMPLETED')`, 
            [pastTimestamp3]);

    console.log('MORE sample data seeded successfully.');
});

db.close();
