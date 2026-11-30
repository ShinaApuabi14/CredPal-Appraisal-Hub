/* =====================================================================
   CredPal Appraisal Hub - main application
   Staff sign in and only see their own dashboard, their appraisal
   (once an admin ticks AppraisalAccess in the Staff sheet), their
   department, and the House Cup. Admins see everything.
   ===================================================================== */

(function () {
  'use strict';

  const LIVE = !!(CONFIG.API_URL && CONFIG.API_URL.trim());
  const DEMO_KEY = 'credpal_appraisal_demo_v3';
  const SESSION_KEY = 'credpal_appraisal_session';

  let session = null;    // { token }
  let user = null;       // signed-in user from the server
  let raw = null;        // data this user is allowed to see
  let C = null;          // computed scores
  let navSignature = '';
  let apCtx = { mode: 'self', staffId: '', by: 'Appraisee' };
  let dsDept = '';
  const staffSort = { key: 'final', dir: -1 };
  const hiddenTrend = {};

  /* ---------------- helpers ---------------- */
  const $ = function (sel, root) { return (root || document).querySelector(sel); };
  const $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  function esc(v) {
    return String(v === null || v === undefined ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmt(n, d) { return (n === null || n === undefined || isNaN(n)) ? '--' : Number(n).toFixed(d === undefined ? 1 : d); }
  function signed(n) { if (n === null || n === undefined) return '--'; return (n >= 0 ? '+' : '') + n.toFixed(1); }
  function initials(name) { return String(name || '?').split(' ').filter(Boolean).slice(0, 2).map(function (p) { return p[0]; }).join('').toUpperCase(); }
  function firstName(name) { return String(name || '').split(' ')[0]; }
  function monthLabel(m) {
    if (!m) return '';
    const parts = String(m).split('-');
    const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return (names[Number(parts[1]) - 1] || parts[1]) + ' ' + parts[0];
  }
  function dateLabel(ts) {
    const d = String(ts || '').slice(0, 10).split('-');
    if (d.length < 3) return '';
    return Number(d[2]) + ' ' + monthLabel(d[0] + '-' + d[1]).split(' ')[0] + ' ' + d[0];
  }
  function chip(band) { return band ? '<span class="chip r' + band.rating + '">' + band.rating + ' · ' + esc(band.label) + '</span>' : '<span class="chip st-Pending">Not rated</span>'; }
  function statusChip(s) { return '<span class="chip st-' + esc(s.split(' ')[0]) + '">' + esc(s) + '</span>'; }
  function accessChip(open) { return open ? '<span class="chip st-Complete">Open</span>' : '<span class="chip st-Pending">🔒 Locked</span>'; }
  function toast(msg, isError) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'toast show' + (isError ? ' error' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.className = 'toast'; }, 4500);
  }
  function nowIso() {
    const d = new Date();
    const p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }
  function currentMonth() { return nowIso().slice(0, 7); }
  function setSync(state, text) { $('#syncPill').className = 'sync-pill ' + state; $('#syncText').textContent = text; }
  function me() { return C && C.staff.find(function (s) { return s.StaffID === user.StaffID; }); }
  function staffById(id) { return C && C.staff.find(function (s) { return s.StaffID === id; }); }
  function lockCard(title, text, extra) {
    return '<div class="card lock-card"><div class="lock-icon">🔒</div><div><h2>' + esc(title) + '</h2><p class="muted">' + text + '</p>' + (extra || '') + '</div></div>';
  }

  /* ---------------- demo backend (mirrors Code.gs) ---------------- */
  function defaultSettings() { const s = {}; DEFAULT_SETTINGS.forEach(function (r) { s[r[0]] = r[1]; }); return s; }
  function fail(msg, code) { const e = new Error(msg); e.code = code || ''; throw e; }
  const demoCodes = {};

  async function demoHash(password, salt) {
    if (window.crypto && crypto.subtle) {
      const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
      const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 20000, hash: 'SHA-256' }, key, 256);
      return btoa(String.fromCharCode.apply(null, new Uint8Array(bits)));
    }
    let h = 0; const str = password + salt; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0; return String(h);
  }
  function demoSalt() { return Math.random().toString(36).slice(2) + Date.now().toString(36); }

  async function demoDb() {
    try { const saved = localStorage.getItem(DEMO_KEY); if (saved) return JSON.parse(saved); } catch (e) { /* ignore */ }
    const d = generateSampleData(); d.settings = defaultSettings();
    for (const a of d.accounts) { a.Salt = demoSalt(); a.PasswordHash = await demoHash(SAMPLE_PASSWORD, a.Salt); }
    demoSave(d);
    return d;
  }
  function demoSave(db) { try { localStorage.setItem(DEMO_KEY, JSON.stringify(db)); } catch (e) { /* storage full */ } }
  function demoAccount(db, email) { return db.accounts.find(function (a) { return normEmail(a.Email) === normEmail(email); }); }
  function demoStaffFor(db, a) {
    let s = a.StaffID ? db.staff.find(function (x) { return String(x.StaffID) === String(a.StaffID); }) : null;
    if (!s) s = db.staff.find(function (x) { return normEmail(x.Email) === normEmail(a.Email); });
    return s && isActiveStaff(s) ? s : null;
  }
  function demoCode(purpose, email) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    demoCodes[purpose + email] = code;
    authMessage('Demo mode: your code is <b>' + code + '</b>. On the live site it is emailed to ' + esc(email) + '.', 'info');
  }
  function demoCheckCode(purpose, email, code) {
    if (!demoCodes[purpose + email]) fail('The code has expired. Request a new one.');
    if (String(code || '').trim() !== demoCodes[purpose + email]) fail('That code is not correct');
    delete demoCodes[purpose + email];
  }

  async function demoApi(action, p) {
    const db = await demoDb();
    const st = db.settings;
    const verify = isYes(st.VERIFY_EMAIL);
    if (action === 'config') return { ok: true, title: st.APP_TITLE, domain: st.ALLOWED_EMAIL_DOMAIN, verify: verify, minPassword: Number(st.MIN_PASSWORD_LENGTH) || 8 };
    if (action === 'login') {
      const a = demoAccount(db, p.email);
      if (!a || await demoHash(String(p.password || ''), a.Salt) !== a.PasswordHash) fail('Email or password is not correct');
      if (a.Status === 'Pending') fail('Your sign-up is waiting for approval from People Operations. You can sign in once it is approved.');
      if (a.Status === 'Rejected') fail('Your sign-up was not approved. Please contact People Operations.');
      if (a.Status !== 'Approved') fail('This account is suspended. Please contact People Operations.');
      const row = demoStaffFor(db, a);
      if (!row) fail('Your account is approved but not linked to an active staff record yet. Please contact People Operations.');
      a.LastLogin = nowIso(); a.StaffID = row.StaffID; demoSave(db);
      const u = buildUser(row, db.staff); u.Email = normEmail(a.Email);
      return { ok: true, token: 'demo-' + normEmail(a.Email), user: u };
    }
    if (action === 'signupStart' || action === 'signupComplete') {
      const email = normEmail(p.email);
      const bad = emailProblem(email, st.ALLOWED_EMAIL_DOMAIN); if (bad) fail(bad);
      const ex = demoAccount(db, email);
      if (ex && (ex.Status === 'Approved' || ex.Status === 'Suspended')) fail('An account already exists for this email. Sign in, or use "Forgot password".');
      if (action === 'signupStart') { if (verify) demoCode('signup', email); return { ok: true, codeSent: verify }; }
      const pw = passwordProblem(p.password, st.MIN_PASSWORD_LENGTH); if (pw) fail(pw);
      if (String(p.fullName || '').trim().length < 3) fail('Enter your full name');
      if (verify) demoCheckCode('signup', email, p.code);
      const match = db.staff.find(function (x) { return normEmail(x.Email) === email && isActiveStaff(x); });
      const salt = demoSalt();
      const row = { Email: email, FullName: String(p.fullName).trim(), StaffID: match ? match.StaffID : '', Status: 'Pending', RequestedAt: nowIso(),
        ApprovedBy: '', ApprovedAt: '', LastLogin: '', Notes: match ? 'Matched to staff record ' + match.StaffID : 'Email not on the Staff sheet: add the person or type their StaffID before approving',
        PasswordHash: await demoHash(p.password, salt), Salt: salt };
      if (ex) Object.assign(ex, row); else db.accounts.push(row);
      demoSave(db); return { ok: true, matched: !!match };
    }
    if (action === 'resetStart') {
      const a = demoAccount(db, p.email);
      if (a && (a.Status === 'Approved' || a.Status === 'Pending') && verify) demoCode('reset', normEmail(p.email));
      else if (verify) authMessage('Demo mode: no active account for that email, so no code was sent. The live site gives the same answer either way.', 'info');
      return { ok: true, codeSent: verify };
    }
    if (action === 'resetComplete') {
      const email = normEmail(p.email);
      const pw = passwordProblem(p.password, st.MIN_PASSWORD_LENGTH); if (pw) fail(pw);
      if (verify) demoCheckCode('reset', email, p.code);
      const a = demoAccount(db, email);
      if (!a || !(a.Status === 'Approved' || a.Status === 'Pending')) fail('No active account for this email');
      a.Salt = demoSalt(); a.PasswordHash = await demoHash(p.password, a.Salt);
      if (!verify) { a.Status = 'Pending'; a.Notes = 'Password reset requested: approve again to confirm'; }
      demoSave(db); return { ok: true, needsApproval: !verify };
    }
    if (action === 'logout') return { ok: true };

    const email = session && String(session.token || '').replace(/^demo-/, '');
    const acc = demoAccount(db, email);
    if (!acc || acc.Status !== 'Approved') fail('Your account is no longer active. Please contact People Operations.', 'SESSION');
    const row = demoStaffFor(db, acc);
    if (!row) fail('Your account is not linked to an active staff record.', 'SESSION');
    const u = buildUser(row, db.staff); u.Email = normEmail(acc.Email);
    const find = function (id) { return db.staff.find(function (s) { return String(s.StaffID) === String(id); }); };
    const id = function (prefix, list) { return prefix + '-' + String(list.length + 1).padStart(4, '0'); };

    if (action === 'bootstrap') return { ok: true, user: u, data: scopeData(db, u) };
    if (action === 'adminAccount') {
      if (!u.isAdmin) fail('Only admins can approve sign-ups');
      const a = demoAccount(db, p.email); if (!a) fail('No sign-up found');
      if (p.decision === 'Approve') {
        const s = demoStaffFor(db, { Email: a.Email, StaffID: p.staffId || a.StaffID });
        if (!s) fail('Choose the staff record this account belongs to before approving');
        Object.assign(a, { Status: 'Approved', StaffID: s.StaffID, ApprovedBy: u.FullName, ApprovedAt: nowIso(), Notes: '' });
      } else if (p.decision === 'Reject') Object.assign(a, { Status: 'Rejected', ApprovedBy: u.FullName, ApprovedAt: nowIso() });
      else if (p.decision === 'Suspend') { if (normEmail(a.Email) === u.Email) fail('You cannot suspend your own account'); a.Status = 'Suspended'; }
      demoSave(db); return { ok: true };
    }
    if (action === 'submitAppraisal') {
      const target = find(p.StaffID);
      const by = u.isAdmin ? p.SubmittedBy : (target && target.StaffID === u.StaffID ? 'Appraisee' : 'Line Manager');
      const denied = checkAppraisalPermission(u, target, by); if (denied) fail(denied);
      p.AppraisalID = id('PA', db.appraisals); p.Timestamp = nowIso(); p.SubmittedBy = by;
      p.StaffName = target.FullName; p.Department = target.Department;
      if (!u.isAdmin) { p.ReviewerName = u.FullName; p.ReviewPeriod = db.settings.REVIEW_PERIOD; p.PeopleOpsAssessment = ''; p.PeopleOpsStatus = ''; }
      db.appraisals.push(p); demoSave(db); return { ok: true, id: p.AppraisalID };
    }
    if (action === 'submitDeptScore') {
      const denied = checkScorecardPermission(u, p.Department); if (denied) fail(denied);
      p.RecordID = id('DS', db.deptScores); p.Timestamp = nowIso();
      if (!u.isAdmin) p.Reviewer = u.FullName;
      db.deptScores.push(p); demoSave(db); return { ok: true, id: p.RecordID };
    }
    if (action === 'uploadDocument') {
      const meta = p.meta;
      const target = meta.FormType === 'Departmental Scorecard' ? null : find(meta.StaffID);
      const denied = checkUploadPermission(u, meta, target); if (denied) fail(denied);
      if (target) { meta.StaffName = target.FullName; meta.Department = target.Department; }
      meta.DocID = id('DOC', db.documents); meta.Timestamp = nowIso(); meta.FileName = p.fileName;
      meta.FileUrl = p.base64.length > 1500000 ? '' : 'data:' + p.mimeType + ';base64,' + p.base64;
      db.documents.push(meta); demoSave(db); return { ok: true, id: meta.DocID, url: meta.FileUrl || '(demo: file too large to keep)' };
    }
    fail('Unknown action');
  }

  /* ---------------- API ---------------- */
  async function api(action, payload) {
    if (!LIVE) return demoApi(action, payload || {});
    const res = await fetch(CONFIG.API_URL, {
      method: 'POST',
      body: JSON.stringify({ action: action, token: session ? session.token : '', payload: payload || {} }) // text/plain: no CORS preflight
    });
    const json = await res.json();
    if (!json.ok) { const e = new Error(json.error || 'Request failed'); e.code = json.code || ''; throw e; }
    return json;
  }

  let inflight = null;
  function refresh(manual) {
    if (inflight) return inflight;
    inflight = doRefresh(manual).finally(function () { inflight = null; });
    return inflight;
  }
  function refreshFresh() { return (inflight || Promise.resolve()).catch(function () {}).then(function () { return refresh(); }); }

  async function doRefresh(manual) {
    if (!session) return;
    setSync('busy', 'Syncing…');
    try {
      const res = await api('bootstrap');
      user = res.user;
      raw = res.data;
      raw.settings = Object.assign(defaultSettings(), raw.settings || {});
      ['departments', 'staff', 'appraisals', 'deptScores', 'documents'].forEach(function (k) { raw[k] = raw[k] || []; });
      raw.meta = raw.meta || {};
      raw.accounts = raw.accounts || [];
      if (!apCtx.staffId) apCtx = { mode: 'self', staffId: user.StaffID, by: 'Appraisee' };
      if (!dsDept) dsDept = user.Department;
      C = Scoring.compute(raw);
      C.staff.forEach(function (s) { s.accessOpen = isYes(s.AppraisalAccess); });
      renderAll();
      const t = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      setSync('live', LIVE ? 'Live · ' + t : 'Demo data');
      $('#lastSync').textContent = 'Last synced ' + t + (LIVE ? ' from Google Sheets' : ' (demo)');
      if (manual) toast('Data refreshed');
    } catch (err) {
      console.error(err);
      if (err.code === 'SESSION') { signOut(err.message); return; }
      setSync('error', 'Sync failed');
      toast('Could not reach the Google Sheet: ' + err.message, true);
    }
  }

  /* ---------------- sign in / sign up / reset ---------------- */
  let pubCfg = { domain: 'credpal.com', verify: true, minPassword: 8 };

  async function loadPublicConfig() {
    try { const c = await api('config'); pubCfg = c; } catch (e) { /* keep defaults */ }
    const dom = String(pubCfg.domain || '').split(',')[0].trim().replace(/^@/, '');
    $$('.js-domain-ph, #loginEmail').forEach(function (i) { i.placeholder = dom ? 'name@' + dom : 'name@company.com'; });
    $$('.js-pw-hint').forEach(function (h) { h.textContent = 'At least ' + pubCfg.minPassword + ' characters, with a letter and a number'; });
    $$('.js-code-field').forEach(function (f) { f.hidden = !pubCfg.verify; });
    if (pubCfg.title) $$('.js-app-title').forEach(function (el) { el.textContent = pubCfg.title; });
  }

  function authMessage(html, kind) {
    const m = $('#authMsg');
    if (!html) { m.hidden = true; m.innerHTML = ''; return; }
    m.hidden = false; m.className = 'auth-msg ' + (kind || 'ok'); m.innerHTML = html;
  }
  function authError(msg) { $('#loginError').textContent = msg || ''; }

  function showPane(name, keepMsg) {
    $$('.auth-pane').forEach(function (p) { p.hidden = p.dataset.pane !== name; });
    $$('.auth-tab').forEach(function (t) { t.classList.toggle('active', t.dataset.auth === name); });
    authError('');
    if (!keepMsg) authMessage('');
    if (name === 'signup') resetSignup();
    if (name === 'reset') resetReset();
    const first = $('.auth-pane[data-pane="' + name + '"] input:not([hidden])');
    if (first) setTimeout(function () { first.focus(); }, 30);
  }

  function resetSignup() {
    $('#signupForm').reset();
    $('.su-step1').hidden = false; $('.su-step2').hidden = true;
    $('#suName').readOnly = false; $('#suEmail').readOnly = false;
    $('#suBtn').textContent = pubCfg.verify ? 'Send me a code' : 'Continue';
  }
  function resetReset() {
    $('#resetForm').reset();
    $('.rs-step2').hidden = true; $('#rsEmail').readOnly = false;
    $('#rsBtn').textContent = pubCfg.verify ? 'Send code' : 'Continue';
  }

  async function withBusy(btn, label, fn) {
    authError('');
    const old = btn.textContent; btn.disabled = true; btn.textContent = label;
    try { await fn(); } catch (err) { authError(err.message); } finally { btn.disabled = false; if (btn.textContent === label) btn.textContent = old; }
  }

  function showLogin(message) {
    $('#appShell').hidden = true;
    $('#loginScreen').hidden = false;
    showPane('login');
    if (message) authError(message);
    $('#loginPassword').value = '';
    renderDemoAccounts();
  }

  function showApp() {
    $('#loginScreen').hidden = true;
    $('#appShell').hidden = false;
  }

  async function signIn(e) {
    e.preventDefault();
    const btn = $('#loginBtn');
    await withBusy(btn, 'Signing in…', async function () {
      const res = await api('login', { email: $('#loginEmail').value, password: $('#loginPassword').value });
      session = { token: res.token };
      try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(session)); } catch (err) { /* private mode */ }
      user = res.user;
      navSignature = '';
      apCtx = { mode: 'self', staffId: user.StaffID, by: 'Appraisee' };
      dsDept = user.Department;
      authMessage('');
      showApp();
      setSync('busy', 'Loading…');
      await refresh();
      showView('dashboard');
    });
    btn.textContent = 'Sign in';
  }

  async function signUp(e) {
    e.preventDefault();
    const btn = $('#suBtn');
    const step2 = !$('.su-step2').hidden;
    await withBusy(btn, step2 ? 'Sending request…' : 'Checking…', async function () {
      const email = $('#suEmail').value, name = $('#suName').value.trim();
      if (!step2) {
        if (name.length < 3) throw new Error('Enter your full name');
        const bad = emailProblem(email, pubCfg.domain); if (bad) throw new Error(bad);
        const r = await api('signupStart', { email: email, fullName: name });
        $('#suName').readOnly = true; $('#suEmail').readOnly = true;
        $('.su-step2').hidden = false;
        btn.textContent = 'Request access';
        if (r.codeSent && LIVE) authMessage('We sent a 6-digit code to <b>' + esc(normEmail(email)) + '</b>. It expires in 15 minutes. Check your spam folder if you can\'t see it.', 'info');
        setTimeout(function () { (pubCfg.verify ? $('#suCode') : $('#suPassword')).focus(); }, 30);
        return;
      }
      const pw = $('#suPassword').value;
      const bad = passwordProblem(pw, pubCfg.minPassword); if (bad) throw new Error(bad);
      if (pw !== $('#suConfirm').value) throw new Error('The two passwords do not match');
      const r = await api('signupComplete', { email: email, fullName: name, code: $('#suCode').value, password: pw });
      showPane('login', true);
      $('#loginEmail').value = normEmail(email);
      authMessage('<b>Request sent.</b> People Operations will review your sign-up. You can sign in as soon as it is approved.' +
        (r.matched ? '' : '<br>Your email isn\'t on the staff list yet, so approval may take a little longer.'), 'ok');
    });
  }

  async function resetPassword(e) {
    e.preventDefault();
    const btn = $('#rsBtn');
    const step2 = !$('.rs-step2').hidden;
    await withBusy(btn, step2 ? 'Saving…' : 'Sending…', async function () {
      const email = $('#rsEmail').value;
      if (!step2) {
        if (!normEmail(email)) throw new Error('Enter your email');
        await api('resetStart', { email: email });
        $('#rsEmail').readOnly = true; $('.rs-step2').hidden = false;
        btn.textContent = 'Set new password';
        if (LIVE && pubCfg.verify) authMessage('If an account exists for <b>' + esc(normEmail(email)) + '</b>, a code is on its way.', 'info');
        return;
      }
      const pw = $('#rsPassword').value;
      const bad = passwordProblem(pw, pubCfg.minPassword); if (bad) throw new Error(bad);
      if (pw !== $('#rsConfirm').value) throw new Error('The two passwords do not match');
      const r = await api('resetComplete', { email: email, code: $('#rsCode').value, password: pw });
      showPane('login', true);
      $('#loginEmail').value = normEmail(email);
      authMessage(r.needsApproval ? 'Password saved. People Operations needs to approve the change before you can sign in.' : '<b>Password updated.</b> You can sign in now.', 'ok');
    });
  }

  function signOut(message) {
    if (session) api('logout').catch(function () {});
    session = null; user = null; raw = null; C = null; navSignature = '';
    try { sessionStorage.removeItem(SESSION_KEY); } catch (e) { /* ignore */ }
    closeProfile();
    $('#appraisalForm').reset(); $('#deptForm').reset();
    showLogin(message);
  }

  async function renderDemoAccounts() {
    const box = $('#demoAccounts');
    if (LIVE) { box.hidden = true; return; }
    const db = await demoDb();
    const labels = ['Admin (People Operations)', 'Department lead + line manager', 'Staff, appraisal open', 'Staff, appraisal locked'];
    const approved = db.accounts.filter(function (a) { return a.Status === 'Approved'; }).slice(0, 4);
    const pendingN = db.accounts.filter(function (a) { return a.Status === 'Pending'; }).length;
    box.hidden = false;
    box.innerHTML = '<p class="eyebrow">Demo accounts · password ' + esc(SAMPLE_PASSWORD) + '</p>' + approved.map(function (a, i) {
      return '<button type="button" class="demo-acc" data-email="' + esc(a.Email) + '"><b>' + esc(labels[i] || a.FullName) + '</b><span>' + esc(a.Email) + '</span></button>';
    }).join('') + '<p class="muted small">Any other sample staff can sign up with their @credpal.com email, e.g. ' + esc(db.staff[10].Email) + '. ' + pendingN + ' sign-up(s) are already waiting for the admin.</p>';
  }

  /* ---------------- navigation ---------------- */
  function allowedViews() {
    const v = [['dashboard', 'My Dashboard'], ['appraisal', (user.canAppraise ? '' : '🔒 ') + 'My Appraisal']];
    if (user.isManager) v.push(['team', 'My Team']);
    v.push(['department', 'Department'], ['housecup', 'House Cup']);
    if (user.isAdmin) {
      const pending = raw && raw.accounts ? raw.accounts.filter(function (a) { return a.Status === 'Pending'; }).length : 0;
      v.push(['overview', 'Company Overview'], ['staff', 'All Staff'], ['signups', 'Sign-ups' + (pending ? ' (' + pending + ')' : '')], ['documents', 'Documents']);
    }
    return v;
  }

  function buildNav() {
    const views = allowedViews();
    const sig = views.map(function (v) { return v.join(':'); }).join('|');
    if (sig === navSignature) return;
    navSignature = sig;
    const active = currentView();
    $('#tabs').innerHTML = views.map(function (v) { return '<button class="tab" data-view="' + v[0] + '">' + esc(v[1]) + '</button>'; }).join('');
    const ok = views.some(function (v) { return v[0] === active; });
    showView(ok ? active : 'dashboard', true);
  }

  function currentView() { const a = $('.view.active'); return a ? a.id.replace('view-', '') : 'dashboard'; }

  function showView(name, quiet) {
    const allowed = user ? allowedViews().map(function (v) { return v[0]; }) : [];
    if (allowed.indexOf(name) === -1) name = 'dashboard';
    let tab = name;
    if (name === 'appraisal' && apCtx.mode === 'review') tab = 'team';
    if (name === 'appraisal' && apCtx.mode === 'admin') tab = 'staff';
    $$('.tab').forEach(function (t) { t.classList.toggle('active', t.dataset.view === tab); });
    $$('.view').forEach(function (v) { v.classList.toggle('active', v.id === 'view-' + name); });
    if (location.hash !== '#' + name) history.replaceState(null, '', '#' + name);
    if (!quiet) window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ---------------- rendering ---------------- */
  function renderAll() {
    renderBrand();
    buildNav();
    renderDashboard();
    if (user.isManager) renderTeam();
    if (user.isAdmin) { renderOverview(); renderStaff(); renderSignups(); renderDocs(); refreshAdminOptions(); }
    if (apCtx.mode !== 'self' && !staffById(apCtx.staffId)) apCtx = { mode: 'self', staffId: user.StaffID, by: 'Appraisee' };
    configureAppraisal();
    renderDepartment();
    renderHouseCup();
    const open = $('#profileModal');
    if (!open.hidden && open.dataset.staff) openProfile(open.dataset.staff);
  }

  function renderBrand() {
    const s = C.settings;
    const title = s.APP_TITLE || APP_NAME;
    document.title = title;
    $$('.js-app-title').forEach(function (el) { el.textContent = title; });
    $('#periodLabel').textContent = 'Review period · ' + (s.REVIEW_PERIOD || '');
    $('#footerText').textContent = '© ' + new Date().getFullYear() + ' ' + (s.COMPANY_NAME || 'CredPal') + ' · ' + title;
    $('#demoBanner').hidden = LIVE;
    $('#userAvatar').textContent = initials(user.FullName);
    $('#userName').textContent = user.FullName;
    $('#userRole').textContent = (user.Email || user.StaffID) + ' · ' + (user.isAdmin ? 'Admin' : user.Role === 'Department Lead' ? 'Department Lead' : user.isManager ? 'Line Manager' : 'Staff');
    const pct = Math.round(C.influence * 100);
    $('#influenceText').textContent = 'Final score = personal score × ' + (100 - pct) + '% + department average × ' + pct + '%. A strong department lifts every member; a weak month pulls them down.';
  }

  /* ---------- My dashboard ---------- */
  function breakdownHtml(s) {
    const mgr = s.managerResult, self = s.selfResult;
    const row = function (label, m, sf) {
      return '<div class="comp-row"><span>' + esc(label) + '</span>' +
        '<div><div class="mini-bar mgr"><span style="width:' + ((m || 0) / 5 * 100) + '%"></span></div><span class="muted">Manager: ' + (m || '--') + '</span></div>' +
        '<div><div class="mini-bar self"><span style="width:' + ((sf || 0) / 5 * 100) + '%"></span></div><span class="muted">Self: ' + (sf || '--') + '</span></div></div>';
    };
    const src = s.managerReview || s.selfReview;
    let kpis = '';
    if (src) for (let i = 1; i <= KPI_COUNT; i++) kpis += row(src['KPI' + i + '_Objective'] || 'KPI ' + i, mgr && mgr.kpis[i - 1], self && self.kpis[i - 1]);
    const comps = COMPETENCIES.map(function (c, i) { return row(c.name, mgr && mgr.comps[i], self && self.comps[i]); }).join('');
    return '<h3 class="sub-h">KPI / OKR ratings</h3>' + (kpis || '<p class="muted">No appraisal submitted yet.</p>') + '<h3 class="sub-h">Core competencies</h3>' + comps;
  }

  function stepHtml(state, title, text) {
    return '<div class="track-step ' + state + '"><span class="track-dot"></span><div><b>' + esc(title) + '</b><span>' + text + '</span></div></div>';
  }

  function renderDashboard() {
    const s = me();
    if (!s) { $('#dashBody').innerHTML = '<p class="empty">Your staff record could not be loaded.</p>'; return; }
    const visible = raw.meta.resultsVisible;
    const d = C.deptMap[s.Department];
    const selfDone = s.selfReview;
    const mgrDone = raw.meta.managerReviewDone || !!s.managerReview;
    const he = s.houseEffect;

    const steps =
      stepHtml(user.canAppraise ? 'done' : 'wait', 'Appraisal opened', user.canAppraise ? 'People Operations has opened your appraisal' : 'Waiting for People Operations to open it') +
      stepHtml(selfDone ? 'done' : user.canAppraise ? 'now' : 'wait', 'Self-appraisal', selfDone ? 'Submitted ' + esc(dateLabel(selfDone.Timestamp)) : user.canAppraise ? 'Ready for you to fill in' : 'Not available yet') +
      stepHtml(mgrDone ? 'done' : 'wait', 'Line manager review', mgrDone ? 'Completed by ' + esc(s.LineManager) : 'Waiting for ' + esc(s.LineManager)) +
      stepHtml(visible ? (mgrDone ? 'done' : 'wait') : 'wait', 'Results', visible ? (mgrDone ? 'Your scores are below' : 'Shown once your review is done') : 'Hidden until People Operations releases them');

    let cta = '';
    if (user.canAppraise) cta = '<button class="btn primary" data-goto="appraisal">' + (selfDone ? 'Update my self-appraisal' : 'Start my self-appraisal') + '</button>';

    const scoreVal = visible ? fmt(s.final) : (s.selfResult ? fmt(s.selfResult.score) : '--');
    const scoreLabel = visible ? 'My final score' : 'My self-appraisal score';

    let html = '<div class="hero dash-hero"><div>' +
      '<p class="eyebrow">My dashboard · ' + esc(C.period) + '</p>' +
      '<h1>Welcome, ' + esc(firstName(s.FullName)) + '.</h1>' +
      '<p class="lede">' + esc(s.Designation) + ' · ' + esc(s.Department) + ' · Line manager: ' + esc(s.LineManager) + '</p>' +
      '<div class="hero-actions">' + cta + '<button class="btn" data-goto="department">My department</button></div></div>' +
      '<div class="hero-orb" aria-hidden="true"><div class="orb-ring"></div><div class="orb-core">' + scoreVal + '</div><span class="orb-label">' + scoreLabel + '</span></div></div>';

    html += '<div class="card"><div class="card-head"><h2>Appraisal progress</h2>' + (visible && s.band ? chip(s.band) : '') + '</div><div class="tracker">' + steps + '</div></div>';

    if (visible) {
      html += '<div class="kpi-row">' +
        kpi('Personal score', fmt(s.personal), s.status === 'Complete' ? 'Manager ' + Math.round(Number(C.settings.MANAGER_WEIGHT) * 100) + '% + self ' + Math.round(Number(C.settings.SELF_WEIGHT) * 100) + '%' : s.status) +
        kpi(esc(s.Department) + ' average', fmt(s.deptAvg), d ? d.monthsScored + ' month' + (d.monthsScored === 1 ? '' : 's') + ' scored' : '') +
        kpi('House effect', '<span class="' + (he === null ? '' : he >= 0 ? 'pos' : 'neg') + '">' + signed(he) + '</span>', 'Points your department added or took away') +
        kpi('Final score', fmt(s.final), s.band ? s.band.label : 'Not rated yet') + '</div>';
    } else {
      html += '<div class="banner info">Your manager\'s ratings and your final score will appear here once People Operations releases results.</div>';
    }

    html += '<div class="grid-2"><div class="card"><div class="card-head"><h2>My ratings</h2><span class="muted">Manager vs self</span></div>' + breakdownHtml(s) + '</div>';

    html += '<div class="card"><div class="card-head"><h2>My house: ' + esc(s.Department) + '</h2>' + (d ? '<span class="chip r3">Rank ' + d.rank + ' of ' + C.departments.length + '</span>' : '') + '</div>';
    if (d) {
      html += '<div class="mini-stats"><div><span class="muted">House points</span><b>' + fmt(d.housePoints, 0) + '</b></div><div><span class="muted">Period average</span><b>' + fmt(d.periodAvg) + '</b></div><div><span class="muted">Latest month</span><b>' + fmt(d.latestScore) + '</b></div></div>' +
        '<div class="month-chips">' + Object.keys(d.months).sort().map(function (m) { const v = d.months[m].result.score; return '<span class="chip r' + (Scoring.band(v) || { rating: 1 }).rating + '">' + monthLabel(m) + ': ' + fmt(v) + '</span>'; }).join(' ') + '</div>' +
        '<p class="muted">Your department contributes ' + Math.round(C.influence * 100) + '% of your final score.</p>';
    }
    const docs = C.documents.filter(function (x) { return x.StaffID === s.StaffID; });
    html += '<h3 class="sub-h">My documents</h3>' + (docs.length ? docs.map(docItem).join('') : '<p class="muted">No Word documents uploaded yet. You can attach one on the appraisal page.</p>');
    if (user.isManager) {
      const team = user.reports.map(staffById).filter(Boolean);
      const reviewed = team.filter(function (t) { return t.managerReview; }).length;
      html += '<h3 class="sub-h">My team</h3><p class="muted">' + reviewed + ' of ' + team.length + ' manager reviews done. <button class="link-btn" data-goto="team">Open my team</button></p>';
    }
    html += '</div></div>';
    $('#dashBody').innerHTML = html;
  }

  function kpi(label, value, sub) {
    return '<div class="card kpi"><div class="label">' + label + '</div><div class="value">' + value + '</div><div class="sub">' + (sub || '') + '</div></div>';
  }

  /* ---------- My team ---------- */
  function renderTeam() {
    const team = user.reports.map(staffById).filter(Boolean);
    if (!team.length) { $('#teamBody').innerHTML = '<p class="empty">No direct reports found.</p>'; return; }
    const rows = team.map(function (t) {
      const btn = t.accessOpen
        ? '<button class="btn small primary" data-review="' + esc(t.StaffID) + '">' + (t.managerReview ? 'Update review' : 'Review') + '</button>'
        : '<button class="btn small" disabled title="People Operations has not opened this appraisal">Locked</button>';
      return '<tr><td class="id">' + esc(t.StaffID) + '</td><td><b>' + esc(t.FullName) + '</b><div class="muted">' + esc(t.Designation) + '</div></td>' +
        '<td>' + accessChip(t.accessOpen) + '</td>' +
        '<td>' + (t.selfReview ? '<span class="chip st-Complete">Submitted</span>' : '<span class="chip st-Pending">Not yet</span>') + '</td>' +
        '<td>' + (t.managerReview ? '<span class="chip st-Complete">Done ' + esc(dateLabel(t.managerReview.Timestamp)) + '</span>' : '<span class="chip st-Manager">To do</span>') + '</td>' +
        '<td class="num">' + fmt(t.selfResult && t.selfResult.score) + '</td><td class="num">' + fmt(t.managerResult && t.managerResult.score) + '</td>' +
        '<td class="num"><b>' + fmt(t.final) + '</b></td><td>' + btn + '</td></tr>';
    }).join('');
    const done = team.filter(function (t) { return t.managerReview; }).length;
    const open = team.filter(function (t) { return t.accessOpen; }).length;
    $('#teamBody').innerHTML = '<div class="kpi-row three">' + kpi('Direct reports', team.length, user.Department) + kpi('Appraisals open', open, (team.length - open) + ' still locked') +
      kpi('Reviews done', done + '<small> / ' + team.length + '</small>', 'You can review once an appraisal is open') + '</div>' +
      '<div class="card table-card" style="margin-top:20px"><div class="table-wrap"><table class="data-table"><thead><tr><th>Staff ID</th><th>Name</th><th>Appraisal</th><th>Self-appraisal</th><th>My review</th><th class="num">Self score</th><th class="num">My score</th><th class="num">Final</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div></div>';
  }

  /* ---------- Appraisal page ---------- */
  function openReview(staffId, mode) {
    apCtx = { mode: mode || 'review', staffId: staffId, by: 'Line Manager' };
    $('#appraisalForm').reset();
    closeProfile();
    configureAppraisal(true);
    showView('appraisal');
  }

  function openSelf() {
    if (apCtx.mode !== 'self') $('#appraisalForm').reset();
    apCtx = { mode: 'self', staffId: user.StaffID, by: 'Appraisee' };
    configureAppraisal(true);
  }

  function configureAppraisal(fresh) {
    if (!C) return;
    const form = $('#appraisalForm');
    const admin = apCtx.mode === 'admin';
    if (!admin) { $('#apStaff').value = apCtx.staffId; $('#apBy').value = apCtx.by; }
    const targetId = admin ? $('#apStaff').value : apCtx.staffId;
    const by = admin ? $('#apBy').value : apCtx.by;
    const target = staffById(targetId);

    $('#apStaffField').hidden = !admin;
    $('#apByField').hidden = !admin;
    $('#apPeriod').readOnly = !user.isAdmin;
    $('#apReviewer').readOnly = !user.isAdmin;
    $('#apPeopleOps').hidden = !user.isAdmin;
    $('#apManagerSection').hidden = by !== 'Line Manager';
    $('#apBack').hidden = apCtx.mode !== 'review';
    $('#apHeading').textContent = apCtx.mode === 'self' ? 'My self-appraisal' : (target ? 'Review: ' + target.FullName : 'Personal appraisal');
    if (!$('#apPeriod').value || !user.isAdmin) $('#apPeriod').value = C.period;
    if (fresh || !user.isAdmin) $('#apReviewer').value = by === 'Appraisee' && target ? target.FullName : user.FullName;

    let denied = '';
    if (!admin || target) denied = checkAppraisalPermission(user, target ? Object.assign({}, target) : null, by);
    if (admin && !target) denied = '';
    const lockBox = $('#apLocked');
    if (denied) {
      form.hidden = true;
      if (apCtx.mode === 'self') {
        lockBox.innerHTML = lockCard('Your appraisal is not open yet',
          'People Operations opens each appraisal from the appraisal sheet. When yours is opened, this page unlocks on its own; you don\'t need to refresh.',
          '<div class="tracker compact">' + stepHtml('wait', 'Appraisal opened', 'Waiting for approval') + '</div>');
      } else {
        lockBox.innerHTML = lockCard('This appraisal is locked', esc(denied));
      }
      return;
    }
    lockBox.innerHTML = '';
    form.hidden = false;
    let preview = '';
    if (target) {
      const existing = by === 'Appraisee' ? target.selfReview : target.managerReview;
      preview = '<div class="staff-preview"><div class="avatar">' + esc(initials(target.FullName)) + '</div><div class="li-main">' +
        '<div class="li-title">' + esc(target.FullName) + ' <span class="muted">' + esc(target.StaffID) + '</span></div>' +
        '<div class="li-sub">' + esc(target.Designation) + ' · ' + esc(target.Department) + ' · Line manager: ' + esc(target.LineManager) + (target.DateJoined ? ' · Joined ' + esc(target.DateJoined) : '') + '</div></div>' +
        '<div>' + (by === 'Appraisee' ? '<span class="chip r4">Self-appraisal</span>' : '<span class="chip r3">Manager review</span>') + '</div></div>' +
        (existing ? '<div class="banner info">Already submitted on ' + esc(dateLabel(existing.Timestamp)) + '. Submitting again replaces it.</div>' : '');
    }
    $('#apPreview').innerHTML = preview;
    updateAppraisalScore();
  }

  /* ---------- Department page ---------- */
  function renderDepartment() {
    const sel = $('#dsViewDept');
    sel.hidden = !user.isAdmin;
    if (user.isAdmin) {
      sel.innerHTML = C.departments.slice().sort(function (a, b) { return a.Department.localeCompare(b.Department); })
        .map(function (d) { return '<option' + (d.Department === dsDept ? ' selected' : '') + '>' + esc(d.Department) + '</option>'; }).join('');
    }
    if (!dsDept || !C.deptMap[dsDept]) dsDept = user.Department;
    const d = C.deptMap[dsDept];
    $('#dsHeading').textContent = d ? d.Department : 'My department';
    if (!d) { $('#deptSummary').innerHTML = '<p class="empty">Department not found.</p>'; return; }
    const months = Object.keys(d.months).sort();
    const latest = d.latestMonth ? d.months[d.latestMonth].record : null;
    let html = '<div class="kpi-row">' +
      kpi('House Cup rank', d.rank + '<small> / ' + C.departments.length + '</small>', fmt(d.housePoints, 0) + ' house points') +
      kpi('Period average', fmt(d.periodAvg), d.band ? d.band.label : 'No scores yet') +
      kpi('Latest month', fmt(d.latestScore), d.latestMonth ? monthLabel(d.latestMonth) : '--') +
      kpi('Team size', d.StaffCount || d.members.length, 'Lead: ' + esc(d.DepartmentLead)) + '</div>';
    html += '<div class="card" style="margin-top:20px"><div class="card-head"><h2>Monthly scores by perspective</h2><span class="muted">' + esc(d.Objective || '') + '</span></div>';
    if (months.length) {
      html += '<div class="table-wrap"><table class="data-table heat"><thead><tr><th>Perspective</th>' + months.map(function (m) { return '<th class="num">' + monthLabel(m) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        PERSPECTIVES.map(function (p) {
          return '<tr><td>' + esc(p.name) + ' <span class="muted">(' + p.weight + ')</span></td>' + months.map(function (m) {
            const x = d.months[m].result.perspectives[p.key];
            const pct = x.weight ? x.earned / x.weight * 100 : null;
            return '<td class="cell"><span style="background:' + scoreColour(pct) + '">' + (x.weight ? fmt(x.earned / x.weight * p.weight) : '--') + '</span></td>';
          }).join('') + '</tr>';
        }).join('') +
        '<tr><td><b>Total / 100</b></td>' + months.map(function (m) { const v = d.months[m].result.score; return '<td class="cell"><span style="background:' + scoreColour(v) + '">' + fmt(v) + '</span></td>'; }).join('') + '</tr>' +
        '</tbody></table></div>';
    } else html += '<p class="empty">No scorecards yet.</p>';
    if (latest && (latest.ReviewerSummary || latest.Achievements || latest.Priorities)) {
      html += '<div class="notes-grid">' +
        (latest.Achievements ? '<div><span class="muted">Achievements (' + monthLabel(d.latestMonth) + ')</span><p>' + esc(latest.Achievements) + '</p></div>' : '') +
        (latest.Priorities ? '<div><span class="muted">Priorities next period</span><p>' + esc(latest.Priorities) + '</p></div>' : '') +
        (latest.ReviewerSummary ? '<div><span class="muted">Reviewer summary</span><p>' + esc(latest.ReviewerSummary) + '</p></div>' : '') + '</div>';
    }
    html += '</div>';
    $('#deptSummary').innerHTML = html;

    const denied = checkScorecardPermission(user, d.Department);
    const form = $('#deptForm');
    if (denied) {
      form.hidden = true;
      $('#dsLocked').innerHTML = lockCard('Scorecard submission is locked',
        'The monthly departmental scorecard is submitted by the person People Operations approves for ' + esc(d.Department) + ' (usually the department lead). You can follow your department\'s results above.');
    } else {
      $('#dsLocked').innerHTML = '<div class="section-head" style="margin-top:28px"><div><p class="eyebrow">Submit</p><h2>' + esc(d.Department) + ' scorecard</h2></div></div>';
      form.hidden = false;
      if (!$('#dsReviewer').value || !user.isAdmin) $('#dsReviewer').value = user.FullName;
      $('#dsReviewer').readOnly = !user.isAdmin;
    }
  }

  /* ---------- House cup ---------- */
  function scoreColour(s) {
    if (s === null || s === undefined || isNaN(s)) return 'transparent';
    if (s >= 90) return 'rgba(34,211,166,.35)';
    if (s >= 80) return 'rgba(0,194,255,.32)';
    if (s >= 60) return 'rgba(47,128,255,.28)';
    if (s >= 50) return 'rgba(255,181,71,.28)';
    return 'rgba(255,92,122,.3)';
  }

  function renderHouseCup() {
    const s = C.settings;
    const months = C.months;
    const inWin = function (m) { return m >= String(s.PERIOD_START_MONTH) && m <= String(s.PERIOD_END_MONTH); };
    let html = '<thead><tr><th>#</th><th>Department</th>' + months.map(function (m) { return '<th class="num">' + monthLabel(m) + '</th>'; }).join('') +
      '<th class="num">House points</th><th class="num">Avg.</th><th>Rating</th>' + (user.isAdmin ? '<th class="num">Members avg. final</th>' : '') + '</tr></thead><tbody>';
    html += C.departments.map(function (d) {
      const mine = d.Department === user.Department;
      return '<tr class="' + (mine ? 'mine' : '') + '"><td class="bar-rank">' + d.rank + '</td><td><b>' + esc(d.Department) + '</b>' + (mine ? ' <span class="chip r4">My house</span>' : '') + '<div class="muted">Lead: ' + esc(d.DepartmentLead) + '</div></td>' +
        months.map(function (m) {
          const v = d.months[m] ? d.months[m].result.score : null;
          return '<td class="cell' + (inWin(m) ? '' : ' out') + '"><span style="background:' + scoreColour(v) + '">' + fmt(v) + '</span></td>';
        }).join('') +
        '<td class="num"><b>' + fmt(d.housePoints, 0) + '</b></td><td class="num">' + fmt(d.periodAvg) + '</td><td>' + chip(d.band) + '</td>' + (user.isAdmin ? '<td class="num">' + fmt(d.avgFinal) + '</td>' : '') + '</tr>';
    }).join('');
    $('#cupTable').innerHTML = html + '</tbody>';
    renderTrend();
  }

  function renderTrend() {
    const months = C.months;
    if (!months.length) { $('#trendChart').innerHTML = '<p class="empty">No departmental scores yet.</p>'; $('#trendLegend').innerHTML = ''; return; }
    const W = 1000, H = 300, L = 44, R = 20, T = 16, B = 34;
    const x = function (i) { return months.length === 1 ? (L + W - R) / 2 : L + i * (W - L - R) / (months.length - 1); };
    const vals = [];
    C.departments.forEach(function (d) { months.forEach(function (m) { if (d.months[m] && d.months[m].result.score !== null) vals.push(d.months[m].result.score); }); });
    const lo = Math.max(0, Math.floor((Math.min.apply(null, vals) - 5) / 10) * 10);
    const hi = Math.min(100, Math.ceil((Math.max.apply(null, vals) + 5) / 10) * 10);
    const y = function (v) { return T + (hi - v) / (hi - lo || 1) * (H - T - B); };
    let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Department score trend">';
    for (let g = lo; g <= hi; g += 10) {
      svg += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(g) + '" y2="' + y(g) + '" stroke="rgba(90,150,255,.12)"/>' +
             '<text x="' + (L - 8) + '" y="' + (y(g) + 4) + '" text-anchor="end" fill="#6b80aa" font-size="11">' + g + '</text>';
    }
    months.forEach(function (m, i) {
      const anchor = months.length > 1 && i === 0 ? 'start' : months.length > 1 && i === months.length - 1 ? 'end' : 'middle';
      svg += '<text x="' + x(i) + '" y="' + (H - 10) + '" text-anchor="' + anchor + '" fill="#9fb3d9" font-size="11">' + monthLabel(m) + '</text>';
    });
    C.departments.forEach(function (d) {
      if (hiddenTrend[d.Department]) return;
      const col = d.HouseColour || '#2F80FF';
      const mine = d.Department === user.Department;
      const pts = [];
      months.forEach(function (m, i) { if (d.months[m] && d.months[m].result.score !== null) pts.push([x(i), y(d.months[m].result.score), d.months[m].result.score, m]); });
      if (!pts.length) return;
      svg += '<polyline fill="none" stroke="' + esc(col) + '" stroke-width="' + (mine ? 4 : 2.2) + '" stroke-linejoin="round" stroke-linecap="round" points="' + pts.map(function (p) { return p[0] + ',' + p[1]; }).join(' ') + '" style="filter:drop-shadow(0 0 4px ' + esc(col) + ')"/>';
      pts.forEach(function (p) { svg += '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="4" fill="#071330" stroke="' + esc(col) + '" stroke-width="2"><title>' + esc(d.Department) + ' · ' + monthLabel(p[3]) + ': ' + p[2].toFixed(1) + '</title></circle>'; });
    });
    $('#trendChart').innerHTML = svg + '</svg>';
    $('#trendLegend').innerHTML = C.departments.map(function (d) {
      return '<span data-dept="' + esc(d.Department) + '" class="' + (hiddenTrend[d.Department] ? 'off' : '') + '"><i style="background:' + esc(d.HouseColour || '#2F80FF') + '"></i>' + esc(d.Department) + (d.Department === user.Department ? ' (mine)' : '') + '</span>';
    }).join('');
  }

  /* ---------- Admin: overview ---------- */
  function renderOverview() {
    const total = C.staff.length;
    const complete = C.staff.filter(function (s) { return s.status === 'Complete'; }).length;
    const open = C.staff.filter(function (s) { return s.accessOpen; }).length;
    const avgFinal = Scoring.avg(C.staff.map(function (s) { return s.final; }));
    const leader = C.departments[0];
    $('#heroScore').textContent = fmt(avgFinal);
    $('#kpiRow').innerHTML =
      kpi('Staff on record', total, C.departments.length + ' departments') +
      kpi('Appraisals open', open + '<small> / ' + total + '</small>', (total - open) + ' locked in the Staff sheet') +
      kpi('Appraisals complete', complete + '<small> / ' + total + '</small>', 'Self + manager review both in') +
      kpi('House Cup leader', leader ? esc(leader.DeptCode || leader.Department) : '--', leader ? esc(leader.Department) + ' · ' + fmt(leader.housePoints, 0) + ' pts' : '');

    const s = C.settings;
    $('#cupWindow').textContent = monthLabel(s.PERIOD_START_MONTH) + ' to ' + monthLabel(s.PERIOD_END_MONTH);
    const maxPts = Math.max.apply(null, C.departments.map(function (d) { return d.housePoints; }).concat([1]));
    $('#cupBars').innerHTML = C.departments.map(function (d, i) {
      const col = d.HouseColour || '#2F80FF';
      return '<div class="bar-row' + (i === 0 ? ' first' : '') + '"><span class="bar-rank">' + (i + 1) + '</span>' +
        '<span class="bar-name" title="' + esc(d.Department) + '">' + esc(d.Department) + '</span>' +
        '<div class="bar-track"><div class="bar-fill" style="width:' + (d.housePoints / maxPts * 100).toFixed(1) + '%;background:' + esc(col) + ';color:' + esc(col) + '"></div></div>' +
        '<span class="bar-val">' + fmt(d.housePoints, 0) + '</span></div>';
    }).join('') || '<p class="empty">No departmental scores yet.</p>';

    renderDistribution();

    $('#topList').innerHTML = C.ranked.slice(0, 6).map(function (st) {
      return '<div class="list-item clickable" data-staff="' + esc(st.StaffID) + '"><div class="avatar">' + esc(initials(st.FullName)) + '</div>' +
        '<div class="li-main"><div class="li-title">' + esc(st.FullName) + '</div><div class="li-sub">' + esc(st.Designation) + ' · ' + esc(st.Department) + '</div></div>' +
        '<div class="li-val">' + fmt(st.final) + '</div></div>';
    }).join('') || '<p class="empty">No completed appraisals yet.</p>';

    $('#progressList').innerHTML = C.departments.slice().sort(function (a, b) { return a.Department.localeCompare(b.Department); }).map(function (d) {
      const n = d.members.length || 1;
      const op = d.members.filter(function (m) { return m.accessOpen; }).length;
      return '<div class="list-item"><div class="li-main"><div class="li-title">' + esc(d.Department) + '</div>' +
        '<div class="progress"><span style="width:' + (d.completed / n * 100).toFixed(0) + '%"></span></div></div>' +
        '<div class="muted">' + d.completed + ' / ' + d.members.length + ' · ' + op + ' open</div></div>';
    }).join('');
  }

  function renderDistribution() {
    const counts = [5, 4, 3, 2, 1].map(function (r) { return { r: r, n: C.staff.filter(function (s) { return s.band && s.band.rating === r; }).length }; });
    const pending = C.staff.filter(function (s) { return !s.band; }).length;
    const max = Math.max.apply(null, counts.map(function (c) { return c.n; }).concat([pending, 1]));
    const W = 520, H = 220, pad = 30, bw = 58;
    const cols = ['#22d3a6', '#00c2ff', '#2f80ff', '#ffb547', '#ff5c7a', '#4b5b80'];
    const items = counts.map(function (c) { return { label: c.r + ' · ' + RATING_LABELS[c.r].split(' ')[0], n: c.n }; }).concat([{ label: 'Not rated', n: pending }]);
    const gap = (W - pad * 2 - bw * items.length) / (items.length - 1);
    let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Rating distribution"><defs>' +
      cols.map(function (c, i) { return '<linearGradient id="g' + i + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + c + '"/><stop offset="1" stop-color="' + c + '" stop-opacity=".25"/></linearGradient>'; }).join('') + '</defs>';
    items.forEach(function (it, i) {
      const h = (H - 60) * it.n / max, x = pad + i * (bw + gap), y = H - 34 - h;
      svg += '<rect x="' + x + '" y="' + y + '" width="' + bw + '" height="' + Math.max(h, 2) + '" rx="8" fill="url(#g' + i + ')"/>' +
        '<text x="' + (x + bw / 2) + '" y="' + (y - 8) + '" text-anchor="middle" fill="#e6eeff" font-size="15" font-weight="700">' + it.n + '</text>' +
        '<text x="' + (x + bw / 2) + '" y="' + (H - 12) + '" text-anchor="middle" fill="#9fb3d9" font-size="11">' + esc(it.label) + '</text>';
    });
    $('#distChart').innerHTML = svg + '</svg>';
  }

  /* ---------- Admin: all staff ---------- */
  function renderStaff() {
    const deptSel = $('#staffDept');
    const cur = deptSel.value;
    deptSel.innerHTML = '<option value="">All departments</option>' + C.departments.slice().sort(function (a, b) { return a.Department.localeCompare(b.Department); })
      .map(function (d) { return '<option' + (d.Department === cur ? ' selected' : '') + '>' + esc(d.Department) + '</option>'; }).join('');
    const q = $('#staffSearch').value.trim().toLowerCase();
    const dept = deptSel.value, status = $('#staffStatus').value, access = $('#staffAccess').value;
    const rows = C.staff.filter(function (s) {
      if (dept && s.Department !== dept) return false;
      if (status && s.status !== status) return false;
      if (access === 'open' && !s.accessOpen) return false;
      if (access === 'locked' && s.accessOpen) return false;
      if (q && (s.FullName + ' ' + s.StaffID + ' ' + s.Designation + ' ' + s.Department).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
    const k = staffSort.key === 'rating' ? 'final' : staffSort.key;
    rows.sort(function (a, b) {
      let x = a[k], y = b[k];
      if (typeof x === 'boolean') { x = x ? 1 : 0; y = y ? 1 : 0; }
      if (x === null || x === undefined) return 1;
      if (y === null || y === undefined) return -1;
      if (typeof x === 'number') return (x - y) * staffSort.dir;
      return String(x).localeCompare(String(y)) * staffSort.dir;
    });
    $$('#staffTable th').forEach(function (th) {
      th.classList.toggle('sorted', th.dataset.sort === staffSort.key);
      th.classList.toggle('asc', th.dataset.sort === staffSort.key && staffSort.dir === 1);
    });
    $('#staffTable tbody').innerHTML = rows.map(function (s) {
      const he = s.houseEffect;
      return '<tr data-staff="' + esc(s.StaffID) + '"><td class="id">' + esc(s.StaffID) + '</td><td><b>' + esc(s.FullName) + '</b><div class="muted">' + esc(s.Designation) + '</div></td>' +
        '<td>' + esc(s.Department) + '</td><td class="muted">' + esc(s.Role || 'Staff') + '</td><td>' + accessChip(s.accessOpen) + '</td><td>' + statusChip(s.status) + '</td>' +
        '<td class="num">' + fmt(s.personal) + '</td><td class="num">' + fmt(s.deptAvg) + '</td>' +
        '<td class="num ' + (he === null ? '' : he >= 0 ? 'pos' : 'neg') + '">' + signed(he) + '</td>' +
        '<td class="num"><b>' + fmt(s.final) + '</b></td><td>' + chip(s.band) + '</td></tr>';
    }).join('') || '<tr><td colspan="11" class="empty">No staff match these filters.</td></tr>';
    $('#staffCount').textContent = 'Showing ' + rows.length + ' of ' + C.staff.length + ' staff. To open or lock an appraisal, tick or untick AppraisalAccess in the Staff sheet.';
  }

  function openProfile(id) {
    const s = staffById(id);
    if (!s || !user.isAdmin) return;
    const w = C.influence, mgr = s.managerResult, self = s.selfResult, he = s.houseEffect;
    const d = C.deptMap[s.Department];
    const deptMonths = d ? Object.keys(d.months).sort().map(function (m) {
      return '<span class="chip r' + (Scoring.band(d.months[m].result.score) || { rating: 1 }).rating + '">' + monthLabel(m) + ': ' + fmt(d.months[m].result.score) + '</span>';
    }).join(' ') : '';
    const docs = C.documents.filter(function (x) { return x.StaffID === s.StaffID; });
    $('#profileBody').innerHTML =
      '<div class="profile-head"><div class="avatar">' + esc(initials(s.FullName)) + '</div><div>' +
      '<h2 id="profileName">' + esc(s.FullName) + '</h2><div class="muted">' + esc(s.StaffID) + ' · ' + esc(s.Designation) + ' · ' + esc(s.Department) + ' · ' + esc(s.Role || 'Staff') + '</div>' +
      '<div style="margin-top:6px">Appraisal ' + accessChip(s.accessOpen) + ' ' + statusChip(s.status) + ' ' + chip(s.band) + (s.rank ? ' <span class="chip st-Pending">Rank ' + s.rank + ' of ' + C.ranked.length + '</span>' : '') + '</div></div></div>' +
      '<div class="profile-grid">' +
        '<div class="stat"><div class="label">Personal score</div><div class="value">' + fmt(s.personal) + '</div></div>' +
        '<div class="stat"><div class="label">Department avg.</div><div class="value">' + fmt(s.deptAvg) + '</div></div>' +
        '<div class="stat"><div class="label">House effect</div><div class="value ' + (he === null ? '' : he >= 0 ? 'pos' : 'neg') + '">' + signed(he) + '</div></div>' +
        '<div class="stat"><div class="label">Final score</div><div class="value">' + fmt(s.final) + '</div></div></div>' +
      '<div class="formula">Personal = manager review ' + fmt(mgr && mgr.score) + ' × ' + Math.round(Number(C.settings.MANAGER_WEIGHT) * 100) + '% + self-appraisal ' + fmt(self && self.score) + ' × ' + Math.round(Number(C.settings.SELF_WEIGHT) * 100) + '% (one review alone counts in full). ' +
        'Final = personal × ' + Math.round((1 - w) * 100) + '% + ' + esc(s.Department) + ' average × ' + Math.round(w * 100) + '%.</div>' +
      '<div class="detail-grid"><div><span>Line manager:</span> ' + esc(s.LineManager) + '</div><div><span>Date joined:</span> ' + esc(s.DateJoined) + '</div>' +
        '<div><span>Email:</span> ' + esc(s.Email) + '</div><div><span>Scorecard access:</span> ' + (isYes(s.ScorecardAccess) ? 'Yes' : 'No') + '</div></div>' +
      breakdownHtml(s) +
      '<h3 class="sub-h">' + esc(s.Department) + ' monthly scores</h3><div>' + (deptMonths || '<span class="muted">No department scorecards yet.</span>') + '</div>' +
      (docs.length ? '<h3 class="sub-h">Uploaded documents</h3>' + docs.map(docItem).join('') : '') +
      '<div class="profile-actions"><button class="btn primary small" data-admin-review="' + esc(s.StaffID) + '" data-by="Line Manager">Enter manager review</button>' +
      '<button class="btn small" data-admin-review="' + esc(s.StaffID) + '" data-by="Appraisee">Enter self-appraisal for them</button></div>';
    const modal = $('#profileModal');
    modal.dataset.staff = id;
    modal.hidden = false;
  }
  function closeProfile() { const m = $('#profileModal'); m.hidden = true; m.dataset.staff = ''; }

  /* ---------- Admin: sign-ups ---------- */
  function renderSignups() {
    const q = $('#acSearch').value.trim().toLowerCase();
    const st = $('#acStatus').value;
    const linked = {};
    raw.accounts.forEach(function (a) { if (a.StaffID && a.Status === 'Approved') linked[a.StaffID] = a.Email; });
    const rows = raw.accounts.filter(function (a) {
      if (st && a.Status !== st) return false;
      if (q && (a.FullName + ' ' + a.Email).toLowerCase().indexOf(q) === -1) return false;
      return true;
    }).sort(function (a, b) { return String(b.RequestedAt).localeCompare(String(a.RequestedAt)); });
    const chipFor = { Pending: 'st-Manager', Approved: 'st-Complete', Rejected: 'r1', Suspended: 'st-Pending' };
    $('#acTable').innerHTML = '<thead><tr><th>Name</th><th>Email</th><th>Requested</th><th>Staff record</th><th>Status</th><th>Last sign-in</th><th></th></tr></thead><tbody>' +
      (rows.map(function (a) {
        const s = staffById(a.StaffID);
        let staffCell;
        if (a.Status === 'Approved') staffCell = s ? esc(s.StaffID) + ' · ' + esc(s.FullName) : '<span class="neg">Not linked</span>';
        else {
          staffCell = '<select class="ac-staff" data-email="' + esc(a.Email) + '"><option value="">Choose staff record…</option>' +
            C.staff.slice().sort(function (x, y) { return x.FullName.localeCompare(y.FullName); }).map(function (x) {
              const taken = linked[x.StaffID] && linked[x.StaffID] !== a.Email;
              return '<option value="' + esc(x.StaffID) + '"' + (x.StaffID === a.StaffID ? ' selected' : '') + (taken ? ' disabled' : '') + '>' +
                esc(x.StaffID + ' · ' + x.FullName) + (taken ? ' (has an account)' : '') + '</option>';
            }).join('') + '</select>';
        }
        let actions = '';
        if (a.Status === 'Pending') actions = '<button class="btn small primary" data-ac="Approve" data-email="' + esc(a.Email) + '">Approve</button> <button class="btn small" data-ac="Reject" data-email="' + esc(a.Email) + '">Reject</button>';
        else if (a.Status === 'Approved') actions = normEmail(a.Email) === user.Email ? '<span class="muted">You</span>' : '<button class="btn small" data-ac="Suspend" data-email="' + esc(a.Email) + '">Suspend</button>';
        else actions = '<button class="btn small primary" data-ac="Approve" data-email="' + esc(a.Email) + '">Approve</button>';
        return '<tr><td><b>' + esc(a.FullName) + '</b>' + (a.Notes ? '<div class="muted wrap">' + esc(a.Notes) + '</div>' : '') + '</td><td>' + esc(a.Email) + '</td>' +
          '<td>' + esc(dateLabel(a.RequestedAt)) + '</td><td>' + staffCell + '</td><td><span class="chip ' + (chipFor[a.Status] || '') + '">' + esc(a.Status) + '</span>' +
          (a.ApprovedBy && a.Status !== 'Pending' ? '<div class="muted">by ' + esc(a.ApprovedBy) + '</div>' : '') + '</td>' +
          '<td>' + esc(dateLabel(a.LastLogin) || '--') + '</td><td class="actions">' + actions + '</td></tr>';
      }).join('') || '<tr><td colspan="7" class="empty">No sign-ups match these filters.</td></tr>') + '</tbody>';
  }

  async function decideAccount(email, decision) {
    const sel = $('.ac-staff[data-email="' + CSS.escape(email) + '"]');
    const staffId = sel ? sel.value : '';
    if (decision === 'Approve' && !staffId) return toast('Choose the staff record for ' + email + ' first', true);
    if (decision !== 'Approve' && !confirmInline(email, decision)) return;
    try {
      await api('adminAccount', { email: email, decision: decision, staffId: staffId });
      toast(email + ': ' + (decision === 'Approve' ? 'approved' : decision === 'Reject' ? 'rejected' : 'suspended'));
      await refreshFresh();
    } catch (err) {
      if (err.code === 'SESSION') return signOut(err.message);
      toast(err.message, true);
    }
  }
  const pendingConfirm = {};
  function confirmInline(email, decision) {
    const key = email + decision;
    if (pendingConfirm[key] && Date.now() - pendingConfirm[key] < 5000) { delete pendingConfirm[key]; return true; }
    pendingConfirm[key] = Date.now();
    toast('Click ' + decision + ' again within 5 seconds to confirm');
    return false;
  }

  /* ---------- Documents ---------- */
  function docItem(d) {
    const who = d.FormType === 'Departmental Scorecard' ? d.Department : (d.StaffName || d.StaffID);
    const link = d.FileUrl ? '<a class="btn small" href="' + esc(d.FileUrl) + '" target="_blank" rel="noopener"' + (String(d.FileUrl).indexOf('data:') === 0 ? ' download="' + esc(d.FileName) + '"' : '') + '>Open</a>' : '';
    return '<div class="list-item"><div class="avatar doc">W</div><div class="li-main"><div class="li-title">' + esc(d.FileName) + '</div>' +
      '<div class="li-sub">' + esc(d.FormType) + ' · ' + esc(who) + ' · ' + esc(d.SubmittedBy) + ' · ' + esc(dateLabel(d.Timestamp)) + '</div></div>' + link + '</div>';
  }
  function renderDocs() {
    const docs = C.documents.slice().sort(function (a, b) { return String(b.Timestamp).localeCompare(String(a.Timestamp)); });
    $('#docCount').textContent = docs.length + ' file' + (docs.length === 1 ? '' : 's');
    $('#docList').innerHTML = docs.map(docItem).join('') || '<p class="empty">No documents uploaded yet.</p>';
  }

  /* ---------------- forms ---------------- */
  function ratingInput(name) {
    let h = '<div class="rating-wrap"><div class="rating" role="radiogroup">';
    for (let r = 1; r <= 5; r++) {
      const id = name + '_' + r + '_' + Math.random().toString(36).slice(2, 7);
      h += '<input type="radio" id="' + id + '" name="' + name + '" value="' + r + '"><label for="' + id + '" title="' + RATING_LABELS[r] + '">' + r + '</label>';
    }
    return h + '</div><span class="rating-text" data-for="' + name + '">Not rated</span></div>';
  }

  function buildAppraisalForm() {
    let h = '<div class="card form-section"><h2><span class="num-badge">1</span>Employee & review information</h2>' +
      '<div class="field" id="apStaffField"><label>Employee</label><select name="StaffID" id="apStaff"></select></div>' +
      '<div class="field" id="apByField"><label>Filled in by</label><select name="SubmittedBy" id="apBy">' + SUBMITTER_ROLES.map(function (r) { return '<option value="' + r + '">' + (r === 'Appraisee' ? 'Appraisee (self-appraisal)' : 'Line Manager') + '</option>'; }).join('') + '</select></div>' +
      '<div id="apPreview"></div>' +
      '<div class="field-row three">' +
        '<div class="field"><label>Review period</label><input name="ReviewPeriod" id="apPeriod" required></div>' +
        '<div class="field"><label>Appraisal type</label><select name="AppraisalType">' + APPRAISAL_TYPES.map(function (t) { return '<option' + (t === 'Annual' ? ' selected' : '') + '>' + t + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label>Reviewer name</label><input name="ReviewerName" id="apReviewer" required></div>' +
      '</div></div>';

    h += '<div class="card form-section"><h2><span class="num-badge">2</span>Key responsibilities & results (OKRs / KPIs)</h2><p class="muted">Goals, deliverables and key results agreed for this review period.</p>';
    for (let i = 1; i <= KPI_COUNT; i++) {
      const ex = KPI_EXAMPLES[i - 1];
      h += '<div class="item"><div class="item-head"><span class="item-title">Core deliverable ' + i + '</span></div>' +
        '<div class="field-row"><div class="field"><label>Responsibility / objective</label><input name="KPI' + i + '_Objective" placeholder="e.g. ' + esc(ex.objective) + '"></div>' +
        '<div class="field"><label>Expected key result (target)</label><input name="KPI' + i + '_Target" placeholder="e.g. ' + esc(ex.target) + '"></div></div>' +
        '<div class="field"><label>Actual key result (achieved outcome)</label><input name="KPI' + i + '_Actual" placeholder="Actual result achieved during the review period"></div>' +
        '<div class="field-row"><div class="field"><span>Rating</span>' + ratingInput('KPI' + i + '_Rating') + '</div>' +
        '<div class="field"><label>Comments</label><input name="KPI' + i + '_Comment"></div></div></div>';
    }
    h += '</div><div class="card form-section"><h2><span class="num-badge">3</span>Core competencies & behaviour</h2><p class="muted">Rate each competency from 1 (Unsatisfactory) to 5 (Exceptional).</p>';
    COMPETENCIES.forEach(function (c) {
      h += '<div class="item"><div class="item-head"><div><div class="item-title">' + esc(c.name) + '</div><div class="item-crit">' + esc(c.criteria) + '</div></div></div>' +
        '<div class="field-row"><div class="field"><span>Rating</span>' + ratingInput(c.key) + '</div><div class="field"><label>Comments</label><input name="cc_' + c.key + '"></div></div></div>';
    });
    h += '</div><div class="card form-section"><h2><span class="num-badge">4</span>Employee self-appraisal & feedback</h2>' +
      '<div class="field"><label>A. Major achievements & milestones</label><textarea name="Achievements" rows="3" placeholder="Key wins, rollouts or impact during this period"></textarea></div>' +
      '<div class="field"><label>B. Key operational bottlenecks & challenges</label><textarea name="Bottlenecks" rows="3" placeholder="What blocked your progress?"></textarea></div>' +
      '<div class="field"><label>C. Process improvement & organisation feedback</label><textarea name="ProcessFeedback" rows="3" placeholder="Ideas for system, team or product optimisation"></textarea></div></div>';
    h += '<div class="card form-section"><h2><span class="num-badge">5</span>Growth & personal development plan</h2>';
    for (let i = 1; i <= 3; i++) {
      h += '<div class="field-row three"><div class="field"><label>Skill / knowledge gap</label><input name="dp_gap_' + i + '"></div>' +
        '<div class="field"><label>Proposed action / support</label><input name="dp_action_' + i + '" placeholder="Training, mentorship, projects"></div>' +
        '<div class="field"><label>Target timeline</label><input name="dp_time_' + i + '"></div></div>';
    }
    h += '</div><div class="card form-section" id="apManagerSection"><h2><span class="num-badge">6</span>Overall summary & sign-off</h2><p class="muted">Completed by the line manager.</p>' +
      '<div class="field"><span>Overall performance rating</span>' + ratingInput('OverallRating') + '</div>' +
      '<div class="field"><label>Overall supervisor summary</label><textarea name="SupervisorSummary" rows="3"></textarea></div>' +
      '<div id="apPeopleOps"><div class="field"><label>People Operations assessment & recommendation</label><textarea name="PeopleOpsAssessment" rows="2"></textarea></div>' +
      '<div class="field"><label>People Operations action / status</label><select name="PeopleOpsStatus"><option value="">Not decided</option>' + PEOPLE_OPS_STATUSES.map(function (s) { return '<option>' + s + '</option>'; }).join('') + '</select></div></div></div>';
    h += '<div class="card form-section"><h2><span class="num-badge">7</span>Attach the Word document (optional)</h2><p class="muted">If this appraisal was filled in on the Word form, attach it here. It is saved to Google Drive and linked to this record.</p>' +
      '<label class="dropzone small"><input type="file" name="__file" accept=".doc,.docx"><span class="dz-text">Choose a .doc or .docx file</span></label></div>';
    $('#appraisalFields').innerHTML = h;
  }

  function buildDeptForm() {
    let h = '<div class="card form-section"><h2><span class="num-badge">1</span>Review information</h2>' +
      '<div class="field-row"><div class="field"><label>Review month</label><input type="month" name="Month" id="dsMonth" required></div>' +
      '<div class="field"><label>Reviewer(s)</label><input name="Reviewer" id="dsReviewer" required></div></div></div>';
    let n = 2;
    PERSPECTIVES.forEach(function (p) {
      h += '<div class="card form-section"><h2><span class="num-badge">' + (n++) + '</span>' + esc(p.name) + ' · ' + p.weight + '%</h2>' +
        '<p class="muted">Weighted score = (rating ÷ 5) × metric weight. Leave a metric unrated if it does not apply; its weight is shared across the rated metrics.</p>';
      DEPT_METRICS.filter(function (m) { return m.perspective === p.key; }).forEach(function (m) {
        h += '<div class="item"><div class="item-head"><div><div class="item-title">' + esc(m.name) + '</div><div class="item-crit">' + esc(m.criteria) + '</div></div><span class="weight-tag">' + m.weight.toFixed(2) + '%</span></div>' +
          '<div class="field-row"><div class="field"><label>Target</label><input name="' + m.key + '_Target"></div><div class="field"><label>Actual result / evidence</label><input name="' + m.key + '_Actual"></div></div>' +
          '<div class="field"><span>Rating</span>' + ratingInput(m.key + '_Rating') + '</div></div>';
      });
      h += '</div>';
    });
    h += '<div class="card form-section"><h2><span class="num-badge">' + (n++) + '</span>Department self-assessment & review</h2>' +
      '<div class="field"><label>A. Major achievements and business impact</label><textarea name="Achievements" rows="2"></textarea></div>' +
      '<div class="field"><label>B. Key operational bottlenecks and challenges</label><textarea name="Bottlenecks" rows="2"></textarea></div>' +
      '<div class="field"><label>C. Improvement priorities for the next review period</label><textarea name="Priorities" rows="2"></textarea></div>' +
      '<div class="field"><label>D. Support required from management / other departments</label><textarea name="SupportRequired" rows="2"></textarea></div>' +
      '<div class="field"><label>Overall reviewer summary & action plan</label><textarea name="ReviewerSummary" rows="3"></textarea></div></div>' +
      '<div class="card form-section"><h2><span class="num-badge">' + n + '</span>Attach the Word scorecard (optional)</h2>' +
      '<label class="dropzone small"><input type="file" name="__file" accept=".doc,.docx"><span class="dz-text">Choose a .doc or .docx file</span></label></div>';
    $('#deptFields').innerHTML = h;
    $('#dsMonth').value = currentMonth();
  }

  function staffOptions(selected) {
    return '<option value="">Select a staff member…</option>' + C.departments.slice().sort(function (a, b) { return a.Department.localeCompare(b.Department); }).map(function (d) {
      return '<optgroup label="' + esc(d.Department) + '">' + d.members.map(function (s) {
        return '<option value="' + esc(s.StaffID) + '"' + (s.StaffID === selected ? ' selected' : '') + '>' + esc(s.StaffID + ' · ' + s.FullName) + '</option>';
      }).join('') + '</optgroup>';
    }).join('');
  }
  function deptOptions(selected) {
    return '<option value="">Select a department…</option>' + C.departments.slice().sort(function (a, b) { return a.Department.localeCompare(b.Department); })
      .map(function (d) { return '<option' + (d.Department === selected ? ' selected' : '') + '>' + esc(d.Department) + '</option>'; }).join('');
  }
  function refreshAdminOptions() {
    const ap = $('#apStaff'); const keep = apCtx.mode === 'admin' ? ap.value : apCtx.staffId;
    ap.innerHTML = staffOptions(keep);
    $('#docStaff').innerHTML = staffOptions($('#docStaff').value);
    $('#docDept').innerHTML = deptOptions($('#docDept').value);
  }

  function readRating(form, name) { const el = form.querySelector('input[name="' + name + '"]:checked'); return el ? Number(el.value) : ''; }
  function updateRatingTexts(form) {
    $$('.rating-text', form).forEach(function (t) { const v = readRating(form, t.dataset.for); t.textContent = v ? v + ' · ' + RATING_LABELS[v] : 'Not rated'; });
  }

  function collectAppraisal(form) {
    const fd = new FormData(form);
    const out = {};
    SHEET_HEADERS.Personal_Appraisals.forEach(function (h) { out[h] = ''; });
    ['StaffID', 'ReviewPeriod', 'AppraisalType', 'SubmittedBy', 'ReviewerName', 'Achievements', 'Bottlenecks', 'ProcessFeedback',
      'SupervisorSummary', 'PeopleOpsAssessment', 'PeopleOpsStatus'].forEach(function (k) { out[k] = String(fd.get(k) || '').trim(); });
    if (apCtx.mode !== 'admin') { out.StaffID = apCtx.staffId; out.SubmittedBy = apCtx.by; }
    for (let i = 1; i <= KPI_COUNT; i++) {
      ['Objective', 'Target', 'Actual', 'Comment'].forEach(function (f) { out['KPI' + i + '_' + f] = String(fd.get('KPI' + i + '_' + f) || '').trim(); });
      out['KPI' + i + '_Rating'] = readRating(form, 'KPI' + i + '_Rating');
    }
    const cc = [];
    COMPETENCIES.forEach(function (c) {
      out[c.key] = readRating(form, c.key);
      const note = String(fd.get('cc_' + c.key) || '').trim();
      if (note) cc.push(c.name + ': ' + note);
    });
    out.CompetencyComments = cc.join('\n');
    const dp = [];
    for (let i = 1; i <= 3; i++) {
      const g = String(fd.get('dp_gap_' + i) || '').trim(), a = String(fd.get('dp_action_' + i) || '').trim(), t = String(fd.get('dp_time_' + i) || '').trim();
      if (g || a || t) dp.push(g + ' | ' + a + ' | ' + t);
    }
    out.DevelopmentPlan = dp.join('\n');
    out.OverallRating = out.SubmittedBy === 'Line Manager' ? readRating(form, 'OverallRating') : '';
    if (out.SubmittedBy !== 'Line Manager') { out.SupervisorSummary = ''; out.PeopleOpsAssessment = ''; out.PeopleOpsStatus = ''; }
    const s = staffById(out.StaffID);
    if (s) { out.StaffName = s.FullName; out.Department = s.Department; }
    return out;
  }

  function collectDept(form) {
    const fd = new FormData(form);
    const out = {};
    SHEET_HEADERS.Departmental_Scorecards.forEach(function (h) { out[h] = ''; });
    ['Month', 'Reviewer', 'Achievements', 'Bottlenecks', 'Priorities', 'SupportRequired', 'ReviewerSummary'].forEach(function (k) { out[k] = String(fd.get(k) || '').trim(); });
    out.Department = dsDept;
    DEPT_METRICS.forEach(function (m) {
      out[m.key + '_Target'] = String(fd.get(m.key + '_Target') || '').trim();
      out[m.key + '_Actual'] = String(fd.get(m.key + '_Actual') || '').trim();
      out[m.key + '_Rating'] = readRating(form, m.key + '_Rating');
    });
    return out;
  }

  function updateAppraisalScore() {
    if (!C) return;
    const form = $('#appraisalForm');
    updateRatingTexts(form);
    const a = collectAppraisal(form);
    const r = Scoring.appraisalScore(a, C.settings);
    $('#apScore').textContent = fmt(r.score);
    $('#apKpi').textContent = r.kpiAvg === null ? '--' : r.kpiAvg.toFixed(2) + ' / 5';
    $('#apComp').textContent = r.compAvg === null ? '--' : r.compAvg.toFixed(2) + ' / 5';
    const b = Scoring.band(r.score);
    $('#apBand').innerHTML = b ? chip(b) : 'Rate items to see a score';
    const s = staffById(a.StaffID);
    if (s && r.score !== null && s.deptAvg !== null) {
      const w = C.influence;
      $('#apNote').innerHTML = 'With ' + esc(s.Department) + ' at ' + fmt(s.deptAvg) + ', this review alone would give a final score of about <b>' + fmt(r.score * (1 - w) + s.deptAvg * w) + '</b>.';
    } else $('#apNote').textContent = '';
  }

  function updateDeptScore() {
    const form = $('#deptForm');
    updateRatingTexts(form);
    const r = Scoring.deptRecordScore(collectDept(form));
    $('#dsScore').textContent = fmt(r.score);
    const b = Scoring.band(r.score);
    $('#dsBand').innerHTML = b ? chip(b) : 'Rate metrics to see a score';
    $('#dsPersp').innerHTML = PERSPECTIVES.map(function (p) {
      const x = r.perspectives[p.key];
      const pct = x.weight ? x.earned / x.weight * 100 : 0;
      return '<div><div class="row"><span>' + esc(p.name) + '</span><span>' + fmt(x.weight ? x.earned / x.weight * p.weight : null) + ' / ' + p.weight + '</span></div><div class="progress"><span style="width:' + pct.toFixed(0) + '%"></span></div></div>';
    }).join('');
  }

  function fileToBase64(file) {
    return new Promise(function (resolve, reject) {
      const fr = new FileReader();
      fr.onload = function () { resolve(String(fr.result).split(',')[1]); };
      fr.onerror = function () { reject(new Error('Could not read the file')); };
      fr.readAsDataURL(file);
    });
  }
  async function uploadFile(file, meta) {
    if (!/\.docx?$/i.test(file.name)) throw new Error('Please choose a Word document (.doc or .docx)');
    if (file.size > CONFIG.MAX_UPLOAD_MB * 1024 * 1024) throw new Error('The file is larger than ' + CONFIG.MAX_UPLOAD_MB + ' MB');
    const base64 = await fileToBase64(file);
    return api('uploadDocument', { fileName: file.name, mimeType: file.type || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', base64: base64, meta: meta });
  }
  function busy(btn, on, label) {
    btn.disabled = on;
    if (on) { btn.dataset.label = btn.textContent; btn.textContent = label || 'Saving…'; } else if (btn.dataset.label) btn.textContent = btn.dataset.label;
  }
  function resetDropzones(form) {
    $$('.dropzone .dz-text', form).forEach(function (t) { t.textContent = t.closest('.small') ? 'Choose a .doc or .docx file' : 'Drop the file here or click to choose'; });
  }

  async function submitAppraisal(e) {
    e.preventDefault();
    const form = e.target, btn = $('button[type=submit]', form);
    const a = collectAppraisal(form);
    if (!a.StaffID) return toast('Choose the employee first', true);
    const r = Scoring.appraisalScore(a, C.settings);
    if (r.score === null) return toast('Rate at least one KPI or competency before submitting', true);
    busy(btn, true);
    try {
      const fileInput = $('input[name=__file]', form);
      if (fileInput.files[0]) {
        const up = await uploadFile(fileInput.files[0], { StaffID: a.StaffID, FormType: 'Personal Appraisal', SubmittedBy: a.SubmittedBy, ReviewPeriod: a.ReviewPeriod, Notes: 'Attached to appraisal' });
        a.DocumentLink = up.url || '';
      }
      const res = await api('submitAppraisal', a);
      toast((a.SubmittedBy === 'Appraisee' && apCtx.mode === 'self' ? 'Your self-appraisal' : 'Review for ' + a.StaffName) + ' was saved (score ' + fmt(r.score) + ') · ' + (res.id || ''));
      form.reset(); resetDropzones(form);
      await refreshFresh();
      configureAppraisal(true);
      if (apCtx.mode === 'review') showView('team'); else if (apCtx.mode === 'self') showView('dashboard');
    } catch (err) {
      if (err.code === 'SESSION') return signOut(err.message);
      toast(err.message, true);
    } finally { busy(btn, false); }
  }

  async function submitDept(e) {
    e.preventDefault();
    const form = e.target, btn = $('button[type=submit]', form);
    const d = collectDept(form);
    const r = Scoring.deptRecordScore(d);
    if (r.score === null) return toast('Rate at least one metric before submitting', true);
    busy(btn, true);
    try {
      const fileInput = $('input[name=__file]', form);
      if (fileInput.files[0]) {
        const up = await uploadFile(fileInput.files[0], { Department: d.Department, FormType: 'Departmental Scorecard', SubmittedBy: 'Department Lead', ReviewPeriod: d.Month, Notes: 'Attached to scorecard' });
        d.DocumentLink = up.url || '';
      }
      const res = await api('submitDeptScore', d);
      toast(d.Department + ' scorecard for ' + monthLabel(d.Month) + ' saved (' + fmt(r.score) + ' points) · ' + (res.id || ''));
      form.reset(); $('#dsMonth').value = currentMonth(); resetDropzones(form);
      await refreshFresh();
      updateDeptScore();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      if (err.code === 'SESSION') return signOut(err.message);
      toast(err.message, true);
    } finally { busy(btn, false); }
  }

  async function submitDoc(e) {
    e.preventDefault();
    const form = e.target, btn = $('button[type=submit]', form);
    const file = $('#docFile').files[0];
    if (!file) return toast('Choose a Word document to upload', true);
    const type = $('#docType').value;
    const meta = { FormType: type, SubmittedBy: $('#docBy').value, ReviewPeriod: C.period, Notes: form.Notes.value.trim(), StaffID: '', Department: '' };
    if (type === 'Personal Appraisal') {
      meta.StaffID = $('#docStaff').value;
      if (!meta.StaffID) return toast('Choose the staff member this form belongs to', true);
    } else {
      meta.Department = $('#docDept').value;
      if (!meta.Department) return toast('Choose the department this scorecard belongs to', true);
    }
    busy(btn, true, 'Uploading…');
    try {
      await uploadFile(file, meta);
      toast(file.name + ' uploaded');
      form.reset(); resetDropzones(form); toggleDocFields();
      await refreshFresh();
    } catch (err) { toast(err.message, true); } finally { busy(btn, false); }
  }
  function toggleDocFields() {
    const personal = $('#docType').value === 'Personal Appraisal';
    $('#docStaffField').hidden = !personal;
    $('#docDeptField').hidden = personal;
  }

  /* ---------------- events ---------------- */
  function bindEvents() {
    $('#loginForm').addEventListener('submit', signIn);
    $('#signupForm').addEventListener('submit', signUp);
    $('#resetForm').addEventListener('submit', resetPassword);
    $('#loginScreen').addEventListener('click', function (e) {
      const a = e.target.closest('[data-auth]'); if (a) showPane(a.dataset.auth);
      const t = e.target.closest('.pw-toggle');
      if (t) { const i = t.parentNode.querySelector('input'); const show = i.type === 'password'; i.type = show ? 'text' : 'password'; t.textContent = show ? 'Hide' : 'Show'; }
    });
    $('#demoAccounts').addEventListener('click', function (e) {
      const b = e.target.closest('.demo-acc'); if (!b) return;
      showPane('login');
      $('#loginEmail').value = b.dataset.email; $('#loginPassword').value = SAMPLE_PASSWORD; $('#loginBtn').focus();
    });
    ['#acSearch', '#acStatus'].forEach(function (sel) { $(sel).addEventListener('input', renderSignups); });
    $('#acTable').addEventListener('click', function (e) { const b = e.target.closest('[data-ac]'); if (b) decideAccount(b.dataset.email, b.dataset.ac); });
    $('#logoutBtn').addEventListener('click', function () { signOut(); });
    $('#tabs').addEventListener('click', function (e) {
      const t = e.target.closest('.tab'); if (!t) return;
      if (t.dataset.view === 'appraisal') openSelf();
      showView(t.dataset.view);
    });
    document.addEventListener('click', function (e) {
      const go = e.target.closest('[data-goto]');
      if (go) { if (go.dataset.goto === 'appraisal') openSelf(); showView(go.dataset.goto); }
      const row = e.target.closest('[data-staff]'); if (row && !e.target.closest('.modal') && user && user.isAdmin) openProfile(row.dataset.staff);
      if (e.target.closest('[data-close]')) closeProfile();
      const rv = e.target.closest('[data-review]'); if (rv) openReview(rv.dataset.review, 'review');
      const ar = e.target.closest('[data-admin-review]');
      if (ar) { apCtx = { mode: 'admin', staffId: ar.dataset.adminReview, by: ar.dataset.by }; $('#appraisalForm').reset(); $('#apStaff').value = ar.dataset.adminReview; $('#apBy').value = ar.dataset.by; closeProfile(); configureAppraisal(true); showView('appraisal'); }
      const lg = e.target.closest('#trendLegend span'); if (lg) { hiddenTrend[lg.dataset.dept] = !hiddenTrend[lg.dataset.dept]; renderTrend(); }
    });
    $('#apBack').addEventListener('click', function () { openSelf(); showView('team'); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeProfile(); });
    $('#syncPill').addEventListener('click', function () { refresh(true); });

    ['#staffSearch', '#staffDept', '#staffStatus', '#staffAccess'].forEach(function (s) { $(s).addEventListener('input', renderStaff); });
    $('#staffTable thead').addEventListener('click', function (e) {
      const th = e.target.closest('th'); if (!th) return;
      const k = th.dataset.sort;
      if (staffSort.key === k) staffSort.dir *= -1; else { staffSort.key = k; staffSort.dir = ['personal', 'deptAvg', 'houseEffect', 'final', 'rating', 'accessOpen'].indexOf(k) > -1 ? -1 : 1; }
      renderStaff();
    });

    const apForm = $('#appraisalForm');
    apForm.addEventListener('input', updateAppraisalScore);
    apForm.addEventListener('change', function (e) {
      if (e.target.id === 'apStaff' || e.target.id === 'apBy') configureAppraisal(true);
      updateAppraisalScore();
    });
    apForm.addEventListener('reset', function () { setTimeout(function () { resetDropzones(apForm); if (C) { configureAppraisal(true); } }, 0); });
    apForm.addEventListener('submit', submitAppraisal);

    const dsForm = $('#deptForm');
    dsForm.addEventListener('input', updateDeptScore);
    dsForm.addEventListener('change', updateDeptScore);
    dsForm.addEventListener('reset', function () { setTimeout(function () { $('#dsMonth').value = currentMonth(); if (user) $('#dsReviewer').value = user.FullName; resetDropzones(dsForm); updateDeptScore(); }, 0); });
    dsForm.addEventListener('submit', submitDept);
    $('#dsViewDept').addEventListener('change', function (e) { dsDept = e.target.value; dsForm.reset(); renderDepartment(); });

    $('#docType').addEventListener('change', toggleDocFields);
    $('#docForm').addEventListener('submit', submitDoc);

    document.addEventListener('change', function (e) {
      if (e.target.type !== 'file') return;
      const t = e.target.closest('.dropzone') && $('.dz-text', e.target.closest('.dropzone'));
      if (t && e.target.files[0]) t.textContent = e.target.files[0].name + ' (' + (e.target.files[0].size / 1024).toFixed(0) + ' KB)';
    });
    $$('.dropzone').forEach(function (dz) {
      ['dragenter', 'dragover'].forEach(function (ev) { dz.addEventListener(ev, function () { dz.classList.add('over'); }); });
      ['dragleave', 'drop'].forEach(function (ev) { dz.addEventListener(ev, function () { dz.classList.remove('over'); }); });
    });
  }

  function initLogo() {
    $$('.js-logo').forEach(function (img) {
      const fallback = img.parentNode.querySelector('.js-logo-fallback');
      img.onerror = function () { img.hidden = true; if (fallback) fallback.hidden = false; };
      img.src = CONFIG.LOGO_PATH;
    });
  }

  /* ---------------- start ---------------- */
  initLogo();
  buildAppraisalForm();
  buildDeptForm();
  bindEvents();
  loadPublicConfig();
  try { session = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null'); } catch (e) { session = null; }
  if (session && session.token) {
    showApp();
    setSync('busy', 'Loading…');
    refresh().then(function () {
      if (!user) return;
      apCtx = { mode: 'self', staffId: user.StaffID, by: 'Appraisee' };
      dsDept = user.Department;
      configureAppraisal(true); renderDepartment(); updateDeptScore();
      const start = (location.hash || '#dashboard').slice(1);
      showView(start, true);
    });
  } else {
    showLogin();
  }
  setInterval(function () { if (session && !document.hidden) refresh(); }, Math.max(10, CONFIG.REFRESH_SECONDS) * 1000);
  document.addEventListener('visibilitychange', function () { if (session && !document.hidden) refresh(); });
})();
