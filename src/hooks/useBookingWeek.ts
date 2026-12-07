'use client'

import { useQuery } from '@tanstack/react-query'
import { format } from 'date-fns'
import { getBookingWeekData } from '@/lib/actions/bookings'

/**
 * I dati di una settimana di prenotazioni per la griglia del semaforo.
 *
 * Due schermate diversi li usano — la vista settimanale delle prenotazioni e la
 * scelta del giorno quando si ripete un appuntamento — e devono leggere la
 * stessa cosa: tenere due copie della queryFn significa che prima o poi una
 * delle due mappa le date in modo diverso dall'altra.
 */
export const BOOKING_WEEK_KEY = 'bookings-week'

interface UseBookingWeekOptions {
  locationId: string | null
  weekStart: Date
  enabled?: boolean
  /**
   * Zero per chi sta scegliendo un giorno: la saturazione e' il motivo per cui
   * guarda la griglia, e un minuto di cache basta a nascondergli l'appuntamento
   * che ha appena creato per il cane precedente.
   */
  staleTime?: number
}

export function useBookingWeek({ locationId, weekStart, enabled = true, staleTime }: UseBookingWeekOptions) {
  const weekStartStr = format(weekStart, 'yyyy-MM-dd')

  return useQuery({
    queryKey: [BOOKING_WEEK_KEY, locationId, weekStartStr],
    queryFn: async () => {
      if (!locationId) return null
      const result = await getBookingWeekData({ locationId, weekStart: weekStartStr })
      if (!result?.data) return null
      return {
        bookings: result.data.bookings.map((b) => ({
          ...b,
          startTime: new Date(b.startTime),
          endTime: new Date(b.endTime),
        })),
        stationCount: result.data.stationCount,
        businessHours: result.data.businessHours,
        staffShifts: result.data.staffShifts,
      }
    },
    enabled: !!locationId && enabled,
    staleTime,
  })
}
