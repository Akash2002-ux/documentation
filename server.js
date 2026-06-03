const path = require('path');
const express = require('express');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const sqlite3 = require('sqlite3').verbose();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '20mb' }));

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
});
app.use(limiter);

const dbPath = path.join(__dirname, 'data.sqlite');
const db = new sqlite3.Database(dbPath);

db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    salt BLOB NOT NULL,
    hash BLOB NOT NULL,
    iterations INTEGER NOT NULL,
    createdAt INTEGER NOT NULL
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS files (
    id TEXT PRIMARY KEY,
    userId INTEGER NOT NULL,
    name TEXT NOT NULL,
    type TEXT,
    size INTEGER NOT NULL,
    uploadedAt INTEGER NOT NULL,
    tag TEXT,
    dataBase64 TEXT NOT NULL,
    FOREIGN KEY(userId) REFERENCES users(id)
  )`);

  db.run(`CREATE INDEX IF NOT EXISTS idx_files_userId ON files(userId)`);
});

function normalizeUsername(u) {
  return String(u || '').trim().toLowerCase();
}

function getUserByUsername(username) {
  return new Promise((resolve, reject) => {
    db.get('SELECT * FROM users WHERE username = ?', [username], (err, row) => {
      if (err) return reject(err);
      resolve(row || null);
    });
  });
}

function registerUser({ username, saltB64, hashB64, iterations }) {
  return new Promise((resolve, reject) => {
    const salt = Buffer.from(saltB64, 'base64');
    const hash = Buffer.from(hashB64, 'base64');
    db.run(
      'INSERT INTO users(username, salt, hash, iterations, createdAt) VALUES(?,?,?,?,?)',
      [username, salt, hash, iterations, Date.now()],
      function (err) {
        if (err) return reject(err);
        resolve({ id: this.lastID });
      }
    );
  });
}

function verifyUserPassword({ username, hashB64 }) {
  return new Promise((resolve, reject) => {
    db.get(
      'SELECT * FROM users WHERE username = ?',
      [username],
      (err, row) => {
        if (err) return reject(err);
        if (!row) return resolve({ ok: false });

        const storedHashB64 = Buffer.from(row.hash).toString('base64');
        const ok = storedHashB64 === hashB64;
        resolve({ ok, row });
      }
    );
  });
}

function requireAuth(req, res) {
  const token = req.headers['authorization'];
  if (!token) return res.status(401).json({ ok: false, error: 'Missing auth token' });

  // Token is just username for demo; production should use JWT.
  // Format: Bearer <username>
  const parts = String(token).split(' ');
  const username = parts.length === 2 ? parts[1] : parts[0];
  if (!username) return res.status(401).json({ ok: false, error: 'Invalid token' });

  req.authUsername = normalizeUsername(username);
  return null;
}

app.post('/api/register', async (req, res) => {
  try {
    const { username, saltB64, hashB64, iterations } = req.body || {};
    const u = normalizeUsername(username);

    if (!u) return res.status(400).json({ ok: false, error: 'Username required' });
    if (!saltB64 || !hashB64 || !Number.isFinite(iterations)) {
      return res.status(400).json({ ok: false, error: 'Invalid payload' });
    }

    const existing = await getUserByUsername(u);
    if (existing) return res.status(409).json({ ok: false, error: 'Username already exists' });

    await registerUser({ username: u, saltB64, hashB64, iterations });
    return res.json({ ok: true });
  } catch (e) {
    return res.status(500).json({ ok: false, error: 'Register failed' });
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const { username, hashB64 } = req.body || {};
    const u = normalizeUsername(username);

    if (!u || !hashB64) return res.status(400).json({ ok: false, error: 'Invalid payload' });

    const check = await verifyUserPassword({ username: u, hashB64 });
    if (!check.ok) return res.status(401).json({ ok: false, error: 'Invalid credentials' });

    // demo token
    return res.json({ ok: true, token: `Bearer ${u}` });
  } catch (e) {
    return res.status(500).json({ ok: false, error: 'Login failed' });
  }
});

app.get('/api/files', async (req, res) => {
  const authRes = requireAuth(req, res);
  if (authRes) return authRes;

  try {
    const user = await getUserByUsername(req.authUsername);
    if (!user) return res.status(401).json({ ok: false, error: 'Unauthorized' });

    db.all(
      'SELECT id,name,type,size,uploadedAt,tag,dataBase64 FROM files WHERE userId = ? ORDER BY uploadedAt DESC',
      [user.id],
      (err, rows) => {
        if (err) return res.status(500).json({ ok: false, error: 'Fetch failed' });
        return res.json({ ok: true, files: rows || [] });
      }
    );
  } catch (e) {
    return res.status(500).json({ ok: false, error: 'Fetch failed' });
  }
});

app.post('/api/files', async (req, res) => {
  const authRes = requireAuth(req, res);
  if (authRes) return authRes;

  try {
    const user = await getUserByUsername(req.authUsername);
    if (!user) return res.status(401).json({ ok: false, error: 'Unauthorized' });

    const { files } = req.body || {};
    if (!Array.isArray(files) || !files.length) return res.status(400).json({ ok: false, error: 'files required' });

    const stmt = db.prepare(
      'INSERT INTO files(id,userId,name,type,size,uploadedAt,tag,dataBase64) VALUES(?,?,?,?,?,?,?,?)'
    );

    db.serialize(() => {
      for (const f of files) {
        stmt.run([
          f.id,
          user.id,
          f.name,
          f.type || null,
          f.size,
          f.uploadedAt,
          f.tag || null,
          f.dataBase64,
        ]);
      }
      stmt.finalize((err) => {
        if (err) return res.status(500).json({ ok: false, error: 'Upload failed' });
        return res.json({ ok: true });
      });
    });
  } catch (e) {
    return res.status(500).json({ ok: false, error: 'Upload failed' });
  }
});

app.delete('/api/files/:id', async (req, res) => {
  const authRes = requireAuth(req, res);
  if (authRes) return authRes;

  try {
    const user = await getUserByUsername(req.authUsername);
    if (!user) return res.status(401).json({ ok: false, error: 'Unauthorized' });

    const fileId = req.params.id;
    db.run('DELETE FROM files WHERE id = ? AND userId = ?', [fileId, user.id], function (err) {
      if (err) return res.status(500).json({ ok: false, error: 'Delete failed' });
      return res.json({ ok: true, deleted: this.changes > 0 });
    });
  } catch (e) {
    return res.status(500).json({ ok: false, error: 'Delete failed' });
  }
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});

