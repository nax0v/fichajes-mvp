// Módulo independiente: Dashboard Ejecutivo, CRUD Ficha Personal y CRUD Gestión de Empleados
(function initHRModule() {
  const CAT_LABELS = {
    contract: 'Contrato Laboral',
    medical: 'Reconocimiento Médico',
    prl: 'Formación PRL / Carnet',
    id_card: 'DNI / NIE / Permiso',
    other: 'Otro Documento'
  };

  const ROLE_MAP = {
    employee: 'Empleado',
    manager: 'Encargado',
    admin: 'Administrador'
  };

  let currentEmployeeId = null;
  let employeesCache = [];
  let locationsCache = [];
  let currentDashboardData = null;

  function esc(val) {
    if (val === null || val === undefined) return '';
    return String(val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showHrToast(msg, type = 'info') {
    const el = document.getElementById('hrFeedbackBanner');
    if (!el) return;
    const styles = {
      success: 'bg-emerald-50 border-emerald-200 text-emerald-900',
      error: 'bg-rose-50 border-rose-200 text-rose-900',
      info: 'bg-sky-50 border-sky-200 text-sky-900'
    };
    el.className = `p-3 rounded-2xl border text-xs font-medium flex justify-between items-center ${styles[type] || styles.info}`;
    el.innerHTML = `<span>${esc(msg)}</span><button type="button" onclick="this.parentElement.classList.add('hidden')" class="font-bold ml-3">✕</button>`;
    el.classList.remove('hidden');
  }

  function formatMinsLabel(mins) {
    const n = Number(mins || 0);
    const sign = n < 0 ? '-' : '+';
    const abs = Math.abs(n);
    const h = Math.floor(abs / 60);
    const m = String(abs % 60).padStart(2, '0');
    return `${sign}${h}h ${m}m`;
  }

  function injectDashboardTab() {
    if (role !== 'manager' && role !== 'admin') return;
    const navBar = document.getElementById('navTabsBar');
    const container = document.getElementById('restrictedPanelsContainer');
    if (!navBar || !container || document.getElementById('navDashboard')) return;

    navBar.insertAdjacentHTML(
      'afterbegin',
      `<button id="navDashboard" type="button" onclick="openDashboardTab()" class="tab-btn px-4 py-2 rounded-xl text-sm font-semibold bg-white text-slate-600" data-target="tabDashboard">Dashboard Ejecutivo</button>`
    );

    container.insertAdjacentHTML(
      'afterbegin',
      `<div id="tabDashboard" class="tab-panel hidden space-y-6">
        <div id="hrFeedbackBanner" class="hidden"></div>

        <!-- KPIs en Tiempo Real -->
        <div class="grid grid-cols-2 md:grid-cols-5 gap-3" id="hrKpiCards"></div>

        <!-- Alertas Documentales (<= 30 días) + Estado en Vivo -->
        <div class="grid md:grid-cols-2 gap-6">
          <div class="bg-white p-5 rounded-2xl border space-y-3">
            <div class="flex justify-between items-center">
              <h3 class="font-bold text-sm uppercase text-rose-700">⚠️ Alertas Documentales (≤ 30 días)</h3>
              <button type="button" onclick="loadDashboardData()" class="text-xs text-slate-500 underline">Actualizar</button>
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

        <!-- CRUD 1: Ficha Personal del Trabajador y Documentos (Fotos / PDF) -->
        <div id="hrFichaCrudSection" class="bg-white p-6 rounded-2xl border space-y-5">
          <div class="flex flex-wrap justify-between items-center gap-3 border-b pb-4">
            <div>
              <span class="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">CRUD Ficha Personal</span>
              <h3 class="font-bold text-base text-slate-900 mt-1">Ficha Personal y Documentación del Trabajador</h3>
              <p class="text-xs text-slate-500">Crea, consulta, actualiza o limpia fichas personales y gestiona fotos (JPG/PNG/WEBP) o PDFs (máx. 5 MB)</p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <select id="hrEmployeeSelector" onchange="loadEmployeeFile(this.value)" class="p-2.5 bg-slate-50 border rounded-xl text-sm font-medium min-w-[260px]"></select>
              <button type="button" onclick="openNewFichaFromSelector()" class="px-3 py-2.5 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs font-semibold">
                + Nueva Ficha
              </button>
            </div>
          </div>

          <div id="hrEmployeeDetailArea" class="hidden space-y-5">
            <!-- Cabecera Resumen de Ficha -->
            <div id="hrFichaSummaryCard" class="p-4 bg-slate-900 text-white rounded-2xl flex flex-wrap justify-between items-center gap-4"></div>

            <div class="grid md:grid-cols-2 gap-6">
              <!-- Formulario Crear / Actualizar Ficha Personal -->
              <form id="hrFichaForm" onsubmit="saveEmployeeFile(event)" class="space-y-3 bg-slate-50 p-4 rounded-2xl border">
                <div class="flex justify-between items-center">
                  <h4 id="hrFichaFormTitle" class="font-bold text-xs uppercase text-slate-700">Datos Personales y Contrato</h4>
                  <span id="hrFichaModeBadge" class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800">EDITAR</span>
                </div>

                <div id="hrFichaCreateFields" class="hidden space-y-2 p-3 bg-sky-50/70 border border-sky-200 rounded-xl">
                  <p class="text-[11px] font-semibold text-sky-900">Alta rápida de trabajador para nueva ficha:</p>
                  <div class="grid grid-cols-2 gap-2">
                    <input id="fichaNewCode" placeholder="Código (EMP-050)" class="p-2 bg-white border rounded-xl text-xs" />
                    <input id="fichaNewName" placeholder="Nombre y apellidos" class="p-2 bg-white border rounded-xl text-xs" />
                  </div>
                  <div class="grid grid-cols-2 gap-2">
                    <input id="fichaNewEmail" type="email" placeholder="correo@empresa.es" class="p-2 bg-white border rounded-xl text-xs" />
                    <input id="fichaNewPass" type="text" value="123456" placeholder="Contraseña inicial" class="p-2 bg-white border rounded-xl text-xs" />
                  </div>
                  <div class="grid grid-cols-2 gap-2">
                    <select id="fichaNewRole" class="p-2 bg-white border rounded-xl text-xs">
                      <option value="employee">Empleado</option>
                      <option value="manager">Encargado</option>
                      <option value="admin">Administrador</option>
                    </select>
                    <select id="fichaNewLoc" class="p-2 bg-white border rounded-xl text-xs"></select>
                  </div>
                </div>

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

                <div class="flex flex-wrap gap-2 pt-1">
                  <button id="btnSaveFicha" type="submit" class="flex-1 py-2.5 px-3 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-xl text-xs">
                    Guardar Ficha Personal
                  </button>
                  <button type="button" onclick="resetFichaForm()" class="py-2.5 px-3 bg-white hover:bg-slate-100 text-slate-700 border font-semibold rounded-xl text-xs">
                    Limpiar Campos
                  </button>
                  <button type="button" onclick="deleteCurrentFichaData()" class="py-2.5 px-3 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold rounded-xl text-xs">
                    Borrar Ficha
                  </button>
                </div>
              </form>

              <!-- Subida y CRUD de Documentos (Fotos / PDF) -->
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
                  <h4 class="font-bold text-xs uppercase text-slate-600">Documentos Archivados (CRUD)</h4>
                  <div id="empDocumentsList" class="space-y-2 text-xs"></div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- CRUD 2: Gestión Completa de Empleados (Plantilla 100 Trabajadores) -->
        <div id="hrEmployeesCrudSection" class="bg-white p-6 rounded-2xl border space-y-5">
          <div class="flex flex-wrap justify-between items-center gap-3 border-b pb-4">
            <div>
              <span class="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800">CRUD Gestión de Empleados</span>
              <h3 class="font-bold text-base text-slate-900 mt-1">Directorio y Gestión de Empleados</h3>
              <p class="text-xs text-slate-500">Crea, filtra, edita o da de baja/elimina trabajadores de la plantilla</p>
            </div>
            <div class="flex flex-wrap gap-2">
              <input id="empSearchInput" type="search" oninput="renderEmployeesCrudTable()" placeholder="Buscar por código, nombre, email o DNI..." class="p-2 bg-slate-50 border rounded-xl text-xs w-60" />
              <select id="empRoleFilter" onchange="renderEmployeesCrudTable()" class="p-2 bg-slate-50 border rounded-xl text-xs">
                <option value="">Todos los roles</option>
                <option value="employee">Empleado</option>
                <option value="manager">Encargado</option>
                <option value="admin">Administrador</option>
              </select>
              <button type="button" onclick="prepareCreateEmployeeForm()" class="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold">
                + Nuevo Empleado
              </button>
            </div>
          </div>

          <!-- Formulario Crear / Editar Empleado -->
          <form id="crudEmployeeForm" onsubmit="saveCrudEmployee(event)" class="bg-slate-50 p-4 rounded-2xl border space-y-3">
            <div class="flex justify-between items-center">
              <h4 id="crudEmployeeFormTitle" class="font-bold text-xs uppercase text-slate-700">Crear Nuevo Empleado</h4>
              <button id="btnCancelEditEmployee" type="button" onclick="prepareCreateEmployeeForm()" class="hidden text-xs text-slate-500 underline">
                Cancelar edición
              </button>
            </div>
            <input id="crudEmpId" type="hidden" />
            <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
              <div>
                <label class="block text-[10px] font-semibold text-slate-500 uppercase">Código Empleado *</label>
                <input id="crudEmpCode" placeholder="EMP-001" required class="w-full p-2 bg-white border rounded-xl text-xs" />
              </div>
              <div>
                <label class="block text-[10px] font-semibold text-slate-500 uppercase">Nombre Completo *</label>
                <input id="crudEmpName" placeholder="Nombre y apellidos" required class="w-full p-2 bg-white border rounded-xl text-xs" />
              </div>
              <div>
                <label class="block text-[10px] font-semibold text-slate-500 uppercase">Correo Electrónico *</label>
                <input id="crudEmpEmail" type="email" placeholder="empleado@empresa.es" required class="w-full p-2 bg-white border rounded-xl text-xs" />
              </div>
              <div>
                <label id="crudEmpPassLabel" class="block text-[10px] font-semibold text-slate-500 uppercase">Contraseña *</label>
                <input id="crudEmpPass" type="password" placeholder="Mín. 6 caracteres" class="w-full p-2 bg-white border rounded-xl text-xs" />
              </div>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2.5">
              <div>
                <label class="block text-[10px] font-semibold text-slate-500 uppercase">Rol</label>
                <select id="crudEmpRole" class="w-full p-2 bg-white border rounded-xl text-xs">
                  <option value="employee">Empleado</option>
                  <option value="manager">Encargado</option>
                  <option value="admin">Administrador</option>
                </select>
              </div>
              <div>
                <label class="block text-[10px] font-semibold text-slate-500 uppercase">Centro por Defecto</label>
                <select id="crudEmpLocation" class="w-full p-2 bg-white border rounded-xl text-xs"></select>
              </div>
              <div>
                <label class="block text-[10px] font-semibold text-slate-500 uppercase">Puesto</label>
                <input id="crudEmpJobTitle" placeholder="Puesto laboral" class="w-full p-2 bg-white border rounded-xl text-xs" />
              </div>
              <div>
                <label class="block text-[10px] font-semibold text-slate-500 uppercase">Vacaciones (días)</label>
                <input id="crudEmpVacations" type="number" step="0.5" value="22" class="w-full p-2 bg-white border rounded-xl text-xs" />
              </div>
              <div>
                <label class="block text-[10px] font-semibold text-slate-500 uppercase">Bolsa Horas (min)</label>
                <input id="crudEmpHourBank" type="number" step="1" value="0" class="w-full p-2 bg-white border rounded-xl text-xs" />
              </div>
            </div>
            <div class="flex justify-end gap-2 pt-1">
              <button id="btnSubmitCrudEmployee" type="submit" class="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-xl text-xs">
                Guardar Empleado
              </button>
            </div>
          </form>

          <!-- Tabla CRUD de Empleados -->
          <div class="overflow-x-auto border rounded-2xl">
            <table class="w-full text-left border-collapse text-xs">
              <thead class="bg-slate-50 text-slate-600 uppercase text-[10px] border-b">
                <tr>
                  <th class="p-3">Código</th>
                  <th class="p-3">Trabajador</th>
                  <th class="p-3">Rol</th>
                  <th class="p-3">Puesto / Centro</th>
                  <th class="p-3">Vacaciones</th>
                  <th class="p-3">Bolsa</th>
                  <th class="p-3 text-right">Acciones CRUD</th>
                </tr>
              </thead>
              <tbody id="hrEmployeesTableBody" class="divide-y divide-slate-100"></tbody>
            </table>
          </div>
        </div>
      </div>`
    );
  }

  function populateLocationSelects() {
    ['fichaNewLoc', 'crudEmpLocation'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      const prev = el.value;
      el.innerHTML = '<option value="">-- Centro predeterminado --</option>';
      locationsCache.forEach((loc) => el.add(new Option(loc.name, loc.id)));
      if (prev) el.value = prev;
    });
  }

  function renderFichaSummary(emp) {
    const card = document.getElementById('hrFichaSummaryCard');
    if (!card) return;
    const roleLabel = ROLE_MAP[emp.role] || emp.role || 'Empleado';
    card.innerHTML = `
      <div>
        <div class="flex items-center gap-2">
          <span class="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300">${esc(emp.employeeCode || 'SIN CÓDIGO')}</span>
          <span class="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-slate-700 text-slate-200">${esc(roleLabel)}</span>
        </div>
        <h4 class="text-base font-bold mt-1">${esc(emp.fullName)}</h4>
        <p class="text-xs text-slate-300">${esc(emp.email || '')} ${emp.dni ? '• DNI/NIE: ' + esc(emp.dni) : ''} ${emp.phone ? '• Tel: ' + esc(emp.phone) : ''}</p>
      </div>
      <div class="flex flex-wrap gap-3 text-xs">
        <div class="bg-slate-800 px-3 py-2 rounded-xl">
          <span class="text-slate-400 block text-[10px]">Contrato</span>
          <strong class="text-white">${esc(emp.contractType || 'Sin especificar')}</strong>
        </div>
        <div class="bg-slate-800 px-3 py-2 rounded-xl">
          <span class="text-slate-400 block text-[10px]">Vacaciones</span>
          <strong class="text-sky-300">${esc(emp.vacationDaysBalance ?? 22)} días</strong>
        </div>
        <div class="bg-slate-800 px-3 py-2 rounded-xl">
          <span class="text-slate-400 block text-[10px]">Bolsa Horas</span>
          <strong class="text-emerald-300">${esc(formatMinsLabel(emp.hourBankBalanceMinutes ?? 0))}</strong>
        </div>
      </div>
    `;
  }

  window.openNewFichaFromSelector = function () {
    currentEmployeeId = null;
    const sel = document.getElementById('hrEmployeeSelector');
    if (sel) sel.value = '';
    const detailArea = document.getElementById('hrEmployeeDetailArea');
    if (detailArea) detailArea.classList.remove('hidden');

    document.getElementById('hrFichaFormTitle').innerText = 'Crear Nuevo Trabajador y Ficha Personal';
    document.getElementById('hrFichaModeBadge').innerText = 'CREAR';
    document.getElementById('hrFichaModeBadge').className = 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800';
    document.getElementById('hrFichaCreateFields').classList.remove('hidden');
    document.getElementById('btnSaveFicha').innerText = 'Crear Trabajador y Ficha';

    renderFichaSummary({
      employeeCode: 'NUEVO',
      role: 'employee',
      fullName: 'Nueva ficha de trabajador',
      email: 'Completa los campos para crear el registro',
      vacationDaysBalance: 22,
      hourBankBalanceMinutes: 0
    });

    resetFichaForm(false);
    document.getElementById('empDocumentsList').innerHTML = '<p class="text-slate-500">Guarda primero la ficha para adjuntar documentos.</p>';
  };

  window.resetFichaForm = function (showNotice = true) {
    document.getElementById('empDni').value = '';
    document.getElementById('empPhone').value = '';
    document.getElementById('empJobTitle').value = '';
    document.getElementById('empContractType').value = '';
    document.getElementById('empHireDate').value = '';
    document.getElementById('empVacBalance').value = '22';
    if (showNotice) showHrToast('Campos de la ficha limpiados.', 'info');
  };

  window.deleteCurrentFichaData = async function () {
    if (!currentEmployeeId) {
      resetFichaForm(true);
      return;
    }
    if (!confirm('¿Vaciar los datos personales y de contrato de esta ficha?')) return;
    const res = await api('/api/hr/employees/' + currentEmployeeId, {
      method: 'PATCH',
      body: JSON.stringify({
        dni: null,
        phone: null,
        jobTitle: null,
        contractType: null,
        hireDate: null
      })
    });
    if (res.ok) {
      showHrToast('Datos de la ficha personal vaciados.', 'success');
      await loadEmployeeFile(currentEmployeeId);
      await loadDashboardData();
    } else {
      const err = await res.json().catch(() => ({}));
      showHrToast(err.error || 'No se pudo limpiar la ficha.', 'error');
    }
  };

  window.openDashboardTab = async function () {
    switchTab('tabDashboard');
    await loadDashboardData();
  };

  window.loadDashboardData = async function () {
    const [dashRes, stateRes] = await Promise.all([api('/api/hr/dashboard'), api('/api/state')]);
    if (!dashRes.ok || !stateRes.ok) return;
    const dash = await dashRes.json();
    const state = await stateRes.json();

    currentDashboardData = dash;
    employeesCache = Array.isArray(state.employees) ? state.employees : [];
    locationsCache = Array.isArray(state.locations) ? state.locations : [];
    populateLocationSelects();

    // Render KPIs
    document.getElementById('hrKpiCards').innerHTML = `
      <div class="bg-white p-4 rounded-2xl border text-center">
        <p class="text-xs text-slate-500">Plantilla Activa</p>
        <p class="text-2xl font-bold text-slate-900">${esc(dash.kpis.totalActive)}</p>
      </div>
      <div class="bg-emerald-50 p-4 rounded-2xl border border-emerald-200 text-center">
        <p class="text-xs text-emerald-700 font-semibold">Trabajando Ahora</p>
        <p class="text-2xl font-bold text-emerald-700">${esc(dash.kpis.workingCount)}</p>
      </div>
      <div class="bg-sky-50 p-4 rounded-2xl border border-sky-200 text-center">
        <p class="text-xs text-sky-700 font-semibold">Vacaciones / Baja</p>
        <p class="text-2xl font-bold text-sky-700">${esc(dash.kpis.onLeaveCount)}</p>
      </div>
      <div class="bg-amber-50 p-4 rounded-2xl border border-amber-200 text-center">
        <p class="text-xs text-amber-700 font-semibold">Pendientes Fichar</p>
        <p class="text-2xl font-bold text-amber-700">${esc(dash.kpis.pendingCount)}</p>
      </div>
      <div class="bg-rose-50 p-4 rounded-2xl border border-rose-200 text-center col-span-2 md:col-span-1">
        <p class="text-xs text-rose-700 font-semibold">Alertas Doc. (≤30d)</p>
        <p class="text-2xl font-bold text-rose-700">${esc(dash.kpis.docAlertsCount)}</p>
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
                    <p class="font-bold text-slate-800">${esc(d.user.fullName)} — ${esc(d.title)}</p>
                    <p class="text-[11px] text-rose-700 font-medium">
                      ${d.isExpired ? 'CADUCADO el ' + esc(d.expirationDate) : 'Caduca el ' + esc(d.expirationDate) + ' (en ' + esc(d.daysLeft) + ' días)'}
                    </p>
                  </div>
                  <button type="button" onclick="focusEmployeeFicha('${esc(d.userId)}')" class="px-2.5 py-1 bg-slate-900 text-white rounded-lg text-[11px] font-semibold">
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
                    <p class="font-bold text-slate-800">${esc(w.fullName)} <span class="font-normal text-slate-500">(${esc(w.jobTitle || 'Empleado')})</span></p>
                    <p class="text-[11px] text-slate-600">Centro: <strong>${esc(w.locationName)}</strong> ${w.isUnscheduled ? '⚠️ Fuera de turno' : ''}</p>
                  </div>
                  <span class="text-[11px] font-semibold text-emerald-700">
                    Desde ${esc(new Date(w.since).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }))}
                  </span>
                </div>`
            )
            .join('');

    // Ausentes hoy
    document.getElementById('hrOnLeaveList').innerHTML =
      dash.onLeaveToday.length === 0
        ? '<p class="text-slate-500">Nadie de vacaciones o baja hoy.</p>'
        : dash.onLeaveToday
            .map((o) => `<div class="p-2 bg-slate-50 rounded-xl border flex justify-between"><span><strong>${esc(o.fullName)}</strong></span><span>Hasta ${esc(o.endDate)}</span></div>`)
            .join('');

    // Pendientes de fichar
    document.getElementById('hrPendingClockList').innerHTML =
      dash.pendingClockIn.length === 0
        ? '<p class="text-slate-500">Todos los turnos planificados hoy han fichado.</p>'
        : dash.pendingClockIn
            .map(function (p) {
              return (
                '<div class="p-2 bg-slate-50 rounded-xl border flex justify-between"><span><strong>' +
                esc(p.fullName) +
                '</strong></span><span>' +
                esc(p.locationName) +
                '</span></div>'
              );
            })
            .join('');

    // Selector de empleados para Ficha Personal
    const sel = document.getElementById('hrEmployeeSelector');
    if (sel) {
      const prev = sel.value || currentEmployeeId;
      sel.innerHTML = '<option value="">-- Selecciona un trabajador para ver su ficha --</option>';
      employeesCache.forEach((e) => sel.add(new Option(`${e.employeeCode} - ${e.fullName}`, e.id)));
      if (prev && employeesCache.some((e) => String(e.id) === String(prev))) {
        sel.value = prev;
        await loadEmployeeFile(prev);
      } else if (!currentEmployeeId && employeesCache.length > 0) {
        sel.value = employeesCache[0].id;
        await loadEmployeeFile(employeesCache[0].id);
      }
    }

    renderEmployeesCrudTable();
  };

  window.focusEmployeeFicha = async function (empId) {
    await loadEmployeeFile(empId);
    const sec = document.getElementById('hrFichaCrudSection');
    if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  window.loadEmployeeFile = async function (empId) {
    if (!empId) {
      currentEmployeeId = null;
      document.getElementById('hrEmployeeDetailArea').classList.add('hidden');
      return;
    }
    currentEmployeeId = empId;
    const sel = document.getElementById('hrEmployeeSelector');
    if (sel) sel.value = empId;

    document.getElementById('hrFichaFormTitle').innerText = 'Datos Personales y Contrato';
    document.getElementById('hrFichaModeBadge').innerText = 'EDITAR';
    document.getElementById('hrFichaModeBadge').className = 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800';
    document.getElementById('hrFichaCreateFields').classList.add('hidden');
    document.getElementById('btnSaveFicha').innerText = 'Guardar Ficha Personal';

    const res = await api('/api/hr/employees/' + empId);
    if (!res.ok) return;
    const emp = await res.json();
    document.getElementById('hrEmployeeDetailArea').classList.remove('hidden');
    renderFichaSummary(emp);

    document.getElementById('empDni').value = emp.dni || '';
    document.getElementById('empPhone').value = emp.phone || '';
    document.getElementById('empJobTitle').value = emp.jobTitle || '';
    document.getElementById('empContractType').value = emp.contractType || '';
    document.getElementById('empHireDate').value = emp.hireDate ? String(emp.hireDate).slice(0, 10) : '';
    document.getElementById('empVacBalance').value = emp.vacationDaysBalance ?? 22;

    const docsList = document.getElementById('empDocumentsList');
    const docs = Array.isArray(emp.documents) ? emp.documents : [];
    docsList.innerHTML =
      docs.length === 0
        ? '<p class="text-slate-500">Este trabajador aún no tiene documentos adjuntos.</p>'
        : docs
            .map(function (d) {
              var catName = CAT_LABELS[d.category] || d.category;
              var expText = d.expirationDate ? 'Caduca: ' + String(d.expirationDate).slice(0, 10) : 'Sin caducidad';
              var fileText = d.fileName ? ' • ' + d.fileName : '';
              var viewBtn = d.fileName
                ? '<a href="/api/hr/documents/' + encodeURIComponent(d.id) + '/file?token=' + encodeURIComponent(token) + '" target="_blank" class="px-2.5 py-1 bg-sky-600 text-white rounded-lg font-semibold">Ver / Descargar</a>'
                : '';
              return (
                '<div class="p-2.5 bg-white rounded-xl border flex justify-between items-center gap-2">' +
                '<div>' +
                '<p class="font-bold text-slate-800">' + esc(d.title) + ' <span class="font-normal text-slate-500">(' + esc(catName) + ')</span></p>' +
                '<p class="text-[11px] text-slate-500">' + esc(expText) + esc(fileText) + '</p>' +
                '</div>' +
                '<div class="flex gap-1.5">' +
                viewBtn +
                '<button type="button" onclick="deleteEmployeeDoc('\'' + esc(d.id) + '\'')" class="px-2 py-1 bg-rose-100 text-rose-700 rounded-lg font-semibold">Borrar</button>' +
                '</div>' +
                '</div>'
              );
            })
            .join('');
  };

  window.saveEmployeeFile = async function (e) {
    e.preventDefault();

    // Modo CREAR nueva ficha + trabajador
    if (!currentEmployeeId) {
      const code = document.getElementById('fichaNewCode').value.trim();
      const name = document.getElementById('fichaNewName').value.trim();
      const email = document.getElementById('fichaNewEmail').value.trim();
      const password = document.getElementById('fichaNewPass').value.trim() || '123456';
      const empRole = document.getElementById('fichaNewRole').value;
      const defaultLocationId = document.getElementById('fichaNewLoc').value || null;

      if (!code || !name || !email) {
        return showHrToast('Completa Código, Nombre y Correo para crear la ficha.', 'error');
      }

      const createRes = await api('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          employeeCode: code,
          fullName: name,
          email,
          password,
          role: empRole,
          defaultLocationId
        })
      });

      if (!createRes.ok) {
        const err = await createRes.json().catch(() => ({}));
        return showHrToast(err.error || 'No se pudo crear el trabajador.', 'error');
      }

      const created = await createRes.json();
      const createdId = created.id || created.user?.id;

      if (createdId) {
        await api('/api/hr/employees/' + createdId, {
          method: 'PATCH',
          body: JSON.stringify({
            dni: document.getElementById('empDni').value.trim() || null,
            phone: document.getElementById('empPhone').value.trim() || null,
            jobTitle: document.getElementById('empJobTitle').value.trim() || null,
            contractType: document.getElementById('empContractType').value || null,
            hireDate: document.getElementById('empHireDate').value || null,
            vacationDaysBalance: document.getElementById('empVacBalance').value
          })
        });
        currentEmployeeId = createdId;
      }

      showHrToast('Ficha personal creada correctamente.', 'success');
      if (typeof refresh === 'function') await refresh();
      await loadDashboardData();
      return;
    }

    // Modo ACTUALIZAR ficha existente
    const res = await api('/api/hr/employees/' + currentEmployeeId, {
      method: 'PATCH',
      body: JSON.stringify({
        dni: document.getElementById('empDni').value.trim() || null,
        phone: document.getElementById('empPhone').value.trim() || null,
        jobTitle: document.getElementById('empJobTitle').value.trim() || null,
        contractType: document.getElementById('empContractType').value || null,
        hireDate: document.getElementById('empHireDate').value || null,
        vacationDaysBalance: document.getElementById('empVacBalance').value
      })
    });
    if (res.ok) {
      showHrToast('Ficha personal actualizada correctamente.', 'success');
      await loadEmployeeFile(currentEmployeeId);
      await loadDashboardData();
    } else {
      const err = await res.json().catch(() => ({}));
      showHrToast(err.error || 'Error al guardar la ficha personal.', 'error');
    }
  };

  window.uploadEmployeeDoc = async function (e) {
    e.preventDefault();
    if (!currentEmployeeId) {
      return showHrToast('Selecciona o guarda primero un trabajador para adjuntar documentos.', 'error');
    }
    const fileInput = document.getElementById('docFileInput');
    const file = fileInput.files[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      return showHrToast('El archivo supera el límite máximo permitido de 5 MB.', 'error');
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
            fileBase64: reader.result
          })
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          showHrToast(err.error || 'Error al subir el documento', 'error');
        } else {
          e.target.reset();
          showHrToast('Documento adjuntado correctamente.', 'success');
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
    const res = await api('/api/hr/documents/' + docId, { method: 'DELETE' });
    if (res.ok) {
      showHrToast('Documento eliminado.', 'success');
      await loadEmployeeFile(currentEmployeeId);
      await loadDashboardData();
    } else {
      showHrToast('No se pudo eliminar el documento.', 'error');
    }
  };

  // --- CRUD GESTIÓN DE EMPLEADOS ---
  window.prepareCreateEmployeeForm = function () {
    document.getElementById('crudEmpId').value = '';
    document.getElementById('crudEmployeeFormTitle').innerText = 'Crear Nuevo Empleado';
    document.getElementById('btnCancelEditEmployee').classList.add('hidden');
    document.getElementById('btnSubmitCrudEmployee').innerText = 'Crear Empleado';

    document.getElementById('crudEmpCode').value = '';
    document.getElementById('crudEmpName').value = '';
    document.getElementById('crudEmpEmail').value = '';
    document.getElementById('crudEmpPass').value = '123456';
    document.getElementById('crudEmpPass').required = true;
    document.getElementById('crudEmpPassLabel').innerText = 'Contraseña *';
    document.getElementById('crudEmpRole').value = 'employee';
    document.getElementById('crudEmpLocation').value = locationsCache[0]?.id || '';
    document.getElementById('crudEmpJobTitle').value = '';
    document.getElementById('crudEmpVacations').value = '22';
    document.getElementById('crudEmpHourBank').value = '0';
  };

  window.editEmployeeInCrud = async function (empId) {
    const baseEmp = employeesCache.find((e) => String(e.id) === String(empId));
    let detailEmp = baseEmp || {};

    const res = await api('/api/hr/employees/' + empId);
    if (res.ok) {
      const full = await res.json();
      detailEmp = { ...detailEmp, ...full };
    }

    document.getElementById('crudEmpId').value = detailEmp.id || empId;
    document.getElementById('crudEmployeeFormTitle').innerText = `Editar Empleado: ${detailEmp.fullName || ''}`;
    document.getElementById('btnCancelEditEmployee').classList.remove('hidden');
    document.getElementById('btnSubmitCrudEmployee').innerText = 'Actualizar Empleado';

    document.getElementById('crudEmpCode').value = detailEmp.employeeCode || '';
    document.getElementById('crudEmpName').value = detailEmp.fullName || '';
    document.getElementById('crudEmpEmail').value = detailEmp.email || '';
    document.getElementById('crudEmpPass').value = '';
    document.getElementById('crudEmpPass').required = false;
    document.getElementById('crudEmpPassLabel').innerText = 'Nueva Contraseña (opcional)';
    document.getElementById('crudEmpRole').value = detailEmp.role || 'employee';
    document.getElementById('crudEmpLocation').value = detailEmp.defaultLocationId || '';
    document.getElementById('crudEmpJobTitle').value = detailEmp.jobTitle || '';
    document.getElementById('crudEmpVacations').value = detailEmp.vacationDaysBalance ?? 22;
    document.getElementById('crudEmpHourBank').value = detailEmp.hourBankBalanceMinutes ?? 0;

    document.getElementById('crudEmployeeForm').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  window.saveCrudEmployee = async function (e) {
    e.preventDefault();
    const id = document.getElementById('crudEmpId').value.trim();
    const code = document.getElementById('crudEmpCode').value.trim();
    const fullName = document.getElementById('crudEmpName').value.trim();
    const email = document.getElementById('crudEmpEmail').value.trim();
    const password = document.getElementById('crudEmpPass').value;
    const empRole = document.getElementById('crudEmpRole').value;
    const defaultLocationId = document.getElementById('crudEmpLocation').value || null;
    const jobTitle = document.getElementById('crudEmpJobTitle').value.trim() || null;
    const vacationDaysBalance = Number(document.getElementById('crudEmpVacations').value ?? 22);
    const hourBankBalanceMinutes = Number(document.getElementById('crudEmpHourBank').value ?? 0);

    if (!id) {
      const res = await api('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          employeeCode: code,
          fullName,
          email,
          password: password || '123456',
          role: empRole,
          defaultLocationId
        })
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        return showHrToast(err.error || 'No se pudo crear el empleado.', 'error');
      }
      const created = await res.json();
      const createdId = created.id || created.user?.id;
      if (createdId && (jobTitle || vacationDaysBalance !== 22 || hourBankBalanceMinutes !== 0)) {
        await api('/api/hr/employees/' + createdId, {
          method: 'PATCH',
          body: JSON.stringify({
            jobTitle,
            vacationDaysBalance,
            hourBankBalanceMinutes
          })
        });
      }
      showHrToast('Empleado creado correctamente.', 'success');
      prepareCreateEmployeeForm();
    } else {
      const payload = {
        employeeCode: code,
        fullName,
        email,
        role: empRole,
        defaultLocationId,
        jobTitle,
        vacationDaysBalance,
        hourBankBalanceMinutes
      };
      if (password) payload.password = password;

      let res = await api('/api/hr/employees/' + id, {
        method: 'PATCH',
        body: JSON.stringify(payload)
      });
      if (!res.ok && res.status === 404) {
        res = await api('/api/admin/users/' + id, {
          method: 'PATCH',
          body: JSON.stringify(payload)
        });
      }
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        return showHrToast(err.error || 'No se pudo actualizar el empleado.', 'error');
      }
      showHrToast('Empleado actualizado correctamente.', 'success');
      prepareCreateEmployeeForm();
    }

    if (typeof refresh === 'function') await refresh();
    await loadDashboardData();
    if (currentEmployeeId === id) {
      await loadEmployeeFile(id);
    }
  };

  window.deleteEmployeeCrud = async function (empId, empName) {
    if (!confirm(`¿Eliminar al empleado "${empName}"? Esta acción no se puede deshacer.`)) return;
    let res = await api('/api/hr/employees/' + empId, { method: 'DELETE' });
    if (!res.ok && res.status === 404) {
      res = await api('/api/admin/users/' + empId, { method: 'DELETE' });
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return showHrToast(err.error || 'No se pudo eliminar el empleado.', 'error');
    }
    if (String(currentEmployeeId) === String(empId)) {
      currentEmployeeId = null;
      document.getElementById('hrEmployeeDetailArea').classList.add('hidden');
    }
    showHrToast('Empleado eliminado correctamente.', 'success');
    if (typeof refresh === 'function') await refresh();
    await loadDashboardData();
  };

  window.renderEmployeesCrudTable = function () {
    const tbody = document.getElementById('hrEmployeesTableBody');
    if (!tbody) return;

    const query = (document.getElementById('empSearchInput')?.value || '').trim().toLowerCase();
    const roleFilter = document.getElementById('empRoleFilter')?.value || '';

    const filtered = employeesCache.filter((emp) => {
      const matchesRole = !roleFilter || emp.role === roleFilter;
      const hay = `${emp.employeeCode || ''} ${emp.fullName || ''} ${emp.email || ''} ${emp.dni || ''} ${emp.jobTitle || ''}`.toLowerCase();
      const matchesQuery = !query || hay.includes(query);
      return matchesRole && matchesQuery;
    });

    if (filtered.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="p-4 text-center text-slate-500">No hay empleados que coincidan con el filtro.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered
      .map((emp) => {
        const locName = locationsCache.find((l) => String(l.id) === String(emp.defaultLocationId))?.name || 'Sin centro';
        const roleBadge = ROLE_MAP[emp.role] || emp.role || 'Empleado';
        return `
          <tr class="hover:bg-slate-50/80">
            <td class="p-3 font-mono font-semibold text-slate-700">${esc(emp.employeeCode || '-')}</td>
            <td class="p-3">
              <div class="font-bold text-slate-900">${esc(emp.fullName)}</div>
              <div class="text-[11px] text-slate-500">${esc(emp.email || '')}</div>
            </td>
            <td class="p-3">
              <span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700">${esc(roleBadge)}</span>
            </td>
            <td class="p-3">
              <div class="text-slate-800">${esc(emp.jobTitle || 'Sin puesto')}</div>
              <div class="text-[11px] text-slate-500">${esc(locName)}</div>
            </td>
            <td class="p-3 font-semibold text-sky-700">${esc(emp.vacationDaysBalance ?? 22)} d</td>
            <td class="p-3 font-semibold text-slate-800">${esc(formatMinsLabel(emp.hourBankBalanceMinutes ?? 0))}</td>
            <td class="p-3 text-right">
              <div class="inline-flex flex-wrap justify-end gap-1">
                <button type="button" onclick="focusEmployeeFicha('${esc(emp.id)}')" class="px-2 py-1 bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 rounded-lg font-semibold">Ficha</button>
                <button type="button" onclick="editEmployeeInCrud('${esc(emp.id)}')" class="px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg font-semibold">Editar</button>
                <button type="button" onclick="deleteEmployeeCrud('${esc(emp.id)}', '${esc(emp.fullName)}')" class="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg font-semibold">Borrar</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  };

  const originalBoot = window.boot;
  window.boot = async function () {
    await originalBoot();
    injectDashboardTab();
    prepareCreateEmployeeForm();
    if (role === 'manager' || role === 'admin') {
      openDashboardTab();
    }
  };

  if (token && (role === 'manager' || role === 'admin')) {
    setTimeout(function () {
      injectDashboardTab();
      prepareCreateEmployeeForm();
      openDashboardTab();
    }, 300);
  }
})();
