(() => {
  // ===== Simple auth (frontend) =====
  // Stores on backend: users table
  // Frontend: validates password locally (PBKDF2) then asks backend to issue a session token.

  const regUser = document.getElementById('regUser');
  const regPass = document.getElementById('regPass');
  const loginUser = document.getElementById('loginUser');
  const loginPass = document.getElementById('loginPass');
  const messageEl = document.getElementById('message');
  const registerBtn = document.getElementById('registerBtn');
  const loginBtn = document.getElementById('loginBtn');
  const goBack = document.getElementById('goBack');

  const SESSION_KEY = 'current_user_v1';

  function setMessage(text, kind = '') {
    messageEl.classList.remove('ok', 'err');
    if (kind) messageEl.classList.add(kind);
    messageEl.textContent = text;
  }

  function b64FromBytes(bytes) {
    let s = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      s += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(s);
  }

  function bytesFromB64(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function normalizeUsername(u) {
    return String(u).trim().toLowerCase();
  }

  async function deriveHashPBKDF2(password, saltBytes, iterations) {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      enc.encode(password),
      'PBKDF2',
      false,
      ['deriveBits']
    );

    const bits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: saltBytes,
        iterations,
        hash: 'SHA-256',
      },
      keyMaterial,
      256
    );

    return new Uint8Array(bits);
  }

  async function register() {
    const username = normalizeUsername(regUser.value);
    const password = regPass.value;

    if (!username) return setMessage('Username required.', 'err');
    if (!password || password.length < 4) return setMessage('Password min 4 characters.', 'err');

    const saltBytes = crypto.getRandomValues(new Uint8Array(16));
    const iterations = 120000;
    const hashBytes = await deriveHashPBKDF2(password, saltBytes, iterations);

    const saltB64 = b64FromBytes(saltBytes);
    const hashB64 = b64FromBytes(hashBytes);

    try {
      const r = await fetch('http://localhost:3000/api/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, saltB64, hashB64, iterations }),
      });
      const data = await r.json().catch(() => ({}));

      if (!r.ok || !data.ok) {
        return setMessage(data.error || 'Register failed.', 'err');
      }

      setMessage('Account created. Login now.', 'ok');
    } catch (e) {
      console.error(e);
      setMessage('Server register failed. Check server is running (localhost:3000).', 'err');
    }
  }

  async function login() {
    const username = normalizeUsername(loginUser.value);
    const password = loginPass.value;

    if (!username) return setMessage('Username required.', 'err');
    if (!password) return setMessage('Password required.', 'err');

    // Backend se user data (salt + iterations + hash) lein.
    // Taaki PBKDF2 compare backend ke against ho sake.
    try {
      const rUser = await fetch(`http://localhost:3000/api/user/${encodeURIComponent(username)}`);
      const u = await rUser.json().catch(() => ({}));

      if (!rUser.ok || !u?.ok) {
        return setMessage(u.error || 'Account not found.', 'err');
      }

      const saltBytes = bytesFromB64(u.user.saltB64);
      const iterations = u.user.iterations;
      const hashB64FromPw = b64FromBytes(await deriveHashPBKDF2(password, saltBytes, iterations));

      if (hashB64FromPw !== u.user.hashB64) {
        return setMessage('Invalid password.', 'err');
      }

      // Backend login token issue
      const r = await fetch('http://localhost:3000/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, hashB64: hashB64FromPw }),
      });
      const data = await r.json().catch(() => ({}));

      if (!r.ok || !data.ok) {
        return setMessage(data.error || 'Login failed.', 'err');
      }

      localStorage.setItem(SESSION_KEY, data.token);
      setMessage('Login successful. Redirecting...', 'ok');

      setTimeout(() => {
        window.location.href = './index.html';
      }, 600);
    } catch (e) {
      console.error(e);
      setMessage('Server login failed. Check server is running (localhost:3000).', 'err');
    }
  }

  registerBtn.addEventListener('click', () => register().catch(console.error));
  loginBtn.addEventListener('click', () => login().catch(console.error));

  goBack.addEventListener('click', () => {
    window.location.href = './index.html';
  });

  messageEl.textContent = '';
})();

