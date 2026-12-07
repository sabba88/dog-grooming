'use client'

import { useState, useEffect, useRef } from 'react'
import { useAction } from 'next-safe-action/hooks'
import { fetchAppointmentDetail, deleteAppointment, saveAppointmentNote, fetchServiceNotesByDog, fetchActiveUsers, reassignStaff, closeAppointment, reopenAppointment, fetchLastDogVisit } from '@/lib/actions/appointments'
import type { LastDogVisit } from '@/lib/queries/appointments'
import { formatPriceOrDash, formatDuration, getCoOwners, isMissingValue } from '@/lib/utils/formatting'
import { isDaPianificare, missingPlanningFields, phoneLabel } from '@/lib/utils/appointment'
import { PhoneBadge } from '@/components/appointment/PhoneBadge'
import { MissingValue } from '@/components/client/MissingValue'
import { format, parseISO } from 'date-fns'
import { it } from 'date-fns/locale'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { ArrowRightLeft, Trash2, Loader2, ShoppingBag, Pencil, Check, CalendarPlus, RotateCcw } from 'lucide-react'
import { OverlapDialog } from './OverlapDialog'
import { toast } from 'sonner'
import Link from 'next/link'
import { AppointmentForm } from '@/components/appointment/AppointmentForm'
import { BookingWeekPicker } from '@/components/booking/BookingWeekPicker'
import { useQueryClient } from '@tanstack/react-query'
import { BOOKING_WEEK_KEY } from '@/hooks/useBookingWeek'

interface ServiceNote {
  id: string
  startTime: Date
  serviceName: string
  notes: string | null
}

interface AppointmentDetailProps {
  appointmentId: string
  locationId: string
  onClose: () => void
  onMove: (appointmentId: string) => void
  onDeleted: () => void
  /**
   * Un cambiamento dell'appuntamento e' avvenuto: chi ospita il dettaglio deve
   * ricaricare i propri dati (la griglia dietro al dialog mostrava i valori vecchi
   * finche' non si ricaricava la pagina a mano).
   */
  onUpdated?: () => void
  autoFocusNotes?: boolean
  /**
   * Apre il dettaglio gia' in modifica. Lo usa "Posiziona" dal vassoio "Da
   * pianificare": li' non si vuole uno spostamento secco, si vuole il form con
   * dentro i dati della prenotazione, per completarlo con servizio e postazione.
   */
  autoEdit?: boolean
  /**
   * Il passaggio "prossimo appuntamento" mostra la griglia della settimana, sette
   * colonne: chi ospita il dettaglio allarga il riquadro, altrimenti la griglia
   * si legge solo scorrendo in orizzontale. Passare una funzione stabile.
   */
  onWideChange?: (wide: boolean) => void
}

export function AppointmentDetail({
  appointmentId,
  locationId,
  onClose,
  onMove,
  onDeleted,
  onUpdated,
  autoFocusNotes = false,
  autoEdit = false,
  onWideChange,
}: AppointmentDetailProps) {
  const queryClient = useQueryClient()
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [noteText, setNoteText] = useState('')
  const [serviceNotes, setServiceNotes] = useState<ServiceNote[]>([])
  const [selectedUserId, setSelectedUserId] = useState<string>('')
  const [activeUsers, setActiveUsers] = useState<{ id: string; name: string }[]>([])
  // Il dettaglio viene smontato alla chiusura, quindi il valore iniziale basta:
  // riaprendolo su un altro appuntamento il componente nasce di nuovo.
  const [isEditingAppointment, setIsEditingAppointment] = useState(autoEdit)
  // Chiusura: a prestazione finita si conferma il prezzo effettivo.
  const [isRepeating, setIsRepeating] = useState(false)
  // Il quarto d'ora scelto nella griglia: finche' e' nullo si sta ancora scegliendo.
  const [repeatSlot, setRepeatSlot] = useState<{ date: string; time: string } | null>(null)
  const [closePriceEur, setClosePriceEur] = useState('')
  const [lastVisit, setLastVisit] = useState<LastDogVisit | null>(null)
  const notesTextareaRef = useRef<HTMLTextAreaElement>(null)

  const { execute: loadDetail, result: detailResult, isExecuting: isLoading } = useAction(fetchAppointmentDetail)
  const { execute: executeDelete, isExecuting: isDeleting } = useAction(deleteAppointment, {
    onSuccess: () => {
      toast.success('Appuntamento cancellato')
      onDeleted()
    },
    onError: () => {
      toast.error('Errore durante la cancellazione')
    },
  })
  const { execute: saveNote, isExecuting: isSavingNote } = useAction(saveAppointmentNote, {
    onSuccess: () => {
      toast.success('Nota salvata')
      onUpdated?.()
    },
    onError: () => {
      toast.error('Errore nel salvataggio')
    },
  })
  const { execute: loadServiceNotes } = useAction(fetchServiceNotesByDog, {
    onSuccess: (result) => {
      if (result.data?.serviceNotes) {
        setServiceNotes(result.data.serviceNotes as ServiceNote[])
      }
    },
  })
  const { execute: loadActiveUsers } = useAction(fetchActiveUsers, {
    onSuccess: (result) => {
      if (result.data?.users) setActiveUsers(result.data.users)
    },
  })
  const { execute: loadLastVisit } = useAction(fetchLastDogVisit, {
    onSuccess: ({ data }) => setLastVisit(data?.lastVisit ?? null),
  })

  const { execute: executeClose, isExecuting: isClosing } = useAction(closeAppointment, {
    onSuccess: ({ data }) => {
      if (data?.error) {
        toast.error(data.error.message)
        return
      }
      toast.success('Appuntamento chiuso')
      loadDetail({ id: appointmentId })
      onUpdated?.()
    },
    onError: () => toast.error('Errore durante la chiusura'),
  })

  const { execute: executeReopen, isExecuting: isReopening } = useAction(reopenAppointment, {
    onSuccess: () => {
      toast.success('Appuntamento riaperto')
      loadDetail({ id: appointmentId })
      onUpdated?.()
    },
    onError: () => toast.error('Errore durante la riapertura'),
  })

  const [pendingReassignUserId, setPendingReassignUserId] = useState<string | null>(null)
  const [overlapOpen, setOverlapOpen] = useState(false)

  const { execute: executeReassignStaff, isExecuting: isReassigning } = useAction(reassignStaff, {
    onSuccess: ({ data, input }) => {
      if (data?.error) {
        // Sovrapposizione non bloccante: si chiede conferma e si rilancia in parallelo.
        if (data.error.code === 'SLOT_OCCUPIED') {
          setPendingReassignUserId(input.userId)
          setOverlapOpen(true)
          return
        }
        toast.error(data.error.message)
        setSelectedUserId(appointment?.userId ?? '')
        return
      }
      toast.success('Collaboratore aggiornato')
      loadDetail({ id: appointmentId })
      onUpdated?.()
    },
    onError: () => {
      toast.error('Errore durante il salvataggio')
      setSelectedUserId(appointment?.userId ?? '')
    },
  })

  // Confermando, il dialogo si chiude da solo nello stesso clic: la chiusura
  // arriva qui prima che il render successivo abbia azzerato
  // pendingReassignUserId, e senza questo segnale la tendina tornerebbe
  // indietro proprio mentre il salvataggio sta andando a buon fine. Un ref e'
  // gia' aggiornato quando la chiusura arriva, lo stato no.
  const confermaInCorso = useRef(false)

  // Chiudendo senza confermare, invece, la tendina torna a chi e' davvero
  // assegnato: altrimenti resterebbe a video un nome che nessuno ha salvato,
  // diverso dalla riga "Persona" li' sopra.
  const handleOverlapOpenChange = (open: boolean) => {
    setOverlapOpen(open)
    if (open) return
    if (confermaInCorso.current) {
      confermaInCorso.current = false
      return
    }
    if (pendingReassignUserId) {
      setPendingReassignUserId(null)
      setSelectedUserId(appointment?.userId ?? '')
    }
  }

  const handleConfirmOverlap = () => {
    if (!pendingReassignUserId) return
    const userId = pendingReassignUserId
    confermaInCorso.current = true
    setPendingReassignUserId(null)
    executeReassignStaff({ id: appointmentId, userId, allowOverlap: true })
  }

  useEffect(() => {
    loadDetail({ id: appointmentId })
  }, [appointmentId])

  const appointment = detailResult?.data?.appointment

  useEffect(() => {
    loadActiveUsers({})
  }, [])

  // Avvisa chi ospita il dettaglio che qui dentro serve piu' spazio.
  useEffect(() => {
    onWideChange?.(isRepeating)
    return () => onWideChange?.(false)
  }, [isRepeating, onWideChange])

  // Allinea i campi editabili all'appuntamento appena caricato. L'aggiornamento
  // avviene durante il render (pattern React per lo stato derivato) invece che da un
  // effect, che mostrerebbe per un render i campi ancora vuoti.
  const [syncedAppointmentId, setSyncedAppointmentId] = useState<string | null>(null)
  if (appointment && appointment.id !== syncedAppointmentId) {
    setSyncedAppointmentId(appointment.id)
    setNoteText(appointment.notes ?? '')
    setSelectedUserId(appointment.userId ?? '')
    // Il prezzo da confermare parte da quello previsto: quasi sempre e' quello giusto.
    setClosePriceEur(appointment.price != null ? String(Math.round(appointment.price / 100)) : '')
  }

  useEffect(() => {
    if (!appointment?.dogId) return
    loadServiceNotes({ dogId: appointment.dogId, excludeAppointmentId: appointmentId })
    loadLastVisit({ dogId: appointment.dogId, excludeAppointmentId: appointmentId })
  }, [appointment?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (autoFocusNotes && appointment && notesTextareaRef.current) {
      notesTextareaRef.current.focus()
      notesTextareaRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [autoFocusNotes, appointment])

  if (isLoading || !appointment) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  const startTime = new Date(appointment.startTime)
  const endTime = new Date(appointment.endTime)
  const durationMinutes = (endTime.getTime() - startTime.getTime()) / (60 * 1000)

  const formatTime = (date: Date) => {
    const h = String(date.getUTCHours()).padStart(2, '0')
    const m = String(date.getUTCMinutes()).padStart(2, '0')
    return `${h}:${m}`
  }

  const clientName = appointment.clientNominativo
  const coOwners = getCoOwners(appointment)

  if (isRepeating) {
    // Giorno e ora non si ereditano: si riparte da quattro settimane dopo, il
    // ritmo abituale di una toelettatura. Prima pero' si guarda la settimana:
    // decidere quando rivedere un cane senza sapere quanto e' pieno quel giorno
    // significa scoprirlo dopo, quando il cliente ha gia' detto di si'.
    const suggested = new Date(startTime.getTime() + 28 * 24 * 60 * 60 * 1000)
    // La data in UTC come la griglia, non in locale: l'ora accanto esce da
    // formatTime, che legge le ore UTC, e mescolare i due fusi sposterebbe di un
    // giorno gli appuntamenti di tarda sera.
    const suggestedSlot = {
      date: suggested.toISOString().slice(0, 10),
      time: formatTime(startTime),
    }

    if (!repeatSlot) {
      return (
        <div className="flex flex-col gap-4 p-4">
          <p className="text-sm text-muted-foreground">
            Nuovo appuntamento per {appointment.dogName} ({clientName}): i dati sono
            ripresi da questo, giorno e ora si scelgono qui.
          </p>
          <BookingWeekPicker
            locationId={locationId}
            suggested={suggestedSlot}
            onPick={(date, time) => setRepeatSlot({ date, time })}
          />
          <Button variant="outline" onClick={() => setIsRepeating(false)}>
            Annulla
          </Button>
        </div>
      )
    }

    return (
      <div className="flex flex-col gap-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">
            {appointment.dogName} ({clientName}),{' '}
            <span className="font-medium text-foreground">
              {format(parseISO(repeatSlot.date), 'EEEE d MMMM', { locale: it })} alle {repeatSlot.time}
            </span>
          </p>
          <Button variant="ghost" size="sm" onClick={() => setRepeatSlot(null)}>
            Scegli un altro giorno
          </Button>
        </div>
        <AppointmentForm
          // Il form legge data e ora solo alla nascita: senza chiave, tornare
          // indietro e scegliere un altro quarto d'ora lascerebbe i campi fermi
          // sul primo.
          key={`${repeatSlot.date}T${repeatSlot.time}`}
          mode="create"
          editableSlot
          prefilledSlot={{
            date: repeatSlot.date,
            time: repeatSlot.time,
            locationId,
          }}
          availableStaff={activeUsers}
          initialValues={{
            clientId: appointment.clientId,
            clientNominativo: appointment.clientNominativo,
            dogId: appointment.dogId,
            serviceId: appointment.serviceId,
            duration: durationMinutes,
            price: appointment.price,
            userId: appointment.userId,
            stationId: appointment.stationId,
          }}
          onSuccess={() => {
            // La settimana resta in cache un minuto: senza questo, ripetendo due
            // cani di fila il secondo vedrebbe una griglia in cui il primo
            // appuntamento non c'e' ancora.
            queryClient.invalidateQueries({ queryKey: [BOOKING_WEEK_KEY] })
            setIsRepeating(false)
            setRepeatSlot(null)
            onUpdated?.()
            onClose()
          }}
          onCancel={() => {
            setIsRepeating(false)
            setRepeatSlot(null)
          }}
        />
      </div>
    )
  }

  if (isEditingAppointment) {
    return (
      <div className="flex flex-col gap-4 p-4">
        <AppointmentForm
          mode="edit"
          appointmentId={appointmentId}
          prefilledSlot={{
            date: format(startTime, 'yyyy-MM-dd'),
            time: formatTime(startTime),
            locationId,
          }}
          availableStaff={activeUsers}
          initialValues={{
            clientId: appointment.clientId,
            clientNominativo: appointment.clientNominativo,
            dogId: appointment.dogId,
            serviceId: appointment.serviceId,
            duration: durationMinutes,
            price: appointment.price,
            userId: appointment.userId,
            stationId: appointment.stationId,
          }}
          onSuccess={() => {
            setIsEditingAppointment(false)
            loadDetail({ id: appointmentId })
            onUpdated?.()
          }}
          onCancel={() => setIsEditingAppointment(false)}
        />
      </div>
    )
  }

  const planningGaps = missingPlanningFields(appointment)
  const isClosed = !!appointment.closedAt

  const telefono = phoneLabel(appointment)

  return (
    <div className="flex flex-col gap-5 p-4">
      <header className="flex flex-col gap-0.5">
        <h2 className="text-xl font-medium leading-tight">{appointment.dogName}</h2>
        <p className="text-sm text-muted-foreground">
          {appointment.breedName ?? 'Razza non indicata'}
        </p>
      </header>
      {telefono && (
        <div className="flex flex-col gap-1">
          <PhoneBadge label={telefono} className="self-start" />
          {appointment.phoneChangedAt && (
            <p className="text-xs text-muted-foreground">
              L&apos;assistente vocale ha cambiato l&apos;orario su richiesta del cliente: postazione e
              collaboratore sono stati tolti.
            </p>
          )}
        </div>
      )}
      {isDaPianificare(appointment) && (
        <div className="rounded-md border border-slot-understaffed bg-slot-understaffed/40 px-3 py-2">
          <p className="text-sm font-medium">Da pianificare</p>
          <p className="text-xs text-muted-foreground">Manca ancora: {planningGaps.join(', ')}</p>
        </div>
      )}
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground w-24">Cliente</span>
          <span className="text-sm font-medium flex items-center gap-1.5">
            {isMissingValue(clientName) ? <MissingValue /> : clientName}
            {isMissingValue(appointment.clientPhone) ? (
              <MissingValue />
            ) : (
              <span className="text-muted-foreground font-normal">· {appointment.clientPhone}</span>
            )}
          </span>
        </div>
        {coOwners.map((owner) => (
          <div key={owner.slot} className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground w-24">Proprietario {owner.slot}</span>
            <span className="text-sm font-medium">
              {owner.name || '—'}
              <span className="text-muted-foreground font-normal"> · {owner.phone || '—'}</span>
            </span>
          </div>
        ))}
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground w-24">Servizio</span>
          {appointment.serviceName ? (
            <span className="text-sm font-medium">{appointment.serviceName}</span>
          ) : (
            <span className="text-sm text-muted-foreground">Da definire</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground w-24">Persona</span>
          {appointment.userName ? (
            <span className="text-sm font-medium">{appointment.userName}</span>
          ) : (
            <span className="text-sm text-muted-foreground">Non assegnato</span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground w-24">Postazione</span>
          {appointment.stationName ? (
            <span className="text-sm font-medium">{appointment.stationName}</span>
          ) : (
            <span className="text-sm text-muted-foreground">Da assegnare</span>
          )}
        </div>

        <div className="mt-1 border-t pt-4 flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground w-24">Data</span>
            <span className="text-sm font-medium">
              {format(startTime, "EEE d MMM yyyy", { locale: it })}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground w-24">Orario</span>
            <span className="text-sm font-medium tabular-nums">
              {formatTime(startTime)} – {formatTime(endTime)} ({formatDuration(durationMinutes)})
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground w-24">Prezzo</span>
            <span className="text-sm font-medium tabular-nums">{formatPriceOrDash(appointment.price)}</span>
          </div>
        </div>
      </div>

      {/* Chiusura: a prestazione finita si conferma il prezzo effettivo e
          l'appuntamento e' confermato. Da li' si ripete per la volta successiva. */}
      {isClosed ? (
        <div className="rounded-md border border-slot-free-busy bg-slot-free/60 px-3 py-3">
          <p className="flex items-center gap-2 text-sm font-medium">
            <Check className="size-4 text-brand-success" />
            Chiuso il {format(new Date(appointment.closedAt!), 'd MMM yyyy', { locale: it })}
            {appointment.closedByName ? ` da ${appointment.closedByName}` : ''}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
            Prezzo confermato: {formatPriceOrDash(appointment.price)}
          </p>
          <Button
            variant="ghost"
            size="sm"
            className="mt-2 px-2 text-xs"
            onClick={() => executeReopen({ id: appointmentId })}
            disabled={isReopening}
          >
            <RotateCcw className="size-4 mr-2" />
            Riapri
          </Button>
        </div>
      ) : (
        <div className="rounded-md border bg-muted/40 px-3 py-3">
          <p className="text-sm font-medium">Chiusura appuntamento</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            A prestazione finita, conferma qui il prezzo per chiudere
          </p>
          {lastVisit && (
            <p className="mt-1 text-xs text-muted-foreground tabular-nums">
              Ultimo appuntamento: {formatPriceOrDash(lastVisit.price)} il{' '}
              {format(new Date(lastVisit.startTime), 'd MMM yyyy', { locale: it })}
              {lastVisit.userName ? ` · ${lastVisit.userName}` : ''}
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <div>
              <Label htmlFor="ad-close-staff" className="mb-1 block text-xs text-muted-foreground">
                Persona
              </Label>
              <Select
                value={selectedUserId}
                onValueChange={(v) => {
                  setSelectedUserId(v)
                  executeReassignStaff({ id: appointmentId, userId: v })
                }}
                disabled={isReassigning}
              >
                <SelectTrigger id="ad-close-staff" className="h-9 w-40 text-sm">
                  <SelectValue placeholder="Non assegnato" />
                </SelectTrigger>
                <SelectContent>
                  {activeUsers.map((u) => (
                    <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="ad-close-price" className="mb-1 block text-xs text-muted-foreground">
                Prezzo
              </Label>
              <div className="flex items-center gap-1.5">
                <Input
                  id="ad-close-price"
                  type="number"
                  min={0}
                  step={1}
                  inputMode="decimal"
                  value={closePriceEur}
                  onChange={(e) => setClosePriceEur(e.target.value)}
                  className="h-9 w-24 tabular-nums"
                />
                <span className="text-sm text-muted-foreground">&euro;</span>
              </div>
            </div>
            <Button
              className="h-9"
              disabled={isClosing || closePriceEur.trim() === '' || Number.isNaN(Number(closePriceEur))}
              onClick={() => executeClose({
                id: appointmentId,
                price: Math.round(Number(closePriceEur) * 100),
              })}
            >
              {isClosing ? <Loader2 className="size-4 animate-spin mr-2" /> : <Check className="size-4 mr-2" />}
              Conferma e chiudi
            </Button>
          </div>
        </div>
      )}

      <div className="border-t pt-4 flex flex-col gap-2">
        <p className="text-sm font-medium">Note prestazione</p>
        <Textarea
          ref={notesTextareaRef}
          value={noteText}
          onChange={(e) => setNoteText(e.target.value)}
          placeholder="Nota per chi lavora sul cane"
          rows={3}
        />
        <Button
          variant="outline"
          size="sm"
          onClick={() => saveNote({ id: appointmentId, notes: noteText })}
          disabled={isSavingNote}
          className="self-start"
        >
          {isSavingNote ? <Loader2 className="size-4 animate-spin mr-2" /> : null}
          Salva nota
        </Button>

        {serviceNotes.length > 0 && (
          <div className="mt-2 pt-4 border-t">
            <p className="mb-2 text-xs font-medium text-muted-foreground">Note delle volte precedenti</p>
            <div className="flex flex-col gap-2 max-h-48 overflow-y-auto">
              {serviceNotes.map((note) => (
                <div key={note.id} className="rounded-md border bg-muted/40 p-2 text-xs">
                  <p className="mb-1 text-muted-foreground">
                    {format(new Date(note.startTime), 'd MMM yyyy', { locale: it })} · {note.serviceName}
                  </p>
                  <p>{note.notes}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Le azioni restano tutte in vista, ma non pesano uguale: quella che si usa a
          fine prestazione e' il bottone pieno piu' in alto, queste sono di servizio,
          e cancellare non deve stare a un dito di distanza dalle altre. */}
      <div className="flex flex-col gap-3 pt-4 border-t">
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" onClick={() => { setRepeatSlot(null); setIsRepeating(true) }}>
            <CalendarPlus className="size-4 mr-2" />
            Ripeti appuntamento
          </Button>
          <Button variant="outline" onClick={() => setIsEditingAppointment(true)}>
            <Pencil className="size-4 mr-2" />
            Modifica
          </Button>
          {appointment.serviceId ? (
            <Link href={`/appointments/${appointmentId}/checkout`}>
              <Button variant="outline" className="w-full">
                <ShoppingBag className="size-4 mr-2" />
                Vendi prodotti
              </Button>
            </Link>
          ) : (
            <Button variant="outline" disabled title="Serve prima il servizio">
              <ShoppingBag className="size-4 mr-2" />
              Vendi prodotti
            </Button>
          )}
          <Button variant="outline" onClick={() => onMove(appointmentId)}>
            <ArrowRightLeft className="size-4 mr-2" />
            Sposta
          </Button>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="self-end text-destructive hover:bg-destructive/10 hover:text-destructive"
          onClick={() => setShowDeleteConfirm(true)}
        >
          <Trash2 className="size-4 mr-2" />
          Cancella appuntamento
        </Button>
      </div>

      <AlertDialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancellare l&apos;appuntamento?</AlertDialogTitle>
            <AlertDialogDescription>
              L&apos;appuntamento di {clientName} ({appointment.dogName}) verra&apos; cancellato.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => executeDelete({ id: appointmentId })}
              disabled={isDeleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isDeleting ? <Loader2 className="size-4 animate-spin mr-2" /> : null}
              Cancella
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <OverlapDialog
        open={overlapOpen}
        onOpenChange={handleOverlapOpenChange}
        onConfirm={handleConfirmOverlap}
      />
    </div>
  )
}
