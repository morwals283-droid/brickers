# Brickers Fashion — Starter

This is a minimal static-site scaffold for a fashion/clothing website.

Quick start (PowerShell):

```powershell
# Serve the current folder on port 3000 using Python (if installed):
python -m http.server 3000

# Or using npm's http-server without global install:
npx http-server . -p 3000
```

Open http://localhost:3000 in your browser.

Next steps:
- Replace placeholder images in `assets/images`
- Add product data and templates
- Add a build tool (Vite/webpack) or a backend if needed

Auth prototype (local)
----------------------
This project now includes a small local auth prototype using Express + SQLite.

Install dependencies and run:

```powershell
npm install
npm start
```

The server will:
- create `data/database.sqlite` (if missing) and insert a sample user `user@example.com` / `password123`
- provide API endpoints: `POST /api/login`, `POST /api/register`, `GET /api/me`

Pages:
- `pages/login.html` — login form (stores JWT in localStorage)
- `pages/profile.html` — protected page that calls `/api/me`

Notes:
- For production, set `JWT_SECRET` environment variable and do not rely on the default value. Use HTTPS.
- Replace the sample password and add proper validation, rate-limiting and CSRF protections as needed.

