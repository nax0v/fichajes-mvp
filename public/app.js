let token = localStorage.getItem('prod_jwt');
let role = localStorage.getItem('prod_role');

const ROLE_LABELS = { employee: 'Empleado', manager: 'Encargado', admin: 'Administrador' };
const LEAVE_LABELS = { vacation: 'Vacaciones', personal: 'Asuntos propios / Bolsa', sick_leave: 'Baja médica' };
const STATUS_LABELS = { pending: 'Pendiente', approved: 'Aprobada', rejected: 'Rechazada' };

function translateRole(r) {
  return ROLE_LABELS[r] || r;
}

function fmtMins(m) {
  const sign = m < 0 ? '-' : '+';
  const abs = Math.abs(m);
  const h = Math.floor(abs / 60);
  const mins = String(abs % 60).padStart(2, '0');
  return sign + h + 'h ' + mins + 'm';
}

function switchTab(targetId) {
  if (role === 'employee' && (targetId === 'tabAdmin' || targetId === 'tabAudit' || targetId === 'tabDashboard')) return;
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
  const el = document.getElementById(targetId);
  if (el) el.classList.remove('hidden');
  document.querySelectorAll('.tab-btn').forEach(b => {
    const active = b.dataset.target === targetId;
    b.className = `tab-btn px-4 py-2 rounded-xl text-sm font-semibold ${active ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'}`;
  });
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}`, ...(opts.headers || {}) }
  });
  if (res.status === 401) logout();
  return res;
}

async function handleLogin(e) {
  e.preventDefault();
  const res = await fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: document.getElementById('loginEmail').value,
      password: document.getElementById('loginPass').value
    })
  });
  const data = await res.json();
  if (!res.ok) {
    const err = document.getElementById('loginErr');
    err.innerText = data.error;
    err.classList.remove('hidden');
    return;
  }
  token = data.token;
  role = data.user.role;
  localStorage.setItem('prod_jwt', token);
  localStorage.setItem('prod_role', role);
  boot();
}

function logout() {
  localStorage.removeItem('prod_jwt');
  localStorage.removeItem('prod_role');
  location.reload();
}

function mountManagerAdminUI() {
  if (role !== 'manager' && role !== 'admin') return;
  const headerActions = document.getElementById('headerActions');
  if (headerActions && !document.getElementById('btnExportCsv')) {
    headerActions.insertAdjacentHTML('afterbegin',
      `<button id="btnExportCsv" onclick="downloadCSV()" class="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl">Exportar CSV</button>`
    );
  }
  const navTabsBar = document.getElementById('navTabsBar');
  if (navTabsBar && !document.getElementById('navTabAdmin')) {
    navTabsBar.insertAdjacentHTML('beforeend',
      `<button id="navTabAdmin" onclick="switchTab('tabAdmin')" class="tab-btn px-4 py-2 rounded-xl text-sm font-semibold bg-white text-slate-600" data-target="tabAdmin">Gestión Plantilla y Turnos</button>
       <button id="navTabAudit" onclick="switchTab('tabAudit')" class="tab-btn px-4 py-2 rounded-xl text-sm font-semibold bg-white text-slate-600" data-target="tabAudit">Auditoría y Cómputos</button>`
    );
  }
  const adminForms = role === 'admin' ? `
    <form onsubmit="createUser(event)" class="bg-white p-5 rounded-2xl border space-y-3">
      <h3 class="font-bold text-sm uppercase text-slate-600">Alta de Nuevo Trabajador</h3>
      <div class="grid grid-cols-2 gap-2">
        <input id="newEmpCode" placeholder="Código (EMP-002)" required class="p-2.5 bg-slate-50 border rounded-xl text-sm" />
        <input id="newEmpName" placeholder="Nombre completo" required class="p-2.5 bg-slate-50 border rounded-xl text-sm" />
      </div>
      <div class="grid grid-cols-2 gap-2">
        <input id="newEmpEmail" type="email" placeholder="Email" required class="p-2.5 bg-slate-50 border rounded-xl text-sm" />
        <input id="newEmpPass" placeholder="Clave inicial (123456)" value="123456" required class="p-2.5 bg-slate-50 border rounded-xl text-sm" />
      </div>
      <div class="grid grid-cols-2 gap-2">
        <select id="newEmpRole" class="p-2.5 bg-slate-50 border rounded-xl text-sm">
          <option value="employee">Empleado</option>
          <option value="manager">Encargado</option>
          <option value="admin">Administrador</option>
        </select>
        <select id="newEmpLoc" class="p-2.5 bg-slate-50 border rounded-xl text-sm"></select>
      </div>
      <button type="submit" class="w-full py-2.5 bg-slate-900 text-white font-semibold rounded-xl text-sm">Crear Trabajador</button>
    </form>
    <form onsubmit="createLocation(event)" class="bg-white p-5 rounded-2xl border flex gap-2">
      <input id="newLocName" placeholder="Nuevo centro de trabajo" required class="flex-1 p-2.5 bg-slate-50 border rounded-xl text-sm" />
      <button type="submit" class="px-4 py-2.5 bg-slate-900 text-white font-semibold rounded-xl text-sm">Añadir Centro</button>
    </form>
    <form onsubmit="createHoliday(event)" class="bg-white p-5 rounded-2xl border flex gap-2">
      <input id="newHolDate" type="date" required class="p-2.5 bg-slate-50 border rounded-xl text-sm" />
      <input id="newHolName" placeholder="Nombre festivo" required class="flex-1 p-2.5 bg-slate-50 border rounded-xl text-sm" />
      <button type="submit" class="px-4 py-2.5 bg-slate-900 text-white font-semibold rounded-xl text-sm">Añadir Festivo</button>
    </form>` : '';

  const restrictedContainer = document.getElementById('restrictedPanelsContainer');
  if (restrictedContainer && !document.getElementById('tabAdmin')) {
    restrictedContainer.insertAdjacentHTML('beforeend', `
      <div id="tabAdmin" class="tab-panel hidden grid md:grid-cols-2 gap-6">
        <form onsubmit="assignShift(event)" class="bg-white p-5 rounded-2xl border space-y-3">
          <h3 class="font-bold text-sm uppercase text-slate-600">Asignar Turno Móvil</h3>
          <select id="shiftUserSelect" class="w-full p-2.5 bg-slate-50 border rounded-xl text-sm"></select>
          <select id="shiftLocSelect" class="w-full p-2.5 bg-slate-50 border rounded-xl text-sm"></select>
          <div class="grid grid-cols-2 gap-2">
            <input id="shiftDate" type="date" required class="p-2.5 bg-slate-50 border rounded-xl text-sm" />
            <input id="shiftMins" type="number" value="480" required class="p-2.5 bg-slate-50 border rounded-xl text-sm" />
          </div>
          <button type="submit" class="w-full py-2.5 bg-sky-600 text-white font-semibold rounded-xl text-sm">Guardar Turno</button>
        </form>
        ${adminForms}
      </div>
      <div id="tabAudit" class="tab-panel hidden grid md:grid-cols-2 gap-6">
        <div class="bg-white p-5 rounded-2xl border space-y-3">
          <h3 class="font-bold text-sm uppercase text-slate-600">Cómputo Diario</h3>
          <div id="auditSummaries" class="space-y-2 text-xs"></div>
        </div>
        <div class="bg-white p-5 rounded-2xl border space-y-3">
          <h3 class="font-bold text-sm uppercase text-slate-600">Registro Inmutable (Auditoría)</h3>
          <div id="auditLogs" class="space-y-2 text-xs"></div>
        </div>
      </div>`
    );
  }
}

async function boot() {
  if (!token) return;
  document.getElementById('loginView').classList.add('hidden');
  document.getElementById('mainView').classList.remove('hidden');
  mountManagerAdminUI();
  await refresh();
}

async function refresh() {
  const res = await api('/api/state');
  if (!res.ok) return;
  const data = await res.json();
  document.getElementById('roleTag').innerText = `ROL: ${translateRole(data.user.role)}`;
  document.getElementById('userNameTitle').innerText = data.user.fullName;
  document.getElementById('myHourBank').innerText = fmtMins(data.user.hourBankBalanceMinutes);
  document.getElementById('myVacations').innerText = `${data.user.vacationDaysBalance} días`;
  ['clockLocationSelect', 'shiftLocSelect', 'newEmpLoc'].forEach(function(id) {
    const el = document.getElementById(id);
    if (!el) return;
    const prev = el.value;
    el.innerHTML = '';
    data.locations.forEach(l => el.add(new Option(l.name, l.id)));
    if (prev) el.value = prev;
    else if (data.user.defaultLocationId) el.value = data.user.defaultLocationId;
  });
  const empSel = document.getElementById('shiftUserSelect');
  if (empSel && data.employees.length) {
    empSel.innerHTML = '';
    data.employees.forEach(e => empSel.add(new Option(`${e.employeeCode} - ${e.fullName} (${translateRole(e.role)})`, e.id)));
  }
  const myLogs = data.myLogs || data.logs || [];
  const isClockedIn = myLogs[0]?.eventType === 'clock_in';
  document.getElementById('clockLocationSelect').disabled = isClockedIn;
  document.getElementById('clockActionContainer').innerHTML = isClockedIn
    ? `<button onclick="doClock('clock_out')" class="w-full py-6 bg-rose-600 hover:bg-rose-700 text-white rounded-2xl font-bold text-xl shadow">FICHAR SALIDA</button>`
    : `<button onclick="doClock('clock_in')" class="w-full py-6 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-bold text-xl shadow">FICHAR ENTRADA</button>`;
  document.getElementById('myShiftsList').innerHTML = data.myUpcomingShifts.length === 0
    ? '<p class="text-slate-500 text-xs">No tienes turnos asignados.</p>'
    : data.myUpcomingShifts.map(s => `<div class="p-3 bg-slate-50 rounded-xl border flex justify-between"><span><strong>${s.dateStr}</strong> — ${s.location.name}</span><span>${Math.round(s.plannedMins / 60)}h</span></div>`).join('');
  document.getElementById('myLogsReadOnlyList').innerHTML = myLogs.length === 0
    ? '<p class="text-slate-500">Sin fichajes registrados.</p>'
    : myLogs.map(l => `<div class="p-3 rounded-xl border bg-slate-50 flex justify-between"><span><strong>${l.eventType === 'clock_in' ? '🟢 ENTRADA' : '🔴 SALIDA'}</strong> — ${l.location.name}</span><span>${new Date(l.serverTimestamp).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span></div>`).join('');
  document.getElementById('leavesList').innerHTML = data.leaves
    .map(function (lv) {
      var labelType = LEAVE_LABELS[lv.type] || lv.type;
      var labelStatus = STATUS_LABELS[lv.status] || lv.status;
      var actionBtns =
        role !== 'employee' && lv.status === 'pending'
          ? '<div class="flex gap-1">' +
            '<button onclick="decideLeave(\'' + lv.id + '\',\'approved\')" class="px-2 py-1 bg-emerald-600 text-white rounded text-xs">Aprobar</button>' +
            '<button onclick="decideLeave(\'' + lv.id + '\',\'rejected\')" class="px-2 py-1 bg-rose-600 text-white rounded text-xs">Denegar</button>' +
            '</div>'
          : '';
      return (
        '<div class="p-3 bg-slate-50 rounded-xl border flex justify-between items-center">' +
        '<div>' +
        '<p class="font-semibold text-xs">' + lv.user.fullName + ' (' + labelType + ')</p>' +
        '<p class="text-xs text-slate-500">' + lv.startDate + ' → ' + lv.endDate + ' (' + lv.daysCount + 'd) — <strong>' + labelStatus + '</strong></p>' +
        '</div>' +
        actionBtns +
        '</div>'
      );
    })
    .join('');

  if (role === 'manager' || role === 'admin') {
    const auditSummariesEl = document.getElementById('auditSummaries');
    if (auditSummariesEl) {
      auditSummariesEl.innerHTML = data.summaries.map(s => `<div class="p-2.5 bg-slate-50 rounded-xl border"><strong>${s.user.fullName} (${s.workDate})</strong>: Trab ${s.workedMinutes}m | Noc ${s.nightMinutes}m | Fest ${s.holidayMinutes}m | Bolsa ${fmtMins(s.balanceDeltaMinutes)}</div>`).join('');
    }
    const auditLogsEl = document.getElementById('auditLogs');
    if (auditLogsEl) {
      auditLogsEl.innerHTML = data.logs.map(l => `<div class="p-2.5 rounded-xl border ${l.isUnscheduled ? 'bg-amber-50 border-amber-300' : 'bg-slate-50'}"><div class="flex justify-between font-semibold"><span>${l.eventType === 'clock_in' ? '🟢' : '🔴'} ${l.user.fullName} (${l.location.name})</span><span>${new Date(l.serverTimestamp).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span></div>${l.audits.map(a => `<p class="text-slate-500">✏️ ${a.modifiedByEmail}: "${a.reason}"</p>`).join('')}<button onclick="correctLog('${l.id}')" class="underline text-slate-700 mt-1">Corregir (Auditar)</button></div>`).join('');
    }
  }
}

async function doClock(action) {
  const res = await api('/api/clock', { method: 'POST', body: JSON.stringify({ locationId: document.getElementById('clockLocationSelect').value, action }) });
  const data = await res.json();
  const box = document.getElementById('clockMsg');
  box.className = `p-3 rounded-xl text-xs font-medium ${res.ok ? 'bg-emerald-100 text-emerald-900' : 'bg-red-100 text-red-900'}`;
  box.innerText = res.ok ? 'Fichaje registrado.' : data.error;
  box.classList.remove('hidden');
  refresh();
}

async function submitLeave(e) {
  e.preventDefault();
  await api('/api/leaves', { method: 'POST', body: JSON.stringify({type: document.getElementById('leaveType').value, startDate: document.getElementById('leaveStart').value, endDate: document.getElementById('leaveEnd').value, daysCount: document.getElementById('leaveDays').value }) });
  refresh();
}

async function decideLeave(id, status) { await api(`/api/admin/leaves/${id}`, { method: 'PATCH', body: JSON.stringify({status }) }); refresh(); }
async function assignShift(e) { e.preventDefault(); await api('/api/admin/shifts', { method: 'POST', body: JSON.stringify({userId: document.getElementById('shiftUserSelect').value, locationId: document.getElementById('shiftLocSelect').value, dateStr: document.getElementById('shiftDate').value, plannedMins: document.getElementById('shiftMins').value }) }); alert('Turno guardado'); refresh(); }
async function createUser(e) { e.preventDefault(); const res = await api('/api/admin/users', { method: 'POST', body: JSON.stringify({employeeCode: document.getElementById('newEmpCode').value, fullName: document.getElementById('newEmpName').value, email: document.getElementById('newEmpEmail').value, password: document.getElementById('newEmpPass').value, role: document.getElementById('newEmpRole').value, defaultLocationId: document.getElementById('newEmpLoc').value }) }); if (!res.ok) return alert((await res.json()).error); alert('Trabajador creado'); e.target.reset(); refresh(); }
async function createLocation(e) { e.preventDefault(); await api('/api/admin/locations', { method: 'POST', body: JSON.stringify({name: document.getElementById('newLocName').value }) }); e.target.reset(); refresh(); }
async function createHoliday(e) { e.preventDefault(); await api('/api/admin/holidays', { method: 'POST', body: JSON.stringify({holidayDate: document.getElementById('newHolDate').value, name: document.getElementById('newHolName').value }) }); e.target.reset(); alert('Festivo añadido'); }
async function correctLog(timeLogId) { const reason = prompt('Motivo obligatorio:'); if (!reason) return; const t = prompt('Nueva fecha/hora (YYYY-MM-DDTHH:MM):'); if (!t) return; const res = await api('/api/admin/correct', { method: 'POST', body: JSON.stringify({timeLogId, newTimestamp: new Date(t).toISOString(), reason }) }); if (!res.ok) alert((await res.json()).error); refresh(); }
function downloadCSV() { window.location.href = `/api/admin/export-csv?token=${encodeURIComponent(token)}`; }

if (token) boot();
