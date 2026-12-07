# Punti Maurizio — analisi e piano

Mail di Maurizio ("di seguito ti ripropongo i punti discussi l'ultima volta"):
10 PROPOSTE + 6 ANOMALIE. Il testo della mail non riporta una data.

**Attenzione alla numerazione:** questa lista è diversa dai 16 punti della mail
del 16-17/09/2026. Qui i numeri ripartono da 1 in due blocchi separati. Dove
serve, i vecchi punti sono citati come "vecchio punto N".

Analisi fatta leggendo il codice su `dev` il 07/12/2026.

**Decisioni prese da Samuele il 07/12/2026** (chiudono quattro dubbi che erano
aperti nella prima stesura):

- **P8** — si invertono **solo etichette e colonne**, la matrice prezzi non si tocca
- **P4** — la tendina collaboratore **va spostata dentro il riquadro di chiusura**
- **A2** — il percorso è il pulsante **"Posiziona" del vassoio**, non lo slot
  vuoto; e quel pulsante **deve aprire il form** di pianificazione precompilato
- **A5** — Maurizio **vuole la sequenza iniziale**, il "contiene" è da cambiare

Restano aperte due cose sole: le sigle dei MIX (A6) e il comportamento delle
colonne di chi non è in turno (P2). Nessuna delle due blocca il lotto 1.

---

## Stato degli ambienti — da leggere prima

| ramo | HEAD | cosa c'è |
|---|---|---|
| `dev` = `origin/dev` | `d0d66f0`, **8 commit avanti di `uat`** | il lotto 1 e questo documento |
| `uat` = `origin/uat` | `5ac0f70` | tutto il lavoro di prima |
| `main` (prod) | `1b2c87f` | **62 commit indietro** |

Fino a `5ac0f70` il lavoro è **pushato su `uat`**: il deploy Vercel parte da solo
al push su quel ramo, ma **che sia andato non l'ho verificato**. Quindi quello
che qui sotto è marcato fatto *da prima del 07/12* dovrebbe già essere visibile a
Maurizio: restyle grafico, ricerca a tre campi, slot gialli, export.

Il **lotto 1 invece no**: è su `dev`, pushato su `origin/dev` il 07/12, ma non
su `uat`. Maurizio non lo vede finché non si rilascia.

---

## PROPOSTE

### 1) Ordine collaboratori non alfabetico — ❌ DA FARE

L'ordine è alfabetico, e non c'è nessun campo per deciderlo.

- `src/lib/db/schema.ts` — la tabella `users` non ha colonna di ordinamento
  (`sortOrder` / `display_order` non esistono in tutto il progetto)
- le **tre** query che restituiscono elenchi di collaboratori sono tutte
  `orderBy(asc(users.name))`:
  - `src/lib/queries/users.ts:18`
  - `src/lib/queries/staff.ts:27`
  - `src/lib/actions/appointments.ts:239`
- le altre occorrenze di `from(users)` in `lib/actions/staff.ts` (30, 133, 285, 431)
  e `lib/queries/users.ts:32` sono controlli su una riga sola, non elenchi: non
  vanno toccate
- nessun riordino lato client: niente `localeCompare` sui collaboratori in
  `components/schedule/`, `booking/`, `staff/`, `appointment/`

Serve una migration.

### 2) Stesso ordine su prenotazione e pianificazione — ❌ DA FARE

**Qui c'è una cosa da capire prima di scrivere codice.** Leggendo il codice,
prenotazione e pianificazione usano **già lo stesso ordine alfabetico**: quindi
quello che vede lui non è un criterio di ordinamento diverso.

La spiegazione più probabile è il **filtro**, non l'ordine: in agenda le colonne
mostrano solo chi è in turno quel giorno
(`components/schedule/ScheduleGrid.tsx:151` — `staff.filter(p => p.overallStatus === 'active')`),
mentre le tendine elencano tutti gli attivi. Cambiando il giorno cambia
l'insieme, e quindi la posizione di ciascuno: sembra un ordine che balla.

Sistemare il punto 1 dà un ordine stabile, ma **le colonne continueranno a
spostarsi** quando qualcuno non è in turno, a meno che gli assenti non tengano
comunque il loro posto. ⚠️ **Domanda ancora aperta.**

### 3) Dividere lo slot settimanale per collaboratore — ❌ DA FARE (c'è un pezzo)

Oggi la cella resta **una sola** per quarto d'ora, con un colore aggregato.
Il commit `dab8728` ha aggiunto la dimensione collaboratore come **colore**
(giallo = postazioni libere ma collaboratori esauriti) e come **tooltip**
("2 di 3 collaboratori liberi"), non come divisione della cella.

- `components/booking/BookingWeekGrid.tsx:211-249` — `staffCount` è un conteggio,
  `weekSlotState()` restituisce uno stato per cella

Quello che chiede lui — una fascia per collaboratore — è un ridisegno della
griglia, non una rifinitura.

### 4) Tendina collaboratore su chiusura appuntamento — ❌ DA FARE *(deciso)*

La tendina esiste, ma **non dove la chiede**:

- `components/appointment/AppointmentDetail.tsx:357-389` — riga "Persona" col
  nome di chi era pianificato e il pulsante **Cambia** (o **Assegna**) che apre
  una `Select` con i collaboratori attivi
- sta nel **corpo del dettaglio**, non dentro il riquadro di chiusura col prezzo
  (`AppointmentDetail.tsx:420+`, commit `9008912`)
- `git log -S"editingStaff"` dice che quella tendina è stata introdotta da
  `f3e5570`, cioè **molto prima** della richiesta: quando ha scritto il punto 4
  ce l'aveva già sotto gli occhi e non gli è bastata

**Deciso:** si sposta dentro il riquadro di chiusura, accanto al prezzo, al
momento in cui si conferma. È mezza giornata.

> La tendina elenca i collaboratori in ordine alfabetico: quando si fa il punto 1
> va ordinata anche questa.

### 5) Saturazione delle giornate quando si riprogramma — ❌ DA FARE

Il "prossimo appuntamento" parte da quattro settimane dopo e mostra un normale
selettore di data e ora: nessuna vista della saturazione.

- `components/appointment/AppointmentDetail.tsx:227-240` — `suggested = startTime + 28gg`,
  poi `AppointmentForm` con `editableSlot`

Il mattone però esiste già: è `BookingWeekGrid` col suo semaforo. Il lavoro è
innestarla nel passaggio di riprogrammazione.

### 6) Doppia tendina di ricerca cliente — ✅ FATTO (sono tre)

Lui scrive "credo sia stato fatto": fatto, e meglio di come lo chiedeva.

- commit `5ffa99a` — ricerca cliente a **tre campi** combinabili: nome cliente,
  telefono, nome del cane (`components/appointment/ClientDogSearch.tsx`,
  API `/api/clients/search`)
- commit `c909990` — corretto "nome e cognome insieme" ("samuele sab")
- commit `f98fe44` — la tendina non viene più tagliata dal dialog

Stesso componente in "Nuovo Appuntamento" e in "Nuova prenotazione".

### 7) Esporta in Excel anche le altre tabelle — 🟡 PARZIALE

Fatte tre (commit `47996d4`), CSV con `;` e BOM UTF-8 che Excel italiano apre
con un doppio click:

- ✅ clienti — `components/client/ClientList.tsx:211`
- ✅ cani — `components/dog/DogsPage.tsx:84`
- ✅ appuntamenti (giorno o settimana a video) — `components/schedule/AgendaView.tsx:209`

Mancano, e nessuna ha il pulsante:

- ❌ razze — `components/breed/BreedList.tsx`
- ❌ servizi (listino) — `components/service/ServiceList.tsx`
- ❌ prodotti — `components/shop/ProductList.tsx`
- ❌ utenti/collaboratori — `components/user/UserList.tsx`
- ❌ sedi e postazioni — `app/(auth)/settings/locations/`
- ❌ turni / orario settimanale — `components/staff/StaffWeeklyScheduleGrid.tsx`

L'infrastruttura c'è già (`lib/utils/csv.ts`): ogni tabella è poco lavoro.

### 8) Invertire Pelo/Taglia — ❌ DA FARE *(ambito deciso: solo etichette)*

Oggi è sempre **Pelo prima, Taglia dopo**. Si inverte l'ordine di lettura:

- `components/breed/BreedList.tsx:108-109` (colonne), `:163`, `:166`
- `components/dog/DogsPage.tsx:65` (export), `:125` (colonna "Pelo / taglia"), `:49-54`
- `components/client/ClientList.tsx:35-41`, `:188`, `:208`
- `components/dog/DogDetail.tsx:199,213`, `components/dog/DogList.tsx:93`
- `components/breed/BreedForm.tsx:149`, `components/dog/DogForm.tsx:194` (ordine dei campi)
- `components/settings/PricingSurchargesEditor.tsx:37+` — le maggiorazioni sono due
  elenchi separati (`coatRows`, `sizeRows`): basta invertirne l'ordine di stampa

**Fuori ambito:** `components/service/ServiceForm.tsx:296`, dove "Pelo" è un
**asse della matrice prezzi** e non un'etichetta. La matrice **non si tocca**:
invertirla toccherebbe il motore dei prezzi e i dati già configurati su UAT.

### 9) Da clienti tornare indietro senza ripartire dall'inizio — ❌ DA FARE

- `components/client/ClientList.tsx:158-162` — i filtri (nome, telefono, cane,
  "solo dati mancanti") stanno in `useState`, non nell'URL
- `:360` e `:433` — si apre la scheda con `router.push('/clients/' + id)`
- `components/client/ClientDetail.tsx` — nessun link "torna all'elenco"

Quindi: apri un cliente, torni indietro, e l'elenco si rimonta da zero — filtri
svuotati e scroll in cima. Non c'è impaginazione vera e propria: è l'elenco
intero, per questo "tornare all'inizio" pesa.

La correzione è portare i filtri nei `searchParams` dell'URL (così il tasto
Indietro del browser li ripristina da solo) e aggiungere il ritorno esplicito
dalla scheda.

### 10) Ingrandire i caratteri delle tabelle — ❌ DA FARE

- `components/ui/table.tsx:15` — ancora `text-sm` (14px)
- il restyle (`ee1296d`, `0b49793`) **non ha toccato questo file**:
  `git log ee1296d^..HEAD -- src/components/ui/table.tsx` non restituisce niente

Essendo il componente condiviso, si alza in un punto solo e vale per tutte le
tabelle. Da fare guardando che l'agenda regga: lì lo spazio è contato.

---

## ANOMALIE

### 1) La durata ipotizzata in prenotazione deve restare in pianificazione — ✅ FATTO il 07/12 *(su `dev`)*

Il passaggio dei dati **funziona**: la prenotazione salva durata e servizio
sull'appuntamento (`lib/actions/bookings.ts:105-117`), e in pianificazione il
form li rilegge (`AppointmentDetail.tsx:245-253` → `AppointmentForm.tsx:271-272`).

**Il difetto è un altro, ed è preciso:**

```
AppointmentForm.tsx:347-353   handleServiceChange()
    setDuration(service.duration)        ← sovrascrive SEMPRE

BookingForm.tsx:166-171       handleServiceChange()
    if (duration === DEFAULT_BOOKING_DURATION) setDuration(service.duration)
                                         ← sovrascrive solo se non l'hai toccata
```

In prenotazione la durata scelta a mano resta; in pianificazione, appena scegli
il servizio, la durata **torna a quella di listino** e il tempo ipotizzato si
perde. I due form si comportano in modo opposto sullo stesso gesto.

**Sul "e viceversa" mi ero sbagliato.** Nella prima stesura avevo segnalato come
secondo difetto il fatto che `updateBooking` faccia `serviceId ?? null` e
`price ?? null` (`bookings.ts:153-156`) mentre il form li manda solo se
valorizzati (`BookingForm.tsx:188-191`). Rileggendo per correggerlo, **non è un
difetto**:

- servizio e prezzo sono **precompilati** da `initialValues`
  (`BookingForm.tsx:84-87`), quindi modificando da Prenotazioni un appuntamento
  già pianificato restano quelli che erano
- lo stesso stato che alimenta il salvataggio alimenta anche i campi a video:
  non esiste un percorso in cui si salvi vuoto qualcosa che sullo schermo
  risulta pieno
- l'unico punto che azzera prezzo e servizio è `handleClearClient`
  (`:152-158`), cioè quando si toglie il cliente — e senza cliente il
  salvataggio è disabilitato (`canSave`, `:210`)

Quindi il "viceversa" **è già a posto**, e l'anomalia 1 si chiude con la sola
correzione della durata.

### 2) Mettendo la postazione non si porta dietro tempo e servizio — ✅ FATTO il 07/12 *(su `dev`)*

Il percorso è il pulsante **"Posiziona" del vassoio "Da pianificare"**.

```
AgendaView.tsx:741-748   void handleMoveStart(appt.id)
AgendaView.tsx:246-259   handleMoveStart → moveAppointmentAction
validations/appointments.ts:52-64   moveAppointmentSchema
    { id, userId?, stationId?, date, time, allowExceedShift?, allowOverlap? }
```

Lo schema della move **non ha `serviceId`, non ha `duration`, non ha `price`**:
quel pulsante sposta e assegna, e basta. Non chiede mai servizio e durata, e non
apre il form.

Quindi se la prenotazione era arrivata senza servizio — il caso normale, perché
in prenotazione il servizio è facoltativo — dopo la posa è **ancora senza
servizio**, e a lui sembra che la postazione "non si sia portata dietro niente".
Non è una perdita di dati: è un dato che non è mai stato chiesto.

**La correzione è una scelta di prodotto, non un bugfix.** *(decisa)*

**"Posiziona" apre il form di pianificazione precompilato**, invece di spostare
e basta: più clic, ma l'appuntamento esce completo di servizio, durata e prezzo.

> ⚠️ **Da non sbagliare in implementazione.** `handleMoveStart` non è usato solo
> dal vassoio: lo chiamano anche il trascinamento in griglia e il menu contestuale
> (`AgendaView.tsx:391`, `:664`, `:683`). Va cambiato **solo il punto di chiamata
> del vassoio** (`:745`). Il trascinamento in agenda deve restare uno spostamento
> secco — chi trascina un blocco su un'altra cella vuole spostarlo, non riaprire
> un form.

L'implementazione più pulita è riusare quello che esiste già: il pulsante apre
lo stesso `AppointmentForm` in `mode="edit"` con gli `initialValues` che
`AppointmentDetail.tsx:269-290` costruisce già, invece di far partire la posa
interattiva.

### 3) Da clienti, inserire anche il cane senza fare due giri — ✅ FATTO il 07/12 *(su `dev`)*

- `components/client/ClientForm.tsx` — non contiene nessun campo del cane

Il "cliente + cane in un colpo solo" esiste **solo** nel percorso appuntamento
(`QuickClientForm.tsx` + `QuickDogForm.tsx`). Lui dice "su clienti", quindi
quello non conta: va portato nella scheda di `/clients`.

### 4) Cliente senza telefono: fai completare tutto il resto — ✅ FATTO il 07/12 *(su `dev`)*

- ✅ in **creazione** telefono e nominativo possono restare vuoti:
  `lib/validations/clients.ts:5-19` (`optionalNominativo`, `optionalPhone`), col
  dialog `MissingContactDialog` e la segnalazione rossa nell'elenco
  (commit `5913c42`, `cfea75b`)
- ❌ in **modifica** no: `lib/validations/clients.ts:35-37` —
  `nominativo` min 2 e `phone` min 6 sono **obbligatori**

Quindi un cliente salvato senza telefono **non si riesce più a risalvare** finché
non gli si mette un numero: qualunque altra modifica resta bloccata. È
esattamente "fai completare comunque tutti gli altri inserimenti".

Correzione piccola: in `updateClientSchema` rendere facoltativi gli stessi due
campi che lo sono in creazione, tenendo la segnalazione.

### 5) Ricerca per numero di telefono — ✅ FATTO il 07/12 *(su `dev`)*

Oggi il telefono si cerca **per frammento** ("contiene"), scelta deliberata del
commit `5ffa99a`. Maurizio la segnala come anomalia e vuole il match **dalla
sequenza iniziale**: "335" trova 3357882094, "788" non lo trova più.

Due punti da cambiare, e vanno cambiati **insieme** o la lista e la tendina si
comportano in modo diverso:

- `lib/queries/clients.ts:224-229` — `ilike(clients.phone, '%' + telefono + '%')`
  → prefisso (`telefono + '%'`). Vale anche per `phone2` e `phone3`, che stanno
  nello stesso `or(...)`
- `components/client/ClientList.tsx:172` — `c.phone.includes(filterTelefono)`
  → `startsWith`

> ⚠️ **La trappola c'era, i dati l'hanno esclusa.** Se nei numeri di UAT ce ne
> fossero stati con prefisso internazionale o spazi ("+39 335...", "335 788..."),
> col match dall'inizio avrebbero smesso di uscire cercando "335". Guardati prima
> di toccare il codice: **1102 numeri, nessuno** con spazi, prefisso o
> separatori. Nessuno resta fuori, e non serve normalizzare.

### 6) Semplificare la tabella razze MIX — ⚠️ APERTO, serve una decisione

Quello che so dal **codice** (il contenuto reale della tabella su UAT non l'ho
guardato: andrebbe fatto prima di decidere):

- `lib/db/seed-breeds.ts` — 100 razze a seme, fra cui le voci generiche `MIX`,
  `METICCIO`, `NON DEFINITA`
- `components/breed/BreedList.tsx:108-109` — ogni razza ha un pelo e una taglia,
  che i cani ereditano
- i MIX non hanno pelo né taglia, quindi i loro cani restano senza profilo
  prezzo: è il caso che resta a `-` segnalato nel commit `a7975c1`

Lui propone già la soluzione ("forse trovata soluzione con abbreviazioni
pelo/taglia"), cioè sostituire l'unica voce MIX con varianti qualificate, tipo
`MIX-CM` = pelo Corto / taglia Media. Sono 15 combinazioni (3 peli × 5 taglie).

**Serve sapere quali sigle**, e se tutte e 15 o solo quelle che usa davvero.
E serve guardare quante righe MIX ci sono nei suoi dati.

---

## Riepilogo

| | punto | stato |
|---|---|---|
| P1 | ordine collaboratori | ❌ da fare |
| P2 | stesso ordine ovunque | ❌ da fare (con P1) — 1 domanda aperta |
| P3 | slot diviso per collaboratore | ❌ da fare |
| P4 | tendina nel riquadro di chiusura | ❌ da fare *(deciso)* |
| P5 | saturazione in riprogrammazione | ❌ da fare |
| P6 | doppia tendina ricerca cliente | ✅ fatto (tre campi) |
| P7 | export altre tabelle | 🟡 3 fatte, 6 da fare |
| P8 | invertire Pelo/Taglia | ❌ da fare *(solo etichette)* |
| P9 | tornare indietro da clienti | ❌ da fare |
| P10 | caratteri più grandi | ❌ da fare |
| A1 | durata prenotazione↔pianificazione | ✅ fatto *(07/12, su dev)* |
| A2 | postazione non porta tempo/servizio | ✅ fatto *(07/12, su dev)* |
| A3 | cliente + cane in un giro | ✅ fatto *(07/12, su dev)* |
| A4 | cliente senza telefono | ✅ fatto *(07/12, su dev)* |
| A5 | ricerca telefono | ✅ fatto *(07/12, su dev)* |
| A6 | razze MIX | ⚠️ serve decisione |

**Fatto: 6** (P6 da prima; A1, A2, A3, A4, A5 il 07/12, su `dev` e non ancora su
`uat`) — **parziale: 1** (P7) — **da fare: 8** (P1, P2, P3, P4, P5, P8, P9, P10)
— **in attesa di una decisione: 1** (A6).

Punti non chiusi: **10 su 16**. Tutte e sei le ANOMALIE sono chiuse tranne A6,
che aspetta una risposta sua: è il blocco che lo rallentava ogni giorno.

---

## Piano

Ordinato come conviene a lui: prima le anomalie, perché ha detto che vuole
ripopolare l'agenda e quelle gli intralciano il lavoro di tutti i giorni; poi le
cose piccole che si vedono subito; i due lavori grossi in fondo.

Raggruppato per codice condiviso, non per ordine della mail: i punti che toccano
gli stessi file si fanno in un colpo solo.

> Le stime sono a spanne: servono a mettere i lotti in scala fra loro, non a
> prendere un impegno con lui.

### Lotto 1 — Le anomalie che bloccano l'uso quotidiano — ✅ fatto il 07/12/2026

Tutti e cinque i punti implementati e verificati a video sul database di
sviluppo. Su `dev`, pushati su `origin/dev` il 07/12, non su `uat`:

| | punto | commit |
|---|---|---|
| 1A | durata che non si perde più | `480c25c`, corretto da `a84c2d8` |
| 1B | "Posiziona" apre il form | `f6bd30c` |
| 1C | telefono dalla sequenza iniziale | `83171c0` |
| 1D + 1E | cliente senza telefono, e cane nello stesso form | `cb1a9cd` |

Sei commit in tutto: i cinque dei punti più `a84c2d8`, che corregge una
regressione del 1A (vedi lì).

`npx tsc --noEmit` pulito, 52 test verdi, eslint senza errori (restano due
avvisi `react-hooks/exhaustive-deps` preesistenti su effetti non toccati).


**1A. La durata ipotizzata non si perde più** (A1) — ✅ *fatto*

Risolto con una bandiera `durationIsManual` in `AppointmentForm`, speculare a
`priceIsManual` che il form già aveva. `handleServiceChange` applica la durata di
listino **solo se è spenta**.

Quando è accesa, e qui la prima versione sbagliava:

- **non** per ogni appuntamento che si apre in modifica. Dandola per manuale
  sempre, la durata di *qualunque* appuntamento già pianificato restava
  bloccata: si cambiava servizio e il tempo non seguiva più. Era una regressione,
  non il punto di Maurizio.
- si accende se **non c'è ancora un servizio** (la prenotazione presa al
  telefono) o se la durata **non coincide** con quella di listino del servizio
  già scelto: in tutti e due i casi l'ha decisa una persona
- si accende quando qualcuno la scrive a mano
- si spegne solo svuotando il cliente, cioè quando il form riparte da zero

Seconda correzione, sullo stesso punto: cambiando postazione il form azzerava la
durata. Il servizio sì, perché il listino cambia da postazione a postazione; la
durata no, che è il tempo promesso al cliente. Chi posizionava una prenotazione
scegliendo **prima** la postazione perdeva il tempo ipotizzato un attimo prima di
scegliere il servizio — cioè proprio nel giro che questa correzione attraversa.

Il "viceversa" non andava toccato (vedi anomalia 1).

Verificato a video, tutti e quattro i casi:

- prenotazione a 90 min → Posiziona → **prima la postazione**, poi un servizio da
  30 → durata **90**, salvata e riletta come `10:00 – 11:30 (1h 30min)`
- appuntamento nuovo → servizio da 30 → durata **30**, il listino si applica
- appuntamento già pianificato a 30 con un servizio da 30 → si cambia a un
  servizio da 1h → durata **60**, segue il nuovo servizio
- la prenotazione si completa davvero: dopo il salvataggio restava da assegnare
  solo il collaboratore, che è facoltativo

**1B. "Posiziona" apre il form invece di spostare e basta** (A2) — ✅ *fatto*

- nel vassoio (`AgendaView.tsx:741-748`) il pulsante apre `AppointmentForm` in
  `mode="edit"` con gli `initialValues` già costruiti da
  `AppointmentDetail.tsx:269-290`, invece di chiamare `handleMoveStart`
- **non toccare** gli altri tre punti di chiamata di `handleMoveStart`
  (`:391`, `:664`, `:683`): trascinamento e menu contestuale restano spostamenti secchi
- verifiche a video: (a) prenoto senza servizio → Posiziona → il form si apre con
  cliente, cane e durata già dentro, e chiede servizio e postazione;
  (b) trascino un blocco da una cella all'altra → si sposta e basta, nessun form

**1C. Ricerca telefono dalla sequenza iniziale** (A5) — ✅ *fatto*

- guardati prima i numeri di UAT: 1102, tutti senza spazi né prefisso, quindi
  nessuna normalizzazione
- `lib/queries/clients.ts` da `%x%` a `x%`, su `phone`, `phone2`, `phone3`
- `components/client/ClientList.tsx` da `includes` a `startsWith`, e su tutti e
  tre i recapiti: guardava solo il primo, mentre la ricerca del form appuntamento
  li guarda tutti
- verificato: "5893" (pezzo centrale) ora dà 0 risultati, "3355" ne dà 6 in
  elenco e 8 righe via API, tutti che iniziano per 3355

**1D. Il cliente senza telefono si può continuare a modificare** (A4) — ✅ *fatto*

- `lib/validations/clients.ts:35-37`: nominativo e telefono facoltativi anche in
  `updateClientSchema`, come già in creazione
- la segnalazione rossa nell'elenco resta
- verifica: creo un cliente senza telefono, poi gli aggiungo la mail e salvo

**1E. Cliente e cane in un giro solo** (A3) — ✅ *fatto*

- portare il blocco cane dentro `ClientForm` su `/clients`, riusando quello che
  già esiste in `QuickDogForm`
- il cane resta facoltativo: chi vuole salvare solo il cliente deve poterlo fare

### Lotto 2 — Le cose piccole che si vedono subito

**2A. Caratteri più grandi e Pelo/Taglia invertiti** (P10, P8) — *~1 giorno*

Si fanno insieme perché toccano le stesse tabelle.

- `components/ui/table.tsx:15` — da `text-sm` a `text-base`, in un punto solo
- controllare che agenda e griglia settimanale reggano: lì lo spazio è contato,
  se serve si eccettuano quelle due
- invertire Pelo/Taglia nei file elencati al punto 8 — **senza toccare la matrice
  prezzi** (`ServiceForm.tsx:296`)

**2B. Tendina collaboratore nel riquadro di chiusura** (P4) — *~mezza giornata*

- spostare il blocco "Persona" (`AppointmentDetail.tsx:357-389`) dentro il
  riquadro di chiusura, accanto alla conferma del prezzo
- da fare dopo 2D, così esce già nell'ordine giusto

**2C. Tornare indietro da clienti** (P9) — *~mezza giornata*

- i quattro filtri di `ClientList` dai `useState` ai `searchParams` dell'URL
- così il tasto Indietro del browser li ripristina da solo, senza altro lavoro
- aggiungere "torna all'elenco" in `ClientDetail`

**2D. Ordine dei collaboratori** (P1, P2) — *~1 giorno, con migration*

- migration: `users.sort_order integer not null default 0`
- popolarla con l'ordine alfabetico attuale, così nessuno vede cambiare niente
  finché lui non decide l'ordine
- riordino in Impostazioni → Utenti (frecce su/giù, non drag & drop: si usa poco
  e il drag costa di più)
- cambiare le **tre** query elencate al punto 1 →
  `orderBy(asc(users.sortOrder), asc(users.name))`
- il secondo criterio alfabetico evita un ordine casuale fra chi ha lo stesso numero
- ⚠️ se gli assenti devono tenere il posto in colonna, qui ci va anche quello

### Lotto 3 — Export mancanti

**3A. Esporta sulle altre sei tabelle** (P7) — *~1 giorno*

L'infrastruttura c'è già (`lib/utils/csv.ts`), è lo stesso pulsante ripetuto:
razze, servizi, prodotti, utenti, sedi/postazioni, turni.

Da fare dopo 2D, così l'export degli utenti esce già nell'ordine giusto.

### Lotto 4 — I due lavori grossi

**4A. Saturazione nella riprogrammazione** (P5) — *~2 giorni*

- innestare `BookingWeekGrid` nel passaggio "prossimo appuntamento" di
  `AppointmentDetail`, al posto del selettore di data
- è riuso, non roba nuova: stesso semaforo della prenotazione

**4B. Slot settimanale diviso per collaboratore** (P3) — *~3-4 giorni*

Il più grosso dei sedici: `BookingWeekGrid` oggi disegna una cella per quarto
d'ora, va ridisegnata per mostrare una fascia per collaboratore.

Da affrontare per ultimo e **dopo avergli chiesto come se lo immagina**: con 7
collaboratori e 15 minuti di passo la griglia diventa illeggibile, e prima di
scrivere codice conviene fargli vedere due o tre bozze.

### Lotto 5 — Razze MIX (A6)

Fermo finché non si decidono le sigle. Quando si decide: niente migration, sono
righe nella tabella razze, più eventualmente il riassegnamento dei cani che oggi
stanno su `MIX`.

---

## Ordine consigliato

1. ~~**Lotto 1** — 1A, 1B, 1C, 1D, 1E, le anomalie che lo rallentano~~ ✅ fatto
   il 07/12/2026, su `dev`
2. **Lotto 2** (2A, 2C, 2D; 2B dopo 2D) — si vedono subito, costano poco
3. **Lotto 3** — export
4. **Lotto 4** — i due grossi, con le bozze davanti
5. **Lotto 5** — MIX, quando arrivano le sigle

Il lotto 1 ha già chiuso 5 punti (A1, A2, A3, A4, A5). Il lotto 2 ne chiude altri
6 (P1, P2, P4, P8, P9, P10) in circa una settimana. Vale la pena portare i due
lotti su `uat` in blocco e fargli ripopolare l'agenda da lì, come chiede, senza
aspettare il lotto 4.

### Vecchi punti ancora aperti (mail 16-17/09/2026)

Da non perdere di vista, anche se non li ha ricitati:

- **vecchio punto 1** — "slot già occupato" dopo aver cancellato e reinserito un
  appuntamento: mai riprodotto. Serve lo screenshot, nella mail le immagini erano
  a corpo vuoto
- **vecchio punto 12** — prenotare fuori orario funziona solo entro ±1h dagli
  orari del negozio: oltre, la griglia non viene proprio disegnata
