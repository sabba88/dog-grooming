import { z } from 'zod'

// Nominativo e telefono possono restare vuoti, sia in creazione sia in modifica:
// la UI chiede conferma esplicita prima di salvare un cliente con dati di
// contatto mancanti. In modifica serve perche' un cliente nato senza telefono
// altrimenti non si riuscirebbe piu' a risalvare, e qualunque altra modifica
// (mail, co-intestatari, secondo recapito) resterebbe bloccata dietro un campo
// che magari quel numero non ce l'ha proprio.
const optionalNominativo = z
  .string()
  .refine((val) => val === '' || val.trim().length >= 2, {
    message: 'Il nominativo deve avere almeno 2 caratteri',
  })

const optionalPhone = z
  .string()
  .refine((val) => val === '' || val.trim().length >= 6, {
    message: 'Il telefono deve avere almeno 6 caratteri',
  })

export const createClientSchema = z.object({
  nominativo: optionalNominativo,
  phone: optionalPhone,
  owner2: z.string().optional().or(z.literal('')),
  phone2: z.string().optional().or(z.literal('')),
  owner3: z.string().optional().or(z.literal('')),
  phone3: z.string().optional().or(z.literal('')),
  email: z.string().email('Inserisci un indirizzo email valido').optional().or(z.literal('')),
  // Nota iniziale facoltativa: salvata come prima voce in client_notes.
  notes: z.string().trim().max(2000, 'La nota non può superare 2000 caratteri').optional(),
  consent: z.boolean().refine((val) => val === true, {
    message: 'Devi accettare il trattamento dei dati personali',
  }),
  // Primo cane, facoltativo: un cliente senza cane si salva come prima. Sta qui
  // e non in una seconda chiamata dalla UI per risparmiare a chi inserisce il
  // secondo giro da "Cani". Non e' una transazione: gli insert sono in fila, e
  // se quello del cane fallisce il cliente resta creato senza. Il cane si
  // aggiunge poi dalla sua scheda, che e' la strada di prima.
  // Nome vuoto vuol dire "nessun cane": chi apre la sezione e cambia idea non
  // deve restare bloccato da un errore su un campo che non voleva compilare.
  // Niente preprocess/transform: cambierebbero il tipo in ingresso e il
  // resolver del form non combacerebbe piu'. A scartarlo pensa l'azione.
  dog: z
    .object({
      name: z.string(),
      breedId: z.string().uuid().nullable().optional(),
      notes: z.string().trim().max(2000, 'La nota non può superare 2000 caratteri').optional(),
    })
    .refine((d) => d.name.trim() === '' || d.name.trim().length >= 2, {
      message: 'Il nome del cane deve avere almeno 2 caratteri',
      path: ['name'],
    })
    .optional(),
})

export type CreateClientFormData = z.infer<typeof createClientSchema>

export const updateClientSchema = z.object({
  id: z.string().uuid(),
  nominativo: optionalNominativo,
  phone: optionalPhone,
  owner2: z.string().optional().or(z.literal('')),
  phone2: z.string().optional().or(z.literal('')),
  owner3: z.string().optional().or(z.literal('')),
  phone3: z.string().optional().or(z.literal('')),
  email: z.string().email('Inserisci un indirizzo email valido').optional().or(z.literal('')),
})

export type UpdateClientFormData = z.infer<typeof updateClientSchema>

export const addClientNoteSchema = z.object({
  clientId: z.string().uuid(),
  content: z.string().min(1, 'Inserisci il testo della nota'),
})

export type AddClientNoteFormData = z.infer<typeof addClientNoteSchema>
