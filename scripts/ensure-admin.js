const sqlite3 = require('sqlite3').verbose()
const path = require('path')
const bcrypt = require('bcryptjs')

const dbFile = path.join(__dirname, '..', 'data', 'database.sqlite')
const db = new sqlite3.Database(dbFile)

function ensureColumn(cb) {
  db.all("PRAGMA table_info('users')", (err, cols) => {
    if (err) return cb(err)
    const hasIsAdmin = cols && cols.some(c => c.name === 'is_admin')
    if (!hasIsAdmin) {
      db.run('ALTER TABLE users ADD COLUMN is_admin INTEGER DEFAULT 0', (aErr) => cb(aErr))
    } else cb(null)
  })
}

function ensureAdmin() {
  const adminEmail = 'admin_sanjay@gmail.com'
  db.get('SELECT id FROM users WHERE email = ?', [adminEmail], (err, row) => {
    if (err) return console.error('DB error checking admin', err)
    if (!row) {
      const adminPassword = 'Sanjay@123'
      const adminHash = bcrypt.hashSync(adminPassword, 10)
      db.run('INSERT INTO users (email, password, name, is_admin) VALUES (?, ?, ?, ?)', [adminEmail, adminHash, 'Admin Sanjay', 1], (insErr) => {
        if (insErr) console.error('Could not insert admin user', insErr)
        else console.log(`Inserted admin user: ${adminEmail} / ${adminPassword}`)
        db.close()
      })
    } else {
      db.run('UPDATE users SET is_admin = 1 WHERE email = ?', [adminEmail], (updErr) => {
        if (updErr) console.error('Could not ensure admin flag', updErr)
        else console.log('Ensured admin flag for', adminEmail)
        db.close()
      })
    }
  })
}

ensureColumn((err) => {
  if (err) {
    console.error('Could not ensure is_admin column', err)
    process.exit(1)
  }
  ensureAdmin()
})

