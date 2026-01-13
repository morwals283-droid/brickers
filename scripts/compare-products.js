(async ()=>{
  try{
    const host = process.env.HOST || 'http://127.0.0.1'
    const port = process.env.PORT || '3000'
    const base = `${host}:${port}`
    const email = process.argv[2] || process.env.ADMIN_EMAIL || 'admin_sanjay@gmail.com'
    const password = process.argv[3] || process.env.ADMIN_PASS || 'Sanjay@123'

    const fetch = globalThis.fetch || (await import('node-fetch')).default

    console.log(`Using ${base} - logging in as ${email}`)
    const login = await fetch(`${base}/api/login`, { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ email, password }) })
    const lj = await login.json()
    if (!login.ok) { console.error('Login failed', login.status, lj); process.exit(2) }
    const token = lj.token

    const adminRes = await fetch(`${base}/api/admin/products`, { headers: { 'Authorization': 'Bearer ' + token }})
    const adminJson = await adminRes.json()
    if (!adminRes.ok) { console.error('Admin products fetch failed', adminRes.status, adminJson); process.exit(3) }
    const adminProducts = adminJson.products || []

    const publicRes = await fetch(`${base}/api/products`)
    const publicJson = await publicRes.json()
    if (!publicRes.ok) { console.error('Public products fetch failed', publicRes.status, publicJson); process.exit(4) }
    const publicProducts = publicJson.products || []

    // Build maps by id
    const pubMap = new Map(publicProducts.map(p => [p.id, p]))
    const mismatches = []

    adminProducts.forEach(ap => {
      const pp = pubMap.get(ap.id)
      if (!pp) {
        // Product not visible in public listing - possibly inactive
        mismatches.push({ id: ap.id, issue: 'not_present_publicly', admin: ap, public: null })
        return
      }
      // Compare key fields
      const diffs = []
      const fields = ['name','price_cents','description','image_url','inventory_qty','is_active']
      fields.forEach(f => {
        const a = ap[f]
        const b = pp[f]
        // normalize undefined/null
        if ((a === null || a === undefined) && (b === null || b === undefined)) return
        if (String(a) !== String(b)) diffs.push({ field: f, admin: a, public: b })
      })
      if (diffs.length) mismatches.push({ id: ap.id, issue: 'mismatched_fields', diffs, admin: ap, public: pp })
    })

    if (mismatches.length === 0) {
      console.log('OK: all admin products present and matching public listing (for active products)')
      process.exit(0)
    }

    console.log('Found mismatches:')
    mismatches.forEach(m => {
      console.log('\n--- Product ID', m.id, m.issue)
      if (m.issue === 'not_present_publicly') console.log('Admin shows product but it is not in public listing (maybe inactive)')
      if (m.issue === 'mismatched_fields') m.diffs.forEach(d => console.log(` Field ${d.field}: admin=${d.admin}  public=${d.public}`))
      // print names for convenience
      console.log(' Admin name:', m.admin && m.admin.name)
      console.log(' Public name:', m.public && m.public.name)
    })

    process.exit(0)
  }catch(e){
    console.error('ERR', e && e.stack ? e.stack : e)
    process.exit(1)
  }
})()

