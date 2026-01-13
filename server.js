require('dotenv').config()
const express = require('express')
const path = require('path')
const fs = require('fs')
const sqlite3 = require('sqlite3').verbose()
const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
const multer = require('multer')

const app = express()
const PORT = process.env.PORT || 3000
const JWT_SECRET = process.env.JWT_SECRET
if (!JWT_SECRET) throw new Error('Missing JWT_SECRET in environment (.env)')

app.disable('x-powered-by')
app.use(express.urlencoded({ extended: true }))

// Allow larger JSON payloads for image base64 uploads
app.use(express.json({ limit: '10mb' }))

// --- Auth helpers ---
function requireAuth(req, res, next){
  const auth = req.headers.authorization
  if (!auth || !auth.startsWith('Bearer ')) return res.status(401).json({ error: 'Missing token' })
  const token = auth.split(' ')[1]
  let payload
  try { payload = jwt.verify(token, JWT_SECRET) } catch(e){ return res.status(401).json({ error: 'Invalid or expired token' }) }
  // attach user id for downstream handlers
  req.userId = payload.id
  next()
}

function requireAdmin(req, res, next){
  // first ensure authenticated
  requireAuth(req, res, () => {
    db.get('SELECT is_admin FROM users WHERE id = ?', [req.userId], (err, row) => {
      if (err) return res.status(500).json({ error: 'DB error' })
      if (!row || row.is_admin !== 1) return res.status(403).json({ error: 'Forbidden' })
      next()
    })
  })
}

// Block access to sensitive files when serving static assets
app.use((req, res, next) => {
  const p = req.path || ''
  if (p === '/.env' || p.endsWith('.sqlite') || p.endsWith('.db')) return res.status(404).end()
  if (p.startsWith('/data') && !p.startsWith('/data/uploads/')) return res.status(404).end()
  if (p === '/server.js' || p === '/package.json' || p === '/package-lock.json') return res.status(404).end()
  if (p.startsWith('/scripts/') && p !== '/scripts/main.js') return res.status(404).end()
  next()
})

// Serve static files (site pages, styles, scripts)
app.use(express.static(path.join(__dirname)))

// Ensure data directory exists
const dataDir = path.join(__dirname, 'data')
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir)
const uploadsDir = path.join(dataDir, 'uploads')
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir)

const uploadStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase()
    const name = Date.now() + '-' + Math.round(Math.random() * 1e9)
    cb(null, name + ext)
  }
})
const upload = multer({
  storage: uploadStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase()
    const allowedExts = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif'])
    if (!file.mimetype || !file.mimetype.startsWith('image/')) return cb(new Error('Only image uploads are allowed'))
    if (!allowedExts.has(ext)) return cb(new Error('Unsupported image type'))
    cb(null, true)
  }
})
function maybeUploadImage(req, res, next){
  const type = req.headers['content-type'] || ''
  if (!type.startsWith('multipart/form-data')) return next()
  upload.single('image_file')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message || 'Upload error' })
    next()
  })
}

// Simple in-memory rate limiter (per IP)
const rateBuckets = new Map()
function rateLimitHit(key, limit, windowMs){
  const now = Date.now()
  const entry = rateBuckets.get(key)
  if (!entry || (now - entry.start) > windowMs){
    rateBuckets.set(key, { start: now, count: 1 })
    return true
  }
  entry.count += 1
  rateBuckets.set(key, entry)
  return entry.count <= limit
}

function isValidEmail(email){
  return typeof email === 'string' && /\S+@\S+\.\S+/.test(email)
}

const dbFile = path.join(dataDir, 'database.sqlite')
const db = new sqlite3.Database(dbFile)

// Initialize DB and create a sample user if none exist
db.serialize(() => {
  db.run(
    `CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      name TEXT,
      is_admin INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`
  )

  // Product catalog schema
  db.run(
    `CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      slug TEXT NOT NULL UNIQUE,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`
  )

  db.run(
    `CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT,
      price_cents INTEGER NOT NULL,
      image_url TEXT,
      category_id INTEGER,
      inventory_qty INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      is_featured INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(category_id) REFERENCES categories(id)
    )`
  )
  // Orders schema
  db.run(
    `CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      status TEXT NOT NULL DEFAULT 'pending',
      total_cents INTEGER NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL DEFAULT 'cod',
      shipping_name TEXT NOT NULL,
      shipping_phone TEXT NOT NULL,
      shipping_line1 TEXT NOT NULL,
      shipping_line2 TEXT,
      shipping_city TEXT NOT NULL,
      shipping_state TEXT NOT NULL,
      shipping_postal_code TEXT NOT NULL,
      shipping_country TEXT NOT NULL,
      est_delivery_date DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id)
    )`
  )
  db.run(
    `CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      name_snapshot TEXT NOT NULL,
      price_cents INTEGER NOT NULL,
      qty INTEGER NOT NULL,
      size TEXT,
      FOREIGN KEY(order_id) REFERENCES orders(id),
      FOREIGN KEY(product_id) REFERENCES products(id)
    )`
  )
  // Ensure is_featured column exists for older DBs (defensive)
  db.all("PRAGMA table_info('products')", (pErr, pCols) => {
    if (pErr) return console.error('PRAGMA products error', pErr)
    const hasFeatured = pCols && pCols.some(c => c.name === 'is_featured')
    if (!hasFeatured) {
      db.run('ALTER TABLE products ADD COLUMN is_featured INTEGER DEFAULT 0', (afErr) => {
        if (afErr) console.error('Could not add is_featured column', afErr)
        else console.log('Added is_featured column to products table')
      })
    }
  })
  // Ensure is_admin column exists (older SQLite may not have it after edits)
  db.all("PRAGMA table_info('users')", (err, cols) => {
    if (err) return console.error('PRAGMA error', err)
    const hasIsAdmin = cols && cols.some(c => c.name === 'is_admin')
    if (!hasIsAdmin) {
      db.run('ALTER TABLE users ADD COLUMN is_admin INTEGER DEFAULT 0', (aErr) => {
        if (aErr) console.error('Could not add is_admin column', aErr)
        else console.log('Added is_admin column to users table')
      })
    }
    // Seed users only when explicitly requested
    if (process.env.SEED_SAMPLE_DATA === 'true') {
      db.get('SELECT COUNT(1) AS cnt FROM users', (err2, row) => {
        if (err2) return console.error('DB count error', err2)
        if (row && row.cnt === 0) {
          const sampleEmail = 'user@example.com'
          const samplePassword = 'password123'
          const hash = bcrypt.hashSync(samplePassword, 10)
          db.run(
            'INSERT INTO users (email, password, name, is_admin) VALUES (?, ?, ?, ?)',
            [sampleEmail, hash, 'Sample User', 0],
            (err3) => {
              if (err3) console.error('Insert sample user error', err3)
              else console.log(`Inserted sample user: ${sampleEmail}`)
            }
          )
        }

        const adminEmail = process.env.ADMIN_EMAIL
        const adminPassword = process.env.ADMIN_PASSWORD
        if (adminEmail && adminPassword) {
          db.get('SELECT id FROM users WHERE email = ?', [adminEmail], (aErr, aRow) => {
            if (aErr) return console.error('DB error checking admin', aErr)
            if (!aRow) {
              const adminHash = bcrypt.hashSync(adminPassword, 10)
              db.run(
                'INSERT INTO users (email, password, name, is_admin) VALUES (?, ?, ?, ?)',
                [adminEmail, adminHash, 'Admin', 1],
                (insErr) => {
                  if (insErr) console.error('Could not insert admin user', insErr)
                  else console.log(`Inserted admin user: ${adminEmail}`)
                }
              )
            } else {
              db.run('UPDATE users SET is_admin = 1 WHERE email = ?', [adminEmail], (updErr) => {
                if (updErr) console.error('Could not ensure admin flag', updErr)
              })
            }
          })
        }
      })
    }
    // Seed categories if empty
    db.get("SELECT COUNT(1) AS cnt FROM categories", (cErr, crow) => {
      if (cErr) return console.error('DB error checking categories', cErr)
      if (crow && crow.cnt === 0) {
        const cats = [ ['T-Shirts','t-shirts'], ['Hoodies','hoodies'], ['Accessories','accessories'] ]
        const stmt = db.prepare('INSERT INTO categories (name, slug) VALUES (?, ?)')
        cats.forEach(c => stmt.run(c[0], c[1]))
        stmt.finalize(() => console.log('Seeded categories'))
      }
    })

    // Seed products if empty
    db.get("SELECT COUNT(1) AS cnt FROM products", (pErr, prow) => {
      if (pErr) return console.error('DB error checking products', pErr)
      if (prow && prow.cnt === 0) {
        // Look up category ids by slug
        db.all("SELECT id, slug FROM categories WHERE slug IN ('t-shirts','hoodies','accessories')", (gErr, rows) => {
          if (gErr) return console.error('DB error fetching category ids', gErr)
          const map = {}
          // rows should be an array; guard against unexpected values from sqlite3
          if (Array.isArray(rows)) {
            rows.forEach(r => { map[r.slug] = r.id })
          } else if (rows && typeof rows === 'object') {
            // single row object (unlikely for db.all) - handle defensively
            map[rows.slug] = rows.id
          } else {
            console.warn('Unexpected categories rows result:', rows)
          }
          const products = [
            ['Classic White Tee','Classic comfortable white tee',1999,'/images/products/tee-white.jpg','t-shirts',50],
            ['Black Oversized Tee','Stylish oversized black tee',2499,'/images/products/tee-black.jpg','t-shirts',40],
            ['Gray Hoodie','Cozy gray hoodie',4999,'/images/products/hoodie-gray.jpg','hoodies',25],
            ['Zip Hoodie','Zip-up hoodie with pockets',5999,'/images/products/hoodie-zip.jpg','hoodies',15],
            ['Baseball Cap','Adjustable baseball cap',1499,'/images/products/cap.jpg','accessories',35],
            ['Tote Bag','Durable canvas tote bag',1299,'/images/products/tote.jpg','accessories',30]
          ]
          const pst = db.prepare('INSERT INTO products (name, description, price_cents, image_url, category_id, inventory_qty) VALUES (?, ?, ?, ?, ?, ?)')
          products.forEach(p => {
            const cid = map[p[4]] || null
            pst.run(p[0], p[1], p[2], p[3], cid, p[5])
          })
          pst.finalize(() => console.log('Seeded products'))
          // Mark a couple of seeded products as featured for demo
          db.run("UPDATE products SET is_featured = 1 WHERE name IN ('Classic White Tee','Gray Hoodie')", (uErr) => { if (uErr) console.error('Could not set featured flags', uErr) })
        })
      }
    })
  })
})

        // --- Public product/category endpoints ---
        // GET /api/categories
        app.get('/api/categories', (req, res) => {
          db.all('SELECT id, name, slug FROM categories ORDER BY name', (err, rows) => {
            if (err) return res.status(500).json({ error: 'DB error' })
            res.json({ categories: rows || [] })
          })
        })

        // GET /api/products
        app.get('/api/products', (req, res) => {
          const { category, q } = req.query
          let sql = `SELECT p.*, c.id AS category_id, c.name AS category_name, c.slug AS category_slug
                     FROM products p LEFT JOIN categories c ON p.category_id = c.id
                     WHERE p.is_active = 1`
          const params = []
          if (category){ sql += ' AND c.slug = ?'; params.push(category) }
          if (q){ sql += ' AND (p.name LIKE ? OR p.description LIKE ?)'; params.push('%' + q + '%', '%' + q + '%') }
          sql += ' ORDER BY p.created_at DESC'
          db.all(sql, params, (err, rows) => {
            if (err) return res.status(500).json({ error: 'DB error' })
              // Return a flat product shape for public listing. Only active products are returned by the query.
              const products = (rows || []).map(r => ({
                id: r.id,
                name: r.name,
                description: r.description,
                price_cents: r.price_cents,
                image_url: r.image_url,
                inventory_qty: r.inventory_qty,
                is_active: r.is_active,
                is_featured: r.is_featured || 0,
                created_at: r.created_at,
                category_name: r.category_name || null,
                category_slug: r.category_slug || null
              }))
              res.json({ products })
          })
        })

        // GET /api/products/:id
        app.get('/api/products/:id', (req, res) => {
          const id = req.params.id
          const sql = `SELECT p.*, c.id AS category_id, c.name AS category_name, c.slug AS category_slug
                       FROM products p LEFT JOIN categories c ON p.category_id = c.id
                       WHERE p.is_active = 1 AND p.id = ?`
          db.get(sql, [id], (err, r) => {
            if (err) return res.status(500).json({ error: 'DB error' })
            if (!r) return res.status(404).json({ error: 'Not found' })
            const product = {
              id: r.id,
              name: r.name,
              description: r.description,
              price_cents: r.price_cents,
              image_url: r.image_url,
              inventory_qty: r.inventory_qty,
              is_active: r.is_active,
              created_at: r.created_at,
              category: r.category_id ? { id: r.category_id, name: r.category_name, slug: r.category_slug } : null
            }
            res.json({ product })
          })
        })

        // --- Admin product management (requireAdmin) ---
        // GET /api/admin/products
        app.get('/api/admin/products', requireAdmin, (req, res) => {
          const sql = `SELECT p.*, c.id AS category_id, c.name AS category_name, c.slug AS category_slug
                       FROM products p LEFT JOIN categories c ON p.category_id = c.id
                       ORDER BY p.id DESC`
          db.all(sql, [], (err, rows) => {
            if (err) return res.status(500).json({ error: 'DB error' })
            const products = (rows || []).map(r => ({
              id: r.id,
              name: r.name,
              description: r.description,
              price_cents: r.price_cents,
              image_url: r.image_url,
              inventory_qty: r.inventory_qty,
              is_active: r.is_active,
              is_featured: r.is_featured || 0,
              created_at: r.created_at,
              category: r.category_id ? { id: r.category_id, name: r.category_name, slug: r.category_slug } : null
            }))
            res.json({ products })
          })
        })

        // POST /api/admin/products
        app.post('/api/admin/products', requireAdmin, maybeUploadImage, (req, res) => {
          const body = req.body || {}
          const { name, description, price_cents, category_id, inventory_qty, is_active, is_featured } = body
          const image_url = req.file ? `/data/uploads/${req.file.filename}` : (body.image_url ? String(body.image_url).trim() : null)
          if (!name || price_cents === undefined || isNaN(Number(price_cents)) || Number(price_cents) < 0) return res.status(400).json({ error: 'Invalid name or price_cents' })
          const inv = Number.isFinite(Number(inventory_qty)) ? Number(inventory_qty) : 0
          const active = (is_active === undefined || is_active === null || is_active === '') ? 1 : ((String(is_active).toLowerCase() === 'true' || String(is_active) === '1') ? 1 : 0)
            const featured = (is_featured === undefined || is_featured === null || is_featured === '') ? 0 : ((String(is_featured).toLowerCase() === 'true' || String(is_featured) === '1') ? 1 : 0)
            const sql = `INSERT INTO products (name, description, price_cents, image_url, category_id, inventory_qty, is_active, is_featured) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
            const catVal = (category_id === undefined || category_id === null || category_id === '') ? null : Number(category_id)
            db.run(sql, [name, description || null, Number(price_cents), image_url || null, catVal, inv, active, featured], function(err){
            if (err) return res.status(500).json({ error: 'DB error inserting product' })
            res.json({ productId: this.lastID })
          })
        })

        // PATCH /api/admin/products/:id
        app.patch('/api/admin/products/:id', requireAdmin, maybeUploadImage, (req, res) => {
          const id = req.params.id
          const updates = []
          const params = []
          const body = req.body || {}
          function addUpdate(key, value){ updates.push(`${key} = ?`); params.push(value) }
          if (Object.prototype.hasOwnProperty.call(body, 'name')) addUpdate('name', body.name)
          if (Object.prototype.hasOwnProperty.call(body, 'description')) addUpdate('description', body.description || null)
          if (Object.prototype.hasOwnProperty.call(body, 'price_cents')) addUpdate('price_cents', Number(body.price_cents))
          if (Object.prototype.hasOwnProperty.call(body, 'category_id')){
            const catVal = (body.category_id === undefined || body.category_id === null || body.category_id === '') ? null : Number(body.category_id)
            addUpdate('category_id', catVal)
          }
          if (Object.prototype.hasOwnProperty.call(body, 'inventory_qty')) addUpdate('inventory_qty', Number(body.inventory_qty))
          if (Object.prototype.hasOwnProperty.call(body, 'is_active')){
            const active = (String(body.is_active).toLowerCase() === 'true' || String(body.is_active) === '1') ? 1 : 0
            addUpdate('is_active', active)
          }
          if (Object.prototype.hasOwnProperty.call(body, 'is_featured')){
            const featured = (String(body.is_featured).toLowerCase() === 'true' || String(body.is_featured) === '1') ? 1 : 0
            addUpdate('is_featured', featured)
          }
          if (req.file){
            addUpdate('image_url', `/data/uploads/${req.file.filename}`)
          } else if (Object.prototype.hasOwnProperty.call(body, 'image_url')) {
            addUpdate('image_url', body.image_url ? String(body.image_url).trim() : null)
          }
          if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' })
          params.push(id)
          const sql = `UPDATE products SET ${updates.join(', ')} WHERE id = ?`
          db.run(sql, params, function(err){
            if (err) return res.status(500).json({ error: 'DB error updating product' })
            res.json({ ok: true })
          })
        })

        // DELETE (soft) /api/admin/products/:id
        app.delete('/api/admin/products/:id', requireAdmin, (req, res) => {
          const id = req.params.id
          db.run('UPDATE products SET is_active = 0 WHERE id = ?', [id], function(err){
            if (err) return res.status(500).json({ error: 'DB error deactivating product' })
            res.json({ ok: true })
          })
        })
        // --- Orders ---
// POST /api/orders (COD)
app.post('/api/orders', requireAuth, (req, res) => {
  const body = req.body || {}
  const items = Array.isArray(body.items) ? body.items : []
  const shipping = body.shipping || {}
  if (!items.length) return res.status(400).json({ error: 'Cart is empty' })
  const required = ['name','phone','line1','city','state','postal_code','country']
  const missing = required.filter(k => !shipping[k] || String(shipping[k]).trim() === '')
  if (missing.length) return res.status(400).json({ error: 'Missing shipping fields: ' + missing.join(', ') })
  const productIds = items.map(i => i.product_id).filter(Boolean)
  if (!productIds.length) return res.status(400).json({ error: 'Invalid cart items' })
  const placeholders = productIds.map(()=>'?').join(',')
  db.all(`SELECT id, name, price_cents FROM products WHERE id IN (${placeholders})`, productIds, (err, rows) => {
    if (err) return res.status(500).json({ error: 'DB error' })
    const map = {}
    ;(rows || []).forEach(r => { map[r.id] = r })
    let total = 0
    const orderItems = []
    for (const item of items){
      const pid = Number(item.product_id)
      const qty = Number(item.qty || 1)
      const size = item.size ? String(item.size) : null
      if (!map[pid] || !Number.isFinite(qty) || qty < 1) continue
      total += map[pid].price_cents * qty
      orderItems.push({ product_id: pid, name_snapshot: map[pid].name, price_cents: map[pid].price_cents, qty, size })
    }
    if (!orderItems.length) return res.status(400).json({ error: 'No valid items' })
    const est = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString()
    const sql = `INSERT INTO orders (user_id, status, total_cents, payment_method, shipping_name, shipping_phone, shipping_line1, shipping_line2, shipping_city, shipping_state, shipping_postal_code, shipping_country, est_delivery_date)
                 VALUES (?, 'pending', ?, 'cod', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    db.run(sql, [
      req.userId,
      total,
      shipping.name,
      shipping.phone,
      shipping.line1,
      shipping.line2 || null,
      shipping.city,
      shipping.state,
      shipping.postal_code,
      shipping.country,
      est
    ], function(insErr){
      if (insErr) return res.status(500).json({ error: 'DB error creating order' })
      const orderId = this.lastID
      const stmt = db.prepare('INSERT INTO order_items (order_id, product_id, name_snapshot, price_cents, qty, size) VALUES (?, ?, ?, ?, ?, ?)')
      orderItems.forEach(oi => stmt.run(orderId, oi.product_id, oi.name_snapshot, oi.price_cents, oi.qty, oi.size))
      stmt.finalize((fErr) => {
        if (fErr) return res.status(500).json({ error: 'DB error saving items' })
        res.json({ order_id: orderId, est_delivery_date: est })
      })
    })
  })
})

// GET /api/orders/me
app.get('/api/orders/me', requireAuth, (req, res) => {
  db.all('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC', [req.userId], (err, rows) => {
    if (err) return res.status(500).json({ error: 'DB error' })
    res.json({ orders: rows || [] })
  })
})

// GET /api/admin/orders
app.get('/api/admin/orders', requireAdmin, (req, res) => {
  const sql = 'SELECT o.*, u.email AS user_email FROM orders o LEFT JOIN users u ON o.user_id = u.id ORDER BY o.id DESC'
  db.all(sql, [], (err, rows) => {
    if (err) return res.status(500).json({ error: 'DB error' })
    res.json({ orders: rows || [] })
  })
})

// GET /api/admin/orders/:id
app.get('/api/admin/orders/:id', requireAdmin, (req, res) => {
  const id = req.params.id
  db.get('SELECT * FROM orders WHERE id = ?', [id], (err, order) => {
    if (err) return res.status(500).json({ error: 'DB error' })
    if (!order) return res.status(404).json({ error: 'Order not found' })
    db.all('SELECT * FROM order_items WHERE order_id = ?', [id], (iErr, items) => {
      if (iErr) return res.status(500).json({ error: 'DB error' })
      res.json({ order, items: items || [] })
    })
  })
})

// PATCH /api/admin/orders/:id
app.patch('/api/admin/orders/:id', requireAdmin, (req, res) => {
  const id = req.params.id
  const status = req.body && req.body.status ? String(req.body.status) : null
  const allowed = ['pending','packed','shipped','delivered','cancelled']
  if (!status || !allowed.includes(status)) return res.status(400).json({ error: 'Invalid status' })
  db.run('UPDATE orders SET status = ? WHERE id = ?', [status, id], (err) => {
    if (err) return res.status(500).json({ error: 'DB error' })
    res.json({ ok: true })
  })
})
// Login endpoint
app.post('/api/login', (req, res) => {
  if (!rateLimitHit(`login:${req.ip}`, 10, 10 * 60 * 1000)) {
    return res.status(429).json({ error: 'Too many attempts, try again later' })
  }
  const { email, password } = req.body || {}
  if (!email || !password) return res.status(400).json({ error: 'Missing email or password' })

  db.get('SELECT id, email, password, name FROM users WHERE email = ?', [email], (err, row) => {
    if (err) return res.status(500).json({ error: 'DB error' })
    if (!row) return res.status(401).json({ error: 'Invalid credentials' })

    const valid = bcrypt.compareSync(password, row.password)
    if (!valid) return res.status(401).json({ error: 'Invalid credentials' })

    const token = jwt.sign({ id: row.id, email: row.email, name: row.name }, JWT_SECRET, { expiresIn: '1h' })
    res.json({ token })
  })
})

// Simple protected endpoint to return current user
app.get('/api/me', (req, res) => {
  const auth = req.headers.authorization
  if (!auth || !auth.startsWith('Bearer ')) return res.status(401).json({ error: 'Missing token' })
  const token = auth.split(' ')[1]
  try {
    const payload = jwt.verify(token, JWT_SECRET)
    // Fetch fresh user info from DB
    db.get('SELECT id, email, name, is_admin, created_at FROM users WHERE id = ?', [payload.id], (err, row) => {
      if (err) return res.status(500).json({ error: 'DB error' })
      if (!row) return res.status(404).json({ error: 'User not found' })
      res.json({ user: row })
    })
  } catch (e) {
    return res.status(401).json({ error: 'Invalid or expired token' })
  }
})

// Admin: list users (protected)
app.get('/api/admin/users', requireAdmin, (req, res) => {
  db.all('SELECT id, email, name, is_admin, created_at FROM users ORDER BY id', (e2, rows) => {
    if (e2) return res.status(500).json({ error: 'DB error' })
    res.json({ users: rows })
  })
})

// Simple register endpoint (for testing) - in production add validation + rate limits
app.post('/api/register', (req, res) => {
  if (!rateLimitHit(`register:${req.ip}`, 5, 10 * 60 * 1000)) {
    return res.status(429).json({ error: 'Too many attempts, try again later' })
  }
  const { email, password, name } = req.body || {}
  if (!email || !password) return res.status(400).json({ error: 'Missing email or password' })
  if (!isValidEmail(email)) return res.status(400).json({ error: 'Invalid email address' })
  if (String(password).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' })
  const hash = bcrypt.hashSync(password, 10)
  db.run('INSERT INTO users (email, password, name, is_admin) VALUES (?, ?, ?, ?)', [email, hash, name || null, 0], function (err) {
    if (err) return res.status(400).json({ error: 'Could not create user (maybe email exists)' })
    const id = this.lastID
    const token = jwt.sign({ id, email, name }, JWT_SECRET, { expiresIn: '1h' })
    res.json({ token })
  })
})

// Bind explicitly to 127.0.0.1 to avoid potential IPv6/IPv4 loopback binding issues on
// some Windows environments where 'localhost' resolves to an IPv6 address but
// other tooling uses IPv4. This forces the server to listen on IPv4 loopback.
app.listen(PORT, '127.0.0.1', () => console.log(`Server listening on http://127.0.0.1:${PORT}`))






