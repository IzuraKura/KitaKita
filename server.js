const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const bcrypt = require('bcryptjs');

const app = express();
const PORT = 3000;

// Middleware
app.use(express.json());
app.use(cors());
app.use(express.static('frontend'));

// Connect to SQLite database file
const db = new sqlite3.Database('./kitakita.db', (err) => {
    if (err) {
        console.error('Error opening database', err.message);
    } else {
        console.log('Connected to the SQLite database.');
        createTables();
    }
});

// Seed default admin account if no users exist yet
async function seedDefaultAdmin() {
    const defaultAdminUser = process.env.DEFAULT_ADMIN_USER || 'admin';
    const defaultAdminPass = process.env.DEFAULT_ADMIN_PASS || 'admin123';

    db.get(`SELECT COUNT(*) AS count FROM users`, [], async (err, row) => {
        if (err) {
            console.error('Error checking users table for seed:', err.message);
            return;
        }
        if (row && row.count === 0) {
            try {
                const hashedPassword = await bcrypt.hash(defaultAdminPass, 10);
                db.run(
                    `INSERT OR IGNORE INTO users (id, full_name, username, password, role, balance)
                     VALUES (?, ?, ?, ?, ?, ?)`,
                    ['admin-default', 'Store Admin', defaultAdminUser, hashedPassword, 'admin', 0],
                    (insertErr) => {
                        if (insertErr) {
                            console.error('Error seeding default admin:', insertErr.message);
                        } else {
                            console.log(`Default admin seeded -> username: "${defaultAdminUser}" (change via Settings later)`);
                        }
                    }
                );
            } catch (hashErr) {
                console.error('Error hashing default admin password:', hashErr.message);
            }
        }
    });
}

// Create Tables with proper relationships
function createTables() {
    db.serialize(() => {
        db.run(`CREATE TABLE IF NOT EXISTS inventory (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            category TEXT,
            price REAL,
            cost REAL,
            stock INTEGER,
            trackStock INTEGER
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS category_limits (
            category TEXT PRIMARY KEY,
            max_capacity INTEGER NOT NULL DEFAULT 100
        )`, (err) => {
            if (err) {
                console.error('Error creating category_limits table:', err.message);
            } else {
                db.run(
                    `INSERT OR IGNORE INTO category_limits (category, max_capacity) VALUES ('default', 100)`,
                    (seedErr) => {
                        if (seedErr) console.error('Error seeding default category limit:', seedErr.message);
                    }
                );
            }
        });

        db.run(`CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            full_name TEXT NOT NULL,
            username TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL,
            role TEXT DEFAULT 'customer',
            balance REAL DEFAULT 0
        )`, (err) => {
            if (err) {
                console.error('Error creating users table:', err.message);
            } else {
                seedDefaultAdmin();
            }
        });

        db.run(`CREATE TABLE IF NOT EXISTS sales (
            id TEXT PRIMARY KEY,
            timestamp TEXT,
            revenue REAL,
            profit REAL,
            userId TEXT,
            items TEXT,
            FOREIGN KEY(userId) REFERENCES users(id)
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS daily_history (
            dayNumber INTEGER PRIMARY KEY,
            date TEXT,
            totalSalesCount INTEGER,
            revenue REAL,
            profit REAL
        )`);
    });
}

// Generate next sequential KK-XXXX ID
function getNextAccountId(callback) {
    db.all(`SELECT id FROM users WHERE id GLOB 'KK-[0-9]*'`, [], (err, rows) => {
        if (err) return callback(err);

        let maxNum = 0;
        for (const row of rows || []) {
            const match = /^KK-(\d+)$/.exec(String(row.id || '').trim());
            if (match) {
                const num = Number.parseInt(match[1], 10);
                if (Number.isFinite(num) && num > maxNum) {
                    maxNum = num;
                }
            }
        }

        const nextId = `KK-${String(maxNum + 1).padStart(4, '0')}`;
        callback(null, nextId);
    });
}

// ==========================================
// 1. INVENTORY API ROUTES
// ==========================================

app.get('/api/inventory', (req, res) => {
    const sql = `SELECT * FROM inventory ORDER BY name ASC`;
    db.all(sql, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: "success", data: rows });
    });
});

app.post('/api/inventory', (req, res) => {
    const { id, name, category, price, cost, stock, trackStock } = req.body;
    const sql = `INSERT INTO inventory (id, name, category, price, cost, stock, trackStock) 
                 VALUES (?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT(id) DO UPDATE SET 
                 name=excluded.name, 
                 category=excluded.category, 
                 price=excluded.price, 
                 cost=excluded.cost, 
                 stock=excluded.stock, 
                 trackStock=excluded.trackStock`;
    const params = [id, name, category, price, cost, stock, trackStock ? 1 : 0];

    db.run(sql, params, function (err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: "success", id: id });
    });
});

// Delete an inventory item
app.delete('/api/inventory/:id', (req, res) => {
    const { id } = req.params;
    const sql = `DELETE FROM inventory WHERE id = ?`;
    
    db.run(sql, [id], function (err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: "success" });
    });
});

// Get all category storage limits
app.get('/api/category-limits', (req, res) => {
    db.all('SELECT category, max_capacity FROM category_limits', [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });

        const limits = { default: 100 };
        for (const row of rows || []) {
            limits[row.category] = Number(row.max_capacity) || 100;
        }
        res.json({ message: "success", data: limits });
    });
});

// Save or update category storage limits
app.post('/api/category-limits', (req, res) => {
    const incoming = req.body;
    if (!incoming || typeof incoming !== 'object') {
        return res.status(400).json({ error: "Invalid limits payload." });
    }

    const entries = Object.entries(incoming).filter(([cat, val]) => {
        const num = Number(val);
        return typeof cat === 'string' && cat.trim().length > 0 && Number.isInteger(num) && num > 0 && num <= 99999;
    });

    if (entries.length === 0) {
        return res.status(400).json({ error: "No valid limits provided." });
    }

    db.serialize(() => {
        db.run('BEGIN TRANSACTION');
        const stmt = db.prepare(`
            INSERT INTO category_limits (category, max_capacity)
            VALUES (?, ?)
            ON CONFLICT(category) DO UPDATE SET max_capacity = excluded.max_capacity
        `);

        for (const [cat, val] of entries) {
            stmt.run(cat.trim(), Number(val));
        }

        stmt.finalize((finalizeErr) => {
            if (finalizeErr) {
                db.run('ROLLBACK');
                return res.status(500).json({ error: finalizeErr.message });
            }

            db.run('COMMIT', (commitErr) => {
                if (commitErr) {
                    return res.status(500).json({ error: commitErr.message });
                }
                res.json({ message: "success" });
            });
        });
    });
});

// ==========================================
// 2. AUTH & USER ACCOUNTS API ROUTES
// ==========================================

// Get all users (for admin management)
app.get('/api/users', (req, res) => {
    const sql = `SELECT id, full_name, username, role, balance FROM users ORDER BY id ASC`;
    db.all(sql, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: "success", data: rows });
    });
});

// Register a new customer account with sequential KK-XXXX ID, zero balance, and [lastname]123 fallback password
app.post('/api/register', (req, res) => {
    const { first_name, middle_name, last_name, full_name, password, role } = req.body;

    const cleanFirst = String(first_name || '').trim();
    const cleanMiddle = String(middle_name || '').trim();
    const cleanLast = String(last_name || '').trim();

    const assembledName = [cleanFirst, cleanMiddle, cleanLast].filter(Boolean).join(' ');
    const finalFullName = String(full_name || assembledName || '').trim();
    const surnameForPassword = (
        cleanLast ||
        finalFullName.split(/\s+/).filter(Boolean).pop() ||
        'user'
    )
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '');

    if (!finalFullName) {
        return res.status(400).json({ error: "Name is required." });
    }

    const rawPassword = typeof password === 'string' ? password.trim() : '';
    const finalPassword = rawPassword.length > 0 ? rawPassword : `${surnameForPassword}123`;
    const accountRole = role === 'admin' ? 'admin' : 'customer';

    getNextAccountId(async (idErr, nextId) => {
        if (idErr) {
            return res.status(500).json({ error: "Failed to generate account ID." });
        }

        try {
            const hashedPassword = await bcrypt.hash(finalPassword, 10);
            const internalKey = nextId;
            const sql = `INSERT INTO users (id, full_name, username, password, role, balance) 
                         VALUES (?, ?, ?, ?, ?, ?)`;
            const params = [nextId, finalFullName, internalKey, hashedPassword, accountRole, 0];

            db.run(sql, params, function (err) {
                if (err) {
                    return res.status(400).json({ error: "Could not create account." });
                }
                res.json({
                    message: "success",
                    id: nextId,
                    full_name: finalFullName,
                    balance: 0,
                    usedDefaultPassword: rawPassword.length === 0
                });
            });
        } catch (e) {
            res.status(500).json({ error: "Server error hashing password." });
        }
    });
});

// User Login Route (supports full_name, account ID like KK-0001, or username)
app.post('/api/login', (req, res) => {
    const { username, identifier, password } = req.body;
    const loginInput = String(identifier ?? username ?? '').trim();

    if (!loginInput || typeof password !== 'string') {
        return res.status(401).json({ error: "Invalid credentials." });
    }

    const sql = `
        SELECT * FROM users
        WHERE LOWER(username) = LOWER(?)
           OR LOWER(id) = LOWER(?)
           OR LOWER(full_name) = LOWER(?)
        LIMIT 1
    `;

    db.get(sql, [loginInput, loginInput, loginInput], async (err, user) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!user) return res.status(401).json({ error: "Invalid name/ID or password." });

        const isPasswordValid = await bcrypt.compare(password, user.password);
        if (!isPasswordValid) return res.status(401).json({ error: "Invalid name/ID or password." });

        res.json({
            message: "success",
            user: {
                id: user.id,
                full_name: user.full_name,
                username: user.username,
                role: user.role,
                balance: user.balance
            }
        });
    });
});

// Reset a user's password (hashes new password with bcrypt)
app.post('/api/users/:id/reset-password', async (req, res) => {
    const { id } = req.params;
    const newPassword = String(req.body?.password || '').trim();

    if (!newPassword || newPassword.length < 4) {
        return res.status(400).json({ error: "Password must be at least 4 characters." });
    }

    try {
        const hashedPassword = await bcrypt.hash(newPassword, 10);
        const sql = `UPDATE users SET password = ? WHERE id = ?`;

        db.run(sql, [hashedPassword, id], function (err) {
            if (err) return res.status(500).json({ error: err.message });
            if (this.changes === 0) {
                return res.status(404).json({ error: "Account not found." });
            }
            res.json({ message: "success", id: id });
        });
    } catch (err) {
        res.status(500).json({ error: "Server error hashing password." });
    }
});

// Update user tab balance (Utang adjustment / payment)
app.post('/api/users/balance', (req, res) => {
    const { id, balance } = req.body;
    const sql = `UPDATE users SET balance = ? WHERE id = ?`;
    
    db.run(sql, [balance, id], function (err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: "success" });
    });
});

// Delete a user account
app.delete('/api/users/:id', (req, res) => {
    const { id } = req.params;
    const sql = `DELETE FROM users WHERE id = ?`;
    db.run(sql, [id], function (err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: "success" });
    });
});

// Get purchase history for a specific user (for the Customer Portal)
app.get('/api/users/:id/sales', (req, res) => {
    const { id } = req.params;
    const sql = `SELECT * FROM sales WHERE userId = ? ORDER BY timestamp DESC`;
    db.all(sql, [id], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: "success", data: rows });
    });
});

// ==========================================
// 3. SALES & ANALYTICS API ROUTES
// ==========================================

app.get('/api/sales', (req, res) => {
    const sql = `SELECT * FROM sales ORDER BY timestamp DESC`;
    db.all(sql, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: "success", data: rows });
    });
});

app.post('/api/sales', (req, res) => {
    const { id, timestamp, revenue, profit, userId, items } = req.body;
    const sql = `INSERT INTO sales (id, timestamp, revenue, profit, userId, items) 
                 VALUES (?, ?, ?, ?, ?, ?)`;
    const params = [id, timestamp, revenue, profit, userId || null, JSON.stringify(items)];

    db.run(sql, params, function (err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: "success", id: id });
    });
});

// ==========================================
// 4. DAILY HISTORY & END-OF-DAY API ROUTES
// ==========================================

app.get('/api/daily-history', (req, res) => {
    const sql = `SELECT * FROM daily_history ORDER BY dayNumber ASC`;
    db.all(sql, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: "success", data: rows });
    });
});

app.post('/api/daily-history', (req, res) => {
    const { dayNumber, date, totalSalesCount, revenue, profit } = req.body;
    const sql = `INSERT INTO daily_history (dayNumber, date, totalSalesCount, revenue, profit) VALUES (?, ?, ?, ?, ?)`;
    db.run(sql, [dayNumber, date, totalSalesCount, revenue, profit], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: "success" });
    });
});

// Clear active shift sales upon End-Of-Day
app.delete('/api/sales/clear', (req, res) => {
    const sql = `DELETE FROM sales`;
    db.run(sql, [], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: "success" });
    });
});

// ==========================================
// TEST ROUTE & START SERVER
// ==========================================
app.get('/', (req, res) => {
    res.json({ message: "KitaKita Backend is running live with SQLite & Auth!" });
});

app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});