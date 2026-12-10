// Módulo independiente: Dashboard Ejecutivo, Ficha Personal y Documentos (Fotos/PDF)
(function initHRModule() {
  const CAT_LABELS = {
    contract: 'Contrato Laboral',
    medical: 'Reconocimiento Médico',
    prl: 'Formación PRL / Carnet',
    id_card: 'DNI / NIE / Permiso',
    other: 'Otro Documento'
  };

  let currentEmployeeId = null;

  // Inyecta la pestaña "Dashboard Ejecutivo" solo para Encargado y Administrador
  function injectDashboardTab() {
    if (role !== 'manager' && role !== 'admin') return;
    const navBar = document.getElementById('navTabsBar');
    const container = document.getElementById('restrictedPanelsContainer');
    if (!navBar || !container || document.getElementById('navDashboard')) return;

    navBar.insertAdjacentHTML(
      'afterbegin',
      `<button id="navDashboard" onclick="openDashboardTab()" class="tab-btn px-4 py-2 rounded-xl text-sm font-semibold bg-white text-slate-600" data-target="tabDashboard">Dashboard Ejecutivo</button>`
    );

    container.insertAdjacentHTML(
      'afterbegin',
      `<div id="tabDashboard" class="tab-panel hidden space-y-6">
        <!-- KPIs en Tiempo Real -->
        <div class="grid grid-cols-2 md:grid-cols-5 gap-3" id="hrKpiCards"></div>

        <!-- Alertas Documentales (<= 30 días) + Estado en Vivo -->
        <div class="grid md:grid-cols-2 gap-6">
          <div class="bg-white p-5 rounded-2xl border space-y-3">
            <div class="flex justify-between items-center">
              <h3 class="font-bold text-sm uppercase text-rose-700">⚠️ Alertas Documentales (≤ 30 días)</h3>
              <button onclick="loadDashboardData()" class="text-xs text-slate-500 underline">Actualizar</button>
            </div>
            <div id="hrDocAlertsList" class="space-y-2 text-xs"></div>
          </div>

          <div class="bg-white p-5 rounded-2xl border space-y-3">
            <h3 class="font-bold text-sm uppercase text-emerald-700">🟢 Trabajando Ahora Mismo</h3>
            <div id="hrWorkingNowList" class="space-y-2 text-xs"></div>
          </div>
        </div>

        <!-- Ausentes Hoy + Pendientes de Fichar -->
        <div class="grid md:grid-cols-2 gap-6">
          <div class="bg-white p-5 rounded-2xl border space-y-3">
            <h3 class="font-bold text-sm uppercase text-sky-700">🏖️ De Vacaciones / Baja Hoy</h3>
            <div id="hrOnLeaveList" class="space-y-2 text-xs"></div>
          </div>
          <div class="bg-white p-5 rounded-2xl border space-y-3">
            <h3 class="font-bold text-sm uppercase text-amber-700">⏳ Con Turno Hoy (Sin Fichar Entrada)</h3>
            <div id="hrPendingClockList" class="space-y-2 text-xs"></div>
          </div>
        </div>

        <!-- Ficha Personal del Empleado y Gestión de Fotos / PDF -->
        <div class="bg-white p-6 rounded-2xl border space-y-5">
          <div class="flex flex-wrap justify-between items-center gap-3 border-b pb-4">
            <div>
              <h3 class="font-bold text-base text-slate-900">Ficha Personal y Documentación del Trabajador</h3>
              <p class="text-xs text-slate-500">Consulta o edita datos de contrato y sube fotos (JPG/PNG) o PDFs (máx. 5 MB)</p>
            </div>
            <select id="hrEmployeeSelector" onchange="loadEmployeeFile(this.value)" class="p-2.5 bg-slate-50 border rounded-xl text-sm font-medium min-w-[260px]"></select>
          </div>

          <div id="hrEmployeeDetailArea" class="hidden grid md:grid-cols-2 gap-6">
            <!-- Formulario Datos Personales -->
            <form onsubmit="saveEmployeeFile(event)" class="space-y-3 bg-slate-50 p-4 rounded-2xl border">
              <h4 class="font-bold text-xs uppercase text-slate-600">Datos Personales y Contrato</h4>
              <div class="grid grid-cols-2 gap-2">
                <div>
                  <label class="block text-[11px] font-semibold text-slate-500">DNI / NIE</label>
                  <input id="empDni" placeholder="12345678A" class="w-full p-2 bg-white border rounded-xl text-sm" />
                </div>
                <div>
                  <label class="block text-[11px] font-semibold text-slate-500">Teléfono</label>
                  <input id="empPhone" placeholder="600 000 000" class="w-full p-2 bg-white border rounded-xl text-sm" />
                </div>
              </div>
              <div class="grid grid-cols-2 gap-2">
                <div>
                  <label class="block text-[11px] font-semibold text-slate-500">Puesto / Categoría</label>
                  <input id="empJobTitle" placeholder="Operario / Oficial" class="w-full p-2 bg-white border rounded-xl text-sm" />
                </div>
                <div>
                  <label class="block text-[11px] font-semibold text-slate-500">Tipo de Contrato</label>
                  <select id="empContractType" class="w-full p-2 bg-white border rounded-xl text-sm">
                    <option value="">Sin especificar</option>
                    <option value="Indefinido">Indefinido</option>
                    <option value="Temporal">Temporal</option>
                    <option value="Fijo Discontinuo">Fijo Discontinuo</option>
                    <option value="Formación / Prácticas">Formación / Prácticas</option>
                  </select>
                </div>
              </div>
              <div class="grid grid-cols-2 gap-2">
                <div>
                  <label class="block text-[11px] font-semibold text-slate-500">Fecha de Alta</label>
                  <input id="empHireDate" type="date" class="w-full p-2 bg-white border rounded-xl text-sm" />
                </div>
                <div>
                  <label class="block text-[11px] font-semibold text-slate-500">Saldo Vacaciones (días)</label>
                  <input id="empVacBalance" type="number" step="0.5" class="w-full p-2 bg-white border rounded-xl text-sm" />
                </div>
              </div>
              <button type="submit" class="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-xl text-xs">
                Guardar Ficha Personal
              </button>
            </form>

            <!-- Subida y Listado de Documentos (Fotos / PDF) -->
            <div class="space-y-4">
              <form onsubmit="uploadEmployeeDoc(event)" class="space-y-3 bg-slate-50 p-4 rounded-2xl border">
                <h4 class="font-bold text-xs uppercase text-slate-600">Subir Foto o PDF Documental</h4>
                <div class="grid grid-cols-2 gap-2">
                  <input id="docTitle" placeholder="Título (ej. Rec. Médico 2026)" required class="p-2 bg-white border rounded-xl text-xs" />
                  <select id="docCategory" class="p-2 bg-white border rounded-xl text-xs">
                    <option value="medical">Reconocimiento Médico</option>
                    <option value="prl">Formación PRL / Carnet</option>
                    <option value="contract">Contrato Laboral</option>
                    <option value="id_card">DNI / NIE / Permiso</option>
                    <option value="other">Otro Documento</option>
                  </select>
                </div>
                <div class="grid grid-cols-2 gap-2 items-center">
                  <div>
                    <label class="block text-[10px] font-semibold text-slate-500">Caducidad (opcional, alerta 30d)</label>
                    <input id="docExpDate" type="date" class="w-full p-2 bg-white border rounded-xl text-xs" />
                  </div>
                  <div>
                    <label class="block text-[10px] font-semibold text-slate-500">Archivo (PDF, JPG, PNG)</label>
                    <input id="docFileInput" type="file" accept=".pdf,image/jpeg,image/png,image/webp" required class="w-full text-xs" />
                  </div>
                </div>
                <button id="btnUploadDoc" type="submit" class="w-full py-2.5 bg-sky-600 hover:bg-sky-700 text-white font-semibold rounded-xl text-xs">
                  Adjuntar Documento
                </button>
              </form>

              <div class="space-y-2">
                <h4 class="font-bold text-xs uppercase text-slate-600">Documentos Archivados</h4>
                <div id="empDocumentsList" class="space-y-2 text-xs"></div>
              </div>
            </div>
          </div>
        </div>
      </div>`
    );
  }

  window.openDashboardTab = async function () {
    switchTab('tabDashboard');
    await loadDashboardData();
  };

  window.loadDashboardData = async function () {
    const [dashRes, stateRes] = await Promise.all([api('/api/hr/dashboard'), api('/api/state')]);
    if (!dashRes.ok || !stateRes.ok) return;
    const dash = await dashRes.json();
    const state = await stateRes.json();

    // Render KPIs
    document.getElementById('hrKpiCards').innerHTML = `
      <div class="bg-white p-4 rounded-2xl border text-center">
        <p class="text-xs text-slate-500">Plantilla Activa</p>
        <p class="text-2xl font-bold text-slate-900">${dash.kpis.totalActive}</p>
      </div>
      <div class="bg-emerald-50 p-4 rounded-2xl border border-emerald-200 text-center">
        <p class="text-xs text-emerald-700 font-semibold">Trabajando Ahora</p>
        <p class="text-2xl font-bold text-emerald-700">${dash.kpis.workingCount}</p>
      </div>
      <div class="bg-sky-50 p-4 rounded-2xl border border-sky-200 text-center">
        <p class="text-xs text-sky-700 font-semibold">Vacaciones / Baja</p>
        <p class="text-2xl font-bold text-sky-700">${dash.kpis.onLeaveCount}</p>
      </div>
      <div class="bg-amber-50 p-4 rounded-2xl border border-amber-200 text-center">
        <p class="text-xs text-amber-700 font-semibold">Pendientes Fichar</p>
        <p class="text-2xl font-bold text-amber-700">${dash.kpis.pendingCount}</p>
      </div>
      <div class="bg-rose-50 p-4 rounded-2xl border border-rose-200 text-center col-span-2 md:col-span-1">
        <p class="text-xs text-rose-700 font-semibold">Alertas Doc. (≤30d)</p>
        <p class="text-2xl font-bold text-rose-700">${dash.kpis.docAlertsCount}</p>
      </div>
    `;

    // Alertas documentales
    document.getElementById('hrDocAlertsList').innerHTML =
      dash.expiringDocs.length === 0
        ? '<p class="text-slate-500">Sin documentos caducados ni próximos a vencer en 30 días.</p>'
        : dash.expiringDocs
            .map(
              (d) => `
                <div class="p-2.5 bg-rose-50/70 rounded-xl border border-rose-200 flex justify-between items-center gap-2">
                  <div>
                    <p class="font-bold text-slate-800">${d.user.fullName} — ${d.title}</p>
                    <p class="text-[11px] text-rose-700 font-medium">
                      ${d.isExpired ? 'CADUCADO el ' + d.expirationDate : 'Caduca el ' + d.expirationDate + ' (en ' + d.daysLeft + ' días)'}
                    </p>
                  </div>
                  <button onclick="loadEmployeeFile('${d.userId}')" class="px-2.5 py-1 bg-slate-900 text-white rounded-lg text-[11px] font-semibold">
                    Ver Ficha
                  </button>
                </div>`
            )
            .join('');

    // Trabajando ahora
    document.getElementById('hrWorkingNowList').innerHTML =
      dash.workingNow.length === 0
        ? '<p class="text-slate-500">Ningún trabajador en jornada activa ahora mismo.</p>'
        : dash.workingNow
            .map(
              (w) => `
                <div class="p-2.5 bg-slate-50 rounded-xl border flex justify-between items-center">
                  <div>
                    <p class="font-bold text-slate-800">${w.fullName} <span class="font-normal text-slate-500">(${w.jobTitle || 'Empleado'})</span></p>
                    <p class="text-[11px] text-slate-600">Centro: <strong>${w.locationName}</strong> ${w.isUnscheduled ? '⚠️ Fuera de turno' : ''}</p>
                  </div>
                  <span class="text-[11px] font-semibold text-emerald-700">
                    Desde ${new Date(w.since).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>`
            )
            .join('');

    // Ausentes hoy
    document.getElementById('hrOnLeaveList').innerHTML =
      dash.onLeaveToday.length === 0
        ? '<p class="text-slate-500">Nadie de vacaciones o baja hoy.</p>'
        : dash.onLeaveToday
            .map((o) => '<div class="p-2 bg-slate-50 rounded-xl border flex justify-between"><span><strong>' + o.fullName + '</strong></span><span>Hasta ' + o.endDate + '</span></div>')
            .join('');

    // Pendientes de fichar
    document.getElementById('hrPendingClockList').innerHTML =
      dash.pendingClockIn.length === 0
        ? '<p class="text-slate-500">Todos los turnos planificados hoy han fichado.</p>'
        : dash.pendingClockIn
            .map(function (p) {
              return (
                '<div class="p-2 bg-slate-50 rounded-xl border flex justify-between"><span><strong>' +
                p.fullName +
                '</strong></span><span>' +
                p.locationName +
                '</span></div>'
              );
            })
            .join('');

    // Selector de empleados para Ficha Personal
    const sel = document.getElementById('hrEmployeeSelector');
    if (sel && state.employees) {
      const prev = sel.value || currentEmployeeId;
      sel.innerHTML = '<option value="">-- Selecciona un trabajador para ver su ficha --</option>';
      state.employees.forEach((e) => sel.add(new Option(`${e.employeeCode} - ${e.fullName}`, e.id)));
      if (prev) {
        sel.value = prev;
        await loadEmployeeFile(prev);
      }
    }
  };

  window.loadEmployeeFile = async function (empId) {
    if (!empId) {
      document.getElementById('hrEmployeeDetailArea').classList.add('hidden');
      return;
    }
    currentEmployeeId = empId;
    const sel = document.getElementById('hrEmployeeSelector');
    if (sel) sel.value = empId;
    const res = await api('/api/hr/employees/' + empId);
    if (!res.ok) return;
    const emp = await res.json();
    document.getElementById('hrEmployeeDetailArea').classList.remove('hidden');
    document.getElementById('empDni').value = emp.dni || '';
    document.getElementById('empPhone').value = emp.phone || '';
    document.getElementById('empJobTitle').value = emp.jobTitle || '';
    document.getElementById('empContractType').value = emp.contractType || '';
    document.getElementById('empHireDate').value = emp.hireDate || '';
    document.getElementById('empVacBalance').value = emp.vacationDaysBalance ?? 22;

    const docsList = document.getElementById('empDocumentsList');
    docsList.innerHTML =
      emp.documents.length === 0
        ? '<p class="text-slate-500">Este trabajador aún no tiene documentos adjuntos.</p>'
        : emp.documents
            .map(function (d) {
              var catName = CAT_LABELS[d.category] || d.category;
              var expText = d.expirationDate ? 'Caduca: ' + d.expirationDate : 'Sin caducidad';
              var fileText = d.fileName ? ' • ' + d.fileName : '';
              var viewBtn = d.fileName
                ? '<a href="/api/hr/documents/' + d.id + '/file?token=' + encodeURIComponent(token) + '" target="_blank" class="px-2.5 py-1 bg-sky-600 text-white rounded-lg font-semibold">Ver / Descargar</a>'
                : '';
              return (
                '<div class="p-2.5 bg-white rounded-xl border flex justify-between items-center gap-2">' +
                '<div>' +
                '<p class="font-bold text-slate-800">' + d.title + ' <span class="font-normal text-slate-500">(' + catName + ')</span></p>' +
                '<p class="text-[11px] text-slate-500">' + expText + fileText + '</p>' +
                '</div>' +
                '<div class="flex gap-1.5">' +
                viewBtn +
                '<button onclick="deleteEmployeeDoc(\'' + d.id + '\')" class="px-2 py-1 bg-rose-100 text-rose-700 rounded-lg font-semibold">Borrar</button>' +
                '</div>' +
                '</div>'
              );
            })
            .join('');
  };

  window.saveEmployeeFile = async function (e) {
    e.preventDefault();
    if (!currentEmployeeId) return;
    const res = await api('/api/hr/employees/' + currentEmployeeId, {
      method: 'PATCH',
      body: JSON.stringify({
        dni: document.getElementById('empDni').value,
        phone: document.getElementById('empPhone').value,
        jobTitle: document.getElementById('empJobTitle').value,
        contractType: document.getElementById('empContractType').value,
        hireDate: document.getElementById('empHireDate').value,
        vacationDaysBalance: document.getElementById('empVacBalance').value,
      }),
    });
    if (res.ok) alert('Ficha personal actualizada correctamente.');
  };

  window.uploadEmployeeDoc = async function (e) {
    e.preventDefault();
    if (!currentEmployeeId) return;
    const fileInput = document.getElementById('docFileInput');
    const file = fileInput.files[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      return alert('El archivo supera el límite máximo permitido de 5 MB.');
    }

    const btn = document.getElementById('btnUploadDoc');
    btn.disabled = true;
    btn.innerText = 'Subiendo archivo...';

    const reader = new FileReader();
    reader.onload = async function () {
      try {
        const res = await api('/api/hr/employees/' + currentEmployeeId + '/documents', {
          method: 'POST',
          body: JSON.stringify({
            title: document.getElementById('docTitle').value,
            category: document.getElementById('docCategory').value,
            expirationDate: document.getElementById('docExpDate').value,
            fileName: file.name,
            mimeType: file.type,
            fileBase64: reader.result,
          }),
        });
        if (!res.ok) {
          const err = await res.json();
          alert(err.error || 'Error al subir el documento');
        } else {
          e.target.reset();
          await loadEmployeeFile(currentEmployeeId);
          await loadDashboardData();
        }
      } finally {
        btn.disabled = false;
        btn.innerText = 'Adjuntar Documento';
      }
    };
    reader.readAsDataURL(file);
  };

  window.deleteEmployeeDoc = async function (docId) {
    if (!confirm('¿Eliminar este documento de la ficha del empleado?')) return;
    await api('/api/hr/documents/' + docId, { method: 'DELETE' });
    await loadEmployeeFile(currentEmployeeId);
    await loadDashboardData();
  };

  const originalBoot = window.boot;
  window.boot = async function () {
    await originalBoot();
    injectDashboardTab();
    if (role === 'manager' || role === 'admin') {
      openDashboardTab();
    }
  };

  if (token && (role === 'manager' || role === 'admin')) {
    setTimeout(function () {
      injectDashboardTab();
      openDashboardTab();
    }, 300);
  }
})();
