(async ()=>{
  try{
    const fetch = globalThis.fetch || (await import('node-fetch')).default
    const login = await fetch('http://localhost:3000/api/login',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ email: 'admin_sanjay@gmail.com', password: 'Sanjay@123' })
    })
    const lj = await login.json()
    console.log('login', login.status, lj)
    if (!login.ok) return
    const token = lj.token
    const res = await fetch('http://localhost:3000/api/admin/products',{
      headers: { 'Authorization': 'Bearer ' + token }
    })
    const j = await res.json()
    console.log('/api/admin/products', res.status, j)
  }catch(e){ console.error('ERR', e && e.stack ? e.stack : e) }
})()

