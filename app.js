(() => {
  const $ = id => document.getElementById(id);
  const ESPS = ['Medicina Interna', 'Cirugía General', 'Pediatría', 'Ginecología y Obstetricia', 'Urgencias', 'Salud Pública', 'Otras'];
  const COLORS = ['#5500E3', '#943FFA', '#330063', '#B94B43', '#2E7D6B', '#C77700', '#4A5AA8'];
  const EMOJI = ['🫀', '🔪', '👶', '🤰', '🚑', '🏥', '📘'];

  // OPCIONAL: si algo falla, escribe aquí tu usuario y repo, por ejemplo 'sofia123' y 'anatonotes'.
  const MANUAL_OWNER = '';
  const MANUAL_REPO = '';

  const h = location.hostname, seg = location.pathname.split('/')[1] || '';
  const GH = {
    owner: MANUAL_OWNER || (h.endsWith('github.io') ? h.split('.')[0] : 'TU_USUARIO'),
    repo: MANUAL_REPO || (h.endsWith('github.io') ? (seg && !seg.endsWith('.html') ? seg : h) : 'TU_REPO'),
    branch: 'main'
  };

  let pages = [], token = sessionStorage.getItem('anato_token') || '', cache = {};
  let manage = false, selected = new Set(), list = [], idx = -1;
  const isOwner = () => !!token;

  // ---------- utilidades ----------
  const notice = (msg, err) => { const n = $('notice'); n.textContent = msg || ''; n.className = 'notice' + (err ? ' err' : ''); n.style.display = msg ? 'block' : 'none'; };
  const el = (t, c, txt) => { const e = document.createElement(t); if (c) e.className = c; if (txt != null) e.textContent = txt; return e; };
  const enc = s => { let b = ''; new TextEncoder().encode(s).forEach(x => b += String.fromCharCode(x)); return btoa(b); };
  const dec = b => new TextDecoder().decode(Uint8Array.from(atob(b.replace(/\n/g, '')), c => c.charCodeAt(0)));
  const fmt = d => new Date(d).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });

  function dlg(msg, { input = false, cancel = true } = {}) {
    return new Promise(res => {
      $('dlg-msg').textContent = msg;
      const i = $('dlg-input'); i.style.display = input ? 'block' : 'none'; i.value = '';
      $('dlg-cancel').style.display = cancel ? '' : 'none';
      $('dlg-back').style.display = 'flex'; if (input) i.focus();
      const done = v => { $('dlg-back').style.display = 'none'; $('dlg-ok').onclick = $('dlg-cancel').onclick = null; res(v); };
      $('dlg-ok').onclick = () => done(input ? i.value.trim() : true);
      $('dlg-cancel').onclick = () => done(input ? null : false);
    });
  }

  // ---------- GitHub API (solo funciona con tu token) ----------
  async function api(path, opts = {}) {
    const r = await fetch(`https://api.github.com/repos/${GH.owner}/${GH.repo}/${path}`, {
      ...opts, headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, ...(opts.headers || {}) }
    });
    if (!r.ok) { const e = new Error('GitHub ' + r.status); e.status = r.status; throw e; }
    return r.status === 204 ? null : r.json();
  }
  function explain(e) {
    const repo = `${GH.owner}/${GH.repo}`;
    if (e.status === 401) return 'El token es inválido o ya venció. Crea uno nuevo.';
    if (e.status === 403) return 'El token no tiene permiso de escritura. En Contents debe decir Read and write.';
    if (e.status === 404) return `No encuentro el repo "${repo}" con ese token. Revisa que el token incluya ese repo y que el nombre sea exacto (o escríbelo en MANUAL_OWNER y MANUAL_REPO en app.js).`;
    if (e.status === 409 || e.status === 422) return 'Conflicto al guardar. Intenta de nuevo.';
    return e.message;
  }
  async function getFile(path) {
    try { const j = await api(`contents/${path}?ref=${GH.branch}&t=${Date.now()}`); return { sha: j.sha, text: dec(j.content) }; }
    catch (e) { if (e.status === 404) return null; throw e; }
  }
  const put = (path, text, msg, sha) => api(`contents/${path}`, { method: 'PUT', body: JSON.stringify({ message: msg, content: enc(text), branch: GH.branch, sha }) });
  async function remove(path, msg) {
    const f = await api(`contents/${path}?ref=${GH.branch}`).catch(() => null);
    if (f) await api(`contents/${path}`, { method: 'DELETE', body: JSON.stringify({ message: msg, sha: f.sha, branch: GH.branch }) });
  }
  async function mutate(fn, msg) {
    for (let t = 0; t < 3; t++) {
      const f = await getFile('manifest.json');
      const m = f ? JSON.parse(f.text) : { pages: [] };
      fn(m);
      try { await put('manifest.json', JSON.stringify(m, null, 2), msg, f && f.sha); pages = m.pages; return; }
      catch (e) { if (e.status !== 409 && e.status !== 422) throw e; }
    }
    throw new Error('Conflicto al guardar, intenta de nuevo');
  }
  const run = async (label, fn) => {
    try { notice(label); await fn(); notice(''); }
    catch (e) { notice('No se pudo guardar: ' + explain(e), true); }
    render();
  };

  // ---------- carga ----------
  async function load() {
    try { const r = await fetch('manifest.json?t=' + Date.now()); pages = r.ok ? (await r.json()).pages || [] : []; } catch { pages = []; }
    if (token) { try { const j = await api(''); GH.branch = j.default_branch || GH.branch; } catch (e) {} }
    render();
  }

  // ---------- modo editora ----------
  function applyOwner() {
    document.body.classList.toggle('viewer', !isOwner());
    const b = $('owner-btn'); b.classList.toggle('active', isOwner());
    b.textContent = isOwner() ? 'Salir de modo editora' : 'Modo editora';
    $('section-note').textContent = isOwner() ? 'Modo editora activo' : 'Solo lectura';
    if (!isOwner()) { manage = false; selected.clear(); }
    render();
  }
  $('owner-btn').onclick = async () => {
    if (isOwner()) { token = ''; sessionStorage.removeItem('anato_token'); return applyOwner(); }
    const t = await dlg('Pega tu código de editora (token de GitHub).', { input: true });
    if (!t) return;
    token = t.replace(/\s+/g, '');
    try {
      const j = await api('');
      GH.branch = j.default_branch || GH.branch;
      sessionStorage.setItem('anato_token', token);
      applyOwner(); notice('');
    } catch (e) { token = ''; applyOwner(); notice(explain(e), true); }
  };

  // ---------- subir ----------
  async function upload(files) {
    if (!isOwner()) return;
    const esp = $('esp-new').value, added = [];
    await run('Subiendo…', async () => {
      for (const f of [...files].filter(f => /\.html?$/i.test(f.name))) {
        const text = await f.text(), id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
        const tm = text.match(/<title[^>]*>([^<]*)<\/title>/i);
        await put(`pages/${id}.html`, text, 'Subir ' + f.name);
        cache[id] = text;
        added.push({ id, title: (tm && tm[1].trim()) || f.name.replace(/\.html?$/i, ''), esp, file: `pages/${id}.html`, notes: '', date: new Date().toISOString() });
      }
      if (added.length) await mutate(m => m.pages.push(...added), `Agregar ${added.length} página(s)`);
    });
    if (added.length) notice(`${added.length} página(s) subida(s). Los visitantes la verán en ~1 minuto, cuando GitHub Pages termine de publicar.`);
  }
  $('hero-upload').onclick = () => $('file-input').click();
  $('file-input').onchange = e => { upload(e.target.files); e.target.value = ''; };
  const dz = $('dropzone');
  ['dragover', 'dragenter'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('over'); }));
  dz.addEventListener('drop', e => upload(e.dataTransfer.files));

  // ---------- editar / borrar / mover ----------
  const update = (ids, patch, msg) => run('Guardando…', () => mutate(m => m.pages.forEach(p => { if (ids.includes(p.id)) Object.assign(p, patch); }), msg));
  async function delPages(ids) {
    if (!isOwner() || !ids.length) return;
    if (!await dlg(`¿Eliminar ${ids.length} página(s)? No se puede deshacer desde aquí.`)) return;
    await run('Eliminando…', async () => {
      for (const id of ids) { const p = pages.find(x => x.id === id); if (p) await remove(p.file, 'Eliminar ' + p.title); }
      await mutate(m => { m.pages = m.pages.filter(p => !ids.includes(p.id)); }, 'Eliminar páginas');
    });
    selected.clear(); if ($('study').classList.contains('open')) closeStudy();
  }

  // ---------- repisas ----------
  function render() {
    $('count-pill').textContent = pages.length + (pages.length === 1 ? ' página' : ' páginas');
    $('hero-study').disabled = !pages.length;
    $('manage-bar').style.display = isOwner() ? 'flex' : 'none';
    $('btn-select-mode').classList.toggle('active', manage);
    $('btn-select-all').style.display = manage ? '' : 'none';
    $('bulk-bar').classList.toggle('show', manage && selected.size > 0);
    $('bulk-count').textContent = selected.size + ' seleccionadas';
    const root = $('shelves'); root.innerHTML = ''; root.className = manage ? 'manage-mode' : '';
    if (!pages.length) { root.append(el('div', 'empty', isOwner() ? 'Aún no hay páginas. Sube tus HTML arriba.' : 'Todavía no hay páginas publicadas.')); return; }
    ESPS.forEach((esp, ei) => {
      const ps = pages.filter(p => p.esp === esp); if (!ps.length) return;
      const blk = el('div', 'shelf-block'), lab = el('div', 'shelf-label');
      lab.append(el('h3', '', esp), el('span', '', ps.length + (ps.length === 1 ? ' página' : ' páginas')));
      const shelf = el('div', 'shelf');
      ps.forEach(p => {
        const w = el('div', 'book-wrap' + (selected.has(p.id) ? ' selected' : ''));
        const b = el('button', 'book'); b.type = 'button'; b.style.background = COLORS[ei];
        b.append(el('div', 'book-emoji', EMOJI[ei]), el('div', 'book-title', p.title), el('div', 'book-date', fmt(p.date)));
        b.onclick = () => manage ? toggle(p.id) : openStudy(p.id);
        const chk = el('button', 'book-check', '✓'); chk.type = 'button'; chk.onclick = e => { e.stopPropagation(); toggle(p.id); };
        const q = el('div', 'book-quick');
        const ed = el('button', 'book-mini-btn', '✎'); ed.onclick = () => { openStudy(p.id); $('study-edit').click(); };
        const dl = el('button', 'book-mini-btn del', '🗑'); dl.onclick = () => delPages([p.id]);
        q.append(ed, dl);
        const sel = el('select', 'book-esp-select'); fillEsp(sel, p.esp); sel.onchange = () => update([p.id], { esp: sel.value }, 'Mover página');
        w.append(b, chk, q, sel); shelf.append(w);
      });
      blk.append(lab, shelf); root.append(blk);
    });
  }
  function fillEsp(s, v) { s.innerHTML = ''; ESPS.forEach(e => { const o = el('option', '', e); o.value = e; s.append(o); }); if (v) s.value = v; }
  ['esp-new', 'bulk-esp', 'study-esp-quick', 'ed-esp'].forEach(id => fillEsp($(id)));
  const toggle = id => { selected.has(id) ? selected.delete(id) : selected.add(id); render(); };
  $('btn-select-mode').onclick = () => { manage = !manage; selected.clear(); render(); };
  $('btn-select-all').onclick = () => { pages.forEach(p => selected.add(p.id)); render(); };
  $('bulk-cancel').onclick = () => { manage = false; selected.clear(); render(); };
  $('bulk-move').onclick = async () => { await update([...selected], { esp: $('bulk-esp').value }, 'Mover páginas'); selected.clear(); render(); };
  $('bulk-delete').onclick = () => delPages([...selected]);
  $('btn-clear-all').onclick = () => delPages(pages.map(p => p.id));

  // ---------- modo estudio ----------
  const cur = () => list[idx];
  function openStudy(id) {
    const p = pages.find(x => x.id === id); if (!p) return;
    list = pages.filter(x => x.esp === p.esp); idx = list.findIndex(x => x.id === id);
    $('study').classList.add('open'); showStudy();
  }
  function showStudy() {
    const p = cur(); if (!p) return;
    $('study-title').textContent = p.title; $('study-count').textContent = `${p.esp} · ${idx + 1} de ${list.length}`;
    const f = $('study-frame'); cache[p.id] ? (f.removeAttribute('src'), f.srcdoc = cache[p.id]) : (f.removeAttribute('srcdoc'), f.src = p.file);
    $('study-prev').disabled = idx <= 0; $('study-next').disabled = idx >= list.length - 1;
    $('study-notes').textContent = p.notes || 'Sin notas todavía.'; $('study-notes').classList.remove('show');
    $('study-edit-box').classList.remove('show');
    $('study-esp-quick').value = p.esp; $('ed-title').value = p.title; $('ed-esp').value = p.esp; $('ed-notes').value = p.notes || '';
  }
  function closeStudy() { $('study').classList.remove('open'); $('study-frame').removeAttribute('src'); $('study-frame').removeAttribute('srcdoc'); }
  $('study-close').onclick = closeStudy;
  $('study-prev').onclick = () => { idx--; showStudy(); };
  $('study-next').onclick = () => { idx++; showStudy(); };
  $('study-reveal').onclick = () => $('study-notes').classList.toggle('show');
  $('study-open').onclick = () => { const p = cur(); if (p) window.open(p.file, '_blank', 'noopener'); };
  $('hero-study').onclick = () => pages.length && openStudy(pages[0].id);
  $('study-edit').onclick = () => isOwner() && $('study-edit-box').classList.toggle('show');
  $('study-esp-quick').onchange = async () => { const p = cur(); if (p) { await update([p.id], { esp: $('study-esp-quick').value }, 'Mover página'); closeStudy(); } };
  $('ed-done').onclick = async () => {
    const p = cur(); if (!p || !isOwner()) return;
    await update([p.id], { title: $('ed-title').value.trim() || p.title, esp: $('ed-esp').value, notes: $('ed-notes').value }, 'Editar datos');
    closeStudy();
  };
  $('study-delete').onclick = $('ed-delete').onclick = () => cur() && delPages([cur().id]);
  document.addEventListener('keydown', e => {
    if (!$('study').classList.contains('open') || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (e.key === 'Escape') closeStudy();
    if (e.key === 'ArrowLeft' && idx > 0) { idx--; showStudy(); }
    if (e.key === 'ArrowRight' && idx < list.length - 1) { idx++; showStudy(); }
  });

  // ---------- inicio ----------
  load().then(applyOwner);
})();
