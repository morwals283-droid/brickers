const sqlite3 = require('sqlite3').verbose()
const path = require('path')

const dbFile = path.join(__dirname, '..', 'data', 'database.sqlite')
const db = new sqlite3.Database(dbFile, sqlite3.OPEN_READONLY, (err) => {
  if (err) {
    console.error('Could not open database:', err.message)
    process.exit(1)
  }
  db.all('SELECT id, email, name, created_at FROM users', (err2, rows) => {
    if (err2) {
      console.error('Query error:', err2.message)
      process.exit(1)
    }
    console.log(JSON.stringify(rows, null, 2))
    db.close()
  })
})

