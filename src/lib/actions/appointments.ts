'use server'

import { authActionClient } from '@/lib/actions/client'
import { getAppointmentsQuerySchema, createAppointmentSchema, updateAppointmentSchema, deleteAppointmentSchema, moveAppointmentSchema, saveAppointmentNoteSchema, fetchServiceNotesByDogSchema, fetchWeeklyAgendaDataSchema, fetchAppointmentPriceSchema, reassignStaffSchema, closeAppointmentSchema, reopenAppointmentSchema } from '@/lib/validations/appointments'
import { getAppointmentsByDateAndLocationGroupedByUser, getAppointmentById, getAppointmentsForExport, getLastVisitForDog, getServiceNotesByDog, getUnplannedAppointments, getWeeklyAppointmentsByPerson, getWeeklyAppointmentsByStation } from '@/lib/queries/appointments'
import { isDaPianificare } from '@/lib/utils/appointment'
import { getStaffStatusForDate, getActiveUsers, getWeeklyStaffShifts } from '@/lib/queries/staff'
import { getLocationBusinessHours } from '@/lib/queries/locations'
import { getDogsByClient } from '@/lib/queries/dogs'
import { getStationsByLocation, getServicesForStation } from '@/lib/queries/stations'
import { getServices, getServiceById, getAppointmentPrice } from '@/lib/queries/services'
import { timeToMinutes, UNASSIGNED_KEY } from '@/lib/utils/schedule'
import { addDays, parseISO, format } from 'date-fns'
import { z } from 'zod'
import { db } from '@/lib/db'
import { appointments, stationServices, userLocationAssignments, users } from '@/lib/db/schema'
import { eq, and, lt, gt, gte, asc, ne } from 'drizzle-orm'

export const fetchWeeklyAgendaData = authActionClient
  .schema(fetchWeeklyAgendaDataSchema)
  .action(async ({ parsedInput, ctx }) => {
    const { locationId, weekStart } = parsedInput
    const weekEnd = format(addDays(parseISO(weekStart), 6), 'yyyy-MM-dd')

    const [allUsers, staffShiftsRaw, stationAppts, personAppts, stationsRaw, businessHoursRaw] = await Promise.all([
      getActiveUsers(ctx.tenantId),
      getWeeklyStaffShifts(weekStart, weekEnd, locationId, ctx.tenantId),
      getWeeklyAppointmentsByStation(weekStart, weekEnd, locationId, ctx.tenantId),
      getWeeklyAppointmentsByPerson(weekStart, weekEnd, locationId, ctx.tenantId),
      getStationsByLocation(locationId, ctx.tenantId),
      getLocationBusinessHours(locationId, ctx.tenantId),
    ])

    const staffWithShifts = allUsers.filter(u => (staffShiftsRaw[u.id]?.length ?? 0) > 0)

    const appointmentsByStation: Record<string, { id: string; stationId: string; startTime: Date; endTime: Date }[]> = {}
    for (const appt of stationAppts) {
      if (!appointmentsByStation[appt.stationId]) appointmentsByStation[appt.stationId] = []
      appointmentsByStation[appt.stationId].push(appt)
    }

    const appointmentsByPerson: Record<string, { id: string; startTime: Date; endTime: Date }[]> = {}
    for (const appt of personAppts) {
      const key = appt.userId ?? UNASSIGNED_KEY
      if (!appointmentsByPerson[key]) appointmentsByPerson[key] = []
      appointmentsByPerson[key].push({ id: appt.id, startTime: appt.startTime, endTime: appt.endTime })
    }

    return {
      staff: staffWithShifts,
      staffShifts: staffShiftsRaw,
      stations: stationsRaw.map(s => ({ id: s.id, name: s.name })),
      appointmentsByStation,
      appointmentsByPerson,
      businessHours: businessHoursRaw,
    }
  })

/**
 * Vassoio "Da pianificare": gli appuntamenti della settimana a cui manca ancora
 * postazione, collaboratore o servizio.
 */
export const fetchUnplannedAppointments = authActionClient
  .schema(fetchWeeklyAgendaDataSchema)
  .action(async ({ parsedInput, ctx }) => {
    const { locationId, weekStart } = parsedInput
    const weekEnd = format(addDays(parseISO(weekStart), 6), 'yyyy-MM-dd')

    const rows = await getUnplannedAppointments(weekStart, weekEnd, locationId, ctx.tenantId)
    return { unplanned: rows.filter(isDaPianificare) }
  })

export const getAgendaData = authActionClient
  .schema(getAppointmentsQuerySchema)
  .action(async ({ parsedInput, ctx }) => {
    const { locationId, date } = parsedInput
    const [appts, staff, businessHours, stationsRaw] = await Promise.all([
      getAppointmentsByDateAndLocationGroupedByUser(date, locationId, ctx.tenantId),
      getStaffStatusForDate(locationId, date, ctx.tenantId),
      getLocationBusinessHours(locationId, ctx.tenantId),
      getStationsByLocation(locationId, ctx.tenantId),
    ])

    return {
      appointments: appts,
      staff,
      businessHours,
      stations: stationsRaw.map(s => ({ id: s.id, name: s.name })),
    }
  })

/**
 * Ritorna l'orario di fine turno se l'appuntamento lo supera, altrimenti null.
 * Il controllo scatta solo se l'inizio dell'appuntamento cade dentro un turno del collaboratore.
 */
async function getExceededShiftEnd(
  userId: string,
  date: string,
  startTime: Date,
  endTime: Date,
  tenantId: string
): Promise<string | null> {
  const shiftsForDate = await db
    .select({ startTime: userLocationAssignments.startTime, endTime: userLocationAssignments.endTime })
    .from(userLocationAssignments)
    .where(and(
      eq(userLocationAssignments.userId, userId),
      eq(userLocationAssignments.date, date),
      eq(userLocationAssignments.tenantId, tenantId)
    ))

  if (shiftsForDate.length === 0) return null

  const appointmentStartMinutes = startTime.getUTCHours() * 60 + startTime.getUTCMinutes()
  const appointmentEndMinutes = endTime.getUTCHours() * 60 + endTime.getUTCMinutes()
  const coveringShift = shiftsForDate.find(s => {
    const shiftStart = timeToMinutes(s.startTime)
    const shiftEnd = timeToMinutes(s.endTime)
    return appointmentStartMinutes >= shiftStart && appointmentStartMinutes < shiftEnd
  })

  if (coveringShift && appointmentEndMinutes > timeToMinutes(coveringShift.endTime)) {
    return coveringShift.endTime
  }
  return null
}

async function findAlternativeSlots(
  userId: string,
  date: string,
  durationMinutes: number,
  tenantId: string
): Promise<string[]> {
  const dayStart = new Date(date + 'T00:00:00.000Z')
  const dayEnd = new Date(date + 'T23:59:59.999Z')

  const openMinutes = timeToMinutes('08:00')
  const closeMinutes = timeToMinutes('20:00')

  const existing = await db
    .select({
      startTime: appointments.startTime,
      endTime: appointments.endTime,
    })
    .from(appointments)
    .where(
      and(
        eq(appointments.userId, userId),
        eq(appointments.tenantId, tenantId),
        gte(appointments.startTime, dayStart),
        lt(appointments.startTime, dayEnd)
      )
    )
    .orderBy(asc(appointments.startTime))

  const occupied = existing.map((a) => ({
    start: a.startTime.getUTCHours() * 60 + a.startTime.getUTCMinutes(),
    end: a.endTime.getUTCHours() * 60 + a.endTime.getUTCMinutes(),
  }))

  const alternatives: string[] = []
  for (let m = openMinutes; m + durationMinutes <= closeMinutes; m += 30) {
    const slotEnd = m + durationMinutes
    const hasConflict = occupied.some((o) => m < o.end && slotEnd > o.start)
    if (!hasConflict) {
      const h = Math.floor(m / 60)
      const min = m % 60
      alternatives.push(`${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`)
    }
    if (alternatives.length >= 3) break
  }

  return alternatives
}

async function findAlternativeStaff(
  excludeUserId: string,
  locationId: string,
  date: string,
  startTime: Date,
  endTime: Date,
  tenantId: string
): Promise<{ id: string; name: string }[]> {
  const shifts = await db
    .select({
      userId: userLocationAssignments.userId,
      shiftStart: userLocationAssignments.startTime,
      shiftEnd: userLocationAssignments.endTime,
    })
    .from(userLocationAssignments)
    .where(
      and(
        eq(userLocationAssignments.locationId, locationId),
        eq(userLocationAssignments.date, date),
        eq(userLocationAssignments.tenantId, tenantId)
      )
    )

  const apptStartMin = startTime.getUTCHours() * 60 + startTime.getUTCMinutes()
  const apptEndMin = endTime.getUTCHours() * 60 + endTime.getUTCMinutes()

  const candidateIds = [...new Set(
    shifts
      .filter(s => {
        if (s.userId === excludeUserId) return false
        const sStart = timeToMinutes(s.shiftStart)
        const sEnd = timeToMinutes(s.shiftEnd)
        return apptStartMin >= sStart && apptEndMin <= sEnd
      })
      .map(s => s.userId)
  )]

  if (candidateIds.length === 0) return []

  const dayStart = new Date(date + 'T00:00:00.000Z')
  const dayEnd = new Date(date + 'T23:59:59.999Z')

  const conflictingAppts = await db
    .select({ userId: appointments.userId })
    .from(appointments)
    .where(
      and(
        eq(appointments.tenantId, tenantId),
        gte(appointments.startTime, dayStart),
        lt(appointments.startTime, dayEnd),
        lt(appointments.startTime, endTime),
        gt(appointments.endTime, startTime)
      )
    )

  const busyUserIds = new Set(conflictingAppts.map(a => a.userId))
  const freeIds = candidateIds.filter(id => !busyUserIds.has(id))
  if (freeIds.length === 0) return []

  const staffRows = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(and(eq(users.tenantId, tenantId), eq(users.isActive, true)))
    .orderBy(asc(users.sortOrder), asc(users.name))

  return staffRows.filter(u => freeIds.includes(u.id)).slice(0, 3)
}

export const fetchStationsForLocation = authActionClient
  .schema(z.object({ locationId: z.string().uuid() }))
  .action(async ({ parsedInput, ctx }) => {
    const stations = await getStationsByLocation(parsedInput.locationId, ctx.tenantId)
    return { stations: stations.map((s) => ({ id: s.id, name: s.name })) }
  })

export const fetchDogsForClient = authActionClient
  .schema(z.object({ clientId: z.string().uuid() }))
  .action(async ({ parsedInput, ctx }) => {
    const dogs = await getDogsByClient(parsedInput.clientId, ctx.tenantId)
    return { dogs }
  })

export const fetchServicesForStation = authActionClient
  .schema(z.object({ stationId: z.string().uuid() }))
  .action(async ({ parsedInput, ctx }) => {
    const services = await getServicesForStation(parsedInput.stationId, ctx.tenantId)
    return { services }
  })

export const fetchAllServices = authActionClient
  .schema(z.object({}))
  .action(async ({ ctx }) => {
    const allServices = await getServices(ctx.tenantId)
    return { services: allServices }
  })

export const createAppointment = authActionClient
  .schema(createAppointmentSchema)
  .action(async ({ parsedInput, ctx }) => {
    const { userId, locationId, stationId, date, time, clientId, dogId, serviceId, duration, price, notes, allowExceedShift, allowOverlap } = parsedInput

    // 1. Calcola startTime e endTime
    const startTime = new Date(`${date}T${time}:00.000Z`)
    const endTime = new Date(startTime.getTime() + duration * 60 * 1000)

    // 2. Validare servizio abilitato sulla postazione (solo se stationId fornito)
    if (stationId) {
      const [stationService] = await db
        .select({ serviceId: stationServices.serviceId })
        .from(stationServices)
        .where(
          and(
            eq(stationServices.stationId, stationId),
            eq(stationServices.serviceId, serviceId),
            eq(stationServices.tenantId, ctx.tenantId)
          )
        )
        .limit(1)

      if (!stationService) {
        throw new Error('Servizio non abilitato su questa postazione')
      }
    }

    if (userId) {
      // 3. Verifica non-sovrapposizione per persona (userId)
      const conflicts = await db
        .select({ id: appointments.id })
        .from(appointments)
        .where(
          and(
            eq(appointments.userId, userId),
            eq(appointments.tenantId, ctx.tenantId),
            lt(appointments.startTime, endTime),
            gt(appointments.endTime, startTime)
          )
        )
        .limit(1)

      if (!allowOverlap && conflicts.length > 0) {
        const [alternatives, alternativeStaff] = await Promise.all([
          findAlternativeSlots(userId, date, duration, ctx.tenantId),
          findAlternativeStaff(userId, locationId, date, startTime, endTime, ctx.tenantId),
        ])
        return {
          error: {
            code: 'SLOT_OCCUPIED' as const,
            message: "Lo slot e' gia' occupato",
            alternatives,
            alternativeStaff,
          },
        }
      }

      // 4. Validazione turno persona (per data specifica).
      // Superabile: il client richiede conferma e rilancia con allowExceedShift.
      if (!allowExceedShift) {
        const shiftEndTime = await getExceededShiftEnd(userId, date, startTime, endTime, ctx.tenantId)
        if (shiftEndTime) {
          return {
            error: {
              code: 'EXCEEDS_SHIFT_TIME' as const,
              message: "L'appuntamento supera la fine del turno",
              shiftEndTime,
            },
          }
        }
      }
    } else if (stationId) {
      // Nessun collaboratore assegnato: verifica non-sovrapposizione sulla postazione,
      // altrimenti due appuntamenti "da assegnare" si impilerebbero senza avviso.
      const stationConflicts = await db
        .select({ id: appointments.id })
        .from(appointments)
        .where(
          and(
            eq(appointments.stationId, stationId),
            eq(appointments.tenantId, ctx.tenantId),
            lt(appointments.startTime, endTime),
            gt(appointments.endTime, startTime)
          )
        )
        .limit(1)

      if (!allowOverlap && stationConflicts.length > 0) {
        return {
          error: {
            code: 'SLOT_OCCUPIED' as const,
            message: "Lo slot e' gia' occupato su questa postazione",
          },
        }
      }
    }

    // 5. INSERT
    const [created] = await db
      .insert(appointments)
      .values({
        clientId,
        dogId,
        locationId,
        serviceId,
        userId: userId ?? null,
        stationId: stationId ?? null,
        startTime,
        endTime,
        price,
        notes: notes?.trim() ? notes.trim() : null,
        tenantId: ctx.tenantId,
      })
      .returning()

    return { appointment: created }
  })

export const updateAppointment = authActionClient
  .schema(updateAppointmentSchema)
  .action(async ({ parsedInput, ctx }) => {
    const { id, userId, stationId, clientId, dogId, serviceId, duration, price, allowExceedShift, allowOverlap } = parsedInput

    const [existing] = await db
      .select({ startTime: appointments.startTime })
      .from(appointments)
      .where(and(eq(appointments.id, id), eq(appointments.tenantId, ctx.tenantId)))
      .limit(1)

    if (!existing) throw new Error('Appuntamento non trovato')

    const startTime = existing.startTime
    const endTime = new Date(startTime.getTime() + duration * 60 * 1000)
    const dateStr = format(startTime, 'yyyy-MM-dd')

    // Validare servizio abilitato sulla postazione: ha senso solo quando entrambi
    // sono stati decisi. Un appuntamento ancora da pianificare puo' avere l'uno
    // senza l'altro.
    if (stationId && serviceId) {
      const [stationService] = await db
        .select({ serviceId: stationServices.serviceId })
        .from(stationServices)
        .where(
          and(
            eq(stationServices.stationId, stationId),
            eq(stationServices.serviceId, serviceId),
            eq(stationServices.tenantId, ctx.tenantId)
          )
        )
        .limit(1)

      if (!stationService) {
        throw new Error('Servizio non abilitato su questa postazione')
      }
    }

    if (userId) {
      const conflicts = await db
        .select({ id: appointments.id })
        .from(appointments)
        .where(
          and(
            eq(appointments.userId, userId),
            eq(appointments.tenantId, ctx.tenantId),
            ne(appointments.id, id),
            lt(appointments.startTime, endTime),
            gt(appointments.endTime, startTime)
          )
        )
        .limit(1)

      if (!allowOverlap && conflicts.length > 0) {
        return {
          error: {
            code: 'SLOT_OCCUPIED' as const,
            message: "Lo slot e' gia' occupato",
          },
        }
      }

      if (!allowExceedShift) {
        const shiftEndTime = await getExceededShiftEnd(userId, dateStr, startTime, endTime, ctx.tenantId)
        if (shiftEndTime) {
          return {
            error: {
              code: 'EXCEEDS_SHIFT_TIME' as const,
              message: "L'appuntamento supera la fine del turno",
              shiftEndTime,
            },
          }
        }
      }
    } else if (stationId) {
      const stationConflicts = await db
        .select({ id: appointments.id })
        .from(appointments)
        .where(
          and(
            eq(appointments.stationId, stationId),
            eq(appointments.tenantId, ctx.tenantId),
            ne(appointments.id, id),
            lt(appointments.startTime, endTime),
            gt(appointments.endTime, startTime)
          )
        )
        .limit(1)

      if (!allowOverlap && stationConflicts.length > 0) {
        return {
          error: {
            code: 'SLOT_OCCUPIED' as const,
            message: "Lo slot e' gia' occupato su questa postazione",
          },
        }
      }
    }

    await db
      .update(appointments)
      .set({
        clientId,
        dogId,
        serviceId: serviceId ?? null,
        userId: userId ?? null,
        stationId: stationId ?? null,
        endTime,
        price: price ?? null,
        updatedAt: new Date(),
      })
      .where(and(eq(appointments.id, id), eq(appointments.tenantId, ctx.tenantId)))

    return { success: true }
  })

export const fetchAppointmentDetail = authActionClient
  .schema(z.object({ id: z.string().uuid() }))
  .action(async ({ parsedInput, ctx }) => {
    const appointment = await getAppointmentById(parsedInput.id, ctx.tenantId)
    if (!appointment) {
      throw new Error('Appuntamento non trovato')
    }
    return { appointment }
  })

export const deleteAppointment = authActionClient
  .schema(deleteAppointmentSchema)
  .action(async ({ parsedInput, ctx }) => {
    const [existing] = await db
      .select({ id: appointments.id })
      .from(appointments)
      .where(
        and(
          eq(appointments.id, parsedInput.id),
          eq(appointments.tenantId, ctx.tenantId)
        )
      )
      .limit(1)

    if (!existing) {
      throw new Error('Appuntamento non trovato')
    }

    await db
      .delete(appointments)
      .where(
        and(
          eq(appointments.id, parsedInput.id),
          eq(appointments.tenantId, ctx.tenantId)
        )
      )

    return { success: true }
  })

export const saveAppointmentNote = authActionClient
  .schema(saveAppointmentNoteSchema)
  .action(async ({ parsedInput, ctx }) => {
    const [existing] = await db
      .select({ id: appointments.id })
      .from(appointments)
      .where(and(eq(appointments.id, parsedInput.id), eq(appointments.tenantId, ctx.tenantId)))
      .limit(1)
    if (!existing) throw new Error('Appuntamento non trovato')
    await db
      .update(appointments)
      .set({ notes: parsedInput.notes || null, updatedAt: new Date() })
      .where(and(eq(appointments.id, parsedInput.id), eq(appointments.tenantId, ctx.tenantId)))
    return { success: true }
  })

/**
 * Chiusura dell'appuntamento: a prestazione finita si conferma il prezzo
 * effettivamente incassato e l'appuntamento risulta chiuso.
 *
 * Senza servizio non c'e' una prestazione da confermare: va prima pianificato.
 */
export const closeAppointment = authActionClient
  .schema(closeAppointmentSchema)
  .action(async ({ parsedInput, ctx }) => {
    const [existing] = await db
      .select({ id: appointments.id, serviceId: appointments.serviceId, closedAt: appointments.closedAt })
      .from(appointments)
      .where(and(eq(appointments.id, parsedInput.id), eq(appointments.tenantId, ctx.tenantId)))
      .limit(1)
    if (!existing) throw new Error('Appuntamento non trovato')
    if (!existing.serviceId) {
      return { error: { code: 'MISSING_SERVICE', message: 'Scegli prima il servizio: senza, non c’è una prestazione da chiudere' } }
    }
    if (existing.closedAt) {
      return { error: { code: 'ALREADY_CLOSED', message: 'Appuntamento già chiuso' } }
    }

    await db
      .update(appointments)
      .set({
        price: parsedInput.price,
        closedAt: new Date(),
        closedByUserId: ctx.userId,
        updatedAt: new Date(),
      })
      .where(and(eq(appointments.id, parsedInput.id), eq(appointments.tenantId, ctx.tenantId)))

    return { success: true }
  })

/** Riapre un appuntamento chiuso per errore: il prezzo confermato resta. */
export const reopenAppointment = authActionClient
  .schema(reopenAppointmentSchema)
  .action(async ({ parsedInput, ctx }) => {
    await db
      .update(appointments)
      .set({ closedAt: null, closedByUserId: null, updatedAt: new Date() })
      .where(and(eq(appointments.id, parsedInput.id), eq(appointments.tenantId, ctx.tenantId)))
    return { success: true }
  })

export const fetchServiceNotesByDog = authActionClient
  .schema(fetchServiceNotesByDogSchema)
  .action(async ({ parsedInput, ctx }) => {
    const serviceNotes = await getServiceNotesByDog(
      parsedInput.dogId,
      parsedInput.excludeAppointmentId ?? null,
      ctx.tenantId
    )
    return { serviceNotes }
  })

/** Appuntamenti di un periodo, per l'export in Excel. */
export const fetchAppointmentsForExport = authActionClient
  .schema(z.object({
    locationId: z.string().uuid(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }))
  .action(async ({ parsedInput, ctx }) => {
    const rows = await getAppointmentsForExport(
      parsedInput.locationId,
      parsedInput.from,
      parsedInput.to,
      ctx.tenantId
    )
    return { rows }
  })

/** Chi ha fatto il cane l'ultima volta, cosa e a quanto. */
export const fetchLastDogVisit = authActionClient
  .schema(z.object({
    dogId: z.string().uuid(),
    excludeAppointmentId: z.string().uuid().optional(),
  }))
  .action(async ({ parsedInput, ctx }) => {
    const lastVisit = await getLastVisitForDog(
      parsedInput.dogId,
      ctx.tenantId,
      parsedInput.excludeAppointmentId ?? null
    )
    return { lastVisit }
  })

export const fetchAppointmentPrice = authActionClient
  .schema(fetchAppointmentPriceSchema)
  .action(async ({ parsedInput, ctx }) => {
    const { serviceId, coatType, sizeType } = parsedInput
    const basePrice = await getAppointmentPrice(serviceId, coatType ?? null, sizeType ?? null, ctx.tenantId)
    return { basePrice }
  })

export const fetchActiveUsers = authActionClient
  .schema(z.object({}))
  .action(async ({ ctx }) => {
    const users = await getActiveUsers(ctx.tenantId)
    return { users }
  })

export const reassignStaff = authActionClient
  .schema(reassignStaffSchema)
  .action(async ({ parsedInput, ctx }) => {
    const { id, userId, allowOverlap } = parsedInput

    const [existing] = await db
      .select({ startTime: appointments.startTime, endTime: appointments.endTime })
      .from(appointments)
      .where(and(eq(appointments.id, id), eq(appointments.tenantId, ctx.tenantId)))
      .limit(1)

    if (!existing) throw new Error('Appuntamento non trovato')

    const conflicts = await db
      .select({ id: appointments.id })
      .from(appointments)
      .where(
        and(
          eq(appointments.userId, userId),
          eq(appointments.tenantId, ctx.tenantId),
          ne(appointments.id, id),
          lt(appointments.startTime, existing.endTime),
          gt(appointments.endTime, existing.startTime)
        )
      )
      .limit(1)

    if (!allowOverlap && conflicts.length > 0) {
      return {
        error: {
          code: 'SLOT_OCCUPIED' as const,
          message: 'Il collaboratore ha già un appuntamento in questo orario',
        },
      }
    }

    await db
      .update(appointments)
      .set({ userId, updatedAt: new Date() })
      .where(and(eq(appointments.id, id), eq(appointments.tenantId, ctx.tenantId)))

    return { success: true }
  })

export const moveAppointment = authActionClient
  .schema(moveAppointmentSchema)
  .action(async ({ parsedInput, ctx }) => {
    const { id, userId, stationId, date, time, allowExceedShift, allowOverlap } = parsedInput

    // 1. Caricare appuntamento esistente per calcolare durata e stato corrente
    const [existing] = await db
      .select({
        id: appointments.id,
        startTime: appointments.startTime,
        endTime: appointments.endTime,
        userId: appointments.userId,
        stationId: appointments.stationId,
      })
      .from(appointments)
      .where(
        and(
          eq(appointments.id, id),
          eq(appointments.tenantId, ctx.tenantId)
        )
      )
      .limit(1)

    if (!existing) {
      throw new Error('Appuntamento non trovato')
    }

    const durationMs = existing.endTime.getTime() - existing.startTime.getTime()
    const durationMinutes = durationMs / (60 * 1000)

    // 2. Calcolare nuovo startTime e endTime
    const newStartTime = new Date(`${date}T${time}:00.000Z`)
    const newEndTime = new Date(newStartTime.getTime() + durationMs)

    // Campi non passati = invariati rispetto all'appuntamento esistente.
    const effectiveUserId = userId !== undefined ? userId : existing.userId
    const effectiveStationId = stationId !== undefined ? stationId : existing.stationId

    // 3. Validare sovrapposizione (escludere l'appuntamento stesso).
    // Come in createAppointment: se c'e' un collaboratore il vincolo e' sulla persona,
    // altrimenti l'appuntamento "vive sulla postazione" e il vincolo e' sulla postazione.
    if (effectiveUserId) {
      const conflicts = await db
        .select({ id: appointments.id })
        .from(appointments)
        .where(
          and(
            eq(appointments.userId, effectiveUserId),
            eq(appointments.tenantId, ctx.tenantId),
            ne(appointments.id, id),
            lt(appointments.startTime, newEndTime),
            gt(appointments.endTime, newStartTime)
          )
        )
        .limit(1)

      if (!allowOverlap && conflicts.length > 0) {
        const alternatives = await findAlternativeSlots(effectiveUserId, date, durationMinutes, ctx.tenantId)
        return {
          error: {
            code: 'SLOT_OCCUPIED' as const,
            message: "Lo slot non e' piu' disponibile",
            alternatives,
          },
        }
      }

      // 4. Validazione turno persona destinazione (per data specifica).
      // Superabile: il client richiede conferma e rilancia con allowExceedShift.
      if (!allowExceedShift) {
        const shiftEndTime = await getExceededShiftEnd(effectiveUserId, date, newStartTime, newEndTime, ctx.tenantId)
        if (shiftEndTime) {
          return {
            error: {
              code: 'EXCEEDS_SHIFT_TIME' as const,
              message: "L'appuntamento supera la fine del turno",
              shiftEndTime,
            },
          }
        }
      }
    } else if (effectiveStationId) {
      const stationConflicts = await db
        .select({ id: appointments.id })
        .from(appointments)
        .where(
          and(
            eq(appointments.stationId, effectiveStationId),
            eq(appointments.tenantId, ctx.tenantId),
            ne(appointments.id, id),
            lt(appointments.startTime, newEndTime),
            gt(appointments.endTime, newStartTime)
          )
        )
        .limit(1)

      if (!allowOverlap && stationConflicts.length > 0) {
        return {
          error: {
            code: 'SLOT_OCCUPIED' as const,
            message: "La postazione e' gia' occupata in questo orario",
            alternatives: [],
          },
        }
      }
    }

    // 5. Aggiornare appuntamento
    await db
      .update(appointments)
      .set({
        ...(userId !== undefined && { userId }),
        ...(stationId !== undefined && { stationId }),
        startTime: newStartTime,
        endTime: newEndTime,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(appointments.id, id),
          eq(appointments.tenantId, ctx.tenantId)
        )
      )

    return { success: true }
  })
