'use client'

import { useState, useEffect, useRef } from 'react'
import { useAction } from 'next-safe-action/hooks'
import { toast } from 'sonner'
import { createAppointment, updateAppointment, fetchDogsForClient, fetchAllServices, fetchStationsForLocation, fetchServicesForStation, fetchAppointmentPrice, fetchLastDogVisit } from '@/lib/actions/appointments'
import type { LastDogVisit } from '@/lib/queries/appointments'
import { formatPrice, formatPriceOrDash, formatDuration, formatServiceName } from '@/lib/utils/formatting'
import { format as formatDate } from 'date-fns'
import { it as itLocale } from 'date-fns/locale'
import { COAT_LABELS, SIZE_LABELS, CoatType, SizeType } from '@/lib/types'
import type { CreateAppointmentInput, UpdateAppointmentInput } from '@/lib/validations/appointments'
import { ClientDogSearch } from '@/components/appointment/ClientDogSearch'
import { QuickClientForm } from '@/components/appointment/QuickClientForm'
import { QuickDogForm } from '@/components/appointment/QuickDogForm'
import { ExceedsShiftDialog } from '@/components/appointment/ExceedsShiftDialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { User, Calendar, Clock, X, Loader2 } from 'lucide-react'

interface PrefilledSlot {
  stationId?: string | null
  stationName?: string | null
  userId?: string
  userName?: string
  date: string
  time: string
  locationId: string
}

interface PrefillValues {
  clientId: string
  clientNominativo: string
  dogId: string
  // Un appuntamento prenotato ma non ancora pianificato arriva qui senza servizio
  // ne' prezzo: il form li fa scegliere, non li presume.
  serviceId: string | null
  duration: number
  price: number | null
  userId: string | null
  stationId: string | null
}

interface AppointmentFormProps {
  prefilledSlot: PrefilledSlot
  availableStaff?: { id: string; name: string }[]
  mode?: 'create' | 'edit'
  appointmentId?: string
  /**
   * Nuovo appuntamento a partire da uno esistente: i dati arrivano precompilati
   * ma giorno e ora vanno scelti, quindi l'intestazione diventa modificabile.
   */
  editableSlot?: boolean
  initialValues?: PrefillValues
  onSuccess: () => void
  onCancel: () => void
}

interface SelectedClient {
  id: string
  nominativo: string
}

interface Dog {
  id: string
  name: string
  breedId: string | null
  breedName: string | null
  coatType: string | null
  sizeType: string | null
  breedCoatType: string | null
  breedSizeType: string | null
}

interface Service {
  id: string
  name: string
  price: number
  duration: number
  durationSurchargePer30min: number
}

type PriceHintState = { coat: string | null; size: string | null } | 'base' | null

function getEffectiveCoatSize(dog: Dog) {
  const coat = dog.coatType ?? dog.breedCoatType ?? null
  const size = dog.sizeType ?? dog.breedSizeType ?? null
  return { coat, size }
}

export function AppointmentForm({ prefilledSlot, availableStaff, mode = 'create', appointmentId, initialValues, editableSlot = false, onSuccess, onCancel }: AppointmentFormProps) {
  // I valori di partenza arrivano da un appuntamento esistente: quello in modifica,
  // oppure quello da cui si sta creando il nuovo ("riporta dietro i dati").
  const editValues = initialValues
  // Giorno e ora: fissi quando si parte da uno slot dell'agenda, scelti a mano
  // quando si ripete un appuntamento esistente.
  const [slotDate, setSlotDate] = useState(prefilledSlot.date)
  const [slotTime, setSlotTime] = useState(prefilledSlot.time)
  const [editInitialized, setEditInitialized] = useState(false)
  const [selectedClient, setSelectedClient] = useState<SelectedClient | null>(
    editValues ? { id: editValues.clientId, nominativo: editValues.clientNominativo } : null
  )
  const [showQuickClient, setShowQuickClient] = useState(false)
  const [showQuickDog, setShowQuickDog] = useState(false)
  const [dogs, setDogs] = useState<Dog[]>([])
  const [selectedDogId, setSelectedDogId] = useState<string | null>(null)
  // Cane da preselezionare non appena la lista cani del cliente è caricata
  // (ricerca unificata cliente/cane, o cane appena creato al volo).
  const pendingDogIdRef = useRef<string | null>(null)
  const [selectedUserId, setSelectedUserId] = useState<string>(
    editValues ? (editValues.userId ?? '') : (prefilledSlot.userId ?? '')
  )
  const [stationsList, setStationsList] = useState<{ id: string; name: string }[]>([])
  const [selectedStationId, setSelectedStationId] = useState<string | null>(
    editValues ? editValues.stationId : (prefilledSlot.stationId ?? null)
  )
  const [services, setServices] = useState<Service[]>([])
  const [selectedServiceId, setSelectedServiceId] = useState<string | null>(null)
  const [duration, setDuration] = useState<number>(0)
  const [priceEur, setPriceEur] = useState<string>('')
  const [basePriceForMatrix, setBasePriceForMatrix] = useState<number | null>(null)
  const [priceIsManual, setPriceIsManual] = useState<boolean>(false)
  // Come priceIsManual, ma per la durata: una durata decisa da una persona
  // (scritta a mano, o gia' ipotizzata in prenotazione e portata fin qui) non
  // deve essere sovrascritta da quella di listino quando si sceglie il servizio.
  const [durationIsManual, setDurationIsManual] = useState<boolean>(false)
  const [priceHint, setPriceHint] = useState<PriceHintState>(null)
  // Chi ha fatto il cane l'ultima volta, e a quanto: riferimento per chi prenota.
  const [lastVisit, setLastVisit] = useState<LastDogVisit | null>(null)
  const [notes, setNotes] = useState<string>('')
  const [businessError, setBusinessError] = useState<{
    code: string
    message: string
    alternatives?: string[]
    alternativeStaff?: { id: string; name: string }[]
    shiftEndTime?: string
  } | null>(null)
  const [exceedsShiftOpen, setExceedsShiftOpen] = useState(false)
  const [exceedsShiftEndTime, setExceedsShiftEndTime] = useState<string | undefined>(undefined)
  const [pendingCreate, setPendingCreate] = useState<CreateAppointmentInput | null>(null)
  const [pendingUpdate, setPendingUpdate] = useState<UpdateAppointmentInput | null>(null)

  function recalcPriceWithSurcharge(baseMatrixPrice: number, currentServiceId: string | null, currentDuration: number, isManual: boolean) {
    if (isManual) return
    const service = services.find(s => s.id === currentServiceId)
    if (!service) return
    const extraMinutes = Math.max(0, currentDuration - service.duration)
    const surchargeUnits = Math.floor(extraMinutes / 30)
    const totalPrice = baseMatrixPrice + surchargeUnits * service.durationSurchargePer30min
    setPriceEur(String(Math.round(totalPrice / 100)))
  }

  const { execute: executeFetchPrice } = useAction(fetchAppointmentPrice, {
    onSuccess: ({ data }) => {
      if (data?.basePrice != null) {
        setBasePriceForMatrix(data.basePrice)
        recalcPriceWithSurcharge(data.basePrice, selectedServiceId, duration, priceIsManual)
      }
    },
  })

  const { execute: loadLastVisit } = useAction(fetchLastDogVisit, {
    onSuccess: ({ data }) => setLastVisit(data?.lastVisit ?? null),
  })

  const { execute: loadDogs, isPending: isLoadingDogs } = useAction(fetchDogsForClient, {
    onSuccess: ({ data }) => {
      if (data?.dogs) {
        setDogs(data.dogs)
        const pending = pendingDogIdRef.current
        const target = pending && data.dogs.some(d => d.id === pending)
          ? pending
          : data.dogs.length === 1 ? data.dogs[0].id : null
        if (target) handleDogChange(target)
        pendingDogIdRef.current = null
      }
    },
  })

  const { execute: loadStations, isPending: isLoadingStations } = useAction(fetchStationsForLocation, {
    onSuccess: ({ data }) => {
      if (data?.stations) {
        setStationsList(data.stations)
      }
    },
  })

  const { execute: loadServicesForStation, isPending: isLoadingServicesForStation } = useAction(fetchServicesForStation, {
    onSuccess: ({ data }) => {
      if (data?.services) {
        setServices(data.services)
      }
    },
  })

  const { execute: loadServices, isPending: isLoadingAllServices } = useAction(fetchAllServices, {
    onSuccess: ({ data }) => {
      if (data?.services) {
        setServices(data.services)
      }
    },
  })

  const { execute: submitAppointment, isPending: isSubmitting } = useAction(createAppointment, {
    onSuccess: ({ data, input }) => {
      if (data?.error?.code === 'EXCEEDS_SHIFT_TIME') {
        setPendingCreate(input)
        setExceedsShiftEndTime(data.error.shiftEndTime)
        setExceedsShiftOpen(true)
        return
      }
      if (data?.error) {
        // SLOT_OCCUPIED non e' piu' bloccante: si conserva il payload per poter
        // rilanciare in parallelo, mostrando intanto gli slot alternativi.
        if (data.error.code === 'SLOT_OCCUPIED') setPendingCreate(input)
        setBusinessError(data.error)
        return
      }
      toast.success('Appuntamento salvato')
      onSuccess()
    },
    onError: (error) => {
      toast.error(error.error?.serverError || 'Errore durante la creazione')
    },
  })

  const { execute: submitUpdateAppointment, isPending: isUpdating } = useAction(updateAppointment, {
    onSuccess: ({ data, input }) => {
      if (data?.error?.code === 'EXCEEDS_SHIFT_TIME') {
        setPendingUpdate(input)
        setExceedsShiftEndTime(data.error.shiftEndTime)
        setExceedsShiftOpen(true)
        return
      }
      if (data?.error) {
        if (data.error.code === 'SLOT_OCCUPIED') setPendingUpdate(input)
        setBusinessError(data.error)
        return
      }
      toast.success('Appuntamento aggiornato')
      onSuccess()
    },
    onError: (error) => {
      toast.error(error.error?.serverError || 'Errore durante il salvataggio')
    },
  })

  // Load stations for location and services on mount
  useEffect(() => {
    loadStations({ locationId: prefilledSlot.locationId })
    if (prefilledSlot.stationId) {
      loadServicesForStation({ stationId: prefilledSlot.stationId })
    } else {
      loadServices({})
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Modalita' modifica: cliente, postazione e collaboratore sono gia' stato iniziale;
  // qui resta solo da caricare i cani del cliente per poter preselezionare il suo.
  useEffect(() => {
    if (!editValues) return
    pendingDogIdRef.current = editValues.dogId
    loadDogs({ clientId: editValues.clientId })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Servizio, durata e prezzo si possono impostare solo quando cani e servizi sono
  // arrivati dal server. Lo stato si aggiorna durante il render (pattern React per
  // lo stato derivato): un effect aggiungerebbe un render con il form a meta'.
  if (editValues && !editInitialized && selectedDogId === editValues.dogId && services.length > 0) {
    setSelectedServiceId(editValues.serviceId)
    setDuration(editValues.duration)
    // Una durata e' "decisa da una persona" solo se non coincide con quella di
    // listino del servizio gia' scelto: senza servizio (la prenotazione presa al
    // telefono) o con una durata diversa dal listino, qualcuno l'ha scelta e non
    // va sovrascritta. Se invece combacia col listino l'ha messa il listino, e
    // cambiando servizio deve arrivare la durata del nuovo: dare per manuale
    // anche quella bloccherebbe la durata di ogni appuntamento gia' pianificato.
    const servizioInCorso = editValues.serviceId
      ? services.find((s) => s.id === editValues.serviceId)
      : undefined
    setDurationIsManual(!servizioInCorso || editValues.duration !== servizioInCorso.duration)
    // Senza prezzo si lascia il campo vuoto: lo valorizzera' la scelta del servizio.
    if (editValues.price !== null) {
      setPriceEur(String(Math.round(editValues.price / 100)))
      setPriceIsManual(true)
    }
    setEditInitialized(true)
  }

  const handleDogChange = (dogId: string) => {
    setSelectedDogId(dogId)
    setBusinessError(null)
    setPriceIsManual(false)
    setLastVisit(null)
    loadLastVisit({ dogId, ...(appointmentId ? { excludeAppointmentId: appointmentId } : {}) })
    if (selectedServiceId) {
      const dog = dogs.find(d => d.id === dogId)
      if (dog) {
        const { coat, size } = getEffectiveCoatSize(dog)
        if (coat && size) {
          setPriceHint({ coat, size })
          executeFetchPrice({ serviceId: selectedServiceId, coatType: coat, sizeType: size })
        } else {
          const service = services.find(s => s.id === selectedServiceId)
          if (service) {
            setBasePriceForMatrix(service.price)
            setPriceEur(String(Math.round(service.price / 100)))
          }
          setPriceHint('base')
        }
      }
    }
  }

  const handleSearchSelect = ({ client, dog }: { client: SelectedClient; dog: { id: string; name: string } | null }) => {
    setSelectedClient(client)
    setSelectedDogId(null)
    setLastVisit(null)
    setDogs([])
    setShowQuickDog(false)
    setBusinessError(null)
    pendingDogIdRef.current = dog?.id ?? null
    loadDogs({ clientId: client.id })
  }

  const handleDogCreated = (dog: { id: string; name: string }) => {
    setShowQuickDog(false)
    if (selectedClient) {
      pendingDogIdRef.current = dog.id
      loadDogs({ clientId: selectedClient.id })
    }
  }

  const handleClientCreated = (client: { id: string; nominativo: string }) => {
    setShowQuickClient(false)
    handleSearchSelect({ client, dog: null })
  }

  const handleStationChange = (value: string) => {
    const stationId = value === '__all__' ? null : value
    setSelectedStationId(stationId)
    // Il servizio si azzera perche' il listino cambia da postazione a postazione.
    // La durata no: e' il tempo promesso al cliente, e non dipende da dove sta il
    // cane. Azzerandola qui, chi posiziona una prenotazione sceglieva prima la
    // postazione e perdeva il tempo ipotizzato un attimo prima di scegliere il
    // servizio, cioe' proprio nel giro che questa durata doveva attraversare.
    setSelectedServiceId(null)
    if (!durationIsManual) setDuration(0)
    setPriceEur('')
    setBasePriceForMatrix(null)
    setPriceIsManual(false)
    setPriceHint(null)
    setBusinessError(null)
    if (stationId) {
      loadServicesForStation({ stationId })
    } else {
      loadServices({})
    }
  }

  const handleServiceChange = (serviceId: string) => {
    setSelectedServiceId(serviceId)
    setBusinessError(null)
    setPriceIsManual(false)
    const service = services.find((s) => s.id === serviceId)
    if (!service) return
    // La durata di listino si applica solo se nessuno ne ha gia' scelta una:
    // altrimenti il tempo ipotizzato in prenotazione andrebbe perso proprio qui.
    if (!durationIsManual) setDuration(service.duration)
    const dog = dogs.find(d => d.id === selectedDogId)
    if (dog) {
      const { coat, size } = getEffectiveCoatSize(dog)
      if (coat && size) {
        setPriceHint({ coat, size })
        executeFetchPrice({ serviceId, coatType: coat, sizeType: size })
      } else {
        setBasePriceForMatrix(service.price)
        setPriceEur(String(Math.round(service.price / 100)))
        setPriceHint('base')
      }
    } else {
      setBasePriceForMatrix(service.price)
      setPriceEur(String(Math.round(service.price / 100)))
      setPriceHint(null)
    }
  }

  const handleAlternativeSlotClick = (time: string) => {
    setBusinessError(null)
    if (selectedClient && selectedDogId && selectedServiceId && selectedUserId) {
      const priceCents = Math.round(parseFloat(priceEur) * 100)
      submitAppointment({
        userId: selectedUserId,
        locationId: prefilledSlot.locationId,
        date: slotDate,
        time,
        clientId: selectedClient.id,
        dogId: selectedDogId,
        serviceId: selectedServiceId,
        duration,
        price: priceCents,
        ...(selectedStationId && { stationId: selectedStationId }),
        ...(notes.trim() && { notes: notes.trim() }),
      })
    }
  }

  const handleAlternativeStaffClick = (userId: string) => {
    setBusinessError(null)
    setSelectedUserId(userId)
    if (selectedClient && selectedDogId && selectedServiceId) {
      const priceCents = Math.round(parseFloat(priceEur) * 100)
      submitAppointment({
        userId,
        locationId: prefilledSlot.locationId,
        date: slotDate,
        time: slotTime,
        clientId: selectedClient.id,
        dogId: selectedDogId,
        serviceId: selectedServiceId,
        duration,
        price: priceCents,
        ...(selectedStationId && { stationId: selectedStationId }),
        ...(notes.trim() && { notes: notes.trim() }),
      })
    }
  }

  const handleSubmit = () => {
    // Postazione e collaboratore restano facoltativi: senza, l'appuntamento resta
    // nel vassoio "Da pianificare" invece di sparire.
    if (!selectedClient || !selectedDogId || !selectedServiceId) return
    setBusinessError(null)
    setPendingCreate(null)
    setPendingUpdate(null)
    const priceCents = Math.round(parseFloat(priceEur) * 100)
    if (mode === 'edit' && appointmentId) {
      submitUpdateAppointment({
        id: appointmentId,
        clientId: selectedClient.id,
        dogId: selectedDogId,
        serviceId: selectedServiceId,
        duration,
        price: priceCents,
        ...(selectedUserId && { userId: selectedUserId }),
        ...(selectedStationId && { stationId: selectedStationId }),
      })
      return
    }
    submitAppointment({
      locationId: prefilledSlot.locationId,
      date: slotDate,
      time: slotTime,
      clientId: selectedClient.id,
      dogId: selectedDogId,
      serviceId: selectedServiceId,
      duration,
      price: priceCents,
      ...(selectedUserId && { userId: selectedUserId }),
      ...(selectedStationId && { stationId: selectedStationId }),
      ...(notes.trim() && { notes: notes.trim() }),
    })
  }

  function handleExceedsShiftOpenChange(open: boolean) {
    setExceedsShiftOpen(open)
    // Annullamento: scarta il payload in sospeso, il form resta compilato per una modifica.
    if (!open) {
      setPendingCreate(null)
      setPendingUpdate(null)
    }
  }

  function handleConfirmOverlap() {
    setBusinessError(null)
    if (pendingUpdate) {
      submitUpdateAppointment({ ...pendingUpdate, allowOverlap: true })
      setPendingUpdate(null)
      return
    }
    if (pendingCreate) {
      submitAppointment({ ...pendingCreate, allowOverlap: true })
      setPendingCreate(null)
    }
  }

  function handleConfirmExceedsShift() {
    if (pendingUpdate) {
      submitUpdateAppointment({ ...pendingUpdate, allowExceedShift: true })
      setPendingUpdate(null)
      return
    }
    if (pendingCreate) {
      submitAppointment({ ...pendingCreate, allowExceedShift: true })
      setPendingCreate(null)
    }
  }

  const formattedDate = new Intl.DateTimeFormat('it-IT', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date(slotDate + 'T00:00:00.000Z'))

  const isFormComplete = selectedClient && selectedDogId && selectedServiceId && duration >= 15 && parseFloat(priceEur) >= 0
  const isSaving = isSubmitting || isUpdating

  return (
    <div className="space-y-4">
      {/* Il form aperto dentro il dettaglio (modifica, oppure nuovo appuntamento a
          partire da questo) non ha un dialog proprio da chiudere: serve un modo per
          tornare indietro senza perdere il dettaglio. */}
      {(mode === 'edit' || editableSlot) && (
        <div className="flex justify-end">
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            Annulla
          </Button>
        </div>
      )}

      {/* Header: slot pre-compilato */}
      <div className="bg-muted/50 flex flex-wrap items-center gap-3 rounded-lg p-3">
        {prefilledSlot.stationName ? (
          <div className="flex items-center gap-1.5 text-sm">
            <span className="font-medium">{prefilledSlot.stationName}</span>
          </div>
        ) : prefilledSlot.userName ? (
          <div className="flex items-center gap-1.5 text-sm">
            <User className="text-muted-foreground size-4" />
            <span className="font-medium">{prefilledSlot.userName}</span>
          </div>
        ) : null}
        {(prefilledSlot.stationName || prefilledSlot.userName) && (
          <Separator orientation="vertical" className="h-4" />
        )}
        {editableSlot ? (
          <>
            <div className="flex items-center gap-1.5 text-sm">
              <Calendar className="text-muted-foreground size-4" />
              <Input
                type="date"
                aria-label="Data"
                value={slotDate}
                onChange={(e) => setSlotDate(e.target.value)}
                className="h-8 w-auto"
              />
            </div>
            <div className="flex items-center gap-1.5 text-sm">
              <Clock className="text-muted-foreground size-4" />
              <Input
                type="time"
                aria-label="Ora"
                step={900}
                value={slotTime}
                onChange={(e) => setSlotTime(e.target.value)}
                className="h-8 w-auto"
              />
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center gap-1.5 text-sm">
              <Calendar className="text-muted-foreground size-4" />
              <span className="capitalize">{formattedDate}</span>
            </div>
            <Separator orientation="vertical" className="h-4" />
            <div className="flex items-center gap-1.5 text-sm">
              <Clock className="text-muted-foreground size-4" />
              <span>{slotTime}</span>
            </div>
          </>
        )}
      </div>

      {/* Collaboratore — mostrato quando non pre-compilato. Opzionale: se non assegnato,
          l'appuntamento resta visibile in agenda tramite la postazione. */}
      {!prefilledSlot.userId && availableStaff && availableStaff.length > 0 && (
        <div>
          <Label className="mb-1.5 block text-sm font-medium">Collaboratore (opzionale)</Label>
          <Select
            value={selectedUserId || '__none__'}
            onValueChange={(value) => setSelectedUserId(value === '__none__' ? '' : value)}
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Non assegnato" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">Non assegnato</SelectItem>
              {availableStaff.map((person) => (
                <SelectItem key={person.id} value={person.id}>
                  {person.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Sezione cliente */}
      <div>
        {/* Finche' si cerca i campi sono due, cliente e cane: l'etichetta lo dice. */}
        <Label className="mb-1.5 block text-sm font-medium">
          {!selectedClient && !showQuickClient ? 'Cliente e cane' : 'Cliente'}
        </Label>
        {showQuickClient ? (
          <QuickClientForm
            onCreated={handleClientCreated}
            onCancel={() => setShowQuickClient(false)}
          />
        ) : selectedClient ? (
          <div className="flex items-center gap-3 rounded-lg border p-2.5">
            <Avatar size="sm">
              <AvatarFallback className="text-xs">
                {selectedClient.nominativo.substring(0, 2).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <span className="flex-1 text-sm font-medium">{selectedClient.nominativo}</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="size-8 p-0"
              onClick={() => {
                setSelectedClient(null)
                setSelectedDogId(null)
                setDogs([])
                setSelectedStationId(null)
                setSelectedServiceId(null)
                setDuration(0)
                setDurationIsManual(false)
                setPriceEur('')
                setBasePriceForMatrix(null)
                setPriceIsManual(false)
                setPriceHint(null)
                setBusinessError(null)
                loadServices({})
              }}
            >
              <X className="size-4" />
            </Button>
          </div>
        ) : (
          <ClientDogSearch
            onSelect={handleSearchSelect}
            onCreateNew={() => setShowQuickClient(true)}
          />
        )}
      </div>

      {/* Sezione cane — mostrata solo dopo selezione cliente */}
      {selectedClient && (
        <div>
          <Label className="mb-1.5 block text-sm font-medium">Cane</Label>
          {isLoadingDogs ? (
            <div className="flex items-center gap-2 p-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Caricamento...
            </div>
          ) : showQuickDog ? (
            <QuickDogForm
              clientId={selectedClient!.id}
              onCreated={handleDogCreated}
              onCancel={() => setShowQuickDog(false)}
            />
          ) : dogs.length === 0 ? (
            <div className="flex items-center gap-3">
              <p className="text-muted-foreground text-sm">Nessun cane associato</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowQuickDog(true)}
              >
                + Aggiungi cane
              </Button>
            </div>
          ) : dogs.length === 1 ? (
            <div className="rounded-lg border p-2.5 text-sm">
              <span className="font-medium">{dogs[0].name}</span>
              {dogs[0].breedName && <span className="text-muted-foreground ml-1">({dogs[0].breedName})</span>}
            </div>
          ) : (
            <Select value={selectedDogId ?? undefined} onValueChange={handleDogChange}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Seleziona cane" />
              </SelectTrigger>
              <SelectContent>
                {dogs.map((dog) => (
                  <SelectItem key={dog.id} value={dog.id}>
                    {dog.name}{dog.breedName ? ` (${dog.breedName})` : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      )}

      {/* Ultima volta: chi ha seguito il cane, con cosa e a quanto. Sta prima della
          scelta di servizio e prezzo perche' e' li' che serve come riferimento. */}
      {selectedDogId && lastVisit && (
        <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
          <p className="font-medium text-foreground">
            Ultima volta: {lastVisit.userName ?? 'collaboratore non registrato'}
          </p>
          <p className="text-muted-foreground">
            {formatDate(new Date(lastVisit.startTime), 'd MMM yyyy', { locale: itLocale })}
            {' · '}{formatServiceName(lastVisit.serviceName)}
            {' · '}{formatPriceOrDash(lastVisit.price)}
            {lastVisit.stationName ? ` · ${lastVisit.stationName}` : ''}
          </p>
        </div>
      )}

      {/* Sezione postazione — mostrata solo dopo selezione cane */}
      {selectedDogId && (
        <div>
          <Label className="mb-1.5 block text-sm font-medium">Postazione (opzionale)</Label>
          {isLoadingStations ? (
            <div className="flex items-center gap-2 p-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Caricamento postazioni...
            </div>
          ) : (
            <Select value={selectedStationId ?? '__all__'} onValueChange={handleStationChange}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Tutte le postazioni" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Tutte le postazioni</SelectItem>
                {stationsList.map((station) => (
                  <SelectItem key={station.id} value={station.id}>
                    {station.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      )}

      {/* Sezione servizio — mostrata solo dopo selezione cane */}
      {selectedDogId && (
        <div>
          <Label className="mb-1.5 block text-sm font-medium">Servizio</Label>
          {(isLoadingAllServices || isLoadingServicesForStation) ? (
            <div className="flex items-center gap-2 p-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Caricamento servizi...
            </div>
          ) : services.length === 0 ? (
            <p className="text-muted-foreground text-sm">Nessun servizio disponibile</p>
          ) : (
            <Select value={selectedServiceId ?? undefined} onValueChange={handleServiceChange}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Seleziona servizio" />
              </SelectTrigger>
              <SelectContent>
                {services.map((service) => (
                  <SelectItem key={service.id} value={service.id}>
                    {service.name} — {formatPrice(service.price)} ({formatDuration(service.duration)})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      )}

      {/* Durata e prezzo — mostrati solo dopo selezione servizio */}
      {selectedServiceId && (
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="af-duration" className="mb-1.5 block text-sm font-medium">Durata (min)</Label>
            <Input
              id="af-duration"
              type="number"
              min={15}
              step={15}
              value={duration}
              onChange={(e) => {
                const newDuration = parseInt(e.target.value) || 0
                setDuration(newDuration)
                setDurationIsManual(true)
                setBusinessError(null)
                if (basePriceForMatrix !== null && !priceIsManual) {
                  const service = services.find(s => s.id === selectedServiceId)
                  if (service && service.durationSurchargePer30min > 0) {
                    const extraMinutes = Math.max(0, newDuration - service.duration)
                    const surchargeUnits = Math.floor(extraMinutes / 30)
                    const totalPrice = basePriceForMatrix + surchargeUnits * service.durationSurchargePer30min
                    setPriceEur(String(Math.round(totalPrice / 100)))
                  }
                }
              }}
            />
            {(() => {
              const service = services.find(s => s.id === selectedServiceId)
              if (service && service.durationSurchargePer30min > 0) {
                return (
                  <p className="text-xs text-muted-foreground mt-1">
                    Ogni 30min aggiuntivi: +€{Math.round(service.durationSurchargePer30min / 100)},00
                  </p>
                )
              }
              return null
            })()}
          </div>
          <div>
            <Label htmlFor="af-price" className="mb-1.5 block text-sm font-medium">Prezzo (EUR)</Label>
            <Input
              id="af-price"
              type="number"
              min={0}
              step="1"
              value={priceEur}
              onChange={(e) => {
                setPriceEur(e.target.value)
                setPriceIsManual(true)
              }}
            />
            {priceHint === 'base' && (
              <p className="text-xs text-muted-foreground mt-1">
                Taglia/pelo non configurati — uso prezzo base{' '}
                {selectedDogId && (
                  <a
                    href={`/dogs/${selectedDogId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary underline"
                  >
                    Configura taglia/pelo
                  </a>
                )}
              </p>
            )}
            {priceHint && priceHint !== 'base' && (priceHint.coat || priceHint.size) && (
              <p className="text-xs text-muted-foreground mt-1">
                (prezzo: {[
                  priceHint.size ? `Taglia ${SIZE_LABELS[priceHint.size as SizeType] ?? priceHint.size}` : null,
                  priceHint.coat ? `Pelo ${COAT_LABELS[priceHint.coat as CoatType] ?? priceHint.coat}` : null,
                ].filter(Boolean).join(' · ')})
              </p>
            )}
          </div>
        </div>
      )}

      {/* Note prestazione — solo in creazione: in modifica si usa la sezione note del dettaglio */}
      {mode === 'create' && selectedServiceId && (
        <div>
          <Label htmlFor="af-notes" className="mb-1.5 block text-sm font-medium">Note (opzionale)</Label>
          <Textarea
            id="af-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Note sulla prestazione, indicazioni del cliente..."
            rows={3}
            maxLength={2000}
          />
        </div>
      )}

      {/* Errori business */}
      {businessError && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3">
          <p className="text-destructive text-sm font-medium">{businessError.message}</p>
          {businessError.code === 'SLOT_OCCUPIED' && businessError.alternatives && businessError.alternatives.length > 0 && (
            <div className="mt-2">
              <p className="text-muted-foreground mb-1.5 text-xs">Slot alternativi disponibili:</p>
              <div className="flex flex-wrap gap-1.5">
                {businessError.alternatives.map((time) => (
                  <Button
                    key={time}
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleAlternativeSlotClick(time)}
                  >
                    {time}
                  </Button>
                ))}
              </div>
            </div>
          )}
          {businessError.code === 'SLOT_OCCUPIED' && (pendingCreate || pendingUpdate) && (
            <div className="mt-3">
              <Button type="button" variant="secondary" size="sm" onClick={handleConfirmOverlap}>
                Prenota comunque in parallelo
              </Button>
              <p className="text-muted-foreground mt-1.5 text-xs">
                I due appuntamenti appariranno affiancati nell&apos;agenda.
              </p>
            </div>
          )}
          {businessError.code === 'SLOT_OCCUPIED' && businessError.alternativeStaff && businessError.alternativeStaff.length > 0 && (
            <div className="mt-2">
              <p className="text-muted-foreground mb-1.5 text-xs">Collaboratori disponibili allo stesso orario:</p>
              <div className="flex flex-wrap gap-1.5">
                {businessError.alternativeStaff.map((person) => (
                  <Button
                    key={person.id}
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleAlternativeStaffClick(person.id)}
                  >
                    {person.name}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Senza collaboratore né postazione l'appuntamento resta nel vassoio "Da pianificare" */}
      {selectedServiceId && !selectedUserId && !selectedStationId && (
        <p className="text-muted-foreground text-xs">
          Senza postazione né collaboratore l&apos;appuntamento resta tra quelli da pianificare.
        </p>
      )}

      {/* Bottone conferma */}
      {selectedServiceId && (
        <Button
          type="button"
          className="w-full"
          disabled={!isFormComplete || isSaving}
          onClick={handleSubmit}
        >
          {isSaving ? (
            <>
              <Loader2 className="mr-2 size-4 animate-spin" />
              Salvataggio...
            </>
          ) : mode === 'edit' ? (
            'Salva modifiche'
          ) : (
            'Conferma'
          )}
        </Button>
      )}

      <ExceedsShiftDialog
        open={exceedsShiftOpen}
        onOpenChange={handleExceedsShiftOpenChange}
        onConfirm={handleConfirmExceedsShift}
        shiftEndTime={exceedsShiftEndTime}
      />
    </div>
  )
}
