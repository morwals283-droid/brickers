const sqlite3 = require('sqlite3').verbose()
const path = require('path')
const dbFile = path.join(__dirname, '..', 'data', 'database.sqlite')
const db = new sqlite3.Database(dbFile)

db.serialize(() => {
  db.all('SELECT id, name, slug FROM categories ORDER BY name', (e, cats) => {
    if (e) { console.error('categories error', e); return }
    console.log('categories:', cats)
    db.all(`SELECT p.id, p.name, p.description, p.price_cents, p.image_url, p.inventory_qty, p.is_active, p.created_at, c.id AS category_id, c.name AS category_name, c.slug AS category_slug
            FROM products p LEFT JOIN categories c ON p.category_id = c.id ORDER BY p.id`, [], (err, prods) => {
      if (err) { console.error('products error', err); return }
      console.log('products count:', prods.length)
      console.log(prods)
      db.close()
    })
  })
})

