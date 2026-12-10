import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import helmet from 'helmet';
import { PrismaClient } from '@prisma/client';
import { DateTime } from 'luxon';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

const prisma = new PrismaClient();
const app = express();

const PORT = Number(process.env.PORT) || 3000;
const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET || JWT_SECRET.length < 16) {
  console.error('ERROR CRÍTICO: Debes configurar una variable de entorno JWT_SECRET segura.');
  process.exit(1);
}

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, '../public')));

interface AuthUser {
  id: string;
  email: string;
  role: string;
  defaultLocationId: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

function authenticateJWT(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.split(' ')[1] : (req.query.token as string);

  if (!token) {
    return res.status(401).json({ error: 'Sesión no iniciada.' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET!) as AuthUser;
    req.user = decoded;
    next();
  } catch {
    return res.status(401).json({ error: 'Sesión expirada. Vuelve a iniciar sesión.' });
  }
}

function requireRole(roles: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Acceso denegado para tu rol.' });
    }
    next();
  };
}

function calculateMetrics(
  clockIn: Date,
  clockOut: Date,
  plannedMins: number,
  holidays: string[],
  nightStart = 22,
  nightEnd = 6
) {
  const start = DateTime.fromJSDate(clockIn).setZone('Europe/Madrid').startOf('minute');
  const end = DateTime.fromJSDate(clockOut).setZone('Europe/Madrid').startOf('minute');
  let workedMinutes = 0, nightMinutes = 0, holidayMinutes = 0;
  let cursor = start;

  while (cursor < end) {
    workedMinutes++;
    const isNight = nightStart > nightEnd
      ? cursor.hour >= nightStart || cursor.hour < nightEnd
      : cursor.hour >= nightStart && cursor.hour < nightEnd;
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

// Arranque seguro: crea el primer Admin solo si no existen usuarios en la BD
async function bootstrapProduction() {
  await prisma.companySettings.upsert({
    where: { id: 1 },
    update: {},
    create: { id: 1, nightShiftStart: 22, nightShiftEnd: 6 },
  });

  const userCount = await prisma.user.count();
  if (userCount === 0) {
    const adminEmail = (process.env.INITIAL_ADMIN_EMAIL || 'admin@tuempresa.es').toLowerCase().trim();
    const adminPass = process.env.INITIAL_ADMIN_PASSWORD || 'AdminControlHorario2026!';
    const adminName = process.env.INITIAL_ADMIN_NAME || 'Administrador Principal';

    const defaultLoc = await prisma.location.create({
      data: { name: 'Sede Central' },
    });

    await prisma.user.create({
      data: {
        employeeCode: 'ADM-001',
        fullName: adminName,
        email: adminEmail,
        passwordHash: await bcrypt.hash(adminPass, 12),
        role: 'admin',
        defaultLocationId: defaultLoc.id,
      },
    });
    console.log(`Usuario administrador inicial creado: ${adminEmail}`);
  }
}

// Healthcheck para Render / Railway
app.get('/health', (_req, res) => res.status(200).json({ status: 'ok', time: new Date().toISOString() }));

// LOGIN
app.post('/api/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Introduce email y contraseña.' });

  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase().trim() } });
  if (!user || !user.isActive || !(await bcrypt.compare(password, user.passwordHash))) {
    return res.status(401).json({ error: 'Email o contraseña incorrectos.' });
  }

  const token = jwt.sign(
    { id: user.id, email: user.email, role: user.role, defaultLocationId: user.defaultLocationId },
    JWT_SECRET!,
    { expiresIn: '14h' }
  );

  res.json({
    token,
    user: { id: user.id, fullName: user.fullName, email: user.email, role: user.role },
  });
});

// CAMBIO DE CONTRASEÑA PROPIA
app.post('/api/change-password', authenticateJWT, async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!newPassword || newPassword.length < 6) {
    return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 6 caracteres.' });
  }
  const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
  if (!user || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
    return res.status(400).json({ error: 'La contraseña actual no es correcta.' });
  }
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await bcrypt.hash(newPassword, 12) },
  });
  res.json({ ok: true });
});

// ESTADO GLOBAL SEGÚN ROL
app.get('/api/state', authenticateJWT, async (req, res) => {
  const currentUser = await prisma.user.findUnique({ where: { id: req.user!.id } });
  const locations = await prisma.location.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } });
  const holidays = await prisma.holiday.findMany({ orderBy: { holidayDate: 'asc' } });

  const isManagerOrAdmin = req.user!.role === 'manager' || req.user!.role === 'admin';

  const logWhere =
    req.user!.role === 'employee'
      ? { userId: req.user!.id }
      : req.user!.role === 'manager' && req.user!.defaultLocationId
      ? { locationId: req.user!.defaultLocationId }
      : {};

  const logs = await prisma.timeLog.findMany({
    where: logWhere,
    include: { location: true, user: { select: { fullName: true, employeeCode: true } }, audits: true },
    orderBy: { serverTimestamp: 'desc' },
    take: 100,
  });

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
        },
        orderBy: { fullName: 'asc' },
      })
    : [];

  res.json({
    user: currentUser,
    locations,
    holidays,
    logs,
    summaries,
    leaves,
    myUpcomingShifts,
    employees,
  });
});

// FICHAJE OFICIAL EN SERVIDOR (SIN GPS)
app.post('/api/clock', authenticateJWT, async (req, res) => {
  const { locationId, action } = req.body;
  const userId = req.user!.id;

  const serverNow = new Date();
  const workDateStr = DateTime.fromJSDate(serverNow).setZone('Europe/Madrid').toISODate()!;

  const lastLog = await prisma.timeLog.findFirst({
    where: { userId },
    orderBy: { serverTimestamp: 'desc' },
  });

  if (action === 'clock_in' && lastLog?.eventType === 'clock_in') {
    return res.status(400).json({ error: 'Ya tienes una jornada abierta.' });
  }
  if (action === 'clock_out' && (!lastLog || lastLog.eventType !== 'clock_in')) {
    return res.status(400).json({ error: 'No tienes una entrada activa para cerrar.' });
  }

  const shift = await prisma.shift.findUnique({
    where: { userId_dateStr: { userId, dateStr: workDateStr } },
  });
  const isUnscheduled = !shift || shift.locationId !== locationId;

  const log = await prisma.timeLog.create({
    data: {
      userId,
      locationId,
      eventType: action,
      serverTimestamp: serverNow,
      isUnscheduled,
    },
  });

  if (action === 'clock_out' && lastLog) {
    const settings = await prisma.companySettings.findUnique({ where: { id: 1 } });
    const holidays = (await prisma.holiday.findMany()).map((h) => h.holidayDate);
    const metrics = calculateMetrics(
      lastLog.serverTimestamp,
      serverNow,
      shift?.plannedMins ?? 0,
      holidays,
      settings?.nightShiftStart ?? 22,
      settings?.nightShiftEnd ?? 6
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

// SOLICITUD DE VACACIONES / AUSENCIAS
app.post('/api/leaves', authenticateJWT, async (req, res) => {
  const { type, startDate, endDate, daysCount } = req.body;
  const leave = await prisma.leaveRequest.create({
    data: {
      userId: req.user!.id,
      type,
      startDate,
      endDate,
      daysCount: Number(daysCount) || 1,
    },
  });
  res.json(leave);
});

// --- RUTAS DE GESTIÓN (MANAGER / ADMIN) ---

// 1. Crear Ubicación / Centro
app.post('/api/admin/locations', authenticateJWT, requireRole(['admin']), async (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: 'Nombre obligatorio.' });
  const loc = await prisma.location.create({ data: { name: name.trim() } });
  res.json(loc);
});

// 2. Dar de alta trabajador (individual o masivo)
app.post('/api/admin/users', authenticateJWT, requireRole(['admin']), async (req, res) => {
  const { employeeCode, fullName, email, password, role, defaultLocationId, vacationDaysBalance } = req.body;
  try {
    const user = await prisma.user.create({
      data: {
        employeeCode: employeeCode.trim(),
        fullName: fullName.trim(),
        email: email.toLowerCase().trim(),
        passwordHash: await bcrypt.hash(password || '123456', 12),
        role: role || 'employee',
        defaultLocationId: defaultLocationId || null,
        vacationDaysBalance: Number(vacationDaysBalance ?? 22),
      },
    });
    res.json({ ok: true, id: user.id });
  } catch (e: any) {
    res.status(400).json({ error: 'El código de empleado o email ya existe.' });
  }
});

// 3. Asignar turno móvil
app.post('/api/admin/shifts', authenticateJWT, requireRole(['manager', 'admin']), async (req, res) => {
  const { userId, locationId, dateStr, plannedMins } = req.body;
  const shift = await prisma.shift.upsert({
    where: { userId_dateStr: { userId, dateStr } },
    update: { locationId, plannedMins: Number(plannedMins) },
    create: { userId, locationId, dateStr, plannedMins: Number(plannedMins) },
  });
  res.json(shift);
});

// 4. Añadir día festivo
app.post('/api/admin/holidays', authenticateJWT, requireRole(['admin']), async (req, res) => {
  const { holidayDate, name } = req.body;
  const holiday = await prisma.holiday.upsert({
    where: { holidayDate },
    update: { name },
    create: { holidayDate, name },
  });
  res.json(holiday);
});

// 5. Aprobar / Rechazar vacaciones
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

// 6. Corrección auditada de fichaje (con motivo obligatorio)
app.post('/api/admin/correct', authenticateJWT, requireRole(['manager', 'admin']), async (req, res) => {
  const { timeLogId, newTimestamp, reason } = req.body;
  if (!reason || reason.trim().length < 5) {
    return res.status(400).json({ error: 'Indica un motivo detallado (mínimo 5 caracteres) para Inspección.' });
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

// 7. Exportar CSV mensual para gestoría e Inspección
app.get('/api/admin/export-csv', authenticateJWT, requireRole(['manager', 'admin']), async (req, res) => {
  const users = await prisma.user.findMany({
    where: { isActive: true },
    include: {
      defaultLocation: true,
      summaries: true,
      timeLogs: { where: { isManualCorrection: true } },
    },
    orderBy: { fullName: 'asc' },
  });

  const fmtHHMM = (mins: number) => {
    const sign = mins < 0 ? '-' : '';
    const abs = Math.abs(mins);
    return `${sign}${Math.floor(abs / 60)}:${String(abs % 60).padStart(2, '0')}`;
  };

  const headers = [
    'Codigo_Empleado',
    'Nombre_Completo',
    'Centro_Habitual',
    'Horas_Planificadas',
    'Horas_Trabajadas',
    'Horas_Nocturnas',
    'Horas_Festivas',
    'Saldo_Bolsa_Acumulado',
    'Vacaciones_Disponibles',
    'Fichajes_Corregidos_Auditados',
  ];

  const rows = users.map((u) => {
    const totals = u.summaries.reduce(
      (acc, s) => {
        acc.planned += s.plannedMinutes;
        acc.worked += s.workedMinutes;
        acc.night += s.nightMinutes;
        acc.holiday += s.holidayMinutes;
        return acc;
      },
      { planned: 0, worked: 0, night: 0, holiday: 0 }
    );

    return [
      u.employeeCode,
      `"${u.fullName}"`,
      `"${u.defaultLocation?.name ?? 'Sin asignar'}"`,
      fmtHHMM(totals.planned),
      fmtHHMM(totals.worked),
      fmtHHMM(totals.night),
      fmtHHMM(totals.holiday),
      fmtHHMM(u.hourBankBalanceMinutes),
      u.vacationDaysBalance.toString(),
      u.timeLogs.length.toString(),
    ].join(';');
  });

  const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\n');
  const filename = `control_horario_${DateTime.now().setZone('Europe/Madrid').toISODate()}.csv`;

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(csvContent);
});

bootstrapProduction()
  .then(() => {
    app.listen(PORT, () => console.log(`Servidor de Control Horario activo en puerto ${PORT}`));
  })
  .catch((err) => {
    console.error('Error al iniciar aplicación:', err);
    process.exit(1);
  });
