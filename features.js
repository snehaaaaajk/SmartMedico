// features.js — loads after app.js. Adds appointments, vitals, admin tools, dark mode, animations.
(function () {
  const esc = escapeHtml;
  const fmtDate = (d, t) => new Date(`${d}T${t}`).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const pill = (s) => `<span class="status-pill st-${s}">${s}</span>`;
  const onShow = (sel, fn) => {
    const el = $(sel);
    new MutationObserver(() => { if (!el.hidden) fn(); }).observe(el, { attributes: true, attributeFilter: ['hidden'] });
  };

  // ---------- Dark mode ----------
  const themeBtn = document.createElement('button');
  themeBtn.className = 'theme-toggle'; themeBtn.title = 'Toggle dark mode';
  const setTheme = (t) => { document.documentElement.dataset.theme = t; themeBtn.textContent = t === 'dark' ? '☀' : '☾'; try { localStorage.setItem('sm_theme', t); } catch (_) {} };
  themeBtn.onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  $('.topbar').insertBefore(themeBtn, $('#topbarRight'));
  setTheme((() => { try { return localStorage.getItem('sm_theme'); } catch (_) { return null; } })() || 'light');

  // ---------- Count-up on stat numbers ----------
  $$('.stat-num').forEach((el) => {
    new MutationObserver(() => {
      if (el._busy) return;
      const to = Number(el.textContent);
      if (!Number.isFinite(to) || el.dataset.v === String(to)) return;
      el._busy = true; el.dataset.v = to;
      const t0 = performance.now();
      const step = (t) => {
        const k = Math.min(1, (t - t0) / 700);
        el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3)));
        if (k < 1) requestAnimationFrame(step); else { el.textContent = to; setTimeout(() => { el._busy = false; }, 0); }
      };
      requestAnimationFrame(step);
    }).observe(el, { childList: true, characterData: true, subtree: true });
  });

  // ---------- Button ripple ----------
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.btn, .portal-card'); if (!b) return;
    const r = b.getBoundingClientRect(), s = document.createElement('span');
    s.className = 'ripple'; s.style.left = e.clientX - r.left + 'px'; s.style.top = e.clientY - r.top + 'px';
    b.appendChild(s); setTimeout(() => s.remove(), 600);
  });

  // ---------- PATIENT: nav + panels ----------
  const pNav = $('#patientDash .dash-nav');
  [['appointments', 'Appointments'], ['vitals', 'Health Tracker']].forEach(([id, label]) => {
    const b = document.createElement('button');
    b.className = 'dash-nav-item'; b.textContent = label; b.dataset.panel = id;
    b.addEventListener('click', () => {
      $$('#patientDash .dash-nav-item').forEach((x) => x.classList.remove('active'));
      b.classList.add('active');
      $$('#patientDash .dash-panel').forEach((p) => (p.hidden = true));
      $('#panel-' + id).hidden = false;
      id === 'appointments' ? loadPatientAppts() : loadVitals();
    });
    pNav.appendChild(b);
  });
  $('#patientDash').insertAdjacentHTML('beforeend', `
    <section class="dash-panel" id="panel-appointments" hidden>
      <div class="panel-head"><h2>Appointments</h2><p class="muted">Book a visit with any registered doctor.</p></div>
      <div class="card">
        <p class="label-eyebrow">Book a visit</p>
        <div class="form-grid">
          <div class="field"><label>Doctor</label><select id="apDoctor"></select></div>
          <div class="field"><label>Date</label><input type="date" id="apDate" /></div>
          <div class="field"><label>Time</label><input type="time" id="apTime" /></div>
          <div class="field"><label>Reason</label><input id="apReason" placeholder="e.g. Follow-up, fever" /></div>
        </div>
        <button class="btn btn-primary" id="apBook" style="max-width:220px">Request appointment</button>
        <p class="form-error" id="apError"></p>
      </div>
      <div id="apList" class="list"></div>
    </section>
    <section class="dash-panel" id="panel-vitals" hidden>
      <div class="panel-head"><h2>Health tracker</h2><p class="muted">Log readings and watch your trends.</p></div>
      <div class="card">
        <div class="form-grid">
          <div class="field"><label>Reading</label><select id="vType"></select></div>
          <div class="field"><label>Value</label><input type="number" step="any" id="vValue" /></div>
        </div>
        <button class="btn btn-primary" id="vAdd" style="max-width:180px">Add reading</button>
      </div>
      <div id="vList" class="grid-2"></div>
    </section>`);
  $('#apDate').min = new Date().toISOString().slice(0, 10);

  async function loadPatientAppts() {
    try {
      const [{ doctors }, { appointments }] = await Promise.all([api('/api/doctors'), api('/api/patient/appointments')]);
      const sel = $('#apDoctor'), keep = sel.value;
      sel.innerHTML = doctors.length ? doctors.map((d) => `<option value="${d.id}">Dr. ${esc(d.name)}${d.hospital ? ' — ' + esc(d.hospital) : ''}</option>`).join('') : '<option value="">No doctors registered</option>';
      if (keep) sel.value = keep;
      $('#apList').innerHTML = appointments.length ? appointments.map((a) => `
        <div class="rx-item appt">
          <div class="rx-item-head"><span class="rx-doctor">Dr. ${esc(a.doctorName)}</span>${pill(a.status)}</div>
          <div class="appt-when">${fmtDate(a.date, a.time)}</div>
          ${a.reason ? `<div class="rx-notes">${esc(a.reason)}</div>` : ''}
          ${['pending', 'confirmed'].includes(a.status) ? `<button class="btn btn-ghost small" data-cancel="${a.id}" style="margin-top:10px">Cancel</button>` : ''}
        </div>`).join('') : '<div class="empty-state">No appointments yet.</div>';
    } catch (e) { toast(e.message, true); }
  }
  $('#apBook').addEventListener('click', async () => {
    $('#apError').textContent = '';
    try {
      await api('/api/patient/appointments', { method: 'POST', body: { doctorId: $('#apDoctor').value, date: $('#apDate').value, time: $('#apTime').value, reason: $('#apReason').value } });
      toast('Appointment requested.'); $('#apReason').value = ''; loadPatientAppts();
    } catch (e) { $('#apError').textContent = e.message; }
  });
  $('#apList').addEventListener('click', async (e) => {
    const id = e.target.dataset.cancel; if (!id) return;
    try { await api(`/api/patient/appointments/${id}/cancel`, { method: 'POST' }); loadPatientAppts(); } catch (er) { toast(er.message, true); }
  });

  function spark(vals) {
    if (vals.length < 2) return '<p class="muted small">Add more readings to see a trend.</p>';
    const w = 220, h = 60, min = Math.min(...vals), max = Math.max(...vals), r = max - min || 1;
    const pts = vals.map((v, i) => `${(i / (vals.length - 1)) * w},${h - 6 - ((v - min) / r) * (h - 12)}`).join(' ');
    return `<svg viewBox="0 0 ${w} ${h}" class="spark"><polyline points="${pts}" /></svg>`;
  }
  async function loadVitals() {
    try {
      const { vitals, types } = await api('/api/patient/vitals');
      const sel = $('#vType'); if (!sel.options.length) sel.innerHTML = Object.entries(types).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
      $('#vList').innerHTML = Object.entries(types).map(([k, label]) => {
        const v = vitals.filter((x) => x.type === k).slice(-12);
        return `<div class="card"><p class="label-eyebrow">${label}</p>
          <p class="stat-num">${v.length ? v[v.length - 1].value : '—'}</p>${spark(v.map((x) => x.value))}</div>`;
      }).join('');
    } catch (e) { toast(e.message, true); }
  }
  $('#vAdd').addEventListener('click', async () => {
    try { await api('/api/patient/vitals', { method: 'POST', body: { type: $('#vType').value, value: $('#vValue').value } }); $('#vValue').value = ''; toast('Reading saved.'); loadVitals(); }
    catch (e) { toast(e.message, true); }
  });

  // ---------- DOCTOR: appointments inbox ----------
  $('#doctorHome').insertAdjacentHTML('beforeend', `
    <div class="card"><p class="label-eyebrow">Appointment requests & schedule</p><div id="docAppts" class="list compact"></div></div>`);
  async function loadDoctorAppts() {
    try {
      const { appointments } = await api('/api/doctor/appointments');
      const act = (a, s, label, cls) => `<button class="btn ${cls} small" data-id="${a.id}" data-st="${s}">${label}</button>`;
      $('#docAppts').innerHTML = appointments.length ? appointments.map((a) => `
        <div class="rx-item appt">
          <div class="rx-item-head"><span class="rx-doctor">${esc(a.patientName)}</span>${pill(a.status)}</div>
          <div class="appt-when">${fmtDate(a.date, a.time)}</div>
          ${a.reason ? `<div class="rx-notes">${esc(a.reason)}</div>` : ''}
          <div class="appt-actions">
            ${a.status === 'pending' ? act(a, 'confirmed', 'Confirm', 'btn-secondary') + act(a, 'declined', 'Decline', 'btn-ghost') : ''}
            ${a.status === 'confirmed' ? act(a, 'completed', 'Mark completed', 'btn-secondary') : ''}
          </div>
        </div>`).join('') : '<div class="empty-state">No appointments yet.</div>';
    } catch (e) { toast(e.message, true); }
  }
  $('#docAppts').addEventListener('click', async (e) => {
    const id = e.target.dataset.id; if (!id) return;
    try { await api(`/api/doctor/appointments/${id}/status`, { method: 'POST', body: { status: e.target.dataset.st } }); loadDoctorAppts(); } catch (er) { toast(er.message, true); }
  });

  // ---------- ADMIN: stats, user management, export ----------
  $('#adminPanel').insertAdjacentHTML('beforeend', `
    <div class="grid-2">
      <div class="card"><p class="label-eyebrow">Appointments</p><div id="admAppt"></div></div>
      <div class="card"><p class="label-eyebrow">Busiest doctors</p><div id="admTop"></div></div>
    </div>
    <div class="card"><p class="label-eyebrow">User management</p><div id="admUsers" class="table-wrap"></div></div>
    <button class="btn btn-secondary" id="admExport">Download audit log (CSV)</button>`);
  async function loadAdminExtras() {
    try {
      const [s, u] = await Promise.all([api('/api/admin/stats'), api('/api/admin/users')]);
      const max = Math.max(1, ...Object.values(s.byStatus));
      $('#admAppt').innerHTML = Object.keys(s.byStatus).length ? Object.entries(s.byStatus).map(([k, v]) =>
        `<div class="bar-row"><span>${k}</span><div class="bar"><i style="width:${(v / max) * 100}%"></i></div><b>${v}</b></div>`).join('') : '<p class="muted small">No appointments yet.</p>';
      $('#admTop').innerHTML = s.topDoctors.length ? s.topDoctors.map(([n, c]) => `<div class="bar-row"><span>Dr. ${esc(n)}</span><b>${c}</b></div>`).join('') : '<p class="muted small">No data yet.</p>';
      const row = (x, role) => `<tr><td>${esc(x.name)}</td><td>${role}</td><td>${esc(x.email)}</td>
        <td>${x.suspended ? pill('suspended') : pill('active')}</td>
        <td><button class="btn btn-ghost small" data-role="${role}" data-uid="${x.id}">${x.suspended ? 'Reinstate' : 'Suspend'}</button></td></tr>`;
      $('#admUsers').innerHTML = `<table><thead><tr><th>Name</th><th>Role</th><th>Email</th><th>Status</th><th></th></tr></thead><tbody>
        ${u.doctors.map((d) => row(d, 'doctor')).join('')}${u.patients.map((p) => row(p, 'patient')).join('')}</tbody></table>`;
    } catch (e) { toast(e.message, true); }
  }
  $('#admUsers').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-uid]'); if (!b) return;
    try { await api(`/api/admin/users/${b.dataset.role}/${b.dataset.uid}/suspend`, { method: 'POST' }); loadAdminExtras(); } catch (er) { toast(er.message, true); }
  });
  $('#admExport').addEventListener('click', async () => {
    try {
      const res = await fetch('/api/admin/audit-export', { headers: { Authorization: 'Bearer ' + state.token } });
      if (!res.ok) throw new Error('Export failed.');
      const a = document.createElement('a'); a.href = URL.createObjectURL(await res.blob()); a.download = 'audit-log.csv'; a.click();
    } catch (e) { toast(e.message, true); }
  });

  window.loadDoctorAppts = loadDoctorAppts; window.loadPatientAppts = loadPatientAppts;
  onShow('#doctorDash', loadDoctorAppts);
  onShow('#adminDash', loadAdminExtras);
})();

// ======================= Round 2: calendar booking, availability, full history =======================
(function () {
  const esc = escapeHtml, pad = (n) => String(n).padStart(2, '0');
  const key = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
  const onShow = (sel, fn) => { const el = $(sel); new MutationObserver(() => { if (!el.hidden) fn(); }).observe(el, { attributes: true, attributeFilter: ['hidden'] }); };

  // ---------- Calendar booking (drives the existing #apDate / #apTime fields) ----------
  const grid = $('#panel-appointments .form-grid');
  [$('#apDate'), $('#apTime')].forEach((i) => (i.closest('.field').style.display = 'none'));
  grid.insertAdjacentHTML('afterend', `
    <div class="cal-wrap">
      <div class="cal-head"><button class="btn btn-ghost small" id="calPrev">‹</button><b id="calTitle"></b><button class="btn btn-ghost small" id="calNext">›</button></div>
      <div class="cal-grid" id="calGrid"></div>
      <p class="label-eyebrow" style="margin-top:16px" id="slotTitle">Pick a date to see open times</p>
      <div class="slots" id="slotWrap"></div>
    </div>`);
  const cal = { y: new Date().getFullYear(), m: new Date().getMonth() };
  const todayKey = () => { const t = new Date(); return key(t.getFullYear(), t.getMonth(), t.getDate()); };

  async function renderCal() {
    const doc = $('#apDoctor').value;
    $('#calTitle').textContent = new Date(cal.y, cal.m, 1).toLocaleDateString([], { month: 'long', year: 'numeric' });
    let days = {};
    if (doc) { try { days = (await api(`/api/doctors/${doc}/month/${cal.y}-${pad(cal.m + 1)}`)).days; } catch (e) { toast(e.message, true); } }
    const first = new Date(cal.y, cal.m, 1).getDay(), count = new Date(cal.y, cal.m + 1, 0).getDate();
    let h = ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => `<span class="cal-dow">${d}</span>`).join('') + '<span></span>'.repeat(first);
    for (let d = 1; d <= count; d++) {
      const k = key(cal.y, cal.m, d), n = days[k] || 0;
      h += `<button class="cal-day ${n ? (n < 4 ? 'few' : 'open') : ''} ${k === todayKey() ? 'today' : ''} ${k === $('#apDate').value ? 'sel' : ''}" data-d="${k}" ${n ? '' : 'disabled'} title="${n} open">${d}</button>`;
    }
    $('#calGrid').innerHTML = h;
  }
  async function loadSlots(date) {
    $('#apDate').value = date; $('#apTime').value = '';
    $('#slotTitle').textContent = new Date(date + 'T00:00').toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
    try {
      const { slots } = await api(`/api/doctors/${$('#apDoctor').value}/slots/${date}`);
      $('#slotWrap').innerHTML = slots.length ? slots.map((s) => `<button class="slot" data-t="${s.time}" ${s.free ? '' : 'disabled'}>${s.time}</button>`).join('') : '<p class="muted small">No open times.</p>';
    } catch (e) { toast(e.message, true); }
  }
  $('#calGrid').addEventListener('click', (e) => { const b = e.target.closest('[data-d]'); if (!b) return; loadSlots(b.dataset.d); $$('.cal-day').forEach((x) => x.classList.toggle('sel', x === b)); });
  $('#slotWrap').addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (!b) return; $('#apTime').value = b.dataset.t; $$('.slot').forEach((x) => x.classList.toggle('sel', x === b)); });
  $('#calPrev').addEventListener('click', () => { cal.m--; if (cal.m < 0) { cal.m = 11; cal.y--; } renderCal(); });
  $('#calNext').addEventListener('click', () => { cal.m++; if (cal.m > 11) { cal.m = 0; cal.y++; } renderCal(); });
  $('#apDoctor').addEventListener('change', () => { $('#apDate').value = ''; $('#apTime').value = ''; $('#slotWrap').innerHTML = ''; $('#slotTitle').textContent = 'Pick a date to see open times'; renderCal(); });
  new MutationObserver(renderCal).observe($('#apDoctor'), { childList: true });
  $('#apBook').addEventListener('click', () => setTimeout(() => { if ($('#apDate').value && !$('#apError').textContent) { renderCal(); loadSlots($('#apDate').value); } }, 700));

  // ---------- Doctor availability ----------
  const DN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  $('#doctorHome').insertAdjacentHTML('beforeend', `
    <div class="card"><p class="label-eyebrow">My availability</p>
      <div class="day-chips" id="avDays">${DN.map((d, i) => `<label class="chip"><input type="checkbox" value="${i}"><span>${d}</span></label>`).join('')}</div>
      <div class="form-grid" style="margin-top:14px">
        <div class="field"><label>From</label><input type="time" id="avStart"></div>
        <div class="field"><label>To</label><input type="time" id="avEnd"></div>
        <div class="field"><label>Slot length</label><select id="avSlot">${[15, 20, 30, 45, 60].map((n) => `<option>${n}</option>`).join('')}</select></div>
      </div>
      <button class="btn btn-secondary" id="avSave">Save availability</button></div>`);
  async function loadAvail() {
    try {
      const { availability: a } = await api('/api/doctor/availability');
      $$('#avDays input').forEach((c) => (c.checked = a.days.includes(Number(c.value))));
      $('#avStart').value = a.start; $('#avEnd').value = a.end; $('#avSlot').value = a.slot;
    } catch (e) { toast(e.message, true); }
  }
  $('#avSave').addEventListener('click', async () => {
    try {
      await api('/api/doctor/availability', { method: 'POST', body: { days: $$('#avDays input:checked').map((c) => c.value), start: $('#avStart').value, end: $('#avEnd').value, slot: $('#avSlot').value } });
      toast('Availability saved.');
    } catch (e) { toast(e.message, true); }
  });
  onShow('#doctorDash', loadAvail);

  // ---------- Doctor: vitals & visits once the history is unlocked ----------
  $('#historyCard').insertAdjacentHTML('beforeend', '<div id="docExtended" class="list compact" hidden style="margin-top:12px"></div>');
  onShow('#historyUnlockedList', async () => {
    try {
      const d = await api(`/api/session/${state.session.id}/patient-extended`), by = {};
      d.vitals.forEach((v) => (by[v.type] = v));
      const vit = Object.keys(by).map((k) => { const v = d.vitals.filter((x) => x.type === k).map((x) => x.value), lo = Math.min(...v), r = Math.max(...v) - lo || 1;
        return `<div style="width:100%"><span class="rx-med-chip">${esc(d.types[k] || k)}: ${v.at(-1)}</span><svg class="spark" viewBox="0 0 100 40" preserveAspectRatio="none"><polyline vector-effect="non-scaling-stroke" points="${v.map((n, i) => `${v.length > 1 ? (i * 100) / (v.length - 1) : 50},${36 - ((n - lo) / r) * 32}`).join(' ')}"/></svg></div>`; }).join('');
      $('#docExtended').innerHTML = `<p class="label-eyebrow">Latest vitals</p><div class="rx-meds">${vit || '<span class="muted small">None logged.</span>'}</div>`;
      $('#docExtended').hidden = false;
    } catch (_) {}
  });
})();


// ======================= Live updates for appointments (both sides) =======================
(function () {
  let seen = null;
  const visible = (sel) => { const e = $(sel); return e && !e.hidden && !e.closest('[hidden]'); };
  async function poll() {
    if (document.hidden || !state.token) return;
    try {
      if (visible('#doctorHome') && state.role === 'doctor') {
        const { appointments } = await api('/api/doctor/appointments');
        const sig = appointments.map((a) => a.id + a.status).join('|');
        const pending = appointments.filter((a) => a.status === 'pending').length;
        if (seen !== null && sig !== seen && pending) toast(`You have ${pending} appointment request${pending > 1 ? 's' : ''} waiting.`);
        if (sig !== seen) { seen = sig; window.loadDoctorAppts(); }
      } else if (visible('#panel-appointments') && state.role === 'patient') {
        const { appointments } = await api('/api/patient/appointments');
        const sig = appointments.map((a) => a.id + a.status).join('|');
        if (seen !== null && sig !== seen) toast('One of your appointments was updated.');
        if (sig !== seen) { seen = sig; window.loadPatientAppts(); }
      } else seen = null;
    } catch (_) {}
  }
  setInterval(poll, 8000);
})();

// ======================= Medical profile, patient details, allergy check =======================
(function () {
  const F = [['dob', 'Date of birth', 'date'], ['address', 'Address'], ['city', 'City'], ['pincode', 'PIN code'], ['gender', 'Gender'], ['blood', 'Blood group'], ['height', 'Height (cm)'], ['weight', 'Weight (kg)'],
    ['allergies', 'Allergies (comma separated)'], ['conditions', 'Ongoing conditions'], ['medications', 'Current medicines'], ['emergency', 'Emergency contact']];

  // Patient: profile tab
  const tab = document.createElement('button');
  tab.className = 'dash-nav-item'; tab.dataset.panel = 'profile'; tab.textContent = 'My profile';
  $('#patientDash .dash-nav').appendChild(tab);
  $('#patientDash').insertAdjacentHTML('beforeend', `<section class="dash-panel" id="panel-profile" hidden>
    <div class="panel-head"><h2>Medical profile</h2><p class="muted">A doctor sees this only after you share a visit code.</p></div>
    <div class="card"><div class="form-grid">${F.map(([k, l, t]) => `<div class="field"><label for="pf-${k}">${l}</label><input id="pf-${k}" type="${t || 'text'}" maxlength="300"></div>`).join('')}</div>
    <button class="btn btn-primary" id="pfSave">Save profile</button></div></section>`);
  tab.addEventListener('click', async () => {
    $$('#patientDash .dash-nav-item').forEach((b) => b.classList.toggle('active', b === tab));
    $$('#patientDash .dash-panel').forEach((p) => (p.hidden = p.id !== 'panel-profile'));
    try { const { profile } = await api('/api/patient/profile'); F.forEach(([k]) => ($('#pf-' + k).value = profile[k] || '')); } catch (e) { toast(e.message, true); }
  });
  $('#pfSave').onclick = async () => {
    try { await api('/api/patient/profile', { method: 'POST', body: Object.fromEntries(F.map(([k]) => [k, $('#pf-' + k).value])) }); toast('Profile saved.'); }
    catch (e) { toast(e.message, true); }
  };

  // Patient: show the history code on Overview
  setInterval(async () => {
    if ($('#patientDash').hidden || !state.token) return;
    try {
      const d = await api('/api/patient/history-code');
      $('#pendingHistoryOtp').hidden = !d.otp;
      if (d.otp) { $('#historyOtpText').textContent = `Dr. ${d.doctorName} asks to see your full history. Share this code only if you agree.`; $('#historyOtpDisplay').textContent = d.otp; }
    } catch (_) {}
  }, 4000);

  // Doctor: patient details card and history search
  $('#doctorSession .session-grid').insertAdjacentHTML('beforebegin', '<div class="card" id="ptDetails"></div>');
  $('#historyUnlockedList').insertAdjacentHTML('beforebegin', '<input class="search" id="rxSearch" placeholder="Search history by medicine, note or doctor" hidden>');
  $('#rxSearch').oninput = (e) => $$('#historyUnlockedList .rx-item').forEach((i) => (i.hidden = !i.textContent.toLowerCase().includes(e.target.value.toLowerCase())));
  const age = (dob) => (dob ? Math.floor((Date.now() - new Date(dob)) / 31557600000) + ' years' : '');
  const showDetails = () => {
    if ($('#doctorSession').hidden || !state.session) return;
    // clear anything left over from the previous patient
    ['#doctorRecentRx', '#historyUnlockedList', '#docExtended'].forEach((s) => ($(s).innerHTML = ''));
    $('#docExtended').hidden = $('#rxSearch').hidden = true; $('#rxSearch').value = '';
    const p = state.session.patient, f = p.profile || {};
    const bmi = f.height > 0 && f.weight > 0 ? (f.weight / (f.height / 100) ** 2).toFixed(1) : '';
    const rows = [['Age', age(f.dob)], ['BMI', bmi], ...F.slice(1).map(([k, l]) => [l.replace(' (comma separated)', ''), f[k]]), ['Mobile', p.mobile], ['Email', p.email]];
    $('#ptDetails').innerHTML = `<p class="label-eyebrow">Patient details</p><div class="form-grid">${rows.map(([l, v]) =>
      `<p style="margin-bottom:10px"><span class="muted small">${l}</span><br><strong${l === 'Allergies' && v ? ' style="color:var(--accent)"' : ''}>${escapeHtml(v || 'Not provided')}</strong></p>`).join('')}</div>`;
  };
  new MutationObserver(showDetails).observe($('#doctorSession'), { attributes: true, attributeFilter: ['hidden'] });
  showDetails();
  new MutationObserver(() => ($('#rxSearch').hidden = $('#historyUnlockedList').hidden)).observe($('#historyUnlockedList'), { attributes: true, attributeFilter: ['hidden'] });

  // Doctor: warn before saving a medicine that matches a listed allergy
  document.addEventListener('click', (e) => {
    if (e.target.id !== 'submitRx') return;
    const allergies = (state.session?.patient.profile?.allergies || '').toLowerCase().split(',').map((a) => a.trim()).filter((a) => a.length > 2);
    const hits = $$('#medicineRows .med-row input:first-child').map((i) => i.value.trim()).filter((m) => allergies.some((a) => m.toLowerCase().includes(a)));
    if (hits.length && !confirm(`Allergy warning: ${hits.join(', ')} matches the patient's listed allergies. Save anyway?`)) e.stopImmediatePropagation();
  }, true);
})();

// ======================= Health card, today's medicines, printable prescriptions =======================
(function () {
  $('#panel-overview .panel-head').insertAdjacentHTML('afterend', '<div id="healthCard" class="health-card" hidden></div><div id="todayMeds" class="card" hidden></div>');
  const KEYS = ['dob', 'address', 'city', 'pincode', 'gender', 'blood', 'height', 'weight', 'allergies', 'conditions', 'medications', 'emergency'];

  async function refresh() {
    if ($('#patientDash').hidden || ($('#panel-overview').hidden && $('#panel-health')?.hidden !== false)) return;
    try {
      const [{ patient: p }, { appointments }, { reminders }] = await Promise.all([api('/api/patient/me'), api('/api/patient/appointments'), api('/api/patient/reminders')]);
      const f = p.profile || {}, esc = escapeHtml;
      const done = Math.round((KEYS.filter((k) => f[k]).length / KEYS.length) * 100);
      const next = appointments.find((a) => ['pending', 'confirmed'].includes(a.status) && new Date(`${a.date}T${a.time}`) > new Date());
      const item = (label, value) => `<div><span>${label}</span><strong>${esc(value || 'Not added')}</strong></div>`;
      $('#healthCard').innerHTML = `<div class="hc-top"><div class="hc-avatar">${esc(p.name.trim().charAt(0).toUpperCase())}</div><div><h3>${esc(p.name)}</h3><p>${esc([f.city, p.mobile].filter(Boolean).join(', '))}</p></div></div>
        <div class="hc-grid">${item('Blood group', f.blood)}${item('Allergies', f.allergies)}${item('Emergency contact', f.emergency)}${item('Next appointment', next && `${next.date} ${next.time}, Dr. ${next.doctorName}`)}</div>
        <div class="hc-meter"><i style="width:${done}%"></i></div><p class="small">Profile ${done}% complete</p>`;
      $('#healthCard').hidden = false;

      const key = `sm_meds_${p.id}_${new Date().toLocaleDateString('en-CA')}`;
      let taken = [];
      try { taken = JSON.parse(localStorage.getItem(key)) || []; } catch (_) {}
      const doses = [...new Set(reminders.filter((r) => r.type === 'medication').flatMap((r) => r.schedule.map((t) => `${t}  ${r.title}`)))].sort();
      $('#todayMeds').hidden = !doses.length;
      $('#todayMeds').innerHTML = '<p class="label-eyebrow">Today\'s medicines</p><p class="muted small">Based on all your prescriptions. Skip any your doctor has stopped.</p>' +
        doses.map((d) => `<label class="dose"><input type="checkbox" value="${esc(d)}" ${taken.includes(d) ? 'checked' : ''}><span>${esc(d)}</span></label>`).join('');
      $('#todayMeds').onchange = () => { try { localStorage.setItem(key, JSON.stringify($$('#todayMeds input:checked').map((c) => c.value))); } catch (_) {} };
    } catch (e) { toast(e.message, true); }
  }
  ['#patientDash', '#panel-overview'].forEach((s) => new MutationObserver(refresh).observe($(s), { attributes: true, attributeFilter: ['hidden'] }));
  window.smRefresh = refresh;
  refresh();

  // Print or save one prescription as PDF
  new MutationObserver(() => $$('#prescriptionList .rx-item:not([data-print])').forEach((card) => {
    card.dataset.print = '1';
    const b = document.createElement('button');
    b.className = 'btn btn-ghost small'; b.textContent = 'Print or save as PDF'; b.style.marginTop = '10px';
    b.onclick = () => {
      const w = window.open('', '_blank');
      if (!w) return toast('Allow pop-ups to print.', true);
      const copy = card.cloneNode(true); copy.querySelector('button').remove();
      w.document.write('<title>Prescription</title><body style="font-family:sans-serif;padding:32px;line-height:1.8"><h2>SmartMedico prescription</h2>');
      w.document.body.append(w.document.importNode(copy, true));
      w.document.close(); w.focus(); w.print();
    };
    card.appendChild(b);
  })).observe($('#prescriptionList'), { childList: true });
})();

// ======================= AI reminder panel and doctor tools =======================
(function () {
  const esc = escapeHtml;
  // Patient: consent switch and AI summary
  $('#reminderList').insertAdjacentHTML('beforebegin', '<div class="card" id="aiBox" hidden></div>');
  new MutationObserver(async () => {
    if (!$('#reminderList .card, #reminderList .empty-state')) return;
    try {
      const d = await api('/api/patient/reminders');
      $('#aiBox').hidden = !d.aiAvailable;
      $('#aiBox').innerHTML = `<label class="dose" style="border:0"><input type="checkbox" id="aiOn" ${d.aiConsent ? 'checked' : ''}><span>Use AI tips. Your medicines, allergies and conditions are sent to an AI service.</span></label>
        ${d.summary ? `<p>${esc(d.summary)}</p><p class="muted small">AI can be wrong. Check with your doctor before changing anything.</p>` : ''}`;
      $('#aiOn').onchange = async (e) => {
        try { await api('/api/patient/ai-consent', { method: 'POST', body: { on: e.target.checked } }); loadReminders(); } catch (er) { toast(er.message, true); }
      };
    } catch (e) { toast(e.message, true); }
  }).observe($('#reminderList'), { childList: true });

  // Doctor: day at a glance
  $('#doctorHome .panel-head').insertAdjacentHTML('afterend', '<div class="grid-2" id="docStats"></div>');
  const stats = async () => {
    if ($('#doctorDash').hidden || $('#doctorHome').hidden) return;
    try {
      const { appointments: a } = await api('/api/doctor/appointments');
      const today = new Date().toLocaleDateString('en-CA');
      $('#docStats').innerHTML = [["Today's visits", a.filter((x) => x.date === today && x.status === 'confirmed').length], ['Requests waiting', a.filter((x) => x.status === 'pending').length]]
        .map(([l, n]) => `<div class="card"><p class="muted small">${l}</p><p class="stat-num">${n}</p></div>`).join('');
    } catch (_) {}
  };
  ['#doctorDash', '#doctorHome'].forEach((s) => new MutationObserver(stats).observe($(s), { attributes: true, attributeFilter: ['hidden'] }));
  setInterval(stats, 15000);
  stats();

  // Doctor: prescription templates (medicines only, saved in this browser)
  $('#addMedicineRow').insertAdjacentHTML('afterend', ' <button class="btn btn-ghost small" id="tplSave">Save as template</button> <select id="tplPick" aria-label="Use a template"></select>');
  const key = () => 'sm_tpl_' + (state.user?.id || state.user?.email || 'doctor');
  const load = () => { try { return JSON.parse(localStorage.getItem(key())) || {}; } catch (_) { return {}; } };
  const list = () => ($('#tplPick').innerHTML = '<option value="">Use a template</option>' + Object.keys(load()).map((n) => `<option>${esc(n)}</option>`).join(''));
  $('#tplSave').onclick = () => {
    const meds = $$('#medicineRows .med-row').map((r) => [...r.querySelectorAll('input')].map((i) => i.value)).filter((m) => m[0].trim());
    const name = meds.length && prompt('Template name');
    if (!name) return;
    try { localStorage.setItem(key(), JSON.stringify({ ...load(), [name]: meds })); list(); toast('Template saved.'); } catch (_) { toast('Could not save the template.', true); }
  };
  $('#tplPick').onchange = (e) => {
    const meds = load()[e.target.value];
    if (!meds) return;
    $('#medicineRows').innerHTML = '';
    meds.forEach((m) => { addMedicineRow(); const inputs = $('#medicineRows').lastElementChild.querySelectorAll('input'); m.forEach((v, i) => (inputs[i].value = v)); });
    e.target.value = '';
  };

  // Doctor: book a follow-up during the visit
  $('.rx-writer').insertAdjacentHTML('afterend', `<div class="card"><p class="label-eyebrow">Book a follow-up</p><div class="form-grid">
    <div class="field"><label>Date</label><input type="date" id="fuDate"></div><div class="field"><label>Time</label><input type="time" id="fuTime"></div></div>
    <button class="btn btn-secondary" id="fuBook">Book follow-up</button></div>`);
  $('#fuBook').onclick = async () => {
    try { await api(`/api/session/${state.session.id}/follow-up`, { method: 'POST', body: { date: $('#fuDate').value, time: $('#fuTime').value } }); toast('Follow-up booked.'); }
    catch (e) { toast(e.message, true); }
  };
  new MutationObserver(() => { if (!$('#doctorSession').hidden) { $('#fuDate').value = $('#fuTime').value = ''; list(); } }).observe($('#doctorSession'), { attributes: true, attributeFilter: ['hidden'] });
  list();
})();

// ======================= Reports, reschedule, leave, stopped medicines, letters, approvals =======================
(function () {
  const esc = escapeHtml;
  const run = async (fn) => { try { await fn(); } catch (e) { toast(e.message, true); } };
  const watch = (s, fn) => new MutationObserver(() => { if (!$(s).hidden) run(fn); }).observe($(s), { attributes: true, attributeFilter: ['hidden'] });
  const card = (title, body, id = '') => `<div class="card" ${id && `id="${id}"`}><p class="label-eyebrow">${title}</p>${body}</div>`;
  const links = (r) => r.map((f) => `<p><a href="${esc(f.data)}" download="${esc(f.name)}">${esc(f.name)}</a></p>`).join('') || '<p class="muted small">No reports yet.</p>';
  const when = '<input class="search" type="date" id="rsDate"><input class="search" type="time" id="rsTime">';

  $('#panel-profile').insertAdjacentHTML('beforeend', card('Lab reports (PDF or image, up to 700 KB)', '<input type="file" id="repFile" accept=".pdf,.png,.jpg,.jpeg"><div id="repList"></div>'));
  const reports = async () => ($('#repList').innerHTML = links((await api('/api/patient/reports')).reports));
  watch('#panel-profile', reports);
  $('#repFile').onchange = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (f.size > 700000) return toast('File is over 700 KB.', true);
    const r = new FileReader();
    r.onload = () => run(async () => { await api('/api/patient/reports', { method: 'POST', body: { name: f.name, data: r.result } }); e.target.value = ''; await reports(); });
    r.readAsDataURL(f);
  };

  $('#apList').insertAdjacentHTML('beforebegin', card('Reschedule an appointment', `<select class="search" id="rsPick"></select>${when}<button class="btn btn-secondary" id="rsGo">Reschedule</button>`));
  const picks = async () => ($('#rsPick').innerHTML = (await api('/api/patient/appointments')).appointments.filter((a) => ['pending', 'confirmed'].includes(a.status))
    .map((a) => `<option value="${a.id}">${esc(`${a.date} ${a.time}, Dr. ${a.doctorName}`)}</option>`).join(''));
  watch('#panel-appointments', picks);
  $('#rsGo').onclick = () => run(async () => {
    await api(`/api/patient/appointments/${$('#rsPick').value}/reschedule`, { method: 'POST', body: { date: $('#rsDate').value, time: $('#rsTime').value } });
    toast('Rescheduled. Waiting for the doctor to confirm.'); await picks(); loadPatientAppts();
  });

  $('#doctorHome').insertAdjacentHTML('beforeend', card('Leave and holidays', '<input class="search" type="date" id="lvDate"><button class="btn btn-secondary" id="lvGo">Block or unblock date</button><p class="small" id="lvList"></p>'));
  const leave = async (date) => {
    const d = await api('/api/doctor/leave', { method: 'POST', body: { date } });
    $('#lvList').textContent = 'Blocked: ' + (d.leave.join(', ') || 'none') + (d.leave.includes(date) && d.booked ? `. ${d.booked} booking(s) on ${date} still need declining.` : '');
  };
  $('#lvGo').onclick = () => run(() => leave($('#lvDate').value));
  watch('#doctorHome', () => leave(''));

  $('#doctorSession').insertAdjacentHTML('beforeend', card('Active medicines and lab reports', '<div id="careBox"></div>') +
    card('Certificate or referral letter', '<select class="search" id="ltType"><option>Medical certificate</option><option>Referral letter</option></select><textarea class="search" id="ltText" rows="4" placeholder="Details"></textarea><button class="btn btn-secondary" id="ltGo">Print or save as PDF</button>'));
  const care = async () => {
    $('#careBox').innerHTML = '';
    const d = await api(`/api/session/${state.session.id}/care`);
    $('#careBox').innerHTML = d.medicines.map((m) => `<p>${esc(m.name)} <button class="btn btn-ghost small" data-rx="${m.rxId}" data-i="${m.i}">Mark stopped</button></p>`).join('') + links(d.reports);
  };
  watch('#doctorSession', async () => { $('#ltText').value = ''; await care(); });
  $('#careBox').onclick = (e) => e.target.dataset.rx && run(async () => {
    await api(`/api/session/${state.session.id}/stop-medicine`, { method: 'POST', body: { rxId: e.target.dataset.rx, i: Number(e.target.dataset.i) } });
    await care();
  });
  $('#ltGo').onclick = () => {
    const w = window.open('', '_blank');
    if (!w) return toast('Allow pop-ups to print.', true);
    w.document.write(`<title>${esc($('#ltType').value)}</title><body style="font-family:sans-serif;padding:40px;line-height:1.7"><h2>${esc($('#ltType').value)}</h2><p>Date: ${new Date().toLocaleDateString('en-GB')}<br>Patient: ${esc(state.session.patient.name)}</p><p style="white-space:pre-wrap">${esc($('#ltText').value)}</p><br><br><p>Signature: ____________<br>Dr. ${esc(state.session.doctorName || state.user?.name || '')}</p>`);
    w.document.close(); w.print();
  };

  $('#adminPanel .panel-head').insertAdjacentHTML('afterend', card('Doctors waiting for approval', '<div id="apprList"></div>'));
  const pending = async () => ($('#apprList').innerHTML = (await api('/api/admin/users')).doctors.filter((d) => !d.approved)
    .map((d) => `<p>${esc(`${d.name}, ${d.hospital}, ${d.email}`)} <button class="btn btn-secondary small" data-id="${d.id}">Approve</button></p>`).join('') || '<p class="muted small">None waiting.</p>');
  watch('#adminDash', pending);
  $('#apprList').onclick = (e) => e.target.dataset.id && run(async () => { await api(`/api/admin/doctors/${e.target.dataset.id}/approve`, { method: 'POST' }); await pending(); });
})();

// ======================= Family profiles =======================
(function () {
  $('#panel-overview .panel-head').insertAdjacentHTML('afterend', '<div class="card"><p class="label-eyebrow">Family profiles</p><div class="day-chips" id="famList"></div><div class="form-grid" style="margin-top:12px"><input class="search" id="famName" placeholder="Name"><input class="search" id="famRel" placeholder="Relation (e.g. mother, son)"><input class="search" id="famEmail" type="email" placeholder="Their email (optional, for own sign-in)"><input class="search" id="famPass" type="password" placeholder="Their password (optional)"></div><button class="btn btn-secondary" id="famAdd">Add member</button></div>');
  const load = async () => {
    if ($('#patientDash').hidden) return;
    try {
      const { members } = await api('/api/patient/family');
      $('#famList').innerHTML = members.map((m) => `<button class="slot ${m.current ? 'sel' : ''}" data-id="${m.id}">${escapeHtml(`${m.name} (${m.relation})`)}</button>`).join('');
    } catch (e) { toast(e.message, true); }
  };
  new MutationObserver(load).observe($('#patientDash'), { attributes: true, attributeFilter: ['hidden'] });
  load();
  $('#famAdd').onclick = async () => {
    try { await api('/api/patient/family', { method: 'POST', body: { name: $('#famName').value, relation: $('#famRel').value, email: $('#famEmail').value, password: $('#famPass').value } }); $$('#famName, #famRel, #famEmail, #famPass').forEach((i) => (i.value = '')); load(); }
    catch (e) { toast(e.message, true); }
  };
  $('#famList').onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b || b.classList.contains('sel')) return;
    try {
      const d = await api(`/api/patient/family/${b.dataset.id}/switch`, { method: 'POST' });
      state.token = d.token; state.user = d.patient; persistSessionState();
      location.reload(); // reload so nothing from the previous profile stays on screen
    } catch (er) { toast(er.message, true); }
  };
})();

// ======================= Language: English, Hindi, Marathi =======================
(function () {
  const DICT = { hi: {}, mr: {} };
  `Healthcare that feels|स्वास्थ्य सेवा जो है|आरोग्य सेवा जी आहे
smarter|ज़्यादा स्मार्ट|अधिक स्मार्ट
safer, and more|सुरक्षित और ज़्यादा|सुरक्षित आणि अधिक
human|मानवीय|माणुसकीची
Modern care coordination|आधुनिक देखभाल समन्वय|आधुनिक आरोग्य समन्वय
I'm a Patient|मैं मरीज़ हूँ|मी रुग्ण आहे
I'm a Doctor|मैं डॉक्टर हूँ|मी डॉक्टर आहे
System Admin|सिस्टम एडमिन|सिस्टम प्रशासक
Continue as patient →|मरीज़ के रूप में आगे बढ़ें →|रुग्ण म्हणून पुढे जा →
Continue as doctor →|डॉक्टर के रूप में आगे बढ़ें →|डॉक्टर म्हणून पुढे जा →
Open admin panel →|एडमिन पैनल खोलें →|प्रशासक पॅनेल उघडा →
← choose a different role|← दूसरी भूमिका चुनें|← दुसरी भूमिका निवडा
Welcome back|आपका स्वागत है|पुन्हा स्वागत
Create your account|अपना खाता बनाएँ|तुमचे खाते तयार करा
Sign in to your health record.|अपने स्वास्थ्य रिकॉर्ड में साइन इन करें।|तुमच्या आरोग्य नोंदीत साइन इन करा.
Takes under a minute.|एक मिनट से कम लगता है।|एक मिनिटापेक्षा कमी वेळ लागतो.
Email|ईमेल|ईमेल
Password|पासवर्ड|पासवर्ड
OTP|ओटीपी|ओटीपी
Full name|पूरा नाम|पूर्ण नाव
Mobile number|मोबाइल नंबर|मोबाइल क्रमांक
Sign in|साइन इन करें|साइन इन करा
Create account|खाता बनाएँ|खाते तयार करा
New here?|नए हैं?|नवीन आहात?
Create an account|खाता बनाएँ|खाते तयार करा
Already registered?|पहले से पंजीकृत हैं?|आधीच नोंदणी केली आहे?
Sign out|साइन आउट|साइन आउट
Patient ·|मरीज़ ·|रुग्ण ·
Overview|सारांश|आढावा
Prescriptions|दवा पर्चियाँ|औषधचिठ्ठ्या
Reminders|रिमाइंडर|स्मरणपत्रे
Access Log|पहुँच रिकॉर्ड|प्रवेश नोंद
Appointments|अपॉइंटमेंट|अपॉइंटमेंट
Health tracker|स्वास्थ्य ट्रैकर|आरोग्य ट्रॅकर
My profile|मेरी प्रोफ़ाइल|माझी प्रोफाइल
Visit access code|विज़िट कोड|भेट कोड
Generate code|कोड बनाएँ|कोड तयार करा
No active code. Generate one for your doctor.|कोई सक्रिय कोड नहीं। डॉक्टर के लिए बनाएँ।|सक्रिय कोड नाही. डॉक्टरांसाठी तयार करा.
Prescriptions on file|दर्ज पर्चियाँ|नोंदवलेल्या औषधचिठ्ठ्या
Doctor visits logged|दर्ज डॉक्टर विज़िट|नोंदवलेल्या डॉक्टर भेटी
Family profiles|पारिवारिक खाते|कौटुंबिक खाती
Add member|सदस्य जोड़ें|सदस्य जोडा
Name|नाम|नाव
Relation (e.g. mother, son)|रिश्ता (जैसे माँ, बेटा)|नाते (उदा. आई, मुलगा)
Their email (optional, for own sign-in)|उनका ईमेल (वैकल्पिक, अलग साइन इन)|त्यांचा ईमेल (ऐच्छिक, स्वतंत्र साइन इन)
Their password (optional)|उनका पासवर्ड (वैकल्पिक)|त्यांचा पासवर्ड (ऐच्छिक)
Blood group|ब्लड ग्रुप|रक्तगट
Allergies|एलर्जी|ॲलर्जी
Emergency contact|आपातकालीन संपर्क|आपत्कालीन संपर्क
Next appointment|अगला अपॉइंटमेंट|पुढील अपॉइंटमेंट
Not added|नहीं जोड़ा गया|जोडलेले नाही
Today's medicines|आज की दवाएँ|आजची औषधे
Prescription history|पर्चियों का इतिहास|औषधचिठ्ठ्यांचा इतिहास
Book a visit|विज़िट बुक करें|भेट बुक करा
Doctor|डॉक्टर|डॉक्टर
Date|तारीख|तारीख
Time|समय|वेळ
Reason|कारण|कारण
Request appointment|अपॉइंटमेंट माँगें|अपॉइंटमेंटची विनंती करा
Reschedule an appointment|अपॉइंटमेंट का समय बदलें|अपॉइंटमेंटची वेळ बदला
Reschedule|समय बदलें|वेळ बदला
Reading|माप|मोजमाप
Value|मान|मूल्य
Add reading|माप जोड़ें|मोजमाप जोडा
Medical profile|चिकित्सा प्रोफ़ाइल|वैद्यकीय प्रोफाइल
Date of birth|जन्म तारीख|जन्मतारीख
Address|पता|पत्ता
City|शहर|शहर
PIN code|पिन कोड|पिन कोड
Gender|लिंग|लिंग
Height (cm)|लंबाई (सेमी)|उंची (सेमी)
Weight (kg)|वज़न (किलो)|वजन (किलो)
Allergies (comma separated)|एलर्जी (कॉमा से अलग)|ॲलर्जी (स्वल्पविरामाने वेगळ्या)
Ongoing conditions|मौजूदा बीमारियाँ|सध्याचे आजार
Current medicines|मौजूदा दवाएँ|सध्याची औषधे
Save profile|प्रोफ़ाइल सहेजें|प्रोफाइल जतन करा
Lab reports (PDF or image, up to 700 KB)|लैब रिपोर्ट (PDF या फ़ोटो, 700 KB तक)|लॅब अहवाल (PDF किंवा फोटो, 700 KB पर्यंत)
No reports yet.|अभी कोई रिपोर्ट नहीं।|अजून अहवाल नाही.
Profile saved.|प्रोफ़ाइल सहेजी गई।|प्रोफाइल जतन झाली.
Reading saved.|माप सहेजा गया।|मोजमाप जतन झाले.
Invalid email or password.|ईमेल या पासवर्ड गलत है।|ईमेल किंवा पासवर्ड चुकीचा आहे.`.split('\n').forEach((l) => { const [en, hi, mr] = l.split('|'); DICT.hi[en] = hi; DICT.mr[en] = mr; });
  `Doctor sign in|डॉक्टर साइन इन|डॉक्टर साइन इन
Register your practice|पंजीकरण करें|नोंदणी करा
Register|पंजीकरण|नोंदणी
New provider?|नए डॉक्टर?|नवीन डॉक्टर?
Hospital / clinic|अस्पताल / क्लिनिक|रुग्णालय / दवाखाना
System administration|सिस्टम प्रशासन|सिस्टम प्रशासन
Open admin dashboard|एडमिन डैशबोर्ड खोलें|प्रशासक डॅशबोर्ड उघडा
Good to see you|आपसे मिलकर अच्छा लगा|तुम्हाला भेटून आनंद झाला
Patient access code|मरीज़ का एक्सेस कोड|रुग्णाचा प्रवेश कोड
Open session|सत्र खोलें|सत्र उघडा
Active session|सक्रिय सत्र|सक्रिय सत्र
End visit|विज़िट समाप्त करें|भेट संपवा
Recent visits (read only)|हाल की विज़िट|अलीकडील भेटी
Full history|पूरा इतिहास|संपूर्ण इतिहास
Locked. Ask the patient for a separate history code.|बंद है। मरीज़ से इतिहास कोड माँगें।|बंद आहे. रुग्णाकडून इतिहास कोड मागा.
Request history access|इतिहास की अनुमति माँगें|इतिहासाची परवानगी मागा
Unlock|खोलें|उघडा
Write prescription|दवा पर्ची लिखें|औषधचिठ्ठी लिहा
+ add medicine|+ दवा जोड़ें|+ औषध जोडा
Save prescription|पर्ची सहेजें|औषधचिठ्ठी जतन करा
Visit notes (optional)|विज़िट टिप्पणी|भेटीच्या नोंदी
Patient details|मरीज़ का विवरण|रुग्णाचा तपशील
Age|उम्र|वय
Mobile|मोबाइल|मोबाइल
Not provided|उपलब्ध नहीं|उपलब्ध नाही
Active medicines and lab reports|चालू दवाएँ और रिपोर्ट|चालू औषधे आणि अहवाल
Mark stopped|बंद करें|बंद करा
Certificate or referral letter|प्रमाणपत्र या रेफ़रल पत्र|प्रमाणपत्र किंवा संदर्भ पत्र
Details|विवरण|तपशील
Print or save as PDF|प्रिंट या PDF सहेजें|प्रिंट किंवा PDF जतन करा
Book a follow-up|अगली विज़िट तय करें|पुढील भेट ठरवा
Book follow-up|तय करें|ठरवा
Save as template|टेम्पलेट सहेजें|साचा जतन करा
Leave and holidays|छुट्टियाँ|रजा आणि सुट्ट्या
Block or unblock date|तारीख बंद/चालू करें|तारीख बंद/चालू करा
Today's visits|आज की विज़िट|आजच्या भेटी
Requests waiting|लंबित अनुरोध|प्रलंबित विनंत्या
Access window closed|एक्सेस समाप्त|प्रवेश संपला
Start another session|नया सत्र शुरू करें|नवीन सत्र सुरू करा
Operations overview|संचालन सारांश|कामकाज आढावा
Patients|मरीज़|रुग्ण
Doctors|डॉक्टर|डॉक्टर
Active sessions|सक्रिय सत्र|सक्रिय सत्रे
Recent activity|हाल की गतिविधि|अलीकडील हालचाली
Doctors waiting for approval|मंज़ूरी की प्रतीक्षा में डॉक्टर|मंजुरीच्या प्रतीक्षेतील डॉक्टर
Approve|मंज़ूरी दें|मंजूर करा
None waiting.|कोई प्रतीक्षा में नहीं।|कोणीही प्रतीक्षेत नाही.
History request|इतिहास अनुरोध|इतिहास विनंती
AI reminders|रिमाइंडर|स्मरणपत्रे
Generated from your prescription history.|आपकी पर्चियों से बनाए गए।|तुमच्या औषधचिठ्ठ्यांवरून तयार.
Routine|सामान्य|नियमित
High|ज़रूरी|महत्त्वाचे
Monitor|निगरानी|देखरेख
AI-generated|स्वतः तैयार|आपोआप तयार
Follow prescribed frequency|बताई गई मात्रा का पालन करें|सांगितलेल्या वेळा पाळा
Stay consistent with the prescribed schedule to support your treatment plan.|इलाज के लिए तय समय पर दवा लें।|उपचारासाठी ठरलेल्या वेळी औषध घ्या.
pending|लंबित|प्रलंबित
confirmed|पक्का|निश्चित
cancelled|रद्द|रद्द
declined|अस्वीकृत|नाकारले
completed|पूर्ण|पूर्ण
Cancel|रद्द करें|रद्द करा
Patient account created.|मरीज़ खाता बनाया गया।|रुग्ण खाते तयार झाले.
You updated your medical profile.|आपने प्रोफ़ाइल बदली।|तुम्ही प्रोफाइल बदलली.
Template saved.|टेम्पलेट सहेजा गया।|साचा जतन झाला.
Follow-up booked.|अगली विज़िट तय हुई।|पुढील भेट ठरली.
Saved to the patient's record.|मरीज़ के रिकॉर्ड में सहेजा गया।|रुग्णाच्या नोंदीत जतन झाले.
Invalid or already-used code.|गलत या इस्तेमाल हो चुका कोड।|चुकीचा किंवा वापरलेला कोड.
This code has expired.|कोड की समय-सीमा समाप्त।|कोडची मुदत संपली.
Waiting for admin approval.|एडमिन की मंज़ूरी बाकी है।|प्रशासकाची मंजुरी बाकी आहे.
Account created. You can sign in after the admin approves it.|खाता बन गया। मंज़ूरी के बाद साइन इन करें।|खाते तयार झाले. मंजुरीनंतर साइन इन करा.
An account with this email already exists.|यह ईमेल पहले से दर्ज है।|हा ईमेल आधीच नोंदलेला आहे.
That time is not available.|यह समय उपलब्ध नहीं।|ही वेळ उपलब्ध नाही.`.split('\n').forEach((l) => { const [en, hi, mr] = l.split('|'); DICT.hi[en] = hi; DICT.mr[en] = mr; });
  const PATTERNS = [
    [/^Take (.*)$/, '$1 लें', '$1 घ्या'],
    [/^Prescribed: (.*)$/, 'पर्ची के अनुसार: $1', 'चिठ्ठीनुसार: $1'],
    [/^Due (.*)$/, 'नियत तारीख: $1', 'देय तारीख: $1'],
    [/^Profile (\d+)% complete$/, 'प्रोफ़ाइल $1% पूरी', 'प्रोफाइल $1% पूर्ण'],
    [/^Valid for (\S+) .*$/, '$1 तक मान्य — डॉक्टर को अभी बताएँ।', '$1 पर्यंत वैध — डॉक्टरांना आता सांगा.'],
    [/^(\d+) years$/, '$1 वर्ष', '$1 वर्षे'],
    [/^Dr\. (.*) was granted 25 minutes.*$/, 'डॉ. $1 को 25 मिनट की पहुँच दी गई।', 'डॉ. $1 यांना २५ मिनिटांचा प्रवेश दिला.'],
    [/^Dr\. (.*) viewed .*$/, 'डॉ. $1 ने आपका रिकॉर्ड देखा।', 'डॉ. $1 यांनी तुमची नोंद पाहिली.'],
    [/^Dr\. (.*) added a new prescription \((.*)\)\.$/, 'डॉ. $1 ने नई पर्ची जोड़ी ($2)।', 'डॉ. $1 यांनी नवीन औषधचिठ्ठी जोडली ($2).'],
  ];
  window.SM_DICT = DICT;
  let lang = 'en';
  try { lang = localStorage.getItem('sm_lang') || 'en'; } catch (_) {}
  if (!DICT[lang]) lang = 'en';
  const sel = document.createElement('select');
  sel.className = 'btn btn-ghost small'; sel.setAttribute('aria-label', 'Language');
  sel.innerHTML = '<option value="en">English</option><option value="hi">हिन्दी</option><option value="mr">मराठी</option>';
  sel.value = lang;
  $('.topbar').insertBefore(sel, $('#topbarRight'));
  $('.topbar').insertBefore($('.theme-toggle'), $('#topbarRight')); // dark mode button sits right beside the language select
  const swap = (text) => {
    const key = text.trim();
    if (!DICT[lang] || !key) return text;
    let hit = DICT[lang][key];
    const p = !hit && PATTERNS.find(([re]) => re.test(key));
    if (p) hit = key.replace(p[0], p[lang === 'hi' ? 1 : 2]);
    return hit ? text.replace(key, () => hit) : text;
  };
  const ask = window.confirm.bind(window);
  window.confirm = (m) => ask(swap(m));
  function apply() {
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = walk.nextNode());) {
      if (['SCRIPT', 'TEXTAREA', 'OPTION'].includes(n.parentNode.nodeName)) continue;
      if (n._out !== n.nodeValue) n._en = n.nodeValue;
      n._out = swap(n._en);
      if (n.nodeValue !== n._out) n.nodeValue = n._out;
    }
    $$('input[placeholder], textarea[placeholder]').forEach((i) => { i._ph = i._ph || i.placeholder; const t = swap(i._ph); if (i.placeholder !== t) i.placeholder = t; });
    document.documentElement.lang = lang;
  }
  sel.onchange = () => { lang = sel.value; try { localStorage.setItem('sm_lang', lang); } catch (_) {} apply(); };
  new MutationObserver(apply).observe(document.body, { childList: true, subtree: true, characterData: true });
  apply();
})();

// ======================= Charts, notice board, family overview =======================
(function () {
  const esc = escapeHtml;
  const rows = (pairs) => pairs.map(([k, v]) => `<div class="bar-row"><span>${esc(String(k).replace(/_/g, ' '))}</span><div class="bar"><i style="width:${(v / Math.max(1, ...pairs.map((p) => p[1]))) * 100}%"></i></div><b>${v}</b></div>`).join('') || '<p class="muted small">No data yet.</p>';
  const run = async (fn) => { try { await fn(); } catch (e) { toast(e.message, true); } };
  const watch = (s, fn) => new MutationObserver(() => { if (!$(s).hidden) run(fn); }).observe($(s), { attributes: true, attributeFilter: ['hidden'] });

  // Admin
  $('#adminPanel .panel-head').insertAdjacentHTML('afterend', `<div class="grid-2" id="adCharts"></div>
    <div class="card"><p class="label-eyebrow">Notice for all users</p><input class="search" id="ntText" maxlength="200" placeholder="e.g. Clinic closed on Friday"><button class="btn btn-secondary" id="ntGo">Publish notice</button></div>`);
  watch('#adminDash', async () => {
    const [c, s] = await Promise.all([api('/api/admin/charts'), api('/api/admin/stats')]);
    const box = (t, h) => `<div class="card"><p class="label-eyebrow">${t}</p>${h}</div>`;
    $('#adCharts').innerHTML = box('Most common events', rows(c.events));
  });
  $('#ntGo').onclick = () => run(async () => { await api('/api/admin/notice', { method: 'POST', body: { text: $('#ntText').value } }); toast('Notice published.'); });

  // Everyone: show the notice
  $('.topbar').insertAdjacentHTML('afterend', '<div id="notice" class="status-pill st-pending" style="display:block;text-align:center;border-radius:0" hidden></div>');
  const notice = async () => {
    if (!state.token) return ($('#notice').hidden = true);
    try { const { text } = await api('/api/notice'); $('#notice').hidden = !text; $('#notice').textContent = text; } catch (_) {}
  };
  setInterval(notice, 30000); notice();

  // Family overview
  $('#famList').hidden = true;
  $('#famList').parentElement.insertAdjacentHTML('afterend', '<div class="card" id="famGlance" hidden></div>');
  const glance = async () => {
    const { members } = await api('/api/patient/family/overview');
    $('#famGlance').hidden = members.length < 2;
    $('#famGlance').innerHTML = '<p class="label-eyebrow">Family at a glance</p><div class="form-grid">' + members.map((m) => `<div class="rx-item"><strong>${esc(m.name)}</strong> <span class="muted small">${esc(m.relation)}</span>
      <p class="small">Next: ${esc(m.next || 'No upcoming appointment')}</p><p class="small">Active medicines: ${m.medicines}. Prescriptions: ${m.prescriptions}. Reports: ${m.reports}</p>
      ${m.allergies ? `<p class="small" style="color:var(--accent)">Allergies: ${esc(m.allergies)}</p>` : ''}
      ${m.current ? '<span class="status-pill st-active">Viewing</span>' : `<button class="btn btn-secondary small" data-sw="${m.id}">Open profile</button>`} ${m.isRoot ? '' : `<button class="btn btn-ghost small" data-rm="${m.id}">Remove</button>`}</div>`).join('') + '</div>';
  };
  new MutationObserver(() => run(glance)).observe($('#famList'), { childList: true });
  $('#famGlance').addEventListener('click', (e) => e.target.dataset.sw && $(`#famList [data-id="${e.target.dataset.sw}"]`)?.click());
  $('#famGlance').onclick = (e) => e.target.dataset.rm && confirm('Remove this profile and all its records?') && run(async () => {
    await api(`/api/patient/family/${e.target.dataset.rm}/remove`, { method: 'POST' }); toast('Profile removed.'); $('#famAdd').nextElementSibling; location.reload();
  });

  // Marathi and Hindi for the new text
  `Bookings made (14 days)|बुकिंग (14 दिन)|बुकिंग (१४ दिवस)
New patients (14 days)|नए मरीज़ (14 दिन)|नवीन रुग्ण (१४ दिवस)
Appointments by status|स्थिति के अनुसार अपॉइंटमेंट|स्थितीनुसार अपॉइंटमेंट
Busiest doctors|सबसे व्यस्त डॉक्टर|सर्वाधिक व्यस्त डॉक्टर
Most common events|सबसे आम घटनाएँ|सर्वाधिक घटना
Notice for all users|सभी के लिए सूचना|सर्वांसाठी सूचना
Publish notice|सूचना प्रकाशित करें|सूचना प्रकाशित करा
Appointments, next 7 days|अगले 7 दिन के अपॉइंटमेंट|पुढील ७ दिवसांचे अपॉइंटमेंट
Family at a glance|परिवार एक नज़र में|कुटुंब एका दृष्टिक्षेपात
Remove|हटाएँ|काढा
Open profile|प्रोफ़ाइल खोलें|प्रोफाइल उघडा
Viewing|देख रहे हैं|पाहत आहात
No upcoming appointment|कोई आगामी अपॉइंटमेंट नहीं|आगामी अपॉइंटमेंट नाही
No data yet.|अभी कोई डेटा नहीं।|अजून माहिती नाही.`.split('\n').forEach((l) => { const [en, hi, mr] = l.split('|'); SM_DICT.hi[en] = hi; SM_DICT.mr[en] = mr; });
})();

// ======================= Patient health dashboard =======================
(function () {
  const esc = escapeHtml;
  const tab = document.createElement('button');
  tab.className = 'dash-nav-item'; tab.dataset.panel = 'health'; tab.textContent = 'Health dashboard';
  $('#patientDash .dash-nav').appendChild(tab);
  $('#patientDash').insertAdjacentHTML('beforeend', '<section class="dash-panel" id="panel-health" hidden><div class="panel-head"><h2>Health dashboard</h2><p class="muted">Your readings and routine at a glance. This is a summary, not medical advice.</p></div><div id="hdBody"></div></section>');

  const line = (vals, dates) => {
    const lo = Math.min(...vals), r = Math.max(...vals) - lo || 1, x = (i) => (vals.length > 1 ? 4 + (i * 92) / (vals.length - 1) : 50), y = (v) => 34 - ((v - lo) / r) * 28;
    return `<svg viewBox="0 0 100 40" preserveAspectRatio="none" style="width:100%;height:110px" role="img"><polyline vector-effect="non-scaling-stroke" fill="none" stroke="var(--primary)" stroke-width="2.5" points="${vals.map((v, i) => `${x(i)},${y(v)}`).join(' ')}"/>
      ${vals.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="1.6" fill="var(--accent)"><title>${esc(dates[i])}: ${v}</title></circle>`).join('')}</svg>`;
  };

  async function render() {
    const [{ patient: p }, { vitals, types }, { reminders }, { appointments }] = await Promise.all([api('/api/patient/me'), api('/api/patient/vitals'), api('/api/patient/reminders'), api('/api/patient/appointments')]);
    const f = p.profile || {}, card = (t, h) => `<div class="card"><p class="label-eyebrow">${t}</p>${h}</div>`;
    const bmi = f.height > 0 && f.weight > 0 ? (f.weight / (f.height / 100) ** 2).toFixed(1) : '';
    const tiles = [['BMI', bmi || 'Add height and weight'], ['Blood group', f.blood || 'Not added'], ['Appointments', appointments.filter((a) => ['pending', 'confirmed'].includes(a.status)).length + ' upcoming']]
      .map(([l, v]) => `<div class="card stat-card"><p class="label-eyebrow">${l}</p><p class="stat-num" style="font-size:1.6rem">${esc(v)}</p></div>`).join('');

    const charts = Object.keys(types).map((k) => {
      const list = vitals.filter((v) => v.type === k).slice(-12);
      if (!list.length) return '';
      const vals = list.map((v) => v.value), last = vals.at(-1), prev = vals.length > 1 ? vals.at(-2) : null;
      const avg = (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1);
      const dates = list.map((v) => new Date(v.timestamp).toLocaleDateString('en-CA'));
      return card(types[k], `<p class="stat-num" style="font-size:1.8rem">${last} <span class="muted small">${prev === null ? '' : prev === last ? 'no change' : (last > prev ? '▲ ' : '▼ ') + Math.abs(+(last - prev).toFixed(1))}</span></p>${line(vals, dates)}
        <p class="muted small">Lowest ${Math.min(...vals)}. Highest ${Math.max(...vals)}. Average ${avg}. Last ${vals.length} readings.</p>`);
    }).join('') || card('Vitals', '<p class="muted">No readings yet. Add some in the Health tracker tab.</p>');

    $('#hdBody').innerHTML = `<div class="grid-2">${tiles}</div><div class="grid-2">${charts}</div>`;
  }

  $('#panel-health').insertBefore($('#todayMeds'), $('#hdBody'));
  $('#todayMeds').addEventListener('change', () => setTimeout(() => render().catch(() => {}), 0));
  tab.addEventListener('click', async () => {
    $$('#patientDash .dash-nav-item').forEach((b) => b.classList.toggle('active', b === tab));
    $$('#patientDash .dash-panel').forEach((x) => (x.hidden = x.id !== 'panel-health'));
    try { await Promise.all([render(), window.smRefresh()]); } catch (e) { toast(e.message, true); }
  });

  `Health dashboard|स्वास्थ्य डैशबोर्ड|आरोग्य डॅशबोर्ड
Your readings and routine at a glance. This is a summary, not medical advice.|आपके माप और दिनचर्या एक नज़र में। यह सारांश है, चिकित्सा सलाह नहीं।|तुमचे मोजमाप आणि दिनक्रम एका दृष्टिक्षेपात. हा सारांश आहे, वैद्यकीय सल्ला नाही.
BMI|बीएमआई|बीएमआय
Add height and weight|लंबाई और वज़न जोड़ें|उंची आणि वजन जोडा
Medicine routine, last 7 days|दवा की दिनचर्या, पिछले 7 दिन|औषध दिनक्रम, गेल्या ७ दिवस
No readings yet. Add some in the Health tracker tab.|अभी कोई माप नहीं। स्वास्थ्य ट्रैकर में जोड़ें।|अजून मोजमाप नाही. आरोग्य ट्रॅकरमध्ये जोडा.`.split('\n').forEach((l) => { const [en, hi, mr] = l.split('|'); SM_DICT.hi[en] = hi; SM_DICT.mr[en] = mr; });
})();
