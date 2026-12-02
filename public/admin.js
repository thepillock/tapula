(function () {
'use strict';
const app = document.getElementById('app');
const $ = (s) => app.querySelector(s);
const esc = TapPlayer.esc;
const media = (id) => '/media/' + id;
const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
const ID_RE = /^[a-z0-9]{4,40}$/;
const SWATCHES = ['#ffffff', '#fff4e6', '#f3efe7', '#e6f0ff', '#e5f6ec', '#ffe6ec', '#17161b', '#1f2a4d', '#24453a', '#ff5a36'];
const ACCENTS = ['#ff5a36', '#6c4cf0', '#0f9d8a', '#2f6fed', '#e0457b', '#e89a00', '#17161b'];
const LABEL = { heading: ['H', 'Heading'], text: ['¶', 'Text'], image: ['▣', 'Image'], video: ['▶', 'Video'], audio: ['♪', 'Speech'], quiz: ['?', 'Quiz'], link: ['↗', 'Button link'], button: ['●', 'Button'] };
const AUD_TYPES = ['audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/webm'];
const SPEEDS = [[0.8, 'Slow'], [0.9, 'Relaxed'], [1, 'Normal'], [1.1, 'Brisk'], [1.25, 'Fast']];
let voicesP = null;
let insTab = (() => { try { return localStorage.getItem('tapula_ed_tab'); } catch (e) { return null; } })();
if (!['blocks', 'card', 'lesson'].includes(insTab)) insTab = 'blocks';
let tabScrollReset = false; // scroll the side panel to the top after switching tab
/* lesson variables: comparisons (rules) and changes (button actions) per type */
const OPS = {
  number: [['eq', '='], ['ne', '≠'], ['lt', '<'], ['le', '≤'], ['gt', '>'], ['ge', '≥']],
  text: [['is', 'is'], ['not', 'is not'], ['has', 'contains'], ['empty', 'is empty'], ['filled', 'is not empty']],
  boolean: [['true', 'is true'], ['false', 'is false']],
};
const ACTS = {
  number: [['set', 'set to'], ['add', 'add'], ['sub', 'subtract']],
  text: [['set', 'set to']],
  boolean: [['true', 'set to true'], ['false', 'set to false'], ['toggle', 'switch (toggle)']],
};
const NOVAL = new Set(['empty', 'filled', 'true', 'false', 'toggle']);
const TYPES = [['number', 'Number'], ['text', 'Text'], ['boolean', 'True/false']];
function getVoices(refresh) {
  if (!voicesP || refresh) voicesP = api('GET', '/api/tts/voices' + (refresh ? '?refresh' : '')).catch((e) => ({ enabled: false, error: e.message }));
  return voicesP;
}
function hashKey(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
const audioKey = (b) => hashKey(`${(b.script || '').trim()}|${b.voice || ''}|${b.speed || 1}`);
async function ttsAudio(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Tapula': '1' }, body: JSON.stringify(body) });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || 'Request failed'); }
  return r;
}
const IMG_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const VID_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];
let config = { baseUrl: location.origin, maxUploadMb: 100, me: { name: '', role: 'creator' }, minPassword: 8 };
let cleanup = null;
let editingCourse = null; // lesson open in the editor: uploads and generated audio belong to its tenant
/* roles: platform admin (everything), tenant admin (view, publish, users), course creator (edit lessons) */
const isPlat = () => config.me.role === 'platform';
const canEditRole = () => config.me.role === 'platform' || config.me.role === 'creator';
const canUsersRole = () => config.me.role === 'platform' || config.me.role === 'tenant_admin';
// Tenant users never see the word "tenant": to them a tenant admin is just "Admin".
function roleLabel(r) {
  if (r === 'platform') return 'Platform admin';
  if (r === 'tenant_admin') return isPlat() ? 'Tenant admin' : 'Admin';
  return 'Course creator';
}
let tenantsCache = null;
async function getTenants(refresh) {
  if (!isPlat()) return [];
  if (!tenantsCache || refresh) tenantsCache = await api('GET', '/api/tenants');
  return tenantsCache;
}
const tenantOptions = (list, selected) => list.map((t) => `<option value="${esc(t.id)}"${t.id === selected ? ' selected' : ''}>${esc(t.name)}${t.disabled ? ' (disabled)' : ''}</option>`).join('');

/* ---------------- api ---------------- */
async function api(method, url, body) {
  const r = await fetch(url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json', 'X-Tapula': '1' } : { 'X-Tapula': '1' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (r.status === 401) { location.href = '/login'; throw new Error('Signed out'); }
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    if (j.code === 'must_change') { config.me.mustChange = true; route(); throw new Error(j.error); }
    throw new Error(j.error || r.statusText || 'Request failed');
  }
  return r.status === 204 ? null : r.json();
}
function upload(file, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', '/api/media' + (editingCourse ? '?course=' + encodeURIComponent(editingCourse) : ''));
    x.setRequestHeader('Content-Type', file.type);
    x.setRequestHeader('X-Tapula', '1');
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => {
      let j = {}; try { j = JSON.parse(x.responseText); } catch (e) {}
      if (x.status === 401) { location.href = '/login'; return reject(new Error('Signed out')); }
      x.status >= 200 && x.status < 300 ? resolve(j) : reject(new Error(j.error || 'Upload failed'));
    };
    x.onerror = () => reject(new Error('Network error during upload'));
    x.send(file);
  });
}

/* ---------------- ui helpers ---------------- */
function shell(html) { app.innerHTML = html; }
function message(title, body) {
  shell(`<div class="msg"><div class="brand"><span class="logo"></span>Tapula</div><h1>${esc(title)}</h1><p>${body || ''}</p></div>`);
}
function ago(t) {
  if (!t) return '';
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + ' min ago';
  if (s < 86400) return Math.floor(s / 3600) + ' h ago';
  if (s < 86400 * 7) return Math.floor(s / 86400) + ' d ago';
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
function thumb(card, accent, w, variables) {
  const box = document.createElement('div'); box.className = 'thumb';
  box.style.width = w + 'px'; box.style.height = Math.round(w * 16 / 9) + 'px';
  const inner = document.createElement('div'); inner.className = 'thumb-inner';
  inner.style.transform = `scale(${w / 360})`;
  if (card) inner.appendChild(TapPlayer.renderCard(card, { media, accent, variables }));
  box.appendChild(inner); return box;
}
function twoStep(btn, label, fn) {
  let armed = false, t = null;
  btn.addEventListener('click', () => {
    if (!armed) { armed = true; btn.textContent = btn.classList.contains('ib') ? 'Delete?' : 'Sure?'; btn.classList.add('armed'); t = setTimeout(() => { armed = false; btn.textContent = label; btn.classList.remove('armed'); }, 3000); return; }
    clearTimeout(t); armed = false; btn.classList.remove('armed'); btn.textContent = label; fn();
  });
}
const tip = document.getElementById('tip');
function tipOn(el, text) {
  el.addEventListener('mouseenter', () => { tip.textContent = text; tip.classList.add('on'); });
  el.addEventListener('mousemove', (e) => { tip.style.left = e.clientX + 'px'; tip.style.top = e.clientY + 'px'; });
  el.addEventListener('mouseleave', () => tip.classList.remove('on'));
}
const pct = (x) => Math.round(x * 100) + '%';
const lessonUrl = (id) => config.baseUrl + '/l/' + id;

/* ---------------- boot ---------------- */
(async function () {
  message('Loading…', '');
  try { config = await api('GET', '/api/config'); } catch (e) { if (e.message !== 'Signed out') message('Can’t reach the server', esc(e.message)); return; }
  window.addEventListener('hashchange', route);
  route();
})();

function route() {
  tip.classList.remove('on');
  if (cleanup) { try { cleanup(); } catch (e) {} cleanup = null; }
  const h = location.hash.slice(1);
  if (config.me.mustChange) return showAccount(true);
  if (h === 'account') return showAccount(false);
  if (h === 'users') return canUsersRole() ? showUsers() : (location.hash = '');
  if (h === 'tenants') return isPlat() ? showTenants() : (location.hash = '');
  if (h.startsWith('edit-') && ID_RE.test(h.slice(5))) return canEditRole() ? showEditor(h.slice(5)) : (location.hash = 'stats-' + h.slice(5));
  if (h.startsWith('stats-') && ID_RE.test(h.slice(6))) return showStats(h.slice(6));
  showHome();
}

/* ---------------- account & users ---------------- */
function userMenu() {
  const me = config.me;
  const badge = me.role === 'creator' ? '' : ` <span class="badge">${esc(roleLabel(me.role))}</span>`;
  return `<span class="who">${esc(me.name || me.username)}${badge}</span>
    <a class="btn ghost signout" href="#account">Account</a>
    ${isPlat() ? '<a class="btn ghost signout" href="#tenants">Tenants</a>' : ''}
    ${canUsersRole() ? '<a class="btn ghost signout" href="#users">Users</a>' : ''}
    <button class="btn ghost signout" id="out">Sign out</button>`;
}
function wireUserMenu() {
  const o = $('#out');
  if (o) o.addEventListener('click', async () => { await api('POST', '/api/logout').catch(() => {}); location.href = '/login'; });
}
function genPassword() {
  const a = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => a[b % a.length]).join('');
}
function formMsg(el, text, ok) { el.textContent = text; el.className = 'form-msg ' + (ok ? 'ok' : 'err'); }

function showAccount(forced) {
  const me = config.me;
  shell(`<div class="st narrow">
    <div class="st-top">${forced ? '<div class="brand"><span class="logo"></span>Tapula</div>' : '<a class="btn ghost" href="#">← Lessons</a>'}<span class="sp"></span>${forced ? '<button class="btn ghost signout" id="out">Sign out</button>' : ''}</div>
    <h1>${forced ? 'Choose a new password' : 'Your account'}</h1>
    <p class="sub">${forced ? 'Your account was set up with a temporary password. Pick your own to continue.' : `Signed in as <b>${esc(me.username)}</b> (${esc(roleLabel(me.role).toLowerCase())}${me.tenantName ? ', ' + esc(me.tenantName) : ''}).`}</p>
    ${forced ? '' : `<form class="panel form" id="nameF"><h3>Display name</h3><p class="note">Shown next to lessons you edit.</p>
      <div class="frow2"><input class="in" id="nm" maxlength="60"><button class="btn primary">Save</button></div><div class="form-msg" id="nameMsg"></div></form>`}
    <form class="panel form" id="pwF"><h3>Change password</h3><p class="note">At least ${config.minPassword} characters. Signs you out on your other devices.</p>
      <label class="fld"><span>${forced ? 'Temporary password' : 'Current password'}</span><input class="in" type="password" id="cur" autocomplete="current-password" required></label>
      <label class="fld"><span>New password</span><input class="in" type="password" id="nw" autocomplete="new-password" required minlength="${config.minPassword}"></label>
      <label class="fld"><span>Repeat new password</span><input class="in" type="password" id="nw2" autocomplete="new-password" required></label>
      <div class="row" style="margin-top:14px"><button class="btn primary">Change password</button></div><div class="form-msg" id="pwMsg"></div></form>
  </div>`);
  wireUserMenu();
  const nf = $('#nameF');
  if (nf) {
    $('#nm').value = me.name || '';
    nf.addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await api('PATCH', '/api/me', { name: $('#nm').value }); me.name = $('#nm').value.trim(); formMsg($('#nameMsg'), 'Saved.', true); }
      catch (x) { formMsg($('#nameMsg'), x.message); }
    });
  }
  $('#pwF').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('#pwMsg');
    if ($('#nw').value !== $('#nw2').value) return formMsg(msg, 'The new passwords don\u2019t match.');
    try {
      await api('POST', '/api/me/password', { current: $('#cur').value, next: $('#nw').value });
      $('#pwF').reset();
      if (forced) { me.mustChange = false; location.hash = ''; route(); return; }
      formMsg(msg, 'Password changed.', true);
    } catch (x) { formMsg(msg, x.message); }
  });
}

async function showUsers() {
  const plat = isPlat();
  let tenants = [];
  if (plat) { try { tenants = await getTenants(true); } catch (x) { tenants = []; } }
  const roleChoices = plat ? ['creator', 'tenant_admin', 'platform'] : ['creator', 'tenant_admin'];
  const roleOpts = (sel) => roleChoices.map((r) => `<option value="${r}"${r === sel ? ' selected' : ''}>${esc(roleLabel(r))}</option>`).join('');
  shell(`<div class="st">
    <div class="st-top"><a class="btn ghost" href="#">← Lessons</a><span class="sp"></span>${plat ? '<a class="btn ghost" href="#tenants">Tenants</a>' : ''}</div>
    <h1>Users</h1><p class="sub">${plat
      ? 'Course creators edit their tenant’s lessons. Tenant admins view lessons and stats, publish, and manage their tenant’s users. Platform admins see everything.'
      : 'Course creators can create, edit and publish lessons. Admins can view lessons and stats, publish them, and manage users.'}</p>
    ${plat && !tenants.length ? '<div class="panel"><p class="note" style="margin:0">Create a tenant first on the <a href="#tenants">Tenants</a> page, then add its users here.</p></div>' : ''}
    <form class="panel form" id="addF"><h3>Add a user</h3><p class="note">They'll be asked to choose their own password the first time they sign in. Usernames must be unique, so use something like <span class="mono">name@company</span>.</p>
      <div class="grid3">
        <label class="fld"><span>Username</span><input class="in" id="au" required autocapitalize="none" spellcheck="false" placeholder="e.g. sam@acme"></label>
        <label class="fld"><span>Display name</span><input class="in" id="an" placeholder="e.g. Sam Smith"></label>
        <label class="fld"><span>Temporary password</span><div class="frow2"><input class="in mono" id="ap" required></div></label>
        <label class="fld"><span>Role</span><select class="in" id="ar">${roleOpts('creator')}</select></label>
        ${plat ? `<label class="fld" id="atW"><span>Tenant</span><select class="in" id="at"><option value="">Choose…</option>${tenantOptions(tenants, (() => { try { return localStorage.getItem('tapula_tenant') || ''; } catch (e) { return ''; } })())}</select></label>` : ''}
      </div>
      <div class="row" style="margin-top:14px"><button class="btn primary">Add user</button></div><div class="form-msg" id="addMsg"></div></form>
    <div class="panel"><h3>Accounts</h3><div style="overflow-x:auto"><table class="recent users" id="ut"></table></div></div>
  </div>`);
  wireUserMenu();
  $('#ap').value = genPassword();
  const syncTenant = () => { const w = $('#atW'); if (w) w.hidden = $('#ar').value === 'platform'; };
  $('#ar').addEventListener('change', syncTenant); syncTenant();
  $('#addF').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pw = $('#ap').value, un = $('#au').value.trim().toLowerCase(), role = $('#ar').value;
    const body = { username: un, name: $('#an').value, password: pw, role };
    if (plat && role !== 'platform') body.tenantId = $('#at').value;
    try {
      await api('POST', '/api/users', body);
      formMsg($('#addMsg'), `Added ${un}. Send them their username and temporary password: ${pw}`, true);
      $('#au').value = ''; $('#an').value = ''; $('#ap').value = genPassword();
      load();
    } catch (x) { formMsg($('#addMsg'), x.message); }
  });
  load();

  async function load() {
    let users;
    try { users = await api('GET', '/api/users'); } catch (x) { const t = $('#ut'); if (t) t.innerHTML = `<tr><td>${esc(x.message)}</td></tr>`; return; }
    const t = $('#ut'); if (!t) return;
    t.innerHTML = `<thead><tr><th>Username</th><th>Name</th>${plat ? '<th>Tenant</th>' : ''}<th>Role</th><th>Status</th><th>Last sign-in</th><th></th></tr></thead><tbody></tbody>`;
    const tb = t.querySelector('tbody');
    users.forEach((u) => {
      const self = u.id === config.me.id;
      const tr = document.createElement('tr');
      const status = u.disabled ? '<span class="badge">Disabled</span>' : u.mustChange ? '<span class="badge warn">Awaiting first sign-in</span>' : '<span class="badge live">Active</span>';
      tr.innerHTML = `<td class="mono">${esc(u.username)}${self ? ' <span class="muted">(you)</span>' : ''}</td><td class="nm"></td>${plat ? '<td class="tn"></td>' : ''}<td class="rl"></td><td class="stc">${status}</td><td>${u.lastLogin ? esc(ago(u.lastLogin)) : '<span class="muted">never</span>'}</td><td class="acts-cell"></td>`;
      tr.querySelector('.nm').textContent = u.name || '';
      const rl = tr.querySelector('.rl'), tn = tr.querySelector('.tn');
      if (self) {
        rl.textContent = roleLabel(u.role);
        if (tn) tn.textContent = u.tenantName || '—';
      } else {
        // role (and, for platform admins, tenant) can be changed in place; the user is signed out when it changes
        const rs = document.createElement('select'); rs.className = 'in'; rs.innerHTML = roleOpts(u.role);
        rl.appendChild(rs);
        let ts = null;
        if (tn) {
          ts = document.createElement('select'); ts.className = 'in';
          ts.innerHTML = `<option value="">—</option>${tenantOptions(tenants, u.tenantId)}`;
          ts.hidden = u.role === 'platform';
          tn.appendChild(ts);
        }
        const change = async () => {
          const body = { role: rs.value };
          if (ts) { ts.hidden = rs.value === 'platform'; if (rs.value !== 'platform') { if (!ts.value) return; body.tenantId = ts.value; } }
          try { await api('PATCH', '/api/users/' + u.id, body); showNote(tr, `${u.username} is now ${roleLabel(rs.value).toLowerCase()}${ts && rs.value !== 'platform' ? ' in ' + ts.options[ts.selectedIndex].text : ''}. They'll need to sign in again.`); }
          catch (x) { showNote(tr, x.message); load(); }
        };
        rs.addEventListener('change', change);
        if (ts) ts.addEventListener('change', change);
      }
      const cell = tr.querySelector('.acts-cell');
      if (!self) {
        const reset = document.createElement('button'); reset.className = 'btn sm'; reset.textContent = 'Reset password';
        reset.addEventListener('click', async () => {
          const pw = genPassword();
          try { await api('POST', `/api/users/${u.id}/password`, { password: pw }); showNote(tr, `New temporary password for ${u.username}: `, pw); tr.querySelector('.stc').innerHTML = '<span class="badge warn">Awaiting first sign-in</span>'; }
          catch (x) { showNote(tr, x.message); }
        });
        const dis = document.createElement('button'); dis.className = 'btn sm ghost'; dis.textContent = u.disabled ? 'Enable' : 'Disable';
        dis.addEventListener('click', async () => { try { await api('PATCH', '/api/users/' + u.id, { disabled: !u.disabled }); load(); } catch (x) { showNote(tr, x.message); } });
        const del = document.createElement('button'); del.className = 'btn sm ghost danger'; del.textContent = 'Delete';
        twoStep(del, 'Delete', async () => { try { await api('DELETE', '/api/users/' + u.id); load(); } catch (x) { showNote(tr, x.message); } });
        cell.append(reset, dis, del);
      } else {
        cell.innerHTML = '<a class="btn sm ghost" href="#account">Change password</a>';
      }
      tb.appendChild(tr);
    });
  }
  function showNote(tr, text, code) {
    const old = tr.nextElementSibling; if (old && old.classList.contains('note-row')) old.remove();
    const nr = document.createElement('tr'); nr.className = 'note-row';
    nr.innerHTML = `<td colspan="${plat ? 7 : 6}"></td>`;
    nr.firstChild.textContent = text;
    if (code) { const c = document.createElement('code'); c.textContent = code; nr.firstChild.appendChild(c); }
    tr.after(nr);
  }
}

/* ---------------- tenants (platform admins only) ---------------- */
async function showTenants() {
  shell(`<div class="st">
    <div class="st-top"><a class="btn ghost" href="#">← Lessons</a><span class="sp"></span><a class="btn ghost" href="#users">Users</a></div>
    <h1>Tenants</h1><p class="sub">Each tenant is a client or brand with its own lessons and users. Tenant users only ever see their own tenant.</p>
    <form class="panel form" id="addT"><h3>Add a tenant</h3>
      <div class="frow2"><input class="in" id="tn" maxlength="80" required placeholder="e.g. Acme Tyres"><button class="btn primary">Add tenant</button></div>
      <div class="form-msg" id="addTMsg"></div></form>
    <div class="panel"><h3>All tenants</h3><p class="note">Disabling a tenant signs its users out, stops them signing in, and takes its lesson links offline. Nothing is deleted.</p>
      <div style="overflow-x:auto"><table class="recent users" id="tt"></table></div></div>
  </div>`);
  $('#addT').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('POST', '/api/tenants', { name: $('#tn').value }); $('#tn').value = ''; formMsg($('#addTMsg'), 'Tenant added. Now add its users on the Users page.', true); load(); }
    catch (x) { formMsg($('#addTMsg'), x.message); }
  });
  load();

  async function load() {
    let list;
    try { list = await getTenants(true); } catch (x) { const t = $('#tt'); if (t) t.innerHTML = `<tr><td>${esc(x.message)}</td></tr>`; return; }
    const t = $('#tt'); if (!t) return;
    if (!list.length) { t.innerHTML = '<tr><td class="muted">No tenants yet.</td></tr>'; return; }
    t.innerHTML = '<thead><tr><th>Name</th><th>Lessons</th><th>Users</th><th>Status</th><th>Created</th><th></th></tr></thead><tbody></tbody>';
    const tb = t.querySelector('tbody');
    list.forEach((tn) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td></td><td>${tn.lessons}</td><td>${tn.users}</td><td>${tn.disabled ? '<span class="badge">Disabled</span>' : '<span class="badge live">Active</span>'}</td><td>${esc(ago(tn.createdAt))}</td><td class="acts-cell"></td>`;
      const nameIn = document.createElement('input'); nameIn.className = 'in'; nameIn.value = tn.name; nameIn.maxLength = 80;
      nameIn.addEventListener('change', async () => { try { await api('PATCH', '/api/tenants/' + tn.id, { name: nameIn.value }); tenantsCache = null; note(tr, 'Renamed.'); } catch (x) { note(tr, x.message); nameIn.value = tn.name; } });
      tr.firstChild.appendChild(nameIn);
      const cell = tr.querySelector('.acts-cell');
      const view = document.createElement('a'); view.className = 'btn sm'; view.textContent = 'Lessons'; view.href = '#';
      view.addEventListener('click', () => { try { localStorage.setItem('tapula_tenant', tn.id); } catch (e) {} });
      const dis = document.createElement('button'); dis.className = 'btn sm ghost'; dis.textContent = tn.disabled ? 'Enable' : 'Disable';
      dis.addEventListener('click', async () => { try { await api('PATCH', '/api/tenants/' + tn.id, { disabled: !tn.disabled }); load(); } catch (x) { note(tr, x.message); } });
      const del = document.createElement('button'); del.className = 'btn sm ghost danger'; del.textContent = 'Delete…';
      del.addEventListener('click', () => {
        const nr = note(tr, '');
        const td = nr.firstChild;
        td.innerHTML = `This permanently deletes ${tn.lessons} lesson${tn.lessons === 1 ? '' : 's'}, their stats and ${tn.users} user${tn.users === 1 ? '' : 's'}. Type <b></b> to confirm: <span class="frow2" style="display:inline-flex;margin-top:6px"><input class="in"><button class="btn sm ghost danger">Delete tenant</button></span>`;
        td.querySelector('b').textContent = tn.name;
        const inp = td.querySelector('input');
        td.querySelector('button').addEventListener('click', async () => {
          try { await api('DELETE', '/api/tenants/' + tn.id, { confirm: inp.value }); tenantsCache = null; load(); }
          catch (x) { td.append(' ' + x.message); }
        });
        inp.focus();
      });
      cell.append(view, dis, del);
      tb.appendChild(tr);
    });
  }
  function note(tr, text) {
    const old = tr.nextElementSibling; if (old && old.classList.contains('note-row')) old.remove();
    const nr = document.createElement('tr'); nr.className = 'note-row';
    nr.innerHTML = '<td colspan="6"></td>';
    nr.firstChild.textContent = text;
    tr.after(nr);
    return nr;
  }
}

/* ---------------- library ---------------- */
const TENANT_KEY = 'tapula_tenant'; // platform admins: tenant filter on the library
function tenantFilter() { try { return localStorage.getItem(TENANT_KEY) || ''; } catch (e) { return ''; } }
function setTenantFilter(v) { try { localStorage.setItem(TENANT_KEY, v); } catch (e) {} }
async function showHome() {
  const plat = isPlat(), edit = canEditRole();
  shell(`<div class="home">
    <header class="top"><div class="brand"><span class="logo"></span>Tapula</div>
      <div class="row">${userMenu()}${edit ? '<button class="btn primary" id="new">+ New lesson</button>' : ''}</div></header>
    <section class="intro"><h1>${plat ? 'All lessons' : 'Your lessons'}</h1><p>${edit
      ? 'Build bite-size lessons from cards of text, images, video and quick quizzes. Publish one and anyone with the link can swipe through it, no sign-in needed.'
      : 'Preview your lessons, see how learners are getting on, and choose which lessons are live.'}</p>
      ${plat ? '<div class="row tfilter"><label for="tf">Tenant</label><select class="in" id="tf"><option value="">All tenants</option></select></div>' : ''}</section>
    <div id="list" class="grid"><div class="muted">Loading lessons…</div></div>
    <div class="modal" id="modal" hidden></div>
  </div>`);
  if (edit) $('#new').addEventListener('click', createLesson);
  wireUserMenu();
  let list, tenants = [];
  try { [list, tenants] = await Promise.all([api('GET', '/api/courses'), getTenants(true)]); }
  catch (e) { const l = $('#list'); if (l) l.innerHTML = `<div class="muted">Couldn’t load lessons: ${esc(e.message)}</div>`; return; }
  const box = $('#list');
  if (!box) return;
  const tf = $('#tf');
  if (tf) {
    if (!tenants.some((t) => t.id === tenantFilter())) setTenantFilter('');
    tf.insertAdjacentHTML('beforeend', tenantOptions(tenants, tenantFilter()));
    tf.addEventListener('change', () => { setTenantFilter(tf.value); paint(); });
  }
  paint();

  function paint() {
    const f = plat ? tenantFilter() : '';
    const shown = f ? list.filter((c) => c.tenantId === f) : list;
    if (!shown.length) {
      box.innerHTML = edit ? '<div class="empty"><p>No lessons yet.</p><button class="btn primary">Create your first lesson</button></div>' : '<div class="empty"><p>No lessons yet.</p></div>';
      const b = box.querySelector('button'); if (b) b.addEventListener('click', createLesson);
      return;
    }
    box.innerHTML = '';
    shown.forEach((c) => box.appendChild(lessonTile(c)));
  }

  function lessonTile(c) {
    const el = document.createElement('div'); el.className = 'lesson';
    const rate = c.viewers ? Math.round(c.completed / c.viewers * 100) : 0;
    const acts = edit
      ? `<a class="btn" href="#edit-${c.id}">Edit</a><a class="btn ghost" href="#stats-${c.id}">Stats</a><span class="sp"></span>${plat ? '<button class="btn ghost" data-a="move" title="Move to another tenant">⇄</button>' : ''}<button class="btn ghost" data-a="dup" title="Duplicate">⧉</button><button class="btn ghost danger" data-a="del">Delete</button>`
      : `<a class="btn" href="/l/${c.id}?preview" target="_blank" rel="noopener">▶ Preview</a><a class="btn ghost" href="#stats-${c.id}">Stats</a><span class="sp"></span><button class="btn ghost" data-a="pub"></button><button class="btn ghost" data-a="link" title="Copy the lesson link">Link</button><button class="btn ghost" data-a="exp" title="Download as a standalone HTML file">⤓</button>`;
    el.innerHTML = `<div class="cover"><span class="badge ${c.published ? 'live' : ''}">${c.published ? 'Live' : 'Draft'}</span></div>
      <div class="meta"><h3></h3>${plat ? '<p class="tname"></p>' : ''}<p>${c.cardCount} card${c.cardCount === 1 ? '' : 's'} · edited ${esc(ago(c.updatedAt))}${c.updatedBy ? ' by ' + esc(c.updatedBy) : ''}</p>
      <div class="stats-line"><span><b>${c.viewers}</b> viewer${c.viewers === 1 ? '' : 's'}</span><span><b>${rate}%</b> completed</span></div></div>
      <div class="acts">${acts}</div>`;
    el.querySelector('h3').textContent = c.title || 'Untitled lesson';
    const tn = el.querySelector('.tname'); if (tn) tn.textContent = (c.tenantName || 'No tenant') + (c.tenantDisabled ? ' (disabled)' : '');
    el.querySelector('.cover').appendChild(thumb(c.firstCard, c.accent, 120, c.variables));
    const on = (a, fn) => { const b = el.querySelector(`[data-a=${a}]`); if (b) b.addEventListener('click', fn); return b; };
    on('dup', async () => { try { const r = await api('POST', `/api/courses/${c.id}/duplicate`); location.hash = 'edit-' + r.id; } catch (e) { alertMsg(e.message); } });
    const del = el.querySelector('[data-a=del]');
    if (del) twoStep(del, 'Delete', async () => { try { await api('DELETE', '/api/courses/' + c.id); list = list.filter((x) => x !== c); el.remove(); } catch (e) { alertMsg(e.message); } });
    on('move', () => pickTenant('Move lesson to…', 'Move', c.tenantId, async (tid) => {
      const r = await api('POST', `/api/courses/${c.id}/move`, { tenantId: tid });
      c.tenantId = r.tenantId; c.tenantName = r.tenantName; paint();
    }));
    const pub = el.querySelector('[data-a=pub]');
    if (pub) {
      const label = () => { pub.textContent = c.published ? 'Unpublish' : 'Publish'; pub.title = c.published ? 'Take the link offline' : 'Make the link work for learners'; };
      label();
      pub.addEventListener('click', async () => {
        pub.disabled = true;
        try { await api('POST', `/api/courses/${c.id}/publish`, { published: !c.published }); c.published = !c.published; el.replaceWith(lessonTile(c)); }
        catch (e) { pub.disabled = false; alertMsg(e.message); }
      });
    }
    on('link', (e) => {
      const b = e.currentTarget;
      (navigator.clipboard ? navigator.clipboard.writeText(lessonUrl(c.id)) : Promise.reject())
        .then(() => { b.textContent = 'Copied ✓'; }, () => { alertMsg('Lesson link: ' + lessonUrl(c.id)); })
        .finally(() => setTimeout(() => { b.textContent = 'Link'; }, 2500));
      if (!c.published) alertMsg('Note: this lesson is a draft, so the link won’t work until it’s published.');
    });
    on('exp', async (e) => {
      const b = e.currentTarget;
      try { await exportCourse(await api('GET', '/api/courses/' + c.id), b, null, '⤓'); } catch (x) { alertMsg(x.message); }
    });
    return el;
  }
}
// Small dialog on the library page: choose a tenant, then run fn(tenantId).
function pickTenant(title, action, current, fn) {
  const modal = $('#modal'); if (!modal) return;
  getTenants().then((tenants) => {
    modal.innerHTML = `<div class="dlg" role="dialog" aria-modal="true"><h2></h2>
      ${tenants.length ? `<select class="in" id="pt">${tenantOptions(tenants, current)}</select>` : '<p>No tenants yet. <a href="#tenants">Create one first.</a></p>'}
      <div class="form-msg" id="ptMsg"></div>
      <div class="dlg-a"><button class="btn" id="ptC">Cancel</button>${tenants.length ? '<button class="btn primary" id="ptG"></button>' : ''}</div></div>`;
    modal.querySelector('h2').textContent = title;
    const go = modal.querySelector('#ptG'); if (go) go.textContent = action;
    modal.hidden = false;
    const close = () => { modal.hidden = true; modal.innerHTML = ''; };
    modal.querySelector('#ptC').addEventListener('click', close);
    modal.onclick = (e) => { if (e.target === modal) close(); };
    if (go) go.addEventListener('click', async () => {
      go.disabled = true;
      try { await fn(modal.querySelector('#pt').value); close(); }
      catch (x) { go.disabled = false; formMsg(modal.querySelector('#ptMsg'), x.message); }
    });
  }, (x) => alertMsg(x.message));
}
function alertMsg(text) {
  const s = $('#status');
  if (s) { s.textContent = text; s.className = 'status err'; return; }
  const l = $('#list'); if (l) l.insertAdjacentHTML('afterbegin', `<div class="muted" style="grid-column:1/-1;color:#c0392b">${esc(text)}</div>`);
}
async function createLesson() {
  const make = async (tenantId) => { const r = await api('POST', '/api/courses', tenantId ? { tenantId } : {}); location.hash = 'edit-' + r.id; };
  if (!isPlat()) { try { await make(); } catch (e) { alertMsg('Couldn’t create a lesson: ' + e.message); } return; }
  // platform admins: use the tenant filter, or ask
  const f = tenantFilter();
  if (f) { try { await make(f); } catch (e) { alertMsg('Couldn’t create a lesson: ' + e.message); } return; }
  pickTenant('New lesson for…', 'Create lesson', '', make);
}

/* ---------------- editor ---------------- */
async function showEditor(cid) {
  shell(`<div class="ed">
    <header class="ed-top">
      <a class="btn ghost" href="#">← Lessons</a>
      <input id="title" class="title-in" placeholder="Lesson title" maxlength="120" aria-label="Lesson title">
      <span id="status" class="status"></span>
      <span class="sp"></span>
      <label class="toggle" title="Published lessons can be opened by anyone with the link"><input type="checkbox" id="pub"> <span id="pubTxt">Draft</span></label>
      <a class="btn ghost" href="/l/${cid}?preview" target="_blank" rel="noopener">▶ Preview</a>
      <a class="btn ghost" href="#stats-${cid}">Stats</a>
      <button class="btn ghost" id="export">Export HTML</button>
      <button class="btn primary" id="share">Share</button>
    </header>
    <div class="ed-body">
      <aside class="rail"><div id="cards" class="cards"></div><button class="btn add-card" id="addCard">+ Card</button></aside>
      <main class="stage"><div class="phone" id="phone"><div class="pad muted">Loading…</div></div>
        <div class="stage-nav"><button class="btn ghost sm" id="sPrev" aria-label="Previous card">‹</button><span id="sIdx"></span><button class="btn ghost sm" id="sNext" aria-label="Next card">›</button></div></main>
      <aside class="insp" id="insp"></aside>
    </div>
    <div class="modal" id="modal" hidden></div>
  </div>`);

  let course = null, sel = 0, dirty = false, saving = false, timer = null, alive = true;
  editingCourse = cid;
  const statusEl = $('#status');
  const setStatus = (s, cls) => { statusEl.textContent = s; statusEl.className = 'status ' + (cls || ''); };

  function touch() { dirty = true; setStatus('Saving…'); clearTimeout(timer); timer = setTimeout(flush, 600); }
  async function flush() {
    clearTimeout(timer);
    if (!dirty || !course) return;
    if (saving) { timer = setTimeout(flush, 300); return; }
    saving = true; dirty = false;
    try {
      await api('PUT', '/api/courses/' + cid, { title: course.title, accent: course.accent, cards: course.cards, variables: course.variables });
      if (!dirty && alive) setStatus('Saved', 'ok');
    } catch (e) {
      dirty = true;
      if (alive) { setStatus('Not saved — retrying', 'err'); timer = setTimeout(flush, 3000); }
    } finally { saving = false; }
  }
  const onUnload = (e) => { if (dirty || saving) { flush(); e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', onUnload);
  cleanup = () => { alive = false; editingCourse = null; window.removeEventListener('beforeunload', onUnload); if (dirty) flush(); };

  try { course = await api('GET', '/api/courses/' + cid); }
  catch (e) { return message('Lesson not found', esc(e.message) + ' <a href="#">Back to lessons</a>'); }
  if (!alive) return;
  let migrated = false;
  normalize();
  if (migrated) touch();

  function normalize() {
    if (!Array.isArray(course.cards)) course.cards = [];
    course.cards.forEach((c) => {
      if (!c.id) c.id = rid();
      if (!Array.isArray(c.blocks)) c.blocks = [];
      const fillAt = c.blocks.findIndex((b) => b && b.type === 'image' && b.fill && b.asset);
      if (fillAt >= 0) { // old way to set a background image
        if (!c.image) c.image = c.blocks[fillAt].asset;
        c.blocks.splice(fillAt, 1); migrated = true;
      }
      c.blocks.forEach((b) => {
        if (!b.id) b.id = rid();
        if (b.type === 'image' && 'fill' in b) { delete b.fill; migrated = true; }
        if (b.type === 'button' && b.next) { // old 'Then go to the next card' checkbox
          if (!Array.isArray(b.actions)) b.actions = [];
          if (!b.actions.some((a) => a && a.go)) b.actions.push({ go: 'next' });
          delete b.next;
        }
      });
    });
    if (!course.cards.length) course.cards.push({ id: rid(), bg: '#ffffff', blocks: [] });
    if (!course.accent) course.accent = '#ff5a36';
    if (!Array.isArray(course.variables)) course.variables = [];
    sel = Math.min(sel, course.cards.length - 1);
  }

  /* header */
  const titleIn = $('#title');
  titleIn.value = course.title || '';
  titleIn.addEventListener('input', () => { course.title = titleIn.value; touch(); });
  const pub = $('#pub'), pubTxt = $('#pubTxt');
  const showPub = () => { pub.checked = !!course.published; pubTxt.textContent = course.published ? 'Live' : 'Draft'; };
  showPub();
  pub.addEventListener('change', async () => {
    const want = pub.checked;
    try { await flush(); await api('POST', `/api/courses/${cid}/publish`, { published: want }); course.published = want; showPub(); setStatus(want ? 'Published' : 'Unpublished', 'ok'); }
    catch (e) { pub.checked = !want; setStatus(e.message, 'err'); }
  });
  $('#addCard').addEventListener('click', () => { const prevBg = (course.cards[sel] || {}).bg || '#ffffff'; course.cards.splice(sel + 1, 0, { id: rid(), bg: prevBg, blocks: [{ id: rid(), type: 'heading', text: '' }] }); sel++; touch(); renderAll(); });
  $('#sPrev').addEventListener('click', () => { if (sel > 0) { sel--; renderAll(); } });
  $('#sNext').addEventListener('click', () => { if (sel < course.cards.length - 1) { sel++; renderAll(); } });
  $('#share').addEventListener('click', openShare);
  $('#export').addEventListener('click', (e) => exportCourse(course, e.currentTarget, flush));
  // shrink the phone preview to fit short windows (never larger than real size)
  const stageEl = $('.stage');
  const fitPhone = () => {
    const ph = $('#phone'), nav = $('.stage-nav'); if (!ph || !stageEl.isConnected) return;
    const room = stageEl.clientHeight - 40 - (nav ? nav.offsetHeight + 24 : 0) - 20; // padding, nav + gaps, the phone's 10px frame
    ph.style.zoom = String(Math.max(0.5, Math.min(1, room / 640)));
  };
  if (window.ResizeObserver) new ResizeObserver(fitPhone).observe(stageEl);
  fitPhone();

  renderAll();

  function renderAll() { if (!alive) return; renderRail(); renderStage(); renderInsp(); }

  /* rail */
  let dragFrom = null;
  function renderRail() {
    const box = $('#cards'); box.innerHTML = '';
    course.cards.forEach((c, k) => {
      const it = document.createElement('button'); it.type = 'button'; it.className = 'cthumb' + (k === sel ? ' on' : ''); it.draggable = true;
      it.setAttribute('aria-label', 'Card ' + (k + 1));
      const hasRules = c.show && Array.isArray(c.show.rules) && c.show.rules.length;
      it.innerHTML = `<span class="num">${k + 1}</span>`
        + (hasRules || c.lock ? `<span class="cflags">${hasRules ? '<b title="Shown only when its rules match">if</b>' : ''}${c.lock ? '<b title="No swiping forward: learners use a button">⇥</b>' : ''}</span>` : ''); it.appendChild(thumb(c, course.accent, 96, course.variables));
      it.addEventListener('click', () => { sel = k; renderAll(); });
      it.addEventListener('dragstart', (e) => { dragFrom = k; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', String(k)); } catch (_) {} });
      it.addEventListener('dragover', (e) => { if (dragFrom === null) return; e.preventDefault(); it.classList.add('drop'); });
      it.addEventListener('dragleave', () => it.classList.remove('drop'));
      it.addEventListener('drop', (e) => { e.preventDefault(); it.classList.remove('drop'); if (dragFrom === null || dragFrom === k) return; const [m] = course.cards.splice(dragFrom, 1); course.cards.splice(k, 0, m); sel = k; dragFrom = null; touch(); renderAll(); });
      it.addEventListener('dragend', () => { dragFrom = null; });
      box.appendChild(it);
    });
  }
  let thumbRaf = 0;
  function updateThumb() {
    cancelAnimationFrame(thumbRaf);
    thumbRaf = requestAnimationFrame(() => {
      const it = $('#cards') && $('#cards').children[sel]; if (!it) return;
      const old = it.querySelector('.thumb'); if (old) old.replaceWith(thumb(course.cards[sel], course.accent, 96, course.variables));
    });
  }

  /* stage */
  function renderStage() {
    const ph = $('#phone'); ph.innerHTML = '';
    const c = course.cards[sel];
    if (c) ph.appendChild(TapPlayer.renderCard(c, { media, accent: course.accent, variables: course.variables, editing: true }));
    $('#sIdx').textContent = `Card ${sel + 1} of ${course.cards.length}`;
  }
  const live = () => { touch(); renderStage(); updateThumb(); };

  /* inspector */
  function section(title) { const s = document.createElement('div'); s.className = 'sec'; s.innerHTML = `<h4>${esc(title)}</h4>`; return s; }
  function field(label, el, hint) { const l = document.createElement('label'); l.className = 'fld'; l.innerHTML = `<span>${esc(label)}</span>`; l.appendChild(el); if (hint) { const d = document.createElement('div'); d.className = 'hint'; d.textContent = hint; l.appendChild(d); } return l; }
  function input(val, on, ph) { const i = document.createElement('input'); i.className = 'in'; i.value = val || ''; if (ph) i.placeholder = ph; i.addEventListener('input', () => on(i.value)); return i; }
  function textarea(val, on, ph) { const t = document.createElement('textarea'); t.className = 'ta'; t.value = val || ''; if (ph) t.placeholder = ph; t.addEventListener('input', () => on(t.value)); return t; }
  function swatchRow(list, current, on) {
    const row = document.createElement('div'); row.className = 'row';
    list.forEach((col) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'sw' + (col.toLowerCase() === (current || '').toLowerCase() ? ' on' : ''); b.style.background = col; b.setAttribute('aria-label', col); b.addEventListener('click', () => { on(col); row.querySelectorAll('.sw').forEach((x) => x.classList.remove('on')); b.classList.add('on'); }); row.appendChild(b); });
    const ci = document.createElement('input'); ci.type = 'color'; ci.className = 'colorin'; ci.value = /^#[0-9a-f]{6}$/i.test(current || '') ? current : '#ffffff'; ci.title = 'Custom colour';
    ci.addEventListener('input', () => { on(ci.value); row.querySelectorAll('.sw').forEach((x) => x.classList.remove('on')); });
    row.appendChild(ci); return row;
  }

  /* ---- lesson variables ---- */
  function varById(id) { return course.variables.find((v) => v.id === id); }
  function redraw() { touch(); renderAll(); }
  function select(options, value, on, label) {
    const s = document.createElement('select'); s.className = 'in';
    if (label) s.setAttribute('aria-label', label);
    options.forEach(([v, l]) => { const o = document.createElement('option'); o.value = v; o.textContent = l; s.appendChild(o); });
    s.value = value; s.addEventListener('change', () => on(s.value)); return s;
  }
  function eachBlock(fn) { course.cards.forEach((c) => c.blocks.forEach(fn)); }
  // cards and blocks: anything that can carry display rules or actions
  function eachItem(fn) { course.cards.forEach((c) => { fn(c); c.blocks.forEach(fn); }); }
  // every rule or action that points at a variable
  function refsTo(id) {
    const out = [];
    eachItem((b) => {
      if (b.show && Array.isArray(b.show.rules)) b.show.rules.forEach((r) => { if (r.v === id || r.vs === id) out.push(r); });
      if (Array.isArray(b.actions)) b.actions.forEach((a) => { if (a.v === id) out.push(a); });
      if (Array.isArray(b.optActions)) b.optActions.forEach((list) => (list || []).forEach((a) => { if (a && a.v === id) out.push(a); }));
    });
    return out;
  }
  // rename ${old} to ${new} in every piece of lesson text
  function renameRefs(oldName, newName) {
    const re = new RegExp('\\$\\{\\s*' + oldName + '\\s*\\}', 'gi');
    let n = 0;
    const walk = (o) => {
      for (const k of Object.keys(o)) {
        if (typeof o[k] === 'string') o[k] = o[k].replace(re, () => { n++; return '${' + newName + '}'; });
        else if (o[k] && typeof o[k] === 'object') walk(o[k]);
      }
    };
    eachBlock(walk);
    return n;
  }
  function nameProblem(v) {
    if (!v.name) return 'Give this variable a name.';
    if (course.variables.some((o) => o !== v && o.name.toLowerCase() === v.name.toLowerCase())) return 'Another variable already has this name.';
    return '';
  }
  // one rule ("score ≥ 5") or one action ("score add 1")
  function exprRow(item, table, onRemove) {
    const r = document.createElement('div'); r.className = 'expr-row';
    const d = varById(item.v);
    if (d && !table[d.type].some(([k]) => k === item.op)) item.op = table[d.type][0][0];
    r.appendChild(select([['', 'Choose variable…'], ...course.variables.map((v) => [v.id, v.name || '(no name)'])], d ? item.v : '', (id) => {
      item.v = id; const nd = varById(id);
      item.op = nd ? table[nd.type][0][0] : '';
      item.value = nd && nd.type === 'number' ? (table === ACTS ? '1' : '0') : '';
      redraw();
    }, 'Variable'));
    if (d) {
      r.appendChild(select(table[d.type], item.op, (op) => { item.op = op; redraw(); }, 'Operation'));
      const others = table === OPS && d.type !== 'boolean' ? course.variables.filter((v) => v.id !== d.id && v.type === d.type) : [];
      if (item.vs && !others.some((v) => v.id === item.vs)) delete item.vs; // that variable is gone or a different type now
      if (others.length && !NOVAL.has(item.op)) {
        const cmp = select([['', 'value'], ...others.map((v) => [v.id, v.name || '(no name)'])], item.vs || '', (id) => { if (id) item.vs = id; else delete item.vs; redraw(); }, 'Compare to');
        cmp.classList.add('cmp'); cmp.title = 'Compare to a value you type, or to another variable';
        r.appendChild(cmp);
      }
      if (!NOVAL.has(item.op) && !item.vs) {
        const inp = input(item.value == null ? '' : String(item.value), (v) => { item.value = v; touch(); }, d.type === 'number' ? '0' : 'value');
        if (d.type === 'number') { inp.type = 'number'; inp.step = 'any'; }
        inp.setAttribute('aria-label', 'Value');
        r.appendChild(inp);
      }
    }
    const x = document.createElement('button'); x.type = 'button'; x.className = 'ib'; x.textContent = '×'; x.title = 'Remove';
    x.addEventListener('click', onRemove); r.appendChild(x);
    return r;
  }
  // quiz/poll: each answer can change variables (b.optActions[i] lines up with b.options[i])
  function answerActions(b) {
    const box = document.createElement('details'); box.className = 'cond';
    if (!Array.isArray(b.optActions)) b.optActions = [];
    while (b.optActions.length < b.options.length) b.optActions.push([]);
    b.optActions.length = b.options.length;
    const n = b.optActions.reduce((t, l) => t + ((l || []).length), 0);
    box.open = n > 0;
    const sum = document.createElement('summary'); sum.textContent = n ? `Answers change variables (${n})` : 'Answers change variables…';
    box.appendChild(sum);
    if (!course.variables.length) { box.appendChild(noVarsHint()); return box; }
    b.options.forEach((o, oi) => {
      const list = b.optActions[oi] || (b.optActions[oi] = []);
      const g = document.createElement('div'); g.className = 'ans-acts';
      const t = document.createElement('div'); t.className = 'ans-t'; t.textContent = `Answer ${oi + 1}` + (o ? `: ${o}` : ''); g.appendChild(t);
      list.forEach((a, ai) => g.appendChild(exprRow(a, ACTS, () => { list.splice(ai, 1); redraw(); })));
      const add = document.createElement('button'); add.type = 'button'; add.className = 'btn sm'; add.textContent = '+ Action';
      add.disabled = list.length >= 10;
      add.addEventListener('click', () => { list.push({ v: '', op: '', value: '' }); redraw(); });
      g.appendChild(add); box.appendChild(g);
    });
    const h = document.createElement('div'); h.className = 'hint';
    h.textContent = b.allowChange ? 'Runs when the learner answers. If they change their answer, the old answer’s add/subtract is undone first.' : 'Runs once, when the learner answers.';
    box.appendChild(h);
    return box;
  }
  function noVarsHint() {
    const p = document.createElement('div'); p.className = 'hint';
    p.innerHTML = 'Add a variable on the <button type="button" class="linkbtn">Lesson tab</button> first.';
    p.querySelector('button').addEventListener('click', () => setTab('lesson'));
    return p;
  }
  function condEditor(b, what = '') {
    const box = document.createElement('details'); box.className = 'cond';
    const rules = (b.show && Array.isArray(b.show.rules)) ? b.show.rules : [];
    box.open = rules.length > 0;
    const sum = document.createElement('summary');
    sum.textContent = (rules.length ? `${what ? 'Card shown' : 'Shown'} only if… (${rules.length} rule${rules.length > 1 ? 's' : ''})` : `Show ${what}only if…`);
    box.appendChild(sum);
    if (!course.variables.length) { box.appendChild(noVarsHint()); return box; }
    if (rules.length > 1) {
      const m = document.createElement('div'); m.className = 'row cond-match';
      m.append('Show when ', select([['all', 'all'], ['any', 'any']], b.show.match === 'any' ? 'any' : 'all', (v) => { b.show.match = v; touch(); }, 'Match'), ' of these match:');
      box.appendChild(m);
    }
    rules.forEach((rl, ri) => box.appendChild(exprRow(rl, OPS, () => { rules.splice(ri, 1); if (!rules.length) delete b.show; redraw(); })));
    const add = document.createElement('button'); add.type = 'button'; add.className = 'btn sm'; add.textContent = '+ Rule';
    add.addEventListener('click', () => { if (!b.show) b.show = { match: 'all', rules: [] }; b.show.rules.push({ v: '', op: '', value: '' }); redraw(); });
    box.appendChild(add);
    return box;
  }
  // "Card 3 — Which path?" for jump targets
  function cardLabel(c, k) {
    const first = (c.blocks || []).find((x) => (x.type === 'heading' || x.type === 'text') && x.text);
    const snip = first ? String(first.text).replace(/\*\*/g, '').replace(/\s+/g, ' ').trim() : '';
    return `Card ${k + 1}` + (snip ? ` — ${snip.length > 28 ? snip.slice(0, 27) + '…' : snip}` : '');
  }
  // one button action: change a variable ({ v, op, value }) or go to a card ({ go: 'next' | 'end' | cardId })
  function actionRow(card, b, a, ai) {
    const remove = () => { b.actions.splice(ai, 1); redraw(); };
    const otherJump = b.actions.some((x, xi) => xi !== ai && x && x.go);
    const kinds = [['', 'Choose…'], ['@go', 'Go to a card']];
    const pick = (val) => {
      Object.keys(a).forEach((k) => delete a[k]);
      if (val === '@go') a.go = 'next';
      else { const d = varById(val); a.v = val; a.op = d ? ACTS[d.type][0][0] : ''; a.value = d && d.type === 'number' ? '1' : ''; }
      redraw();
    };
    const kindSel = (value) => {
      const k = select(kinds, '', pick, 'Action');
      if (course.variables.length) {
        const g = document.createElement('optgroup'); g.label = 'Change a variable';
        course.variables.forEach((v) => { const o = document.createElement('option'); o.value = v.id; o.textContent = v.name || '(no name)'; g.appendChild(o); });
        k.appendChild(g);
      }
      k.value = value;
      if (otherJump) { const o = k.querySelector('option[value="@go"]'); o.disabled = true; o.textContent = 'Go to a card (one per button)'; }
      return k;
    };
    if (a.go === undefined) {
      const r = exprRow(a, ACTS, remove);
      r.replaceChild(kindSel(varById(a.v) ? a.v : ''), r.firstChild);
      return r;
    }
    const r = document.createElement('div'); r.className = 'expr-row';
    r.appendChild(kindSel('@go'));
    const here = course.cards.indexOf(card);
    const targets = [['next', 'Next card'], ...course.cards.map((c, k) => [c.id, cardLabel(c, k)]).filter((_, k) => k !== here), ['end', 'End of lesson']];
    const goal = String(a.go);
    const known = targets.some(([v]) => v === goal);
    if (!known) targets.unshift([goal, goal === card.id ? '(this card)' : '(deleted card)']);
    const t = select(targets, goal, (v) => { a.go = v; redraw(); }, 'Go to');
    r.appendChild(t);
    if (!known) { r.classList.add('bad'); t.title = 'Pick another card: this one no longer exists.'; }
    const x = document.createElement('button'); x.type = 'button'; x.className = 'ib'; x.textContent = '×'; x.title = 'Remove';
    x.addEventListener('click', remove); r.appendChild(x);
    return r;
  }
  function buttonEditor(card, b) {
    const box = document.createElement('div');
    box.appendChild(field('Button label', input(b.label, (v) => { b.label = v; live(); }, 'Continue')));
    if (!Array.isArray(b.actions)) b.actions = [];
    const fl = document.createElement('div'); fl.className = 'fld'; fl.innerHTML = '<span>When clicked</span>';
    b.actions.forEach((a, ai) => fl.appendChild(actionRow(card, b, a, ai)));
    const add = document.createElement('button'); add.type = 'button'; add.className = 'btn sm'; add.textContent = '+ Action'; add.style.marginTop = '6px';
    add.disabled = b.actions.length >= 10;
    add.addEventListener('click', () => { b.actions.push({ v: '', op: '', value: '' }); redraw(); });
    fl.appendChild(add);
    if (b.actions.some((a) => a && a.go) && b.actions.some((a) => a && a.v)) {
      const h = document.createElement('div'); h.className = 'hint'; h.textContent = 'Variable changes happen first, then the jump.'; fl.appendChild(h);
    }
    box.appendChild(fl);
    return box;
  }
  function variablesSection() {
    const vs = section('Lesson variables');
    const intro = document.createElement('div'); intro.className = 'hint'; intro.style.margin = '0 0 8px';
    intro.innerHTML = 'Show a value in any text with <code>${name}</code>. Buttons change values, and any block can be shown only when its rules match.';
    vs.appendChild(intro);
    course.variables.forEach((v, vi) => {
      const row = document.createElement('div'); row.className = 'var-row';
      const nm = input(v.name, () => {}, 'name');
      nm.setAttribute('aria-label', 'Variable name'); nm.maxLength = 40;
      const warn = document.createElement('div'); warn.className = 'warn';
      let committed = v.name;
      nm.addEventListener('input', () => {
        const clean = nm.value.replace(/[^A-Za-z0-9_]/g, '');
        if (clean !== nm.value) nm.value = clean;
        v.name = clean; warn.textContent = nameProblem(v); live();
      });
      nm.addEventListener('change', () => {
        if (committed && v.name && committed.toLowerCase() !== v.name.toLowerCase() && !nameProblem(v)) {
          const n = renameRefs(committed, v.name);
          if (n) { touch(); renderAll(); setStatus(`Updated ${n} use${n > 1 ? 's' : ''} of \${${committed}}`, 'ok'); }
        }
        committed = v.name;
      });
      const ty = select(TYPES, v.type, (t) => {
        v.type = t;
        v.initial = t === 'number' ? (Number(v.initial) || 0) : t === 'boolean' ? false : String(v.initial ?? '');
        redraw();
      }, 'Type');
      let init;
      if (v.type === 'boolean') init = select([['false', 'false'], ['true', 'true']], v.initial ? 'true' : 'false', (x) => { v.initial = x === 'true'; live(); }, 'Starting value');
      else {
        init = input(String(v.initial ?? ''), (x) => { v.initial = v.type === 'number' ? (x === '' ? 0 : Number(x)) : x; live(); }, v.type === 'number' ? '0' : 'starting text');
        if (v.type === 'number') { init.type = 'number'; init.step = 'any'; }
        init.setAttribute('aria-label', 'Starting value');
      }
      const del = document.createElement('button'); del.type = 'button'; del.className = 'ib'; del.textContent = '×';
      const uses = refsTo(v.id).length;
      del.title = uses ? `Remove (also removes the ${uses} rule${uses > 1 ? 's' : ''}/action${uses > 1 ? 's' : ''} that use it)` : 'Remove';
      twoStep(del, '×', () => {
        course.variables.splice(vi, 1);
        eachItem((b) => {
          if (b.show && Array.isArray(b.show.rules)) { b.show.rules = b.show.rules.filter((r) => r.v !== v.id && r.vs !== v.id); if (!b.show.rules.length) delete b.show; }
          if (Array.isArray(b.actions)) b.actions = b.actions.filter((a) => a.v !== v.id);
          if (Array.isArray(b.optActions)) b.optActions = b.optActions.map((list) => (list || []).filter((a) => a && a.v !== v.id));
        });
        redraw();
      });
      row.append(nm, ty, init, del);
      vs.appendChild(row);
      if (uses) { const u = document.createElement('div'); u.className = 'hint var-uses'; u.textContent = `Used by ${uses} rule${uses > 1 ? 's' : ''}/action${uses > 1 ? 's' : ''}`; vs.appendChild(u); }
      warn.textContent = nameProblem(v); vs.appendChild(warn);
    });
    const add = document.createElement('button'); add.type = 'button'; add.className = 'btn sm'; add.textContent = '+ Variable'; add.style.marginTop = '8px';
    add.disabled = course.variables.length >= 50;
    add.addEventListener('click', () => {
      let n = course.variables.length + 1, name;
      do { name = 'var' + n++; } while (course.variables.some((o) => o.name.toLowerCase() === name));
      course.variables.push({ id: rid(), name, type: 'number', initial: 0 });
      redraw();
      const last = [...$('#insp').querySelectorAll('.var-row input[aria-label="Variable name"]')].pop();
      if (last) { last.focus(); last.select(); }
    });
    vs.appendChild(add);
    return vs;
  }

  function renderInsp() {
    const ins = $('#insp'); const scroll = ins.scrollTop; ins.innerHTML = '';
    const card = course.cards[sel]; if (!card) return;

    // tab bar: Blocks (this card's content) · Card N (its settings) · Lesson (lesson-wide)
    const hasRules = card.show && Array.isArray(card.show.rules) && card.show.rules.length;
    const tabs = document.createElement('div'); tabs.className = 'itabs'; tabs.setAttribute('role', 'tablist');
    [['blocks', 'Blocks'], ['card', `Card ${sel + 1}`], ['lesson', 'Lesson']].forEach(([key, label]) => {
      const t = document.createElement('button'); t.type = 'button'; t.setAttribute('role', 'tab');
      t.className = 'itab' + (insTab === key ? ' on' : ''); t.setAttribute('aria-selected', insTab === key);
      t.textContent = label;
      if (key === 'card' && (hasRules || card.lock)) { const f = document.createElement('span'); f.className = 'itab-flags'; f.textContent = (hasRules ? 'if' : '') + (hasRules && card.lock ? ' ' : '') + (card.lock ? '⇥' : ''); t.appendChild(f); }
      if (key === 'blocks') { const n = document.createElement('span'); n.className = 'itab-n'; n.textContent = card.blocks.length; t.appendChild(n); }
      t.addEventListener('click', () => setTab(key));
      tabs.appendChild(t);
    });
    ins.appendChild(tabs);

    if (insTab === 'card') ins.appendChild(cardSection(card));
    else if (insTab === 'lesson') {
      ins.appendChild(variablesSection());
      const ls = section('Accent colour');
      ls.appendChild(swatchRow(ACCENTS, course.accent, (col) => { course.accent = col; touch(); renderStage(); renderRail(); }));
      const h = document.createElement('div'); h.className = 'hint'; h.textContent = 'Used for buttons, quiz highlights and the “next” button.'; ls.appendChild(h);
      ins.appendChild(ls);
    } else {
      const bs = section('Blocks on card ' + (sel + 1));
      if (!card.blocks.length) { const p = document.createElement('div'); p.className = 'hint'; p.style.marginBottom = '10px'; p.textContent = 'This card is empty. Add a block below.'; bs.appendChild(p); }
      card.blocks.forEach((b, bi) => bs.appendChild(blockEditor(card, b, bi)));
      const adds = document.createElement('div'); adds.className = 'adds';
      Object.keys(LABEL).forEach((type) => {
        const btn = document.createElement('button'); btn.type = 'button'; btn.innerHTML = `<b>${LABEL[type][0]}</b>${LABEL[type][1]}`;
        btn.addEventListener('click', () => {
          card.blocks.push(newBlock(type)); touch(); renderAll();
          const all = $('#insp').querySelectorAll('.blk'); const last = all[all.length - 1];
          if (last) { last.scrollIntoView({ block: 'nearest' }); const f = last.querySelector('input.in,textarea'); if (f) f.focus(); }
        });
        adds.appendChild(btn);
      });
      bs.appendChild(adds); ins.appendChild(bs);
    }
    ins.scrollTop = tabScrollReset ? 0 : scroll;
    tabScrollReset = false;
  }
  function setTab(key) {
    if (insTab === key) return;
    insTab = key; tabScrollReset = true;
    try { localStorage.setItem('tapula_ed_tab', key); } catch (e) { /* private mode */ }
    renderInsp();
  }
  function segCtl(label, options, value, on) {
    const wrap = document.createElement('div'); wrap.className = 'ctl';
    wrap.innerHTML = `<div class="sub-l">${esc(label)}</div><div class="seg" role="radiogroup"></div>`;
    const g = wrap.querySelector('.seg');
    options.forEach(([v, l]) => {
      const bt = document.createElement('button'); bt.type = 'button'; bt.textContent = l; bt.setAttribute('role', 'radio');
      const set = () => g.querySelectorAll('button').forEach((x) => { x.classList.toggle('on', x === bt); x.setAttribute('aria-checked', x === bt); });
      g.appendChild(bt); // before set(), which marks buttons already in the group
      if (v === value) set();
      bt.addEventListener('click', () => { set(); on(v); });
    });
    return wrap;
  }
  // the Card tab: background, text, navigation, display rules, and card actions
  function cardSection(card) {
    const cs = section('Background');
    const bgl = document.createElement('div'); bgl.className = 'sub-l'; bgl.textContent = 'Colour'; cs.appendChild(bgl);
    cs.appendChild(swatchRow(SWATCHES, card.bg, (col) => { card.bg = col; live(); }));
    const il = document.createElement('div'); il.className = 'sub-l'; il.textContent = 'Image'; cs.appendChild(il);
    // mediaPicker edits a block's .asset; point it at the card's image instead
    const bgPick = mediaPicker({ type: 'image', get asset() { return card.image || null; }, set asset(v) { card.image = v || undefined; } });
    if (card.image) {
      const rm = document.createElement('button'); rm.type = 'button'; rm.className = 'btn sm'; rm.textContent = 'Remove';
      rm.addEventListener('click', () => { delete card.image; touch(); renderAll(); });
      bgPick.querySelector('.pick > div:last-of-type').appendChild(rm);
    }
    cs.appendChild(bgPick);
    if (card.image) cs.appendChild(segCtl('Photo overlay', [['auto', 'Gradient'], ['dark', 'Darken'], ['light', 'Lighten'], ['none', 'None']], card.overlay || 'auto', (v) => { card.overlay = v === 'auto' ? undefined : v; live(); }));
    cs.appendChild(segCtl('Text colour', [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']], card.text || 'auto', (v) => { card.text = v === 'auto' ? undefined : v; live(); }));
    const sh = document.createElement('label'); sh.className = 'chk';
    sh.innerHTML = '<input type="checkbox"> Text shadow <span class="muted">(helps text stand out on photos)</span>';
    const shc = sh.querySelector('input'); shc.checked = !!card.shadow;
    shc.addEventListener('change', () => { card.shadow = shc.checked || undefined; live(); });
    cs.appendChild(sh);

    const nl = document.createElement('div'); nl.className = 'sub-l'; nl.textContent = 'Moving on'; cs.appendChild(nl);
    const lk = document.createElement('label'); lk.className = 'chk'; lk.style.marginTop = '0';
    lk.innerHTML = '<input type="checkbox"> No swiping forward <span class="muted">(a button moves on)</span>';
    const lkc = lk.querySelector('input'); lkc.checked = !!card.lock;
    lkc.addEventListener('change', () => { card.lock = lkc.checked || undefined; touch(); renderAll(); });
    cs.appendChild(lk);
    if (card.lock && !card.blocks.some((b) => b.type === 'button' && Array.isArray(b.actions) && b.actions.some((a) => a && a.go))) {
      const wn = document.createElement('div'); wn.className = 'warn';
      wn.textContent = 'No button on this card goes to another card, so learners can only go back. Add a button with a “Go to a card” action.';
      cs.appendChild(wn);
    }
    cs.appendChild(condEditor(card, 'this card '));

    const acts = document.createElement('div'); acts.className = 'row card-acts';
    acts.innerHTML = `<button class="btn sm" data-a="up" ${sel === 0 ? 'disabled' : ''}>↑ Move</button><button class="btn sm" data-a="down" ${sel === course.cards.length - 1 ? 'disabled' : ''}>↓ Move</button><button class="btn sm" data-a="dup">Duplicate</button><button class="btn sm danger" data-a="del" ${course.cards.length < 2 ? 'disabled' : ''}>Delete</button>`;
    acts.querySelector('[data-a=up]').addEventListener('click', () => { const [m] = course.cards.splice(sel, 1); course.cards.splice(sel - 1, 0, m); sel--; touch(); renderAll(); });
    acts.querySelector('[data-a=down]').addEventListener('click', () => { const [m] = course.cards.splice(sel, 1); course.cards.splice(sel + 1, 0, m); sel++; touch(); renderAll(); });
    acts.querySelector('[data-a=dup]').addEventListener('click', () => { const copy = JSON.parse(JSON.stringify(card)); copy.id = rid(); copy.blocks.forEach((b) => { b.id = rid(); }); course.cards.splice(sel + 1, 0, copy); sel++; touch(); renderAll(); });
    twoStep(acts.querySelector('[data-a=del]'), 'Delete', () => { course.cards.splice(sel, 1); sel = Math.max(0, sel - 1); touch(); renderAll(); });
    cs.appendChild(acts);
    return cs;
  }

  function newBlock(type) {
    const id = rid();
    switch (type) {
      case 'heading': return { id, type, text: '' };
      case 'text': return { id, type, text: '' };
      case 'image': return { id, type, asset: null, caption: '' };
      case 'video': return { id, type, asset: null, caption: '' };
      case 'quiz': return { id, type, question: '', options: ['', ''], correct: 0, explain: '' };
      case 'link': return { id, type, label: 'Learn more', url: 'https://' };
      case 'button': return { id, type, label: 'Continue', actions: [{ go: 'next' }] };
      case 'audio': return { id, type, title: '', script: '', voice: '', speed: 1, asset: null, genKey: null, transcript: true, autoplay: false };
    }
  }

  function blockEditor(card, b, bi) {
    const w = document.createElement('div'); w.className = 'blk';
    const [ic, name] = LABEL[b.type] || ['•', b.type];
    w.innerHTML = `<div class="blk-h"><span class="blk-t"><i>${ic}</i>${esc(name)}</span><span class="sp"></span>
      <button class="ib" data-a="up" title="Move up" ${bi === 0 ? 'disabled' : ''}>↑</button><button class="ib" data-a="down" title="Move down" ${bi === card.blocks.length - 1 ? 'disabled' : ''}>↓</button><button class="ib" data-a="del" title="Remove">×</button></div>`;
    w.querySelector('[data-a=up]').addEventListener('click', () => { card.blocks.splice(bi - 1, 0, card.blocks.splice(bi, 1)[0]); touch(); renderAll(); });
    w.querySelector('[data-a=down]').addEventListener('click', () => { card.blocks.splice(bi + 1, 0, card.blocks.splice(bi, 1)[0]); touch(); renderAll(); });
    twoStep(w.querySelector('[data-a=del]'), '×', () => { card.blocks.splice(bi, 1); touch(); renderAll(); });

    switch (b.type) {
      case 'heading': w.appendChild(input(b.text, (v) => { b.text = v; live(); }, 'Heading')); break;
      case 'text': w.appendChild(field('Text', textarea(b.text, (v) => { b.text = v; live(); }, 'Write something…'), 'Wrap words in **double asterisks** for bold.' + (course.variables.length ? ' Use ${name} to show a variable.' : ''))); break;
      case 'image':
      case 'video': {
        w.appendChild(mediaPicker(b));
        w.appendChild(field('Caption (optional)', input(b.caption, (v) => { b.caption = v; live(); })));
        break;
      }
      case 'quiz': {
        w.appendChild(field('Question', input(b.question, (v) => { b.question = v; live(); }, 'Ask something…')));
        const ol = document.createElement('div'); ol.className = 'fld'; ol.innerHTML = '<span>Answers <span class="muted">— tick the correct one</span></span>';
        const name = 'q' + rid();
        b.options.forEach((o, oi) => {
          const r = document.createElement('div'); r.className = 'opt-row';
          const rad = document.createElement('input'); rad.type = 'radio'; rad.name = name; rad.checked = b.correct === oi; rad.title = 'Correct answer'; rad.disabled = b.correct === -1;
          rad.addEventListener('change', () => { b.correct = oi; live(); });
          const inp = input(o, (v) => { b.options[oi] = v; live(); }, 'Answer ' + (oi + 1));
          const x = document.createElement('button'); x.type = 'button'; x.className = 'ib'; x.textContent = '×'; x.title = 'Remove answer'; x.disabled = b.options.length <= 2;
          x.addEventListener('click', () => { b.options.splice(oi, 1); if (Array.isArray(b.optActions)) b.optActions.splice(oi, 1); if (b.correct === oi) b.correct = 0; else if (b.correct > oi) b.correct--; touch(); renderAll(); });
          r.append(rad, inp, x); ol.appendChild(r);
        });
        const row = document.createElement('div'); row.className = 'row'; row.style.marginTop = '8px';
        const add = document.createElement('button'); add.type = 'button'; add.className = 'btn sm'; add.textContent = '+ Answer'; add.disabled = b.options.length >= 6;
        add.addEventListener('click', () => { b.options.push(''); if (Array.isArray(b.optActions)) b.optActions.push([]); touch(); renderAll(); });
        const none = document.createElement('label'); none.className = 'chk'; none.style.marginTop = '0';
        none.innerHTML = '<input type="checkbox"> Poll (no right answer)';
        const nc = none.querySelector('input'); nc.checked = b.correct === -1;
        nc.addEventListener('change', () => { b.correct = nc.checked ? -1 : 0; touch(); renderAll(); });
        row.append(add, none); ol.appendChild(row);
        w.appendChild(ol);
        const opts2 = document.createElement('div'); opts2.className = 'quiz-opts';
        opts2.innerHTML = '<label class="chk"><input type="checkbox" data-o="required"> Must answer before moving on</label><label class="chk"><input type="checkbox" data-o="allowChange"> Learner can change their answer <span class="muted">(quizzes: try again until right)</span></label><label class="chk"><input type="checkbox" data-o="noSheet"> No pop-up after answering <span class="muted">(feedback shows on the card)</span></label>';
        opts2.querySelectorAll('input').forEach((cb) => { const k = cb.dataset.o; cb.checked = !!b[k]; cb.addEventListener('change', () => { b[k] = cb.checked || undefined; live(); }); });
        w.appendChild(opts2);
        w.appendChild(answerActions(b));
        w.appendChild(field('Feedback after answering (optional)', textarea(b.explain, (v) => { b.explain = v; live(); }, 'Explain the answer…')));
        break;
      }
      case 'audio': w.appendChild(speechEditor(b)); break;
      case 'button': w.appendChild(buttonEditor(card, b)); break;
      case 'link': {
        w.appendChild(field('Button label', input(b.label, (v) => { b.label = v; live(); })));
        const warn = document.createElement('div'); warn.className = 'warn';
        const check = (v) => { let ok = false; try { ok = /^https?:$/.test(new URL(v).protocol); } catch (e) {} warn.textContent = ok || !v ? '' : 'Use a full web address starting with https://'; };
        w.appendChild(field('Web address', input(b.url, (v) => { b.url = v; check(v); live(); }, 'https://…')));
        w.appendChild(warn); check(b.url);
        break;
      }
    }
    w.appendChild(condEditor(b));
    return w;
  }

  function speechEditor(b) {
    const box = document.createElement('div');
    box.innerHTML = `<div class="sp-note" hidden></div>
      <label class="fld"><span>Title <span class="muted">(shown on the player)</span></span><input class="in" data-f="title" placeholder="e.g. Why grind size matters" maxlength="80"></label>
      <label class="fld"><span>Script <span class="muted sp-count"></span></span><textarea class="ta" data-f="script" rows="6" placeholder="Write what the narrator should say…"></textarea></label>
      <div class="sp-row">
        <label class="fld"><span>Voice</span><select class="in" data-f="voice"><option value="">Loading voices…</option></select></label>
        <label class="fld" style="max-width:120px"><span>Speed</span><select class="in" data-f="speed">${SPEEDS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
        <button type="button" class="btn sm sp-sample" title="Hear a short sample">▶ Sample</button>
      </div>
      <div class="sp-gen"><button type="button" class="btn primary sm sp-go"></button><span class="sp-state"></span></div>
      <audio class="sp-preview" controls preload="none" hidden></audio>
      <div class="hint"><button type="button" class="linkish sp-up">Upload a recording instead</button> (MP3, M4A, WAV or OGG)</div>
      <input type="file" hidden accept="${AUD_TYPES.join(',')},.mp3,.m4a,.wav,.ogg">
      <label class="chk"><input type="checkbox" data-f="transcript"> Learners can show the transcript</label>
      <label class="chk"><input type="checkbox" data-f="autoplay"> Play automatically when the card opens</label>`;
    const f = (n) => box.querySelector(`[data-f="${n}"]`);
    const note = box.querySelector('.sp-note'), count = box.querySelector('.sp-count');
    const go = box.querySelector('.sp-go'), state = box.querySelector('.sp-state'), prev = box.querySelector('.sp-preview');
    const sampleBtn = box.querySelector('.sp-sample'), fi = box.querySelector('input[type=file]');
    let ttsOn = false, busy = false;
    f('title').value = b.title || ''; f('script').value = b.script || '';
    f('speed').value = String(b.speed || 1); f('transcript').checked = !!b.transcript; f('autoplay').checked = !!b.autoplay;

    function paint() {
      count.textContent = `· ${(b.script || '').length} / 5000`;
      const fresh = b.asset && (b.genKey === audioKey(b) || b.genKey === 'upload');
      go.textContent = busy ? 'Generating…' : b.asset ? 'Regenerate audio' : 'Generate audio';
      go.disabled = busy || !ttsOn || !(b.script || '').trim() || !b.voice;
      sampleBtn.disabled = busy || !ttsOn || !b.voice;
      if (busy) { state.className = 'sp-state'; state.textContent = (b.script || '').length > 800 ? 'This can take a little while for long scripts…' : ''; }
      else if (!b.asset) { state.className = 'sp-state'; state.textContent = ttsOn ? 'No audio yet.' : ''; }
      else if (b.genKey === 'upload') { state.className = 'sp-state ok'; state.textContent = 'Using an uploaded recording.'; }
      else if (fresh) { state.className = 'sp-state ok'; state.textContent = '✓ Audio is up to date.'; }
      else { state.className = 'sp-state warn'; state.textContent = 'Script, voice or speed changed. Regenerate to update the audio.'; }
      if (b.asset) { if (prev.dataset.src !== b.asset) { prev.src = media(b.asset); prev.dataset.src = b.asset; } prev.hidden = false; } else prev.hidden = true;
    }
    f('title').addEventListener('input', () => { b.title = f('title').value; live(); });
    f('script').addEventListener('input', () => { b.script = f('script').value; live(); paint(); });
    f('voice').addEventListener('change', () => { b.voice = f('voice').value; touch(); paint(); });
    f('speed').addEventListener('change', () => { b.speed = Number(f('speed').value); touch(); paint(); });
    f('transcript').addEventListener('change', () => { b.transcript = f('transcript').checked; live(); });
    f('autoplay').addEventListener('change', () => { b.autoplay = f('autoplay').checked; touch(); });

    let sampleUrl = null; const sampleAudio = new Audio();
    sampleBtn.addEventListener('click', async () => {
      sampleBtn.disabled = true; const old = sampleBtn.textContent; sampleBtn.textContent = '…';
      try {
        const first = (b.script || '').trim().split(/(?<=[.!?])\s/)[0] || '';
        const r = await ttsAudio('/api/tts/sample', { text: first.slice(0, 200), voice: b.voice, speed: b.speed || 1 });
        if (sampleUrl) URL.revokeObjectURL(sampleUrl);
        sampleUrl = URL.createObjectURL(await r.blob()); sampleAudio.src = sampleUrl; await sampleAudio.play();
      } catch (e) { state.className = 'sp-state err'; state.textContent = e.message; }
      sampleBtn.textContent = old; sampleBtn.disabled = false;
    });
    go.addEventListener('click', async () => {
      busy = true; paint();
      const key = audioKey(b);
      try {
        const r = await ttsAudio('/api/tts/generate', { text: b.script, voice: b.voice, speed: b.speed || 1, course: editingCourse });
        const j = await r.json();
        b.asset = j.id; b.genKey = key; busy = false; live(); paint();
      } catch (e) { busy = false; paint(); state.className = 'sp-state err'; state.textContent = e.message; }
    });
    box.querySelector('.sp-up').addEventListener('click', () => fi.click());
    fi.addEventListener('change', async () => {
      const file = fi.files && fi.files[0]; fi.value = ''; if (!file) return;
      let type = file.type;
      if (!AUD_TYPES.includes(type)) { const ext = (file.name.split('.').pop() || '').toLowerCase(); type = { mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg' }[ext]; }
      if (!type) { state.className = 'sp-state err'; state.textContent = 'Use an MP3, M4A, WAV or OGG file.'; return; }
      busy = true; paint(); state.textContent = 'Uploading…';
      try {
        const r = await upload(file.type === type ? file : new File([file], file.name, { type }), (p) => { state.textContent = 'Uploading ' + Math.round(p * 100) + '%'; });
        b.asset = r.id; b.genKey = 'upload'; busy = false; live(); paint();
      } catch (e) { busy = false; paint(); state.className = 'sp-state err'; state.textContent = e.message; }
    });

    getVoices().then((v) => {
      const sel = f('voice');
      if (!v.enabled) {
        ttsOn = false;
        sel.innerHTML = '<option value="">Unavailable</option>';
        note.hidden = false;
        note.innerHTML = v.reason === 'not_configured'
          ? 'Text-to-speech isn\u2019t set up on this server yet. Ask the admin to add a <code>TTS_URL</code> (see README). You can still upload a recording.'
          : esc(v.error || 'Text-to-speech is unavailable.') + ' <button type="button" class="linkish">Try again</button>';
        const again = note.querySelector('button'); if (again) again.addEventListener('click', () => { getVoices(true); renderAll(); });
        paint(); return;
      }
      ttsOn = true;
      const order = ['English (UK)', 'English (US)'];
      const groups = {};
      v.voices.forEach((x) => { (groups[x.lang] ||= []).push(x); });
      const langs = Object.keys(groups).sort((a, c) => (order.indexOf(a) + 1 || 99) - (order.indexOf(c) + 1 || 99) || a.localeCompare(c));
      sel.innerHTML = langs.map((l) => `<optgroup label="${esc(l)}">${groups[l].map((x) => `<option value="${esc(x.id)}">${esc(x.name)}${x.gender ? ' · ' + x.gender.toLowerCase() : ''}</option>`).join('')}</optgroup>`).join('');
      const ids = v.voices.map((x) => x.id);
      if (!b.voice || !ids.includes(b.voice)) {
        if (!b.voice) { b.voice = ids.includes('bf_emma') ? 'bf_emma' : ids[0] || ''; if (b.voice) touch(); }
        else { sel.insertAdjacentHTML('afterbegin', `<option value="${esc(b.voice)}">${esc(b.voice)} (not on server)</option>`); }
      }
      sel.value = b.voice;
      paint();
    });
    paint();
    return box;
  }

  function mediaPicker(b) {
    const isImg = b.type === 'image';
    const wrap = document.createElement('div');
    const p = document.createElement('div'); p.className = 'pick';
    const pv = document.createElement('div'); pv.className = 'pv';
    if (b.asset) { if (isImg) pv.style.backgroundImage = `url("${media(b.asset)}")`; else { const v = document.createElement('video'); v.src = media(b.asset); v.muted = true; v.preload = 'metadata'; pv.appendChild(v); } }
    const label = () => (b.asset ? 'Replace' : 'Upload ' + (isImg ? 'image' : 'video'));
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn sm'; btn.textContent = label();
    const fi = document.createElement('input'); fi.type = 'file'; fi.hidden = true; fi.accept = (isImg ? IMG_TYPES : VID_TYPES).join(',');
    const note = document.createElement('div'); note.className = 'hint';
    note.textContent = isImg ? 'PNG, JPG, GIF or WebP. Large photos are resized automatically.' : `MP4 (H.264) plays everywhere. WebM and MOV also accepted. Up to ${config.maxUploadMb} MB.`;
    const bar = document.createElement('div'); bar.className = 'bar'; bar.hidden = true; bar.innerHTML = '<i></i>';
    const col = document.createElement('div'); col.style.flex = '1'; col.append(btn, bar);
    p.append(pv, col, fi); wrap.append(p, note);
    btn.addEventListener('click', () => fi.click());
    fi.addEventListener('change', async () => {
      let file = fi.files && fi.files[0]; fi.value = ''; if (!file) return;
      const fail = (t) => { note.className = 'warn'; note.textContent = t; btn.disabled = false; btn.textContent = label(); bar.hidden = true; };
      const types = isImg ? IMG_TYPES : VID_TYPES;
      if (!types.includes(file.type)) return fail(isImg ? 'Use a PNG, JPG, GIF or WebP image.' : 'Use an MP4, WebM or MOV video.');
      btn.disabled = true; btn.textContent = 'Uploading…'; bar.hidden = false;
      try {
        if (isImg && file.type !== 'image/gif' && file.size > 1.2 * 1024 * 1024) file = await shrink(file);
        if (file.size > config.maxUploadMb * 1048576) return fail(`That file is over ${config.maxUploadMb} MB.`);
        const r = await upload(file, (f) => { bar.firstChild.style.width = (f * 100).toFixed(1) + '%'; btn.textContent = 'Uploading ' + Math.round(f * 100) + '%'; });
        b.asset = r.id; touch(); renderAll();
      } catch (e) { fail(e.message || 'Upload failed.'); }
    });
    return wrap;
  }

  function shrink(file) {
    return new Promise((res) => {
      const url = URL.createObjectURL(file); const img = new Image();
      img.onload = () => {
        const max = 1800, s = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        const type = file.type === 'image/png' ? 'image/webp' : 'image/jpeg';
        c.toBlob((bl) => res(bl && bl.size < file.size ? new File([bl], 'img', { type: bl.type }) : file), type, 0.86);
      };
      img.onerror = () => { URL.revokeObjectURL(url); res(file); };
      img.src = url;
    });
  }

  /* share & export */
  function openShare() {
    flush();
    const modal = $('#modal');
    const link = lessonUrl(cid);
    modal.innerHTML = `<div class="dlg" role="dialog" aria-modal="true" aria-label="Share lesson"><h2>Share this lesson</h2>
      <p id="shareState"></p>
      <div class="copy"><input class="in" readonly><button class="btn primary" id="cp">Copy</button></div>
      <ol class="steps"><li>Anyone with the link can open the lesson. No account needed.</li>
      <li>Each viewer's progress is tracked anonymously; see the <b>Stats</b> page.</li>
      <li>Edits go live as soon as they're saved. Switch the lesson back to <b>Draft</b> to take the link offline.</li></ol>
      <div class="dlg-a"><button class="btn" id="cl">Close</button></div></div>`;
    const inp = modal.querySelector('input'); inp.value = link;
    const st = modal.querySelector('#shareState');
    const paint = () => {
      st.innerHTML = course.published ? 'This lesson is <b>live</b>. Send learners this link:' : 'This lesson is a <b>draft</b>, so the link won’t work yet. <button class="btn sm primary" id="goLive">Publish now</button>';
      const g = st.querySelector('#goLive');
      if (g) g.addEventListener('click', async () => { g.disabled = true; try { await flush(); await api('POST', `/api/courses/${cid}/publish`, { published: true }); course.published = true; showPub(); paint(); } catch (e) { g.disabled = false; st.append(' ' + e.message); } });
    };
    paint();
    modal.hidden = false;
    const close = () => { modal.hidden = true; modal.innerHTML = ''; };
    modal.querySelector('#cl').addEventListener('click', close);
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); }, { once: true });
    const cp = modal.querySelector('#cp');
    cp.addEventListener('click', () => {
      (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject())
        .then(() => { cp.textContent = 'Copied ✓'; })
        .catch(() => { inp.focus(); inp.select(); cp.textContent = 'Press Ctrl+C'; });
    });
  }
}

/* ---------------- export (standalone HTML) ---------------- */
async function exportCourse(course, btn, before, lbl) {
  lbl = lbl || 'Export HTML';
  const done = (t) => { btn.textContent = t; btn.disabled = false; setTimeout(() => { btn.textContent = lbl; }, 2500); };
  btn.disabled = true; btn.textContent = 'Packing…';
  try {
    if (before) await before();
    const ids = [...new Set([...course.cards.map((c) => c.image).filter(Boolean), ...course.cards.flatMap((c) => c.blocks).filter((b) => (b.type === 'image' || b.type === 'video' || b.type === 'audio') && b.asset).map((b) => b.asset)])];
    const M = {};
    for (const id of ids) {
      const r = await fetch(media(id)); if (!r.ok) throw new Error('media');
      const bl = await r.blob();
      M[id] = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(bl); });
    }
    const [css, js] = await Promise.all([fetch('/static/player.css').then((r) => r.text()), fetch('/static/player.js').then((r) => r.text())]);
    const safe = (o) => JSON.stringify(o).replace(/</g, '\\u003c').split(String.fromCharCode(0x2028)).join('\\u2028').split(String.fromCharCode(0x2029)).join('\\u2029');
    const SC = '</' + 'script>';
    const data = { title: course.title, accent: course.accent, cards: course.cards, variables: course.variables };
    const html = '<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>' + esc(course.title || 'Lesson') + '</title>'
      + '<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,700;12..96,800&family=Inter:wght@400;600;700&display=swap" rel="stylesheet">'
      + '<style>html,body{margin:0;height:100%;background:#0d0c10}' + css + '</style></head><body><div id="r"></div>'
      + '<script>' + js + SC
      + '<script>var C=' + safe(data) + ',M=' + safe(M) + ';TapPlayer.play(document.getElementById("r"),C,{media:function(id){return M[id]||"";}});' + SC
      + '</body></html>';
    const fname = ((course.title || 'lesson').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'lesson') + '.html';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' })); a.download = fname;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    done('Exported ✓');
  } catch (e) { done('Export failed'); }
}

/* ---------------- stats ---------------- */
async function showStats(cid) {
  const edit = canEditRole();
  shell(`<div class="st"><div class="st-top"><a class="btn ghost" href="#">← Lessons</a><span class="sp"></span>
    <a class="btn ghost" href="/l/${cid}?preview" target="_blank" rel="noopener">▶ Preview</a>
    ${edit ? `<a class="btn ghost" href="#edit-${cid}">Edit lesson</a>` : ''}<button class="btn ghost" id="refresh">Refresh</button>${edit ? '<button class="btn ghost danger" id="reset">Reset stats</button>' : ''}</div>
    <div id="body"><p class="muted" style="margin-top:30px">Loading stats…</p></div></div>`);
  let alive = true;
  cleanup = () => { alive = false; };
  $('#refresh').addEventListener('click', load);
  if (edit) twoStep($('#reset'), 'Reset stats', async () => { try { await api('POST', `/api/courses/${cid}/stats/reset`); load(); } catch (e) { alert(e.message); } });
  load();

  async function load() {
    let course, s;
    try { [course, s] = await Promise.all([api('GET', '/api/courses/' + cid), api('GET', `/api/courses/${cid}/stats`)]); }
    catch (e) { if (alive) $('#body').innerHTML = `<p class="muted">Couldn’t load stats: ${esc(e.message)}</p>`; return; }
    if (!alive) return;
    const body = $('#body');
    body.innerHTML = `<h1></h1><p class="sub">${course.published ? '<span class="badge live">Live</span>' : '<span class="badge">Draft</span>'} &nbsp;${s.cards} cards · <a href="${esc(lessonUrl(cid))}" target="_blank" rel="noopener">${esc(lessonUrl(cid))}</a></p>
      <div class="tiles">
        <div class="tile"><div class="k">Viewers</div><div class="v">${s.viewers}</div></div>
        <div class="tile"><div class="k">Total visits</div><div class="v">${s.visits}</div></div>
        <div class="tile"><div class="k">Completed</div><div class="v">${s.completed}<small>${s.viewers ? pct(s.completionRate) : ''}</small></div></div>
        <div class="tile"><div class="k">Average progress</div><div class="v">${s.viewers ? pct(s.avgProgress) : '—'}</div></div>
      </div>
      <div class="panel" id="funnelP"><h3>How far people got</h3><p class="note">Share of viewers who saw each card. The biggest drops show where people stop.</p><div class="funnel" id="funnel"></div></div>
      <div class="panel"><h3>New viewers, last 30 days</h3><p class="note">First-time viewers per day.</p><div class="daily" id="daily"></div><div class="daily-ax"><span>30 days ago</span><span>Today</span></div></div>
      <div class="panel" id="audP"><h3>Listening</h3><p class="note">How much of each recording people played. "Finished" means at least 90%.</p><div id="aud"></div></div>
      <div class="panel" id="quizP"><h3>Quiz answers</h3><p class="note">How viewers answered each question. Counts each viewer's first answer, or their latest one where changing answers is allowed.</p><div id="quizzes"></div></div>
      <div class="panel"><h3>Recent viewers</h3><p class="note">Anonymous. Each browser gets its own random ID.</p><div style="overflow-x:auto"><table class="recent" id="recent"></table></div></div>`;
    body.querySelector('h1').textContent = course.title || 'Untitled lesson';

    if (!s.viewers) {
      $('#funnel').innerHTML = `<div class="empty-stats">No views yet. ${course.published ? 'Share the link to start collecting stats.' : 'Publish the lesson and share its link to start collecting stats.'}</div>`;
    } else {
      const f = $('#funnel');
      s.reach.forEach((n, k) => {
        const share = n / s.viewers;
        const prev = k ? s.reach[k - 1] : s.viewers;
        const drop = prev ? (prev - n) / s.viewers : 0;
        const row = document.createElement('div'); row.className = 'frow';
        row.innerHTML = `<span class="lbl">Card ${k + 1}</span><div class="track"><div class="fill" style="width:${(share * 100).toFixed(1)}%"></div></div><span class="val"><b>${pct(share)}</b>${drop >= 0.1 ? `<span class="drop">−${pct(drop)}</span>` : ''}</span>`;
        tipOn(row, `Card ${k + 1}: ${n} of ${s.viewers} viewers (${pct(share)})`);
        f.appendChild(row);
      });
      const done = document.createElement('div'); done.className = 'frow';
      done.innerHTML = `<span class="lbl">Finished</span><div class="track"><div class="fill" style="width:${(s.completionRate * 100).toFixed(1)}%"></div></div><span class="val"><b>${pct(s.completionRate)}</b></span>`;
      tipOn(done, `${s.completed} of ${s.viewers} viewers reached the end`);
      f.appendChild(done);
    }

    const d = $('#daily'); const mx = Math.max(1, ...s.daily);
    s.daily.forEach((n, k) => {
      const bar = document.createElement('div'); bar.className = 'd'; bar.style.height = (n / mx * 100) + '%';
      const date = new Date(Date.now() - (29 - k) * 864e5).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
      tipOn(bar, `${date}: ${n} new viewer${n === 1 ? '' : 's'}`);
      d.appendChild(bar);
    });

    const ad = $('#aud');
    if (!s.audio || !s.audio.length) $('#audP').remove();
    else s.audio.forEach((x) => {
      const r = document.createElement('div'); r.className = 'qrow aud-row';
      r.innerHTML = `<span class="t"></span><div class="track"><div class="fill" style="width:${x.avgPct}%"></div></div><span class="val">${x.listeners ? x.avgPct + '%' : '—'}</span>`;
      r.querySelector('.t').textContent = `Card ${x.card + 1}: ${x.label}`;
      tipOn(r, x.listeners ? `${x.listeners} listener${x.listeners === 1 ? '' : 's'} · average ${x.avgPct}% played · ${x.finished} finished` : 'Nobody has played this yet');
      ad.appendChild(r);
    });
    const qz = $('#quizzes');
    if (!s.quizzes.length) $('#quizP').remove();
    s.quizzes.forEach((qq) => {
      const w = document.createElement('div'); w.className = 'quiz';
      w.innerHTML = `<div class="qq"></div>`;
      w.querySelector('.qq').textContent = qq.question || '(no question)';
      w.querySelector('.qq').insertAdjacentHTML('beforeend', `<span>Card ${qq.card + 1} · ${qq.total} answer${qq.total === 1 ? '' : 's'}${qq.correct >= 0 ? '' : ' · poll'}</span>`);
      qq.options.forEach((o, oi) => {
        const n = qq.counts[oi] || 0, share = qq.total ? n / qq.total : 0;
        const r = document.createElement('div'); r.className = 'qrow';
        r.innerHTML = `<span class="t"></span><div class="track"><div class="fill" style="width:${(share * 100).toFixed(1)}%"></div></div><span class="val">${pct(share)}</span>`;
        r.querySelector('.t').textContent = o || `Answer ${oi + 1}`;
        if (qq.correct === oi) r.querySelector('.t').insertAdjacentHTML('afterbegin', '<span class="ok">✓ </span>');
        tipOn(r, `${n} answer${n === 1 ? '' : 's'}${qq.correct === oi ? ' (correct answer)' : ''}`);
        w.appendChild(r);
      });
      qz.appendChild(w);
    });

    const t = $('#recent');
    if (!s.recent.length) t.innerHTML = '<tr><td class="muted">Nobody yet.</td></tr>';
    else {
      t.innerHTML = '<thead><tr><th>Viewer</th><th>First seen</th><th>Last seen</th><th>Visits</th><th>Progress</th></tr></thead><tbody></tbody>';
      const tb = t.querySelector('tbody');
      s.recent.forEach((v) => {
        const tr = document.createElement('tr');
        const prog = v.completed ? '✓ Finished' : `Card ${Math.min(v.furthest + 1, s.cards)} of ${s.cards}`;
        tr.innerHTML = `<td class="mono">${esc(v.viewer)}</td><td>${esc(ago(v.firstAt))}</td><td>${esc(ago(v.lastAt))}</td><td>${v.visits}</td><td>${esc(prog)}</td>`;
        tb.appendChild(tr);
      });
    }
  }
}
})();
