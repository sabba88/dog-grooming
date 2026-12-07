'use client'

import { useState, useEffect } from 'react'
import { format, parseISO, getISODay } from 'date-fns'
import { it } from 'date-fns/locale'
import { useAction } from 'next-safe-action/hooks'
import { toast } from 'sonner'
import { upsertShift, deleteShift, upsertRecurringShift, deleteRecurringShift } from '@/lib/actions/staff'
import type { WeekGridShift, RecurringShift } from '@/lib/queries/staff'
import type { BusinessHoursEntry } from '@/lib/queries/locations'
import { WeekNavigator } from './WeekNavigator'
import { ShiftCell } from './ShiftCell'
import { Button } from '@/components/ui/button'
import { Download } from 'lucide-react'
import { buildCsv, downloadCsv } from '@/lib/utils/csv'
import { CopyWeekButton } from './CopyWeekButton'
import { ApplyTemplateButton } from './ApplyTemplateButton'

type User = {
  id: string
  name: string
  role: 'admin' | 'collaborator'
}

type Location = {
  id: string
  name: string
}

interface StaffWeeklyScheduleGridProps {
  users: User[]
  initialShifts: WeekGridShift[]
  locations: Location[]
  businessHours: BusinessHoursEntry[]
  weekDays: string[]
  weekStart: string
  recurringShifts?: RecurringShift[]
}

function getISODayOfWeekForDate(date: string): number {
  // getISODay returns 1=Mon…7=Sun; subtract 1 to get 0=Mon…6=Sun
  return getISODay(parseISO(date)) - 1
}

export function StaffWeeklyScheduleGrid({
  users,
  initialShifts,
  locations,
  businessHours,
  weekDays,
  weekStart,
  recurringShifts: initialRecurring = [],
}: StaffWeeklyScheduleGridProps) {
  const [shifts, setShifts] = useState<WeekGridShift[]>(initialShifts)
  const [recurring, setRecurring] = useState<RecurringShift[]>(initialRecurring)
  const [pendingId, setPendingId] = useState<string | null>(null)

  // Sincronizza lo state quando le props cambiano dopo router.refresh()
  // (useState ignora gli aggiornamenti di props successivi al mount)
  useEffect(() => { setShifts(initialShifts) }, [initialShifts])
  useEffect(() => { setRecurring(initialRecurring) }, [initialRecurring])

  const { executeAsync: execUpsert } = useAction(upsertShift)
  const { executeAsync: execDelete } = useAction(deleteShift)
  const { executeAsync: execUpsertRecurring } = useAction(upsertRecurringShift)
  const { executeAsync: execDeleteRecurring } = useAction(deleteRecurringShift)

  function getBusinessHoursForDay(date: string) {
    const dayOfWeek = getISODay(parseISO(date)) - 1
    return businessHours
      .filter(h => h.dayOfWeek === dayOfWeek)
      .map(h => ({ locationId: h.locationId, openTime: h.openTime, closeTime: h.closeTime }))
  }

  function getShiftsForCell(userId: string, date: string) {
    return shifts.filter(s => s.userId === userId && s.date === date)
  }

  function getRecurringForCell(userId: string, date: string): RecurringShift[] {
    const dow = getISODayOfWeekForDate(date)
    return recurring.filter(r => r.userId === userId && r.dayOfWeek === dow)
  }

  async function handleAdd(
    userId: string,
    date: string,
    data: { locationId: string; startTime: string; endTime: string }
  ) {
    const tempId = `temp-${Date.now()}-${Math.random()}`
    const locationName = locations.find(l => l.id === data.locationId)?.name ?? null
    const optimistic: WeekGridShift = { id: tempId, userId, date, locationName, ...data }

    setShifts(prev =>
      [...prev, optimistic].sort(
        (a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime)
      )
    )

    const result = await execUpsert({ userId, date, ...data })

    if (result?.data?.shift?.id) {
      setShifts(prev => prev.map(s => (s.id === tempId ? { ...s, id: result.data!.shift.id } : s)))
      toast.success('Turno aggiunto')
    } else {
      setShifts(prev => prev.filter(s => s.id !== tempId))
      const errMsg = (result as { serverError?: string })?.serverError
      toast.error(errMsg ?? 'Errore durante il salvataggio')
    }
  }

  async function handleUpdate(
    shiftId: string,
    data: { locationId: string; startTime: string; endTime: string }
  ) {
    const original = shifts.find(s => s.id === shiftId)
    if (!original) return

    const locationName = locations.find(l => l.id === data.locationId)?.name ?? null
    setShifts(prev => prev.map(s => (s.id === shiftId ? { ...s, ...data, locationName } : s)))
    setPendingId(shiftId)

    const result = await execUpsert({
      id: shiftId,
      userId: original.userId,
      date: original.date,
      ...data,
    })
    setPendingId(null)

    if (result?.data?.shift?.id) {
      toast.success('Turno aggiornato')
    } else {
      setShifts(prev => prev.map(s => (s.id === shiftId ? original : s)))
      const errMsg = (result as { serverError?: string })?.serverError
      toast.error(errMsg ?? 'Errore durante il salvataggio')
    }
  }

  async function handleDelete(shiftId: string) {
    const original = shifts.find(s => s.id === shiftId)
    if (!original) return

    setShifts(prev => prev.filter(s => s.id !== shiftId))
    setPendingId(shiftId)

    const result = await execDelete({ id: shiftId })
    setPendingId(null)

    if (result?.data?.success) {
      toast.success('Turno eliminato')
    } else {
      setShifts(prev =>
        [...prev, original].sort(
          (a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime)
        )
      )
      const errMsg = (result as { serverError?: string })?.serverError
      toast.error(errMsg ?? "Errore durante l'eliminazione")
    }
  }

  async function handleAddRecurring(
    userId: string,
    dayOfWeek: number,
    data: { locationId: string; startTime: string; endTime: string }
  ) {
    const tempId = `temp-recurring-${Date.now()}-${Math.random()}`
    const locationName = locations.find(l => l.id === data.locationId)?.name ?? null
    const optimistic: RecurringShift = { id: tempId, userId, dayOfWeek, locationName, ...data }

    setRecurring(prev => [...prev, optimistic])

    const result = await execUpsertRecurring({ userId, dayOfWeek, ...data })

    if (result?.data?.recurringShift?.id) {
      setRecurring(prev =>
        prev.map(r => (r.id === tempId ? { ...r, id: result.data!.recurringShift.id } : r))
      )
      toast.success('Template aggiunto')
      return { id: result.data.recurringShift.id }
    } else {
      setRecurring(prev => prev.filter(r => r.id !== tempId))
      const errMsg = (result as { serverError?: string })?.serverError
      toast.error(errMsg ?? 'Errore durante il salvataggio del template')
      return undefined
    }
  }

  async function handleUpdateRecurring(
    recurringId: string,
    data: { locationId: string; startTime: string; endTime: string }
  ) {
    const original = recurring.find(r => r.id === recurringId)
    if (!original) return

    const locationName = locations.find(l => l.id === data.locationId)?.name ?? null
    setRecurring(prev => prev.map(r => (r.id === recurringId ? { ...r, ...data, locationName } : r)))
    setPendingId(recurringId)

    const result = await execUpsertRecurring({
      id: recurringId,
      userId: original.userId,
      dayOfWeek: original.dayOfWeek,
      ...data,
    })
    setPendingId(null)

    if (result?.data?.recurringShift?.id) {
      toast.success('Template aggiornato')
    } else {
      setRecurring(prev => prev.map(r => (r.id === recurringId ? original : r)))
      const errMsg = (result as { serverError?: string })?.serverError
      toast.error(errMsg ?? 'Errore durante il salvataggio del template')
    }
  }

  async function handleDeleteRecurring(recurringId: string) {
    const original = recurring.find(r => r.id === recurringId)
    if (!original) return

    setRecurring(prev => prev.filter(r => r.id !== recurringId))
    setPendingId(recurringId)

    const result = await execDeleteRecurring({ id: recurringId })
    setPendingId(null)

    if (result?.data?.success) {
      toast.success('Template eliminato')
    } else {
      setRecurring(prev => [...prev, original])
      const errMsg = (result as { serverError?: string })?.serverError
      toast.error(errMsg ?? "Errore durante l'eliminazione del template")
    }
  }

  const hasShiftsThisWeek = weekDays.some(day => shifts.some(s => s.date === day))
  const hasTemplates = recurring.length > 0

  // Il file ricalca la griglia riga per riga: per ogni persona e ogni giorno si
  // esporta quello che quella casella mostra. Dove c'e' un turno vero si
  // esportano i turni; dove non c'e' niente ma esiste una ricorrenza, a video
  // compare il suggerimento in chiaro, e nel file esce con "Da ricorrenza"
  // nella colonna Tipo. Senza quella riga le settimane non ancora confermate
  // uscirebbero vuote pur essendo piene a video.
  const righeTurni = users.flatMap(user =>
    weekDays.flatMap(day => {
      const dellaCasella = getShiftsForCell(user.id, day)
      const giorno = format(parseISO(day), 'EEEE', { locale: it })
      const base = [user.name, format(parseISO(day), 'dd/MM/yyyy'), giorno]
      if (dellaCasella.length > 0) {
        return dellaCasella.map(s => [
          ...base,
          s.locationName ?? '',
          s.startTime.slice(0, 5),
          s.endTime.slice(0, 5),
          'Turno',
        ])
      }
      return getRecurringForCell(user.id, day).map(r => [
        ...base,
        r.locationName ?? '',
        r.startTime.slice(0, 5),
        r.endTime.slice(0, 5),
        'Da ricorrenza',
      ])
    })
  )

  // Il nome porta la settimana, non il giorno in cui si scarica: di settimane se
  // ne esportano piu' d'una e i file devono restare distinguibili.
  function handleExport() {
    const headers = ['Collaboratore', 'Data', 'Giorno', 'Sede', 'Dalle', 'Alle', 'Tipo']
    const ultimo = weekDays[weekDays.length - 1] ?? weekStart
    downloadCsv(`turni-${weekStart}_${ultimo}.csv`, buildCsv(headers, righeTurni))
  }

  return (
    <div className="flex flex-col gap-4">
      <WeekNavigator weekStart={weekStart}>
        <CopyWeekButton weekStart={weekStart} hasShifts={hasShiftsThisWeek} />
        <ApplyTemplateButton weekStart={weekStart} hasTemplates={hasTemplates} />
        <Button
          variant="outline"
          size="sm"
          onClick={handleExport}
          disabled={righeTurni.length === 0}
          title="Scarica i turni della settimana in un file apribile con Excel"
        >
          <Download className="size-4 mr-2" />
          Esporta
        </Button>
      </WeekNavigator>

      {/* Desktop: griglia */}
      <div className="hidden md:block overflow-x-auto rounded-lg border border-border">
        <table className="w-full min-w-[700px] border-collapse">
          <thead className="bg-muted/50">
            <tr>
              <th className="text-left px-3 py-2 w-36 border-b border-border">
                <span className="text-[11px] font-medium text-muted-foreground">
                  Dipendente
                </span>
              </th>
              {weekDays.map(day => {
                const dayDate = parseISO(day)
                const isToday = day === format(new Date(), 'yyyy-MM-dd')
                return (
                  <th key={day} className="px-1 py-2 border-b border-border min-w-[110px]">
                    <div
                      className={`text-[11px] font-medium capitalize ${isToday ? 'text-primary' : 'text-muted-foreground'}`}
                    >
                      {format(dayDate, 'EEE', { locale: it })}
                    </div>
                    <div
                      className={`text-sm font-semibold ${isToday ? 'text-primary' : 'text-foreground'}`}
                    >
                      {format(dayDate, 'd MMM', { locale: it })}
                    </div>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {users.map((user, idx) => (
              <tr
                key={user.id}
                className={`border-b border-border last:border-0 ${idx % 2 !== 0 ? 'bg-muted/20' : ''}`}
              >
                <td className="px-3 py-2 align-top">
                  <div className="text-sm font-medium">{user.name}</div>
                  <div className="text-[11px] text-muted-foreground">
                    {user.role === 'admin' ? 'Admin' : 'Collaboratore'}
                  </div>
                </td>
                {weekDays.map(day => (
                  <td key={day} className="p-1 align-top">
                    <ShiftCell
                      userId={user.id}
                      date={day}
                      shifts={getShiftsForCell(user.id, day)}
                      locations={locations}
                      businessHoursForDay={getBusinessHoursForDay(day)}
                      recurringShifts={getRecurringForCell(user.id, day)}
                      onAdd={handleAdd}
                      onUpdate={handleUpdate}
                      onDelete={handleDelete}
                      onAddRecurring={(userId, dayOfWeek, data) => handleAddRecurring(userId, dayOfWeek, data)}
                      onUpdateRecurring={handleUpdateRecurring}
                      onDeleteRecurring={handleDeleteRecurring}
                      isPending={pendingId !== null}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile: lista verticale per dipendente */}
      <div className="flex flex-col gap-4 md:hidden">
        {users.map(user => (
          <div key={user.id} className="rounded-lg border border-border overflow-hidden">
            <div className="bg-muted/50 px-3 py-2">
              <p className="text-sm font-medium">{user.name}</p>
              <p className="text-xs text-muted-foreground">
                {user.role === 'admin' ? 'Admin' : 'Collaboratore'}
              </p>
            </div>
            <div className="divide-y divide-border">
              {weekDays.map(day => {
                const dayDate = parseISO(day)
                return (
                  <div key={day} className="flex gap-3 px-3 py-2">
                    <div className="w-14 shrink-0">
                      <div className="text-[11px] text-muted-foreground capitalize">
                        {format(dayDate, 'EEE', { locale: it })}
                      </div>
                      <div className="text-sm font-medium">{format(dayDate, 'd', { locale: it })}</div>
                    </div>
                    <div className="flex-1">
                      <ShiftCell
                        userId={user.id}
                        date={day}
                        shifts={getShiftsForCell(user.id, day)}
                        locations={locations}
                        businessHoursForDay={getBusinessHoursForDay(day)}
                        recurringShifts={getRecurringForCell(user.id, day)}
                        onAdd={handleAdd}
                        onUpdate={handleUpdate}
                        onDelete={handleDelete}
                        onAddRecurring={(userId, dayOfWeek, data) => handleAddRecurring(userId, dayOfWeek, data)}
                        onUpdateRecurring={handleUpdateRecurring}
                        onDeleteRecurring={handleDeleteRecurring}
                        isPending={pendingId !== null}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
