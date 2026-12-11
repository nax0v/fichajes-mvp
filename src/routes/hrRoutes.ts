import { Router, Request, Response, NextFunction } from 'express';
import { PrismaClient } from '@prisma/client';
import { DateTime } from 'luxon';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();
const hrRouter = Router();

const ALLOWED_MIMES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB máximo por documento

// Middleware interno: solo Encargado o Administrador
function requireManagerOrAdmin(req: Request, res: Response, next: NextFunction) {
  const role = (req as any).user?.role;
  if (role !== 'manager' && role !== 'admin') {
    return res.status(403).json({ error: 'Acceso denegado: solo Encargados o Administradores.' });
  }
  next();
}

// Middleware interno: solo Administrador
function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const role = (req as any).user?.role;
  if (role !== 'admin') {
    return res.status(403).json({ error: 'Acceso denegado: solo Administradores.' });
  }
  next();
}

// 1. DASHBOARD EJECUTIVO EN TIEMPO REAL + ALERTAS DOCUMENTALES (<= 30 DÍAS)
hrRouter.get('/dashboard', requireManagerOrAdmin, async (req: Request, res: Response) => {
  try {
    const madridNow = DateTime.now().setZone('Europe/Madrid');
    const todayStr = madridNow.toISODate()!;
    const alertLimitStr = madridNow.plus({ days: 30 }).toISODate()!;

    const users = await prisma.user.findMany({
      where: { isActive: true },
      include: {
        defaultLocation: true,
        timeLogs: {
          orderBy: { serverTimestamp: 'desc' },
          take: 1,
          include: { location: true },
        },
        shifts: { where: { dateStr: todayStr } },
        leaves: {
          where: {
            status: 'approved',
            startDate: { lte: todayStr },
            endDate: { gte: todayStr },
          },
        },
      },
      orderBy: { fullName: 'asc' },
    });

    const workingNow: any[] = [];
    const onLeaveToday: any[] = [];
    const pendingClockIn: any[] = [];
    const offShift: any[] = [];

    for (const u of users) {
      const lastLog = u.timeLogs[0];
      const isWorking = lastLog?.eventType === 'clock_in';
      const activeLeave = u.leaves[0];
      const todayShift = u.shifts[0];

      if (isWorking) {
        workingNow.push({
          id: u.id,
          employeeCode: u.employeeCode,
          fullName: u.fullName,
          jobTitle: u.jobTitle || 'Sin puesto',
          locationName: lastLog.location.name,
          since: lastLog.serverTimestamp,
          isUnscheduled: lastLog.isUnscheduled,
        });
      } else if (activeLeave) {
        onLeaveToday.push({
          id: u.id,
          employeeCode: u.employeeCode,
          fullName: u.fullName,
          type: activeLeave.type,
          endDate: activeLeave.endDate,
        });
      } else if (todayShift) {
        pendingClockIn.push({
          id: u.id,
          employeeCode: u.employeeCode,
          fullName: u.fullName,
          locationName: u.defaultLocation?.name || 'Sin centro',
        });
      } else {
        offShift.push({
          id: u.id,
          employeeCode: u.employeeCode,
          fullName: u.fullName,
        });
      }
    }

    // Documentos caducados o que caducan en los próximos 30 días (sin traer fileData)
    const expiringDocs = await prisma.employeeDocument.findMany({
      where: {
        expirationDate: { not: null, lte: alertLimitStr },
        user: { isActive: true },
      },
      select: {
        id: true,
        title: true,
        category: true,
        expirationDate: true,
        fileName: true,
        user: { select: { id: true, fullName: true, employeeCode: true } },
      },
      orderBy: { expirationDate: 'asc' },
    });

    const formattedAlerts = expiringDocs.map((doc) => {
      const exp = DateTime.fromISO(doc.expirationDate!, { zone: 'Europe/Madrid' });
      const daysLeft = Math.ceil(exp.diff(madridNow.startOf('day'), 'days').days);
      return { ...doc, daysLeft, isExpired: daysLeft < 0 };
    });

    res.json({
      kpis: {
        totalActive: users.length,
        workingCount: workingNow.length,
        onLeaveCount: onLeaveToday.length,
        pendingCount: pendingClockIn.length,
        docAlertsCount: formattedAlerts.length,
      },
      workingNow,
      onLeaveToday,
      pendingClockIn,
      expiringDocs: formattedAlerts,
    });
  } catch (err: any) {
    res.status(500).json({ error: 'Error cargando dashboard', details: err.message });
  }
});

// 2. FICHA PERSONAL DE EMPLEADO + LISTADO DE DOCUMENTOS (SIN BINARIO PESADO)
hrRouter.get('/employees/:id', requireManagerOrAdmin, async (req: Request, res: Response) => {
  try {
    const employee = await prisma.user.findUnique({
      where: { id: req.params.id },
      select: {
        id: true,
        employeeCode: true,
        fullName: true,
        email: true,
        role: true,
        defaultLocationId: true,
        vacationDaysBalance: true,
        hourBankBalanceMinutes: true,
        dni: true,
        phone: true,
        jobTitle: true,
        contractType: true,
        hireDate: true,
        documents: {
          select: {
            id: true,
            title: true,
            category: true,
            expirationDate: true,
            notes: true,
            fileName: true,
            mimeType: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!employee) return res.status(404).json({ error: 'Empleado no encontrado' });
    res.json(employee);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 3. ACTUALIZAR DATOS PERSONALES, CONTRATO Y CUENTA DE UN EMPLEADO
hrRouter.patch('/employees/:id', requireManagerOrAdmin, async (req: Request, res: Response) => {
  try {
    const {
      employeeCode,
      fullName,
      email,
      role,
      password,
      dni,
      phone,
      jobTitle,
      contractType,
      hireDate,
      vacationDaysBalance,
      hourBankBalanceMinutes,
      defaultLocationId,
    } = req.body;

    const data: any = {};

    if (employeeCode !== undefined) data.employeeCode = String(employeeCode).trim();
    if (fullName !== undefined) data.fullName = String(fullName).trim();
    if (email !== undefined) data.email = String(email).trim().toLowerCase();
    if (role !== undefined && (req as any).user?.role === 'admin') data.role = role;
    if (password && String(password).trim().length >= 6) {
      data.passwordHash = await bcrypt.hash(String(password).trim(), 10);
    }

    if (dni !== undefined) data.dni = dni || null;
    if (phone !== undefined) data.phone = phone || null;
    if (jobTitle !== undefined) data.jobTitle = jobTitle || null;
    if (contractType !== undefined) data.contractType = contractType || null;
    if (hireDate !== undefined) data.hireDate = hireDate || null;
    if (vacationDaysBalance !== undefined) data.vacationDaysBalance = Number(vacationDaysBalance);
    if (hourBankBalanceMinutes !== undefined) data.hourBankBalanceMinutes = Number(hourBankBalanceMinutes);
    if (defaultLocationId !== undefined) data.defaultLocationId = defaultLocationId || null;

    const updated = await prisma.user.update({
      where: { id: req.params.id },
      data,
    });

    res.json({ ok: true, id: updated.id });
  } catch (err: any) {
    if (err.code === 'P2002') {
      return res.status(400).json({ error: 'El código de empleado o el correo ya están en uso.' });
    }
    res.status(500).json({ error: 'No se pudo actualizar la ficha', details: err.message });
  }
});

// 3B. ELIMINAR EMPLEADO (SOLO ADMINISTRADOR)
hrRouter.delete('/employees/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const authUser = (req as any).user;
    const targetId = req.params.id;

    if (authUser?.id === targetId) {
      return res.status(400).json({ error: 'No puedes eliminar tu propio usuario administrador.' });
    }

    const existing = await prisma.user.findUnique({ where: { id: targetId } });
    if (!existing) {
      return res.status(404).json({ error: 'Empleado no encontrado.' });
    }

    await prisma.$transaction([
      prisma.employeeDocument.deleteMany({ where: { userId: targetId } }),
      prisma.shift.deleteMany({ where: { userId: targetId } }),
      prisma.leaveRequest.deleteMany({ where: { userId: targetId } }),
      prisma.dailyWorkSummary.deleteMany({ where: { userId: targetId } }),
      prisma.timeLog.deleteMany({ where: { userId: targetId } }),
      prisma.user.delete({ where: { id: targetId } }),
    ]);

    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: 'No se pudo eliminar el empleado.', details: err.message });
  }
});

// 4. SUBIR DOCUMENTO (FOTO JPG/PNG/WEBP O PDF EN BASE64 -> POSTGRESQL BYTEA)
hrRouter.post('/employees/:id/documents', requireManagerOrAdmin, async (req: Request, res: Response) => {
  try {
    const { title, category, expirationDate, notes, fileName, mimeType, fileBase64 } = req.body;

    if (!title || !category) {
      return res.status(400).json({ error: 'Título y categoría son obligatorios.' });
    }

    let fileBuffer: Buffer | null = null;
    if (fileBase64 && mimeType) {
      if (!ALLOWED_MIMES.includes(mimeType)) {
        return res.status(400).json({ error: 'Formato no permitido. Usa PDF, JPG, PNG o WEBP.' });
      }
      const cleanBase64 = fileBase64.includes(',') ? fileBase64.split(',')[1] : fileBase64;
      fileBuffer = Buffer.from(cleanBase64, 'base64');

      if (fileBuffer.length > MAX_FILE_BYTES) {
        return res.status(400).json({ error: 'El archivo supera el límite máximo de 5 MB.' });
      }
    }

    const doc = await prisma.employeeDocument.create({
      data: {
        userId: req.params.id,
        title: title.trim(),
        category,
        expirationDate: expirationDate || null,
        notes: notes?.trim() || null,
        fileName: fileName || null,
        mimeType: mimeType || null,
        fileData: fileBuffer,
      },
      select: {
        id: true,
        title: true,
        category: true,
        expirationDate: true,
        fileName: true,
      },
    });

    res.status(201).json(doc);
  } catch (err: any) {
    res.status(500).json({ error: 'Error al guardar el documento', details: err.message });
  }
});

// 5. DESCARGAR / VISUALIZAR FOTO O PDF DESDE POSTGRESQL
hrRouter.get('/documents/:docId/file', async (req: Request, res: Response) => {
  try {
    const doc = await prisma.employeeDocument.findUnique({
      where: { id: req.params.docId },
    });

    if (!doc || !doc.fileData || !doc.mimeType) {
      return res.status(404).send('Archivo no encontrado.');
    }

    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${doc.fileName || 'documento'}"`);
    res.send(doc.fileData);
  } catch (err: any) {
    res.status(500).send('Error al recuperar el archivo.');
  }
});

// 6. ELIMINAR DOCUMENTO
hrRouter.delete('/documents/:docId', requireManagerOrAdmin, async (req: Request, res: Response) => {
  try {
    await prisma.employeeDocument.delete({ where: { id: req.params.docId } });
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: 'No se pudo eliminar el documento.' });
  }
});

export default hrRouter;
