// Basic JS for Brickers
document.addEventListener('DOMContentLoaded', ()=>{
  const year = document.getElementById('year');
  if(year) year.textContent = new Date().getFullYear();
  // Show user account area if logged in
  const accountArea = document.getElementById('accountArea')
  const token = localStorage.getItem('bf_token')
  if (accountArea) {
    if (!token) {
      // nothing to do; links already shown in header
    } else {
      fetch('/api/me', { headers: { 'Authorization': 'Bearer ' + token } })
        .then(r => r.json())
        .then(j => {
          if (j && j.user) {
            const user = j.user
            accountArea.innerHTML = `
              <span class="user-menu">
                <span class="user-menu-trigger" tabindex="0" aria-haspopup="true" aria-expanded="false">
                  <span class="user-greeting">Hello, <span class="user-name">${user.name || user.email}</span></span>
                  <span class="user-badge" aria-hidden="true" title="Brickers member">
                    <span class="trail" aria-hidden="true"></span>
                    <svg class="mascot-icon" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M5.5 9.5c0-2.8 2.6-5 6.5-5s6.5 2.2 6.5 5v4.6c0 2.7-2.6 4.9-6.5 4.9s-6.5-2.2-6.5-4.9V9.5z" fill="currentColor" fill-opacity="0.08" stroke="currentColor" stroke-width="1.2" />
                      <path d="M8.2 6.2l-2-2.6M15.8 6.2l2-2.6" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" />
                      <circle class="mascot-eye" cx="9.7" cy="12" r="1.1" fill="currentColor" />
                      <circle class="mascot-eye" cx="14.3" cy="12" r="1.1" fill="currentColor" />
                      <path d="M10.3 15c.5.4 1.1.6 1.7.6s1.2-.2 1.7-.6" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" />
                    </svg>
                  </span>
                  <span class="user-badge-hint" aria-hidden="true">Let's shop</span>
                </span>
                <span class="user-menu-panel" role="menu">
                  <a class="user-menu-item" href="/pages/profile.html">
                    <svg class="user-menu-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"></circle><path d="M4 20c0-4 4-6 8-6s8 2 8 6"></path></svg>
                    Profile
                  </a>
                  <a class="user-menu-item" href="/pages/orders.html">
                    <svg class="user-menu-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v12H4z"></path><path d="M7 10h10M7 14h6"></path></svg>
                    Orders
                    <span class="order-badge" id="ordersBadge" style="display:none">0</span>
                  </a>
                  ${user.is_admin ? '<a class="user-menu-item" href="/pages/admin.html"><svg class="user-menu-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h18v10H3z"></path><path d="M7 7v-2a2 2 0 012-2h6a2 2 0 012 2v2"></path></svg>Admin</a>' : ''}
                  <div class="user-menu-sep" aria-hidden="true"></div>
                  <a class="user-menu-item" href="#" id="logoutLink">
                    <svg class="user-menu-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 17l5-5-5-5"></path><path d="M15 12H3"></path><path d="M19 21V3"></path></svg>
                    Logout
                  </a>
                </span>
              </span>`
            const logoutLink = document.getElementById('logoutLink')
            if (logoutLink) logoutLink.addEventListener('click', (e)=>{
              e.preventDefault()
              localStorage.removeItem('bf_token')
              localStorage.removeItem('bf_cart')
              if (window.bfUpdateCartBadge) window.bfUpdateCartBadge()
              location.reload()
            })
            // Hide login/register links now that we have a valid user
            updateAuthLinksVisible(false)
            updateProtectedLinksVisible(true)
            updateOrdersBadge(token)
            // Emoji wake/sleep behavior with stable awake duration and long idle sleep
            try{
              const badge = accountArea.querySelector('.user-badge')
              const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
              if (badge && !reduced){
                let blinkTimer = null
                function scheduleBlink(){
                  const delay = 2000 + Math.floor(Math.random() * 4000)
                  blinkTimer = setTimeout(()=>{
                    badge.classList.add('blink')
                    setTimeout(()=>{ badge.classList.remove('blink') }, 180)
                    scheduleBlink()
                  }, delay)
                }
                scheduleBlink()
              }
            }catch(e){}
          }
          else {
            // token invalid or no user - show auth links again
            updateAuthLinksVisible(true)
            updateProtectedLinksVisible(false)
            localStorage.removeItem('bf_token')
            localStorage.removeItem('bf_cart')
            if (window.bfUpdateCartBadge) window.bfUpdateCartBadge()
          }
        })
        .catch(()=>{ updateAuthLinksVisible(true); updateProtectedLinksVisible(false); })
    }
  }
  // Hide login/register links when logged in
  function updateAuthLinksVisible(visible){
    document.querySelectorAll('.auth-links').forEach(el=>{ el.style.display = visible ? '' : 'none' })
  }
  function updateProtectedLinksVisible(visible){
    const targets = Array.from(document.querySelectorAll('a')).filter(a => {
      const href = a.getAttribute('href') || ''
      return /(^|\/)pages\/orders\.html$/i.test(href)
    })
    targets.forEach(a => { a.style.display = visible ? '' : 'none' })
  }
  async function updateOrdersBadge(token){
    const badge = document.getElementById('ordersBadge')
    if (!badge) return
    try{
      const res = await fetch('/api/orders/me', { headers:{ 'Authorization':'Bearer ' + token } })
      const j = await res.json()
      if (!res.ok) { badge.style.display = 'none'; return }
      const count = (j.orders || []).length
      badge.textContent = String(count)
      badge.style.display = count > 0 ? 'inline-flex' : 'none'
    }catch(e){ badge.style.display = 'none' }
  }
  // Do not hide auth links blindly - hide only after successful /api/me
  updateProtectedLinksVisible(!!token)

  // Create register modal dynamically and wire open/close
  function createRegisterModal(){
    if (document.getElementById('registerModal')) return
    const overlay = document.createElement('div')
    overlay.className = 'modal-overlay'
    overlay.id = 'registerModal'
    overlay.setAttribute('role','dialog')
    overlay.setAttribute('aria-modal','true')
    overlay.innerHTML = `
      <div class="modal-card" role="document">
        <div class="modal-head">
          <div class="modal-title" id="modalTitle">Create your account</div>
          <button id="modalClose" aria-label="Close" style="background:none;border:none;font-weight:700;font-size:18px;cursor:pointer;padding:8px">x</button>
        </div>
        <div class="modal-body" id="modalDesc">
          <div style="position:relative">
            <div class="modal-anim-ink" aria-hidden="true"></div>
            <form id="modalRegisterForm" class="register-form" novalidate aria-labelledby="modalTitle" aria-describedby="modalDesc">
              <div class="form-group" id="gname">
                <label for="mname">Full name</label>
                <input id="mname" name="name" type="text" placeholder="Your name">
                <div class="field-error" id="mnameError" aria-live="polite"></div>
              </div>
              <div class="form-group" id="gemail">
                <label for="memail">Email</label>
                <input id="memail" name="email" type="email" required placeholder="you@example.com">
                <div class="field-error" id="memailError" aria-live="polite"></div>
              </div>
              <div class="form-group" id="gpassword">
                <label for="mpassword">Password</label>
                <input id="mpassword" name="password" type="password" required placeholder="Choose a password" aria-describedby="pwHelp pwStrength">
                <div class="pw-meter" aria-hidden="true"><i id="pwBar"></i></div>
                <div class="pw-meter-label" id="pwStrength">Strength: <strong id="pwLabel">-</strong></div>
                <div class="field-error" id="mpasswordError" aria-live="polite"></div>
              </div>
              <div style="display:flex;align-items:center;gap:.6rem;margin-top:.6rem">
                <button class="register-submit" type="submit">Create account</button>
                <div class="small-note">By creating an account you agree to our terms.</div>
              </div>
            </form>
          </div>
        </div>
      </div>`
    document.body.appendChild(overlay)

    // Accessibility: hide rest of page from assistive tech while modal open
    const pageChildren = Array.from(document.body.children).filter(c => c.id !== 'registerModal')
    function setPageAriaHidden(h){ pageChildren.forEach(c => c.setAttribute('aria-hidden', h ? 'true' : 'false')) }

    const modal = document.getElementById('registerModal')
    const closeBtn = modal.querySelector('#modalClose')
    const form = document.getElementById('modalRegisterForm')
    const firstInput = modal.querySelector('input, button, [tabindex]')
    let previouslyFocused = null

    function openModal(){
      previouslyFocused = document.activeElement
      setPageAriaHidden(true)
      modal.classList.add('show')
      // focus first input
      const focusTarget = modal.querySelector('#mname') || modal.querySelector('input')
      if (focusTarget) focusTarget.focus()
      document.addEventListener('keydown', handleKeydown)
    }
    function closeModal(){
      modal.classList.remove('show')
      setPageAriaHidden(false)
      document.removeEventListener('keydown', handleKeydown)
      if (previouslyFocused && previouslyFocused.focus) previouslyFocused.focus()
    }

    closeBtn.addEventListener('click', ()=> closeModal())
    modal.addEventListener('click', (e)=>{ if (e.target === modal) closeModal() })

    // Focus trap
    function handleKeydown(e){
      if (e.key === 'Escape') { e.preventDefault(); closeModal(); return }
      if (e.key === 'Tab'){
        const focusable = modal.querySelectorAll('a[href], area[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])')
        const nodes = Array.from(focusable)
        if (nodes.length === 0) return
        const idx = nodes.indexOf(document.activeElement)
        if (e.shiftKey){ // backward
          if (idx === 0){ nodes[nodes.length-1].focus(); e.preventDefault() }
        } else { // forward
          if (idx === nodes.length-1){ nodes[0].focus(); e.preventDefault() }
        }
      }
    }

    // Password strength helper
    function scorePassword(pw){
      let score = 0
      if (!pw) return 0
      if (pw.length >= 8) score++
      if (pw.length >= 12) score++
      if (/[a-z]/.test(pw)) score++
      if (/[A-Z]/.test(pw)) score++
      if (/\d/.test(pw)) score++
      if (/[^A-Za-z0-9]/.test(pw)) score++
      return Math.min(score,5)
    }
    function updatePwMeter(pw){
      const bar = modal.querySelector('#pwBar')
      const label = modal.querySelector('#pwLabel')
      const strength = scorePassword(pw)
      const percent = Math.round((strength/5)*100)
      if (bar) bar.style.width = percent + '%'
      const names = ['Very weak','Weak','Medium','Strong','Very strong']
      label.textContent = pw ? names[Math.max(0,strength-1)] : '-'
    }

    // Inline validation
    function clearErrors(){ ['mnameError','memailError','mpasswordError'].forEach(id=>{ const el=document.getElementById(id); if(el) el.textContent=''; })
      ['gname','gemail','gpassword'].forEach(id=>{ const el=document.getElementById(id); if(el) el.classList.remove('has-error') }) }
    function validateForm(){
      clearErrors()
      const name = document.getElementById('mname').value.trim()
      const email = document.getElementById('memail').value.trim()
      const password = document.getElementById('mpassword').value
      let ok = true
      const emailRe = /\S+@\S+\.\S+/
      if (!email || !emailRe.test(email)){
        const e = document.getElementById('memailError'); e.textContent = 'Please enter a valid email'; document.getElementById('gemail').classList.add('has-error'); ok=false }
      if (!password || password.length < 8){ const e=document.getElementById('mpasswordError'); e.textContent='Password must be at least 8 characters'; document.getElementById('gpassword').classList.add('has-error'); ok=false }
      return ok
    }

    // wire password input
    const mpw = modal.querySelector('#mpassword')
    if (mpw){ mpw.addEventListener('input', (e)=> updatePwMeter(e.target.value)) }

    // form submit with validation
    form.addEventListener('submit', async (ev)=>{
      ev.preventDefault()
      if (!validateForm()) return
      const name = document.getElementById('mname').value.trim()
      const email = document.getElementById('memail').value.trim()
      const password = document.getElementById('mpassword').value
      const overlayMsg = document.createElement('div')
      overlayMsg.className = 'message'
      form.prepend(overlayMsg)
      overlayMsg.textContent = 'Creating account...'
      const submitBtn = form.querySelector('.register-submit')
      if (submitBtn){ submitBtn.disabled = true; submitBtn.classList.add('loading') }
      try{
        const res = await fetch('/api/register',{ method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ name, email, password }) })
        const j = await res.json()
        if (!res.ok){ overlayMsg.className = 'message error'; overlayMsg.textContent = j.error || 'Registration failed'; if (submitBtn){ submitBtn.disabled=false; submitBtn.classList.remove('loading') } ; return }
        localStorage.setItem('bf_token', j.token)
        overlayMsg.className = 'message success'
        overlayMsg.textContent = 'Account created - redirecting...'
        setTimeout(()=>{ if (submitBtn){ submitBtn.disabled=false; submitBtn.classList.remove('loading') } closeModal(); location.href = '/index.html' }, 800)
      }catch(e){ overlayMsg.className='message error'; overlayMsg.textContent = 'Network error'; if (submitBtn){ submitBtn.disabled=false; submitBtn.classList.remove('loading') } }
    })

    // wire open triggers
    document.querySelectorAll('.open-register').forEach(el=> el.addEventListener('click',(e)=>{ e.preventDefault(); createRegisterModal(); const mm = document.getElementById('registerModal'); if (mm){ setTimeout(()=>{ mm.classList.add('show'); openModal() }, 10) } }))
  }
  // initialize modal triggers on load
  createRegisterModal()

  console.log('Brickers site ready')

  function getCartItems(){
    try{ return JSON.parse(localStorage.getItem('bf_cart') || '[]') }catch(e){ return [] }
  }
  function getCartCount(){
    return getCartItems().reduce((sum, item)=> sum + Number(item.qty || 0), 0)
  }
  function ensureCartBadge(){
    const links = Array.from(document.querySelectorAll('a')).filter(a => /\/?pages\/cart\.html$/i.test(a.getAttribute('href') || ''))
    links.forEach(link => {
      link.classList.add('cart-link')
      let badge = link.querySelector('.cart-badge')
      if (!badge){
        badge = document.createElement('span')
        badge.className = 'cart-badge'
        link.appendChild(badge)
      }
      badge.textContent = String(getCartCount())
      badge.style.display = getCartCount() > 0 ? 'inline-flex' : 'none'
    })
  }
  function pulseBadge(){
    document.querySelectorAll('.cart-badge').forEach(b => {
      b.classList.remove('pulse')
      void b.offsetWidth
      b.classList.add('pulse')
    })
  }
  function animateToCart(fromEl){
    const cartLink = document.querySelector('a[href$=\"/pages/cart.html\"], a[href$=\"pages/cart.html\"]')
    if (!fromEl || !cartLink) return 0
    const from = fromEl.getBoundingClientRect()
    const to = cartLink.getBoundingClientRect()
    const startX = from.left + from.width / 2
    const startY = from.top + from.height / 2
    const endX = to.left + to.width / 2
    const endY = to.top + to.height / 2

    const spark = document.createElement('div')
    spark.className = 'cart-spark'
    spark.style.left = startX + 'px'
    spark.style.top = startY + 'px'
    document.body.appendChild(spark)
    setTimeout(()=>{ if (spark && spark.remove) spark.remove() }, 700)

    const fly = document.createElement('div')
    fly.className = 'cart-fly'
    fly.style.left = startX + 'px'
    fly.style.top = startY + 'px'
    document.body.appendChild(fly)
    fly.animate([
      { transform:'translate(0,0) scale(1)', opacity:1 },
      { transform:`translate(${endX - startX}px, ${endY - startY}px) scale(0.4)`, opacity:0.9 }
    ], { duration:550, easing:'cubic-bezier(.2,.8,.2,1)' }).onfinish = ()=>{
      if (fly && fly.remove) fly.remove()
      pulseBadge()
    }
    return 550
  }

  window.bfUpdateCartBadge = ensureCartBadge
  window.bfAnimateToCart = animateToCart

  async function populateNavCategories(){
    const dropdowns = document.querySelectorAll('[data-nav-dropdown]')
    if (!dropdowns.length) return
    try{
      const res = await fetch('/api/categories')
      const j = await res.json()
      const cats = j.categories || []
      dropdowns.forEach(d => { d.innerHTML = '' })
      dropdowns.forEach(d => {
        const all = document.createElement('a')
        all.href = '/pages/products.html'
        all.textContent = 'All products'
        d.appendChild(all)
      })
      cats.forEach(c => {
        dropdowns.forEach(d => {
          const a = document.createElement('a')
          a.href = '/pages/products.html?category=' + encodeURIComponent(c.slug)
          a.textContent = c.name
          d.appendChild(a)
        })
      })
    }catch(e){}
  }

  ensureCartBadge()
  populateNavCategories()
});


