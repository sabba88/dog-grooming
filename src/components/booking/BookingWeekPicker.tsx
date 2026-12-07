'use client'

import { useEffect, useRef, useState } from 'react'
import { addWeeks, format, parseISO, startOfWeek, subWeeks } from 'date-fns'
import { it } from 'date-fns/locale'
import { useBookingWeek } from '@/hooks/useBookingWeek'
import { BookingWeekGrid } from './BookingWeekGrid'
import { Button } from '@/components/ui/button'

interface BookingWeekPickerProps {
  locationId: string
  /** Il quarto d'ora che il gestionale propone: incorniciato nella griglia e confermabile in un clic. */
  suggested: { date: string; time: string }
  onPick: (date: string, time: string) => void
}

/**
 * Scelta del giorno e dell'ora davanti alla saturazione della settimana.
 *
 * E' la stessa griglia della vista settimanale delle prenotazioni, con lo stesso
 * semaforo: verde piu' scuro mano a mano che il giorno si riempie, giallo quando
 * le postazioni ci sarebbero ma i collaboratori in turno sono gia' tutti
 * impegnati, rosso quando non c'e' piu' posto.
 */
export function BookingWeekPicker({ locationId, suggested, onPick }: BookingWeekPickerProps) {
  const [weekStart, setWeekStart] = useState(() =>
    startOfWeek(parseISO(suggested.date), { weekStartsOn: 1 })
  )

  // Niente cache qui: la saturazione e' il motivo per cui guarda la griglia, e
  // un minuto di dati vecchi gli nasconderebbe l'appuntamento che ha appena
  // creato per il cane prima.
  const { data, isLoading } = useBookingWeek({ locationId, weekStart, staleTime: 0 })

  // Si arriva qui dal fondo del dettaglio, dove sta il pulsante "Ripeti": il
  // riquadro e' gia' scorrito, e senza questo la griglia si aprirebbe a meta'
  // con la proposta fuori schermo.
  const rootRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    rootRef.current?.scrollIntoView({ block: 'start' })
  }, [])

  const suggestedLabel = `${format(parseISO(suggested.date), 'EEEE d MMMM', { locale: it })} alle ${suggested.time}`

  return (
    <div ref={rootRef} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/40 px-3 py-2">
        <p className="text-sm text-foreground">
          Di solito si torna dopo quattro settimane: <span className="font-medium">{suggestedLabel}</span>
        </p>
        <Button size="sm" onClick={() => onPick(suggested.date, suggested.time)}>
          Va bene
        </Button>
      </div>

      <p className="text-sm text-muted-foreground">
        Oppure scegli un altro quarto d&apos;ora: il colore dice quanto &egrave; pieno.
      </p>

      <BookingWeekGrid
        weekStart={weekStart}
        bookings={data?.bookings ?? []}
        stationCount={data?.stationCount ?? 0}
        businessHours={data?.businessHours ?? []}
        staffShifts={data?.staffShifts ?? []}
        isLoading={isLoading}
        onSlotClick={onPick}
        onPrevWeek={() => setWeekStart((prev) => subWeeks(prev, 1))}
        onNextWeek={() => setWeekStart((prev) => addWeeks(prev, 1))}
        bodyMaxHeight="46vh"
        highlight={suggested}
      />
    </div>
  )
}
