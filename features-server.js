// features-server.js — appointments, vitals, doctor directory, admin tools.
module.exports = function ({ route, sendJson, db, persistState, uid, now, addAudit, hashPassword }) {
  const need = (auth, role, res) => {
    if (!auth || auth.role !== role) { sendJson(res, 401, { error: `${role} login required.` }); return false; }
    return true;
  };
  const apps = (p) => (p.appointments = p.appointments || []);
  const vit = (p) => (p.vitals = p.vitals || []);
  const allApps = () => [...db.patients.values()].flatMap((p) => apps(p));
  const OPEN = ['pending', 'confirmed'];

  // ---- Doctor directory
  route('GET', '/api/doctors', async (req, res, b, auth) => {
    if (!auth) return sendJson(res, 401, { error: 'Login required.' });
    const doctors = [...db.doctors.values()].filter((d) => !d.suspended && d.approved !== false)
      .map((d) => ({ id: d.id, name: d.name, hospital: d.hospital }));
    sendJson(res, 200, { doctors });
  });

  // ---- Patient appointments
  route('POST', '/api/patient/appointments', async (req, res, b, auth) => {
    if (!need(auth, 'patient', res)) return;
    const { doctorId, date, time, reason } = b;
    const doctor = db.doctors.get(doctorId);
    if (!doctor || !date || !time) return sendJson(res, 400, { error: 'Choose a doctor, date and time.' });
    if (!(new Date(`${date}T${time}`).getTime() > now())) return sendJson(res, 400, { error: 'Pick a future time.' });
    if (!slotsFor(doctor, date).some((s) => s.time === time)) return sendJson(res, 400, { error: "That time is outside the doctor's available hours." });
    const patient0 = db.patients.get(auth.id);
    if (apps(patient0).some((x) => x.date === date && x.time === time && OPEN.includes(x.status)))
      return sendJson(res, 409, { error: 'You already have an appointment at that time.' });
    const clash = allApps().some((a) => a.doctorId === doctorId && a.date === date && a.time === time && OPEN.includes(a.status));
    if (clash) return sendJson(res, 409, { error: 'That slot is already taken. Try another time.' });
    const patient = db.patients.get(auth.id);
    const appt = { id: uid('apt'), patientId: patient.id, patientName: patient.name, doctorId, doctorName: doctor.name,
      date, time, reason: String(reason || '').slice(0, 300), status: 'pending', createdAt: now() };
    apps(patient).push(appt);
    addAudit(patient, { type: 'appointment_booked', detail: `You requested an appointment with Dr. ${doctor.name} on ${date} at ${time}.` });
    persistState();
    sendJson(res, 201, { appointment: appt });
  });

  route('GET', '/api/patient/appointments', async (req, res, b, auth) => {
    if (!need(auth, 'patient', res)) return;
    const list = [...apps(db.patients.get(auth.id))].sort((a, c) => `${a.date}${a.time}`.localeCompare(`${c.date}${c.time}`));
    sendJson(res, 200, { appointments: list });
  });

  route('POST', '/api/patient/appointments/:id/cancel', async (req, res, b, auth, p) => {
    if (!need(auth, 'patient', res)) return;
    const patient = db.patients.get(auth.id);
    const a = apps(patient).find((x) => x.id === p.id);
    if (!a) return sendJson(res, 404, { error: 'Appointment not found.' });
    if (!OPEN.includes(a.status)) return sendJson(res, 400, { error: 'This appointment can no longer be cancelled.' });
    a.status = 'cancelled';
    addAudit(patient, { type: 'appointment_cancelled', detail: `You cancelled your appointment with Dr. ${a.doctorName}.` });
    persistState();
    sendJson(res, 200, { appointment: a });
  });

  // ---- Doctor appointments
  route('GET', '/api/doctor/appointments', async (req, res, b, auth) => {
    if (!need(auth, 'doctor', res)) return;
    const list = allApps().filter((a) => a.doctorId === auth.id)
      .sort((a, c) => `${a.date}${a.time}`.localeCompare(`${c.date}${c.time}`));
    sendJson(res, 200, { appointments: list });
  });

  route('POST', '/api/doctor/appointments/:id/status', async (req, res, b, auth, p) => {
    if (!need(auth, 'doctor', res)) return;
    if (!['confirmed', 'declined', 'completed'].includes(b.status)) return sendJson(res, 400, { error: 'Invalid status.' });
    const a = allApps().find((x) => x.id === p.id && x.doctorId === auth.id);
    if (!a) return sendJson(res, 404, { error: 'Appointment not found.' });
    const ok = (a.status === 'pending' && ['confirmed', 'declined'].includes(b.status)) ||
               (a.status === 'confirmed' && ['completed', 'declined'].includes(b.status));
    if (!ok) return sendJson(res, 400, { error: `Can't change a ${a.status} appointment to ${b.status}.` });
    a.status = b.status;
    const patient = db.patients.get(a.patientId);
    if (patient) addAudit(patient, { type: 'appointment_update', detail: `Dr. ${a.doctorName} marked your ${a.date} appointment as ${b.status}.` });
    persistState();
    sendJson(res, 200, { appointment: a });
  });

  // ---- Vitals
  const VITALS = { bp: 'Blood pressure (systolic)', sugar: 'Blood sugar', weight: 'Weight', heart: 'Heart rate' };
  route('POST', '/api/patient/vitals', async (req, res, b, auth) => {
    if (!need(auth, 'patient', res)) return;
    const value = Number(b.value);
    if (!VITALS[b.type] || !Number.isFinite(value) || value <= 0) return sendJson(res, 400, { error: 'Enter a valid reading.' });
    const entry = { id: uid('vit'), type: b.type, value, timestamp: now() };
    vit(db.patients.get(auth.id)).push(entry);
    persistState();
    sendJson(res, 201, { entry });
  });
  route('GET', '/api/patient/vitals', async (req, res, b, auth) => {
    if (!need(auth, 'patient', res)) return;
    sendJson(res, 200, { vitals: vit(db.patients.get(auth.id)), types: VITALS });
  });

  // ---- Medical profile (doctors see it only inside an active session)
  const FIELDS = ['dob', 'address', 'city', 'pincode', 'gender', 'blood', 'height', 'weight', 'allergies', 'conditions', 'medications', 'emergency'];
  route('POST', '/api/patient/profile', async (req, res, b, auth) => {
    if (!need(auth, 'patient', res)) return;
    const patient = db.patients.get(auth.id);
    patient.profile = Object.fromEntries(FIELDS.map((k) => [k, String(b[k] || '').trim().slice(0, 300)]));
    addAudit(patient, { type: 'profile_updated', detail: 'You updated your medical profile.' });
    persistState();
    sendJson(res, 200, { profile: patient.profile });
  });
  route('GET', '/api/patient/profile', async (req, res, b, auth) => {
    if (!need(auth, 'patient', res)) return;
    sendJson(res, 200, { profile: db.patients.get(auth.id).profile || {} });
  });

  route('GET', '/api/patient/history-code', async (req, res, b, auth) => {
    if (!need(auth, 'patient', res)) return;
    const hit = [...db.historyOtps].reverse().find(([, e]) => {
      const s = db.sessions.get(e.sessionId);
      return e.patientId === auth.id && !e.used && e.expiresAt > now() && s && s.status === 'active' && s.expiresAt > now();
    });
    sendJson(res, 200, hit ? { otp: hit[0], doctorName: db.sessions.get(hit[1].sessionId).doctorName } : {});
  });

  route('POST', '/api/patient/ai-consent', async (req, res, b, auth) => {
    if (!need(auth, 'patient', res)) return;
    const patient = db.patients.get(auth.id);
    patient.aiConsent = b.on === true;
    addAudit(patient, { type: 'ai_consent', detail: `You turned AI reminder tips ${patient.aiConsent ? 'on' : 'off'}.` });
    persistState();
    sendJson(res, 200, { aiConsent: patient.aiConsent });
  });

  // session ownership is checked in server.js
  route('POST', '/api/session/:id/follow-up', async (req, res, b, auth, p) => {
    const s = db.sessions.get(p.id);
    if (!s || s.status !== 'active' || now() >= s.expiresAt) return sendJson(res, 403, { error: 'This access window has closed.' });
    const doctor = db.doctors.get(s.doctorId), patient = db.patients.get(s.patientId);
    if (!slotsFor(doctor, String(b.date)).some((x) => x.time === b.time && x.free))
      return sendJson(res, 400, { error: 'That time is taken or outside your available hours.' });
    apps(patient).push({ id: uid('apt'), patientId: patient.id, patientName: patient.name, doctorId: doctor.id, doctorName: doctor.name,
      date: b.date, time: b.time, reason: 'Follow-up', status: 'confirmed', createdAt: now() });
    addAudit(patient, { type: 'appointment_booked', detail: `Dr. ${doctor.name} booked a follow-up on ${b.date} at ${b.time}.` });
    persistState();
    sendJson(res, 201, { ok: true });
  });

  route('POST', '/api/admin/doctors/:id/approve', async (req, res, b, auth, p) => {
    if (!need(auth, 'admin', res)) return;
    const d = db.doctors.get(p.id);
    if (!d) return sendJson(res, 404, { error: 'Doctor not found.' });
    d.approved = true; persistState(); sendJson(res, 200, {});
  });

  route('POST', '/api/patient/appointments/:id/reschedule', async (req, res, b, auth, p) => {
    if (!need(auth, 'patient', res)) return;
    const patient = db.patients.get(auth.id), a = apps(patient).find((x) => x.id === p.id && OPEN.includes(x.status));
    if (!a) return sendJson(res, 404, { error: 'Appointment not found.' });
    if (!slotsFor(db.doctors.get(a.doctorId), String(b.date)).some((s) => s.time === b.time && s.free))
      return sendJson(res, 400, { error: 'That time is not available.' });
    Object.assign(a, { date: b.date, time: b.time, status: 'pending' });
    addAudit(patient, { type: 'appointment_update', detail: `You moved your appointment to ${b.date} at ${b.time}.` });
    persistState(); sendJson(res, 200, {});
  });

  route('POST', '/api/doctor/leave', async (req, res, b, auth) => {
    if (!need(auth, 'doctor', res)) return;
    const d = db.doctors.get(auth.id), set = new Set(d.leave || []);
    if (/^\d{4}-\d{2}-\d{2}$/.test(b.date)) set.has(b.date) ? set.delete(b.date) : set.add(b.date);
    d.leave = [...set].sort(); persistState();
    sendJson(res, 200, { leave: d.leave, booked: allApps().filter((a) => a.doctorId === d.id && a.date === b.date && OPEN.includes(a.status)).length });
  });

  // ---- Lab reports
  const files = (p) => (p.reports = p.reports || []);
  route('POST', '/api/patient/reports', async (req, res, b, auth) => {
    if (!need(auth, 'patient', res)) return;
    const patient = db.patients.get(auth.id);
    if (!/^data:(application\/pdf|image\/png|image\/jpeg);base64,[A-Za-z0-9+\/=]+$/.test(b.data || '') || files(patient).length >= 10)
      return sendJson(res, 400, { error: 'Upload a PDF, PNG or JPG. Limit: 10 reports.' });
    files(patient).push({ id: uid('rep'), name: String(b.name).slice(0, 100), data: b.data, timestamp: now() });
    persistState(); sendJson(res, 201, {});
  });
  route('GET', '/api/patient/reports', async (req, res, b, auth) => {
    if (!need(auth, 'patient', res)) return;
    sendJson(res, 200, { reports: files(db.patients.get(auth.id)) });
  });

  // ---- Visit-only access (ownership is checked in server.js)
  const visit = (id) => { const s = db.sessions.get(id); return s && s.status === 'active' && now() < s.expiresAt ? s : null; };
  route('GET', '/api/session/:id/care', async (req, res, b, auth, p) => {
    const s = visit(p.id);
    if (!s) return sendJson(res, 403, { error: 'This access window has closed.' });
    const pt = db.patients.get(s.patientId), rxs = s.historyUnlocked ? pt.prescriptions : pt.prescriptions.slice(-5);
    const medicines = rxs.flatMap((r) => r.medicines.map((m, i) => ({ rxId: r.id, i, name: m.name, stopped: m.stopped }))).filter((m) => !m.stopped);
    addAudit(pt, { type: 'record_viewed', detail: `Dr. ${s.doctorName} viewed your medicines and lab reports.` });
    persistState(); sendJson(res, 200, { medicines, reports: files(pt) });
  });
  route('POST', '/api/session/:id/stop-medicine', async (req, res, b, auth, p) => {
    const s = visit(p.id);
    if (!s) return sendJson(res, 403, { error: 'This access window has closed.' });
    const pt = db.patients.get(s.patientId), m = pt.prescriptions.find((r) => r.id === b.rxId)?.medicines[b.i];
    if (!m) return sendJson(res, 404, { error: 'Medicine not found.' });
    m.stopped = true;
    addAudit(pt, { type: 'medicine_stopped', detail: `Dr. ${s.doctorName} marked ${m.name} as stopped.` });
    persistState(); sendJson(res, 200, {});
  });

  // a member signed in with their own account must not reach the rest of the family
  const manages = (auth) => { const me = db.patients.get(auth.id); return !me.guardianId || auth.via === me.guardianId; };
  // ---- Family profiles: each member is a separate record managed by the account holder
  route('GET', '/api/patient/family', async (req, res, b, auth) => {
    if (!need(auth, 'patient', res)) return;
    const me = db.patients.get(auth.id), root = me.guardianId || me.id;
    const members = [...db.patients.values()].filter((p) => (manages(auth) ? p.id === root || p.guardianId === root : p.id === me.id))
      .map((p) => ({ id: p.id, name: p.name, relation: p.relation || 'Account holder', current: p.id === me.id }));
    sendJson(res, 200, { members });
  });
  route('POST', '/api/patient/family', async (req, res, b, auth) => {
    if (!need(auth, 'patient', res)) return;
    const me = db.patients.get(auth.id), owner = db.patients.get(me.guardianId || me.id);
    const name = String(b.name || '').trim().slice(0, 80);
    if (!name) return sendJson(res, 400, { error: 'Enter the family member name.' });
    if (!manages(auth)) return sendJson(res, 403, { error: 'Only the account holder can add members.' });
    const email = String(b.email || '').trim(), password = String(b.password || '');
    if (email && (password.length < 4 || [...db.patients.values()].some((p) => (!p.guardianId || p.ownLogin) && p.email.toLowerCase() === email.toLowerCase())))
      return sendJson(res, 400, { error: 'Use a new email and a password of at least 4 characters.' });
    const id = uid('pat');
    db.patients.set(id, { id, guardianId: owner.id, relation: String(b.relation || 'Family').slice(0, 30), name, email: owner.email, mobile: owner.mobile,
      passwordHash: owner.passwordHash, ...(email && { email, ownLogin: true, passwordHash: hashPassword(password) }), createdAt: now(), prescriptions: [], auditLog: [], pendingRequests: [] });
    persistState(); sendJson(res, 201, { id });
  });
  route('POST', '/api/patient/family/:id/switch', async (req, res, b, auth, p) => {
    if (!need(auth, 'patient', res)) return;
    const me = db.patients.get(auth.id), root = me.guardianId || me.id, target = db.patients.get(p.id);
    if (!target || !manages(auth) || (target.id !== root && target.guardianId !== root)) return sendJson(res, 404, { error: 'Profile not found.' });
    const token = uid('tok');
    db.tokens.delete(auth.token);
    db.tokens.set(token, { role: 'patient', id: target.id, createdAt: now(), ...(target.id !== root && { via: root }) });
    persistState();
    sendJson(res, 200, { token, patient: { id: target.id, name: target.name, email: target.email, mobile: target.mobile } });
  });

  // ---- Admin charts and notice board
  route('GET', '/api/admin/charts', async (req, res, b, auth) => {
    if (!need(auth, 'admin', res)) return;
    const days = Array.from({ length: 14 }, (_, i) => new Date(now() - (13 - i) * 864e5).toISOString().slice(0, 10));
    const day = (t) => new Date(t).toISOString().slice(0, 10);
    const bookings = Object.fromEntries(days.map((d) => [d, 0])), signups = { ...bookings }, events = {};
    for (const a of allApps()) if (a.createdAt && bookings[day(a.createdAt)] !== undefined) bookings[day(a.createdAt)]++;
    for (const p of db.patients.values()) {
      if (!p.guardianId && signups[day(p.createdAt)] !== undefined) signups[day(p.createdAt)]++;
      for (const e of p.auditLog || []) events[e.type] = (events[e.type] || 0) + 1;
    }
    sendJson(res, 200, { days, bookings: days.map((d) => bookings[d]), signups: days.map((d) => signups[d]),
      events: Object.entries(events).sort((x, y) => y[1] - x[1]).slice(0, 6) });
  });
  route('POST', '/api/admin/notice', async (req, res, b, auth) => {
    if (!need(auth, 'admin', res)) return;
    db.admins.get(auth.id).notice = String(b.text || '').slice(0, 200);
    persistState(); sendJson(res, 200, {});
  });
  route('GET', '/api/notice', async (req, res, b, auth) => {
    if (!auth) return sendJson(res, 401, { error: 'Login required.' });
    sendJson(res, 200, { text: [...db.admins.values()].map((a) => a.notice).find(Boolean) || '' });
  });

  // ---- Family overview
  route('GET', '/api/patient/family/overview', async (req, res, b, auth) => {
    if (!need(auth, 'patient', res)) return;
    const me = db.patients.get(auth.id), root = me.guardianId || me.id;
    if (!manages(auth)) return sendJson(res, 200, { members: [] });
    const stamp = new Date(now() - 6e4).toLocaleDateString('en-CA') + 'T00:00';
    const members = [...db.patients.values()].filter((p) => p.id === root || p.guardianId === root).map((p) => {
      const next = apps(p).filter((a) => OPEN.includes(a.status) && `${a.date}T${a.time}` > stamp).sort((x, y) => `${x.date}${x.time}`.localeCompare(`${y.date}${y.time}`))[0];
      return { id: p.id, name: p.name, relation: p.relation || 'Account holder', isRoot: p.id === root, current: p.id === me.id,
        next: next ? `${next.date} ${next.time}, Dr. ${next.doctorName}` : '', prescriptions: p.prescriptions.length,
        medicines: p.prescriptions.flatMap((r) => r.medicines).filter((m) => !m.stopped).length, reports: (p.reports || []).length,
        allergies: p.profile?.allergies || '' };
    });
    sendJson(res, 200, { members });
  });
  route('POST', '/api/patient/family/:id/remove', async (req, res, b, auth, p) => {
    if (!need(auth, 'patient', res)) return;
    const me = db.patients.get(auth.id), root = me.guardianId || me.id, t = db.patients.get(p.id);
    if (!manages(auth) || !t || t.guardianId !== root || t.id === me.id) return sendJson(res, 404, { error: 'Cannot remove this profile.' });
    db.patients.delete(t.id);
    for (const [k, e] of db.tokens) if (e.id === t.id) db.tokens.delete(k);
    persistState(); sendJson(res, 200, {});
  });

  // ---- Admin tools
  route('GET', '/api/admin/users', async (req, res, b, auth) => {
    if (!need(auth, 'admin', res)) return;
    const patients = [...db.patients.values()].map((p) => ({ id: p.id, name: p.name, email: p.email, suspended: !!p.suspended, count: p.prescriptions.length }));
    const doctors = [...db.doctors.values()].map((d) => ({ id: d.id, name: d.name, email: d.email, hospital: d.hospital, suspended: !!d.suspended, approved: d.approved !== false }));
    sendJson(res, 200, { patients, doctors });
  });

  route('POST', '/api/admin/users/:role/:id/suspend', async (req, res, b, auth, p) => {
    if (!need(auth, 'admin', res)) return;
    const user = (p.role === 'doctor' ? db.doctors : p.role === 'patient' ? db.patients : new Map()).get(p.id);
    if (!user) return sendJson(res, 404, { error: 'User not found.' });
    user.suspended = !user.suspended;
    if (user.suspended) for (const [t, e] of db.tokens) if (e.id === user.id) db.tokens.delete(t);
    persistState();
    sendJson(res, 200, { suspended: user.suspended });
  });

  route('GET', '/api/admin/stats', async (req, res, b, auth) => {
    if (!need(auth, 'admin', res)) return;
    const a = allApps();
    const byStatus = {};
    a.forEach((x) => { byStatus[x.status] = (byStatus[x.status] || 0) + 1; });
    const perDoctor = {};
    a.forEach((x) => { perDoctor[x.doctorName] = (perDoctor[x.doctorName] || 0) + 1; });
    const top = Object.entries(perDoctor).sort((x, y) => y[1] - x[1]).slice(0, 5);
    sendJson(res, 200, { appointmentTotal: a.length, byStatus, topDoctors: top,
      suspended: [...db.patients.values(), ...db.doctors.values()].filter((u) => u.suspended).length });
  });

  route('GET', '/api/admin/audit-export', async (req, res, b, auth) => {
    if (!need(auth, 'admin', res)) return;
    const rows = [['time', 'patient', 'type', 'detail']];
    for (const p of db.patients.values()) for (const e of p.auditLog || [])
      rows.push([new Date(e.timestamp).toISOString(), p.name, e.type, e.detail]);
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    res.writeHead(200, { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="audit-log.csv"' });
    res.end(csv);
  });

  // ---- Availability & calendar slots
  const DEF = { days: [1, 2, 3, 4, 5], start: '09:00', end: '17:00', slot: 30 };
  const avail = (d) => ({ ...DEF, ...(d.availability || {}) });
  const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
  const pad = (n) => String(n).padStart(2, '0');
  function slotsFor(doc, date) {
    const a = avail(doc), dt = new Date(date + 'T00:00');
    if (isNaN(dt) || (doc.leave || []).includes(date) || !a.days.includes(dt.getDay())) return [];
    const taken = new Set(allApps().filter((x) => x.doctorId === doc.id && x.date === date && OPEN.includes(x.status)).map((x) => x.time));
    const out = [];
    for (let m = toMin(a.start); m + a.slot <= toMin(a.end); m += a.slot) {
      const t = `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
      if (new Date(`${date}T${t}`).getTime() > now()) out.push({ time: t, free: !taken.has(t) });
    }
    return out;
  }

  route('GET', '/api/doctors/:id/slots/:date', async (req, res, b, auth, p) => {
    if (!auth) return sendJson(res, 401, { error: 'Login required.' });
    const doc = db.doctors.get(p.id);
    if (!doc) return sendJson(res, 404, { error: 'Doctor not found.' });
    sendJson(res, 200, { slots: slotsFor(doc, p.date) });
  });

  route('GET', '/api/doctors/:id/month/:month', async (req, res, b, auth, p) => {
    if (!auth) return sendJson(res, 401, { error: 'Login required.' });
    const doc = db.doctors.get(p.id);
    if (!doc || !/^\d{4}-\d{2}$/.test(p.month)) return sendJson(res, 404, { error: 'Not found.' });
    const [y, m] = p.month.split('-').map(Number), days = {};
    for (let d = 1; d <= new Date(y, m, 0).getDate(); d++) {
      const key = `${y}-${pad(m)}-${pad(d)}`;
      days[key] = slotsFor(doc, key).filter((s) => s.free).length;
    }
    sendJson(res, 200, { days });
  });

  route('GET', '/api/doctor/availability', async (req, res, b, auth) => {
    if (!need(auth, 'doctor', res)) return;
    sendJson(res, 200, { availability: avail(db.doctors.get(auth.id)) });
  });

  route('POST', '/api/doctor/availability', async (req, res, b, auth) => {
    if (!need(auth, 'doctor', res)) return;
    const days = Array.isArray(b.days) ? b.days.map(Number).filter((d) => d >= 0 && d <= 6) : [];
    const slot = Number(b.slot);
    if (!days.length || ![15, 20, 30, 45, 60].includes(slot) || toMin(b.end) - toMin(b.start) < slot)
      return sendJson(res, 400, { error: 'Check your days, hours and slot length.' });
    db.doctors.get(auth.id).availability = { days, start: b.start, end: b.end, slot };
    persistState();
    sendJson(res, 200, { availability: avail(db.doctors.get(auth.id)) });
  });

  // ---- Doctor: extended history (vitals + past visits) once history is unlocked with the patient's code
  route('GET', '/api/session/:id/patient-extended', async (req, res, b, auth, p) => {
    const s = db.sessions.get(p.id);
    if (!s) return sendJson(res, 404, { error: 'Session not found.' });
    if (s.status !== 'active' || now() >= s.expiresAt) return sendJson(res, 403, { error: 'This access window has closed.' });
    if (!s.historyUnlocked) return sendJson(res, 403, { error: 'History is locked.' });
    const pt = db.patients.get(s.patientId);
    addAudit(pt, { type: 'history_viewed', doctorId: s.doctorId, doctorName: s.doctorName, sessionId: s.id,
      detail: `Dr. ${s.doctorName} viewed your vitals and appointment history.` });
    persistState();
    sendJson(res, 200, { vitals: vit(pt).slice(-30), types: VITALS,
      appointments: apps(pt).filter((a) => a.status === 'completed' || a.doctorId === s.doctorId) });
  });
};
