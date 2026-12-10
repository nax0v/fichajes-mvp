import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { PrismaClient } from '@prisma/client';
import { DateTime } from 'luxon';
import hrRouter from './routes/hrRoutes';

const prisma = new PrismaClient();
const app = express();
const JWT_SECRET = process.env.JWT_SECRET || 'cambia-esta-clave-en-produccion';

// Límite ampliado a 10MB para permitir subida de fotos y PDFs en Base64
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, '../public')));

interface AuthPayload {
  id: string;
  email: string;
  role: string;
  defaultLocationId: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthPayload;
    }
  }
}

// Middleware JWT
function authenticateJWT(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  const queryToken = req.query.token as string | undefined;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.split(' ')[1] : queryToken;

  if (!token) return res.status(401).json({ error: 'Sesión no iniciada o token ausente.' });

  try {
    req.user = jwt.verify(token, JWT_SECRET) as AuthPayload;
    next();
  } catch {
    return res.status(401).json({ error: 'Token inválido o caducado.' });
  }
}

function requireRole(roles: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'No tienes permisos para esta acción.' });
    }
    next();
  };
}

// Motor de cálculo minuto a minuto (nocturnidad, festivos y bolsa de horas)
function calculateMetrics(
  clockIn: Date,
  clockOut: Date,
  plannedMins: number,
  holidays: string[],
  nightStartHour = 22,
  nightEndHour = 6
) {
  const start = DateTime.fromJSDate(clockIn).setZone('Europe/Madrid').startOf('minute');
  const end = DateTime.fromJSDate(clockOut).setZone('Europe/Madrid').startOf('minute');
  let workedMinutes = 0;
  let nightMinutes = 0;
  let holidayMinutes = 0;
  let cursor = start;

  while (cursor < end) {
    workedMinutes++;
    const h = cursor.hour;
    const isNight =
      nightStartHour > nightEndHour
        ? h >= nightStartHour || h < nightEndHour
        : h >= nightStartHour && h < nightEndHour;

    if (isNight) nightMinutes++;
    if (holidays.includes(cursor.toISODate()!)) holidayMinutes++;
    cursor = cursor.plus({ minutes: 1 });
  }

  return {
    workedMinutes,
    nightMinutes,
    holidayMinutes,
    balanceDeltaMinutes: workedMinutes - plannedMins,
  };
}

// Inicialización automática en primer arranque
async function initSeed() {
  await prisma.companySettings.upsert({
    where: { id: 1 },
    update: {},
    create: { id: 1, nightShiftStart: '22:00:00', nightShiftEnd: '06:00:00', standardDailyMins: 480 },
  });

  const userCount = await prisma.user.count();
  if (userCount === 0) {
    const adminEmail = process.env.INITIAL_ADMIN_EMAIL || 'admin@empresa.es';
    const adminPass = process.env.INITIAL_ADMIN_PASSWORD || 'Admin2026!';
    const defaultLoc = await prisma.location.create({
      data: { name: 'Sede Principal', address: 'Dirección principal' },
    });

    await prisma.user.create({
      data: {
        employeeCode: 'ADM-001',
        fullName: 'Administrador Principal',
        email: adminEmail.toLowerCase().trim(),
        passwordHash: await bcrypt.hash(adminPass, 10),
        role: 'admin',
        defaultLocationId: defaultLoc.id,
      },
    });
    console.log(`Usuario administrador inicial creado: ${adminEmail}`);
  }
}

// 1. LOGIN
app.post('/api/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Introduce correo y contraseña.' });

  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase().trim() } });
  if (!user || !user.isActive) return res.status(401).json({ error: 'Credenciales incorrectas.' });

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) return res.status(401).json({ error: 'Credenciales incorrectas.' });

  const token = jwt.sign(
    { id: user.id, email: user.email, role: user.role, defaultLocationId: user.defaultLocationId },
    JWT_SECRET,
    { expiresIn: '12h' }
  );

  res.json({
    token,
    user: { id: user.id, fullName: user.fullName, email: user.email, role: user.role },
  });
});

// 2. ESTADO GLOBAL SEGÚN ROL
app.get('/api/state', authenticateJWT, async (req, res) => {
  const currentUser = await prisma.user.findUnique({ where: { id: req.user!.id } });
  const locations = await prisma.location.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } });
  const holidays = await prisma.holiday.findMany({ orderBy: { holidayDate: 'asc' } });
  const isManagerOrAdmin = req.user!.role === 'manager' || req.user!.role === 'admin';

  // Fichajes propios (solo lectura para Empleados)
  const myLogs = await prisma.timeLog.findMany({
    where: { userId: req.user!.id },
    include: { location: true, audits: true },
    orderBy: { serverTimestamp: 'desc' },
    take: 50,
  });

  // Logs globales solo para Encargado y Administrador
  const auditLogs = isManagerOrAdmin
    ? await prisma.timeLog.findMany({
        where:
          req.user!.role === 'manager' && req.user!.defaultLocationId
            ? { locationId: req.user!.defaultLocationId }
            : {},
        include: { location: true, user: { select: { fullName: true, employeeCode: true } }, audits: true },
        orderBy: { serverTimestamp: 'desc' },
        take: 100,
      })
    : [];

  const summaries = await prisma.dailyWorkSummary.findMany({
    where: req.user!.role === 'employee' ? { userId: req.user!.id } : {},
    include: { user: { select: { fullName: true, employeeCode: true } } },
    orderBy: { workDate: 'desc' },
    take: 100,
  });

  const leaves = await prisma.leaveRequest.findMany({
    where: req.user!.role === 'employee' ? { userId: req.user!.id } : {},
    include: { user: { select: { fullName: true, employeeCode: true } } },
    orderBy: { startDate: 'desc' },
  });

  const myUpcomingShifts = await prisma.shift.findMany({
    where: {
      userId: req.user!.id,
      dateStr: { gte: DateTime.now().setZone('Europe/Madrid').toISODate()! },
    },
    include: { location: true },
    orderBy: { dateStr: 'asc' },
  });

  const employees = isManagerOrAdmin
    ? await prisma.user.findMany({
        where: { isActive: true },
        select: {
          id: true,
          employeeCode: true,
          fullName: true,
          email: true,
          role: true,
          defaultLocationId: true,
          vacationDaysBalance: true,
          hourBankBalanceMinutes: true,
          jobTitle: true,
          dni: true,
          phone: true,
        },
        orderBy: { fullName: 'asc' },
      })
    : [];

  res.json({
    user: currentUser,
    locations,
    holidays,
    myLogs,
    logs: auditLogs,
    summaries,
    leaves,
    myUpcomingShifts,
    employees,
  });
});

// 3. FICHAJE (ENTRADA Y SALIDA CON HORA OFICIAL DEL SERVIDOR)
app.post('/api/clock', authenticateJWT, async (req, res) => {
  const { locationId, action } = req.body;
  const userId = req.user!.id;

  const serverNow = DateTime.now().setZone('Europe/Madrid').toJSDate();
  const workDateStr = DateTime.fromJSDate(serverNow).setZone('Europe/Madrid').toISODate()!;

  const lastLog = await prisma.timeLog.findFirst({
    where: { userId },
    orderBy: { serverTimestamp: 'desc' },
  });

  if (action === 'clock_in' && lastLog?.eventType === 'clock_in') {
    return res.status(400).json({ error: 'Ya tienes una jornada abierta. Debes fichar salida primero.' });
  }
  if (action === 'clock_out' && (!lastLog || lastLog.eventType !== 'clock_in')) {
    return res.status(400).json({ error: 'No tienes una entrada activa para cerrar.' });
  }

  const shift = await prisma.shift.findFirst({ where: { userId, dateStr: workDateStr } });
  const isUnscheduled = !shift || shift.locationId !== locationId;

  const log = await prisma.timeLog.create({
    data: { userId, locationId, eventType: action, serverTimestamp: serverNow, isUnscheduled },
  });

  if (action === 'clock_out' && lastLog) {
    const settings = await prisma.companySettings.findUnique({ where: { id: 1 } });
    const holidays = await prisma.holiday.findMany({
      where: { OR: [{ locationId: null }, { locationId }] },
    });
    const holidayDates = holidays.map((h) => h.holidayDate);

    const metrics = calculateMetrics(
      lastLog.serverTimestamp,
      serverNow,
      shift?.plannedMins ?? 0,
      holidayDates,
      settings ? parseInt(settings.nightShiftStart.split(':')[0], 10) : 22,
      settings ? parseInt(settings.nightShiftEnd.split(':')[0], 10) : 6
    );

    await prisma.$transaction([
      prisma.dailyWorkSummary.upsert({
        where: { userId_workDate: { userId, workDate: workDateStr } },
        update: {
          workedMinutes: { increment: metrics.workedMinutes },
          nightMinutes: { increment: metrics.nightMinutes },
          holidayMinutes: { increment: metrics.holidayMinutes },
          balanceDeltaMinutes: { increment: metrics.balanceDeltaMinutes },
        },
        create: {
          userId,
          workDate: workDateStr,
          plannedMinutes: shift?.plannedMins ?? 0,
          ...metrics,
        },
      }),
      prisma.user.update({
        where: { id: userId },
        data: { hourBankBalanceMinutes: { increment: metrics.balanceDeltaMinutes } },
      }),
    ]);
  }

  res.json({ ok: true, log, isUnscheduled });
});

// 4. VACACIONES Y AUSENCIAS
app.post('/api/leaves', authenticateJWT, async (req, res) => {
  const { type, startDate, endDate, daysCount } = req.body;
  const leave = await prisma.leaveRequest.create({
    data: {
      userId: req.user!.id,
      type,
      startDate,
      endDate,
      daysCount: Number(daysCount || 1),
    },
  });
  res.json(leave);
});

app.patch('/api/admin/leaves/:id', authenticateJWT, requireRole(['manager', 'admin']), async (req, res) => {
  const { status } = req.body;
  const leave = await prisma.leaveRequest.update({
    where: { id: req.params.id },
    data: { status },
  });

  if (status === 'approved' && leave.type === 'vacation') {
    await prisma.user.update({
      where: { id: leave.userId },
      data: { vacationDaysBalance: { decrement: leave.daysCount } },
    });
  }
  res.json(leave);
});

// 5. GESTIÓN DE CENTROS, EMPLEADOS, TURNOS Y FESTIVOS
app.post('/api/admin/locations', authenticateJWT, requireRole(['admin']), async (req, res) => {
const loc = await prisma.location.create({ data: { name: req.body.name, address: req.body.address || '' } });
res.json(loc);
});
app.post('/api/admin/users', authenticateJWT, requireRole(['admin']), async (req, res) => {
const { employeeCode, fullName, email, password, role, defaultLocationId, vacationDaysBalance } = req.body;
try {
const user = await prisma.user.create({
data: {
employeeCode,
fullName,
email: email.toLowerCase().trim(),
passwordHash: await bcrypt.hash(password, 10),
role: role || 'employee',
defaultLocationId: defaultLocationId || null,
vacationDaysBalance: Number(vacationDaysBalance ?? 22),
},
});
res.status(201).json({ id: user.id, fullName: user.fullName });
} catch {
res.status(400).json({ error: 'El código de empleado o el correo ya existen.' });
}
});
app.post('/api/admin/shifts', authenticateJWT, requireRole(['manager', 'admin']), async (req, res) => {
const { userId, locationId, dateStr, plannedMins } = req.body;
const shift = await prisma.shift.create({
data: { userId, locationId, dateStr, plannedMins: Number(plannedMins || 480) },
});
res.json(shift);
});
app.post('/api/admin/holidays', authenticateJWT, requireRole(['admin']), async (req, res) => {
const { holidayDate, name, locationId } = req.body;
const holiday = await prisma.holiday.create({
data: { holidayDate, name, locationId: locationId || null },
});
res.json(holiday);
});
// 6. AUDITORÍA INMUTABLE (CORRECCIÓN DE FICHAJES)
app.post('/api/admin/correct', authenticateJWT, requireRole(['manager', 'admin']), async (req, res) => {
const { timeLogId, newTimestamp, reason } = req.body;
if (!reason || reason.trim().length < 4) {
return res.status(400).json({ error: 'Motivo obligatorio para auditar el cambio.' });
}
const existing = await prisma.timeLog.findUnique({ where: { id: timeLogId } });
if (!existing) return res.status(404).json({ error: 'Fichaje no encontrado.' });
await prisma.$transaction([
prisma.timeLogAudit.create({
data: {
timeLogId,
modifiedByEmail: req.user!.email,
previousTimestamp: existing.serverTimestamp,
newTimestamp: new Date(newTimestamp),
reason: reason.trim(),
},
}),
prisma.timeLog.update({
where: { id: timeLogId },
data: { serverTimestamp: new Date(newTimestamp), isManualCorrection: true },
}),
]);
res.json({ ok: true });
});
// 7. EXPORTACIÓN CSV PARA GESTORÍA E INSPECCIÓN DE TRABAJO
app.post('/api/admin/locations', authenticateJWT, requireRole(['admin']), async (req, res) => {
  const loc = await prisma.location.create({ data: { name: req.body.name, address: req.body.address || '' } });
  res.json(loc);
});

app.post('/api/admin/users', authenticateJWT, requireRole(['admin']), async (req, res) => {
  const { employeeCode, fullName, email, password, role, defaultLocationId, vacationDaysBalance } = req.body;
  try {
    const user = await prisma.user.create({
      data: {
        employeeCode,
        fullName,
        email: email.toLowerCase().trim(),
        passwordHash: await bcrypt.hash(password, 10),
        role: role || 'employee',
        defaultLocationId: defaultLocationId || null,
        vacationDaysBalance: Number(vacationDaysBalance ?? 22),
      },
    });
    res.status(201).json({ id: user.id, fullName: user.fullName });
  } catch {
    res.status(400).json({ error: 'El código de empleado o el correo ya existen.' });
  }
});

app.post('/api/admin/shifts', authenticateJWT, requireRole(['manager', 'admin']), async (req, res) => {
  const { userId, locationId, dateStr, plannedMins } = req.body;
  const shift = await prisma.shift.create({
    data: { userId, locationId, dateStr, plannedMins: Number(plannedMins || 480) },
  });
  res.json(shift);
});

app.post('/api/admin/holidays', authenticateJWT, requireRole(['admin']), async (req, res) => {
  const { holidayDate, name, locationId } = req.body;
  const holiday = await prisma.holiday.create({
    data: { holidayDate, name, locationId: locationId || null },
  });
  res.json(holiday);
});

app.post('/api/admin/correct', authenticateJWT, requireRole(['manager', 'admin']), async (req, res) => {
  const { timeLogId, newTimestamp, reason } = req.body;
  if (!reason || reason.trim().length < 4) {
    return res.status(400).json({ error: 'Motivo obligatorio para auditar el cambio.' });
  }

  const existing = await prisma.timeLog.findUnique({ where: { id: timeLogId } });
  if (!existing) return res.status(404).json({ error: 'Fichaje no encontrado.' });

  await prisma.$transaction([
    prisma.timeLogAudit.create({
      data: {
        timeLogId,
        modifiedByEmail: req.user!.email,
        previousTimestamp: existing.serverTimestamp,
        newTimestamp: new Date(newTimestamp),
        reason: reason.trim(),
      },
    }),
    prisma.timeLog.update({
      where: { id: timeLogId },
      data: { serverTimestamp: new Date(newTimestamp), isManualCorrection: true },
    }),
  ]);

  res.json({ ok: true });
});

app.get('/api/admin/export-csv', authenticateJWT, requireRole(['manager', 'admin']), async (_req, res) => {
  const logs = await prisma.timeLog.findMany({
    include: { user: true, location: true, audits: true },
    orderBy: { serverTimestamp: 'desc' },
  });

  const headers = ['Codigo', 'Trabajador', 'Centro', 'Tipo', 'Fecha_Hora_Oficial', 'Fuera_Turno', 'Corregido', 'Historial_Auditoria'];
  const rows = logs.map((l) => {
    const tipo = l.eventType === 'clock_in' ? 'ENTRADA' : 'SALIDA';
    const fecha = DateTime.fromJSDate(l.serverTimestamp).setZone('Europe/Madrid').toFormat('dd/MM/yyyy HH:mm:ss');
    const auditText = l.audits.map((a) => `${a.modifiedByEmail}: ${a.reason}`).join(' | ');
    return [
      l.user.employeeCode,
      `"${l.user.fullName}"`,
      `"${l.location.name}"`,
      tipo,
      fecha,
      l.isUnscheduled ? 'SI' : 'NO',
      l.isManualCorrection ? 'SI' : 'NO',
      `"${auditText}"`,
    ].join(';');
  });

  const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="registro_horario_legal.csv"');
  res.send(csvContent);
});

app.use('/api/hr', authenticateJWT, hrRouter);

const PORT = Number(process.env.PORT) || 3000;
initSeed().then(() => {
  app.listen(PORT, () => console.log(`Servidor de Control Horario activo en puerto ${PORT}`));
});
