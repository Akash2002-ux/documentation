(() => {
  const currentUser = window.__authSession?.requireLogin?.();
  if (!currentUser) return;

  // Logged-in user ke liye per-user storage key
  const STORAGE_KEY_PREFIX = 'uploaded_documents_user_';
  const STORAGE_KEY_SUFFIX = '_v1';
  const STORAGE_KEY = `${STORAGE_KEY_PREFIX}${encodeURIComponent(currentUser)}${STORAGE_KEY_SUFFIX}`;

  const fileInput = document.getElementById('fileInput');
  const uploadBtn = document.getElementById('uploadBtn');
  const logoutBtn = document.getElementById('logoutBtn');
  const logoutBtnTop = document.getElementById('logoutBtnTop');

  const clearAllBtn = document.getElementById('clearAllBtn');


  const tagInput = document.getElementById('tagInput');
  const storageLimit = document.getElementById('storageLimit');

  const filesTbody = document.getElementById('filesTbody');
  const emptyState = document.getElementById('emptyState');

  const searchInput = document.getElementById('searchInput');
  const sortSelect = document.getElementById('sortSelect');

  const messageEl = document.getElementById('message');

  /** @type {{id:string,name:string,type:string,size:number,uploadedAt:number,tag:string,dataBase64:string}[]} */
  let state = [];

  function setMessage(text, kind = '') {
    messageEl.classList.remove('ok', 'err');
    if (kind) messageEl.classList.add(kind);
    messageEl.textContent = text;
  }

  function bytesToKB(bytes) {
    return Math.ceil(bytes / 1024);
  }

  function gbToBytes(gb) {
    return gb * 1024 * 1024 * 1024;
  }

  function safeParseJSON(str, fallback) {
    try { return JSON.parse(str); } catch { return fallback; }
  }

  function loadState() {
    const raw = localStorage.getItem(STORAGE_KEY);
    state = raw ? safeParseJSON(raw, []) : [];
    if (!Array.isArray(state)) state = [];
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function estimateNewTotalKB(newItems) {
    const current = localStorage.getItem(STORAGE_KEY) || '[]';
    const currentObj = safeParseJSON(current, []);
    const merged = [...currentObj, ...newItems];
    const nextRaw = JSON.stringify(merged);
    return Math.ceil(nextRaw.length / 1024);
  }

  function formatDate(ts) {
    const d = new Date(ts);
    return d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>\"]/g, (c) => ({ '&': '&amp;', '<': '<', '>': '>', '"': '"' }[c]));
  }

  async function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('File read failed'));
      reader.onload = () => {
        const result = String(reader.result || '');
        const parts = result.split(',', 2);
        const payload = parts.length === 2 ? parts[1] : result;
        resolve(payload);
      };
      reader.readAsDataURL(file);
    });
  }

  function render() {
    const q = (searchInput.value || '').trim().toLowerCase();
    const sort = sortSelect.value;

    let items = [...state];


    if (q) {
      items = items.filter(it => {
        const hay = `${it.name} ${it.tag}`.toLowerCase();
        return hay.includes(q);
      });
    }

    items.sort((a, b) => {
      if (sort === 'newest') return b.uploadedAt - a.uploadedAt;
      if (sort === 'oldest') return a.uploadedAt - b.uploadedAt;
      if (sort === 'nameAsc') return a.name.localeCompare(b.name);
      if (sort === 'nameDesc') return b.name.localeCompare(a.name);
      return 0;
    });

    filesTbody.innerHTML = '';
    emptyState.hidden = items.length !== 0;
    if (items.length === 0) return;

    for (const it of items) {
      const tr = document.createElement('tr');

      const tdName = document.createElement('td');
      tdName.innerHTML = `
        <div class="file-cell">
          <div class="file-name">${escapeHtml(it.name)}</div>
          <div class="file-sub">${escapeHtml(it.type || 'unknown')}</div>
        </div>
      `;

      const tdTag = document.createElement('td');
      tdTag.innerHTML = it.tag
        ? `<span class="tag-pill">${escapeHtml(it.tag)}</span>`
        : `<span class="file-sub">—</span>`;

      const tdSize = document.createElement('td');
      tdSize.textContent = `${bytesToKB(it.size)} KB`;

      const tdUploaded = document.createElement('td');
      tdUploaded.textContent = formatDate(it.uploadedAt);

      const tdActions = document.createElement('td');
      tdActions.className = 'actions-cell';

      const previewBtn = document.createElement('button');
      previewBtn.className = 'small-btn primary';
      previewBtn.textContent = 'Preview';
      previewBtn.addEventListener('click', () => {
        window.location.href = `./preview.html?id=${encodeURIComponent(it.id)}`;
      });

      const downloadBtn = document.createElement('button');
      downloadBtn.className = 'small-btn primary';
      downloadBtn.textContent = 'Download';
      downloadBtn.addEventListener('click', () => downloadItem(it));

      const delBtn = document.createElement('button');
      delBtn.className = 'small-btn danger';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', async () => {
        if (!confirm(`Delete "${it.name}" ?`)) return;
        const r = await apiFetch(`http://localhost:3000/api/files/${encodeURIComponent(it.id)}`, { method: 'DELETE' });
        if (!r.ok || !r.data?.ok) {
          setMessage(r.data?.error || 'Delete failed.', 'err');
          return;
        }
        await loadFromServer();
        setMessage('File deleted.', 'ok');
      });

      // Column ordering: File | Tag | Size | Uploaded | Actions (index.html ke table headers ke hisaab se)
      // Preview button (separate) ko currently Actions me hi add kiya ja raha hai.

      tdActions.appendChild(downloadBtn);
      tdActions.appendChild(previewBtn);
      tdActions.appendChild(delBtn);


      tr.appendChild(tdName);
      tr.appendChild(tdTag);
      tr.appendChild(tdSize);
      tr.appendChild(tdUploaded);
      tr.appendChild(tdActions);

      filesTbody.appendChild(tr);
    }
  }

  function downloadItem(it) {
    const mime = it.type || 'application/octet-stream';
    const dataUrl = `data:${mime};base64,${it.dataBase64}`;


    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = it.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function getSelectedFiles() {
    return Array.from(fileInput.files || []);
  }

  // Multiple-select ya drag-drop ke baad selection ko pending me rakhte hain
  // taaki upload ke baad dobara select na karna pade.
  let pendingFiles = [];
  let isUploading = false;

  async function apiFetch(url, options = {}) {
    const token = localStorage.getItem('current_user_v1');
    const headers = options.headers ? { ...options.headers } : {};
    if (token) headers['Authorization'] = token;
    const r = await fetch(url, { ...options, headers });
    const data = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, data };
  }

  async function uploadFiles() {
    if (isUploading) return;
    const files = pendingFiles.length ? pendingFiles : getSelectedFiles();

    if (!files.length) {
      setMessage('Please select one or more files.', 'err');
      return;
    }

    isUploading = true;


    const tag = (tagInput.value || '').trim();
    const limitGB = Number(storageLimit.value || 0);
    if (!Number.isFinite(limitGB) || limitGB <= 0) {
      setMessage('Storage limit invalid. (GB)', 'err');
      return;
    }

    setMessage('Uploading...');

    const newItems = [];
    try {
      for (const file of files) {
        const base64 = await fileToBase64(file);
        newItems.push({
          id: cryptoRandomId(),
          name: file.name,
          type: file.type,
          size: file.size,
          uploadedAt: Date.now(),
          tag,
          dataBase64: base64,
        });
      }

      const usedKB = estimateNewTotalKB(newItems);
      const limitBytes = gbToBytes(limitGB);
      const limitKB = Math.ceil(limitBytes / 1024);

      if (usedKB > limitKB) {
        setMessage(`Storage limit exceeded. Est. ${usedKB} KB > ${limitGB} GB. (Reduce files/size or increase limit)`, 'err');
        return;
      }

      // Server upload
      const payload = { files: newItems };
      const r = await apiFetch('http://localhost:3000/api/files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!r.ok || !r.data?.ok) {
        setMessage(r.data?.error || 'Upload failed on server.', 'err');
        return;
      }

      pendingFiles = [];
      fileInput.value = '';

      // refresh list
      await loadFromServer();
      setMessage(`${newItems.length} file(s) uploaded successfully.`, 'ok');
    } catch (e) {
      console.error(e);
      setMessage('Upload failed. Try again with smaller files.', 'err');
    } finally {
      isUploading = false;
    }
  }


  function cryptoRandomId() {
    if (window.crypto && crypto.getRandomValues) {
      const arr = new Uint8Array(16);
      crypto.getRandomValues(arr);
      return Array.from(arr).map(b => b.toString(16).padStart(2, '0')).join('');
    }
    return String(Date.now()) + Math.random().toString(16).slice(2);
  }

  function clearAll() {
    if (!confirm('Delete all uploaded files stored in this browser?')) return;
    localStorage.removeItem(STORAGE_KEY);
    loadState();
    render();
    setMessage('All files cleared.', 'ok');
  }

  function initDropzone() {
    const dz = document.querySelector('.dropzone');

    dz.addEventListener('dragover', (e) => {
      e.preventDefault();
      dz.style.borderColor = 'rgba(49,210,124,.8)';
      dz.style.background = 'rgba(49,210,124,.08)';
    });

    dz.addEventListener('dragleave', () => {
      dz.style.borderColor = 'rgba(79,140,255,.6)';
      dz.style.background = 'rgba(79,140,255,.08)';
    });

    dz.addEventListener('drop', (e) => {
      e.preventDefault();
      dz.style.borderColor = 'rgba(79,140,255,.6)';
      dz.style.background = 'rgba(79,140,255,.08)';

      const dt = e.dataTransfer;
      if (!dt || !dt.files || !dt.files.length) return;

      fileInput.files = dt.files;
      pendingFiles = Array.from(dt.files);
      setMessage(`${dt.files.length} file(s) ready. Click Upload.`, '');
    });

    dz.addEventListener('click', () => fileInput.click());
  }

  function initEvents() {
    // One-shot selection: select hone ke saath Upload auto start (user ko 2 baar click nahi karna padega)
    uploadBtn.addEventListener('click', uploadFiles);

    const doLogout = () => {
      if (!confirm('Logout karein?')) return;
      window.__authSession?.logout?.();
      window.location.href = './auth.html';
    };

    if (logoutBtn) logoutBtn.addEventListener('click', doLogout);
    if (logoutBtnTop) logoutBtnTop.addEventListener('click', doLogout);



    clearAllBtn.addEventListener('click', clearAll);


    searchInput.addEventListener('input', render);
    sortSelect.addEventListener('change', render);

    fileInput.addEventListener('change', () => {
      const count = getSelectedFiles().length;
      if (count) setMessage(`${count} file(s) selected. Click Upload.`, '');
      pendingFiles = []; // normal select use ho raha hai
    });
  }

  async function loadFromServer() {
    const r = await apiFetch('http://localhost:3000/api/files');
    if (!r.ok || !r.data?.ok) {
      setMessage(r.data?.error || 'Failed to load files from server.', 'err');
      state = [];
      render();
      return;
    }
    state = Array.isArray(r.data.files) ? r.data.files : [];
    render();
  }

  function init() {
    initDropzone();
    initEvents();
    loadFromServer().catch((e) => {
      console.error(e);
      setMessage('Server load failed.', 'err');
      render();
    });
    setMessage('Ready. Server-based upload/download enabled.', '');
  }

  init();
})();

