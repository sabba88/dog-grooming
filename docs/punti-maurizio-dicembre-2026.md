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
| `uat` = `origin/uat` | `cd981d4` | lotti 1, 2, 3 e 4A: è quello che vede Maurizio |
| `dev` | `cd981d4` + questo documento | **nessun codice in più di `uat`** |
| `main` (prod) | `1b2c87f` | indietro di `git rev-list --count origin/main..origin/uat` commit |

**Rilasciato su `uat` l'08/12/2026.** Nell'ordine che conta: prima la migration
`0010` sul database di uat, poi il push, che fa partire il deploy Vercel da solo.
Il deploy è **Ready** e la pagina di login si disegna senza errori:
<https://dog-grooming-git-uat-samuele-sabbatinis-projects.vercel.app>

Quindi Maurizio adesso vede tutto quello che qui sotto è marcato fatto: il
restyle grafico, la ricerca a tre campi, gli slot gialli e l'export di prima, e i
lotti 1, 2, 3 e 4A.

**L'accesso su uat funziona**: provato da Samuele l'08/12/2026, subito dopo il
deploy. Era l'unica prova che contasse davvero, perché la `select()` su tutte le
colonne di `lib/auth/auth.ts:23` tocca `users` solo quando qualcuno tenta
l'accesso. Entrare dimostra due cose in un colpo: che la colonna `sort_order`
c'è, e che il database scritto in `.env.uat` (`ep-floral-bread`) — quello su cui
è stata eseguita la migration — è lo stesso che usa il deploy. Dall'esterno non
si poteva sapere: il `DATABASE_URL` di Vercel è cifrato e non si rilegge.

Resta non verificato il giro delle singole schermate **su uat**: sono state
provate a video in locale, non là. Il rilascio regge, le funzioni una per una
le vedrà lui.

---

## PROPOSTE

### 1) Ordine collaboratori non alfabetico — ✅ FATTO il 07/12 *(su `uat` dall'08/12)*

> **Com'era prima del 07/12.** Qui sotto resta la fotografia di partenza; quello
> che è stato fatto, e come, sta nel piano al lotto 2.

L'ordine era alfabetico, e non c'era nessun campo per deciderlo.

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

Serviva una migration: è la `0010` (vedi lotto 2, punto 2D).

### 2) Stesso ordine su prenotazione e pianificazione — 🟡 METÀ *(serve una sua risposta)*

**Qui c'è una cosa da capire prima di scrivere codice.** Leggendo il codice,
prenotazione e pianificazione usano **già lo stesso ordine alfabetico**: quindi
quello che vede lui non è un criterio di ordinamento diverso.

La spiegazione più probabile è il **filtro**, non l'ordine: in agenda le colonne
mostrano solo chi è in turno quel giorno
(`components/schedule/ScheduleGrid.tsx:151` — `staff.filter(p => p.overallStatus === 'active')`),
mentre le tendine elencano tutti gli attivi. Cambiando il giorno cambia
l'insieme, e quindi la posizione di ciascuno: sembra un ordine che balla.

Il punto 1 è fatto, quindi l'ordine adesso è stabile e deciso da lui. Ma **le
colonne continuano a spostarsi** quando qualcuno non è in turno, perché il filtro
non è stato toccato. ⚠️ **Domanda ancora aperta: la colonna di chi non è in
turno sparisce (come adesso) o resta lì vuota?** Finché non risponde, metà del
punto resta fuori.

### 3) Dividere lo slot settimanale per collaboratore — ❌ DA FARE (c'è un pezzo)

Oggi la cella resta **una sola** per quarto d'ora, con un colore aggregato.
Il commit `dab8728` ha aggiunto la dimensione collaboratore come **colore**
(giallo = postazioni libere ma collaboratori esauriti) e come **tooltip**
("2 di 3 collaboratori liberi"), non come divisione della cella.

- `components/booking/BookingWeekGrid.tsx:211-249` — `staffCount` è un conteggio,
  `weekSlotState()` restituisce uno stato per cella

Quello che chiede lui — una fascia per collaboratore — è un ridisegno della
griglia, non una rifinitura.

### 4) Tendina collaboratore su chiusura appuntamento — ✅ FATTO il 07/12 *(su `uat` dall'08/12)*

> **Com'era prima del 07/12.** Qui sotto resta la fotografia di partenza; quello
> che è stato fatto, e come, sta nel piano al lotto 2.

La tendina esisteva, ma **non dove la chiede**:

- `components/appointment/AppointmentDetail.tsx:357-389` — riga "Persona" col
  nome di chi era pianificato e il pulsante **Cambia** (o **Assegna**) che apre
  una `Select` con i collaboratori attivi
- sta nel **corpo del dettaglio**, non dentro il riquadro di chiusura col prezzo
  (`AppointmentDetail.tsx:420+`, commit `9008912`)
- `git log -S"editingStaff"` dice che quella tendina è stata introdotta da
  `f3e5570`, cioè **molto prima** della richiesta: quando ha scritto il punto 4
  ce l'aveva già sotto gli occhi e non gli è bastata

**Deciso, e fatto:** spostata dentro il riquadro di chiusura, prima del prezzo, al
momento in cui si conferma. La nota lasciata qui — "ordinarla quando si fa il
punto 1" — è stata chiusa insieme: ora elenca i collaboratori nell'ordine deciso
dal negozio.

### 5) Saturazione delle giornate quando si riprogramma — ✅ FATTO il 07/12 *(su `uat` dall'08/12)* — 1 domanda aperta

> **Com'era prima del 07/12.** Qui sotto resta la fotografia di partenza; quello
> che è stato fatto, e come, sta nel piano al lotto 4A.

> **Del punto 5 non abbiamo le sue parole**, solo la parafrasi "quando si
> riprogramma". È stato fatto su **"Ripeti appuntamento"**, cioè il prossimo
> appuntamento dello stesso cane: è il percorso che parte da +28 giorni, quello
> descritto qui sotto. Se per "riprogrammare" intendeva anche **spostare un
> appuntamento che esiste già** (Modifica, o il trascinamento nell'agenda), lì
> la saturazione non si vede ancora: da chiedergli.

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

### 7) Esporta in Excel anche le altre tabelle — ✅ FATTO il 07/12 *(su `uat` dall'08/12)*

> **Com'era prima del 07/12.** Qui sotto resta la fotografia di partenza; quello
> che è stato fatto, e come, sta nel piano al lotto 3.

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

### 8) Invertire Pelo/Taglia — ✅ FATTO il 07/12 *(solo etichette, su `uat` dall'08/12)*

> **Com'era prima del 07/12.** Qui sotto resta la fotografia di partenza; quello
> che è stato fatto, e come, sta nel piano al lotto 2.

Era sempre **Pelo prima, Taglia dopo**. L'ordine di lettura si è invertito qui
(l'elenco era incompleto: mancava `AppointmentForm.tsx:829,844`):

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

### 9) Da clienti tornare indietro senza ripartire dall'inizio — ✅ FATTO il 07/12 *(su `uat` dall'08/12)*

> **Com'era prima del 07/12.** Qui sotto resta la fotografia di partenza; quello
> che è stato fatto, e come, sta nel piano al lotto 2.

- `components/client/ClientList.tsx:158-162` — i filtri (nome, telefono, cane,
  "solo dati mancanti") stanno in `useState`, non nell'URL
- `:360` e `:433` — si apre la scheda con `router.push('/clients/' + id)`
- `components/client/ClientDetail.tsx:129` — il ritorno "Clienti" c'è, ma fa
  `router.push('/clients')`: una navigazione in avanti verso l'elenco vuoto, non
  un passo indietro

Quindi: apri un cliente, torni indietro, e l'elenco si rimonta da zero — filtri
svuotati e scroll in cima. Non c'è impaginazione vera e propria: è l'elenco
intero, per questo "tornare all'inizio" pesa.

La correzione è stata portare i filtri nei `searchParams` dell'URL, così il tasto
Indietro del browser li ripristina da solo, e far tornare indietro davvero il
ritorno della scheda.

### 10) Ingrandire i caratteri delle tabelle — ✅ FATTO il 07/12 *(su `uat` dall'08/12)*

> **Com'era prima del 07/12.** Qui sotto resta la fotografia di partenza; quello
> che è stato fatto, e come, sta nel piano al lotto 2.

- `components/ui/table.tsx:15` — era `text-sm` (14px)
- il restyle (`ee1296d`, `0b49793`) **non ha toccato questo file**:
  `git log ee1296d^..HEAD -- src/components/ui/table.tsx` non restituisce niente

Essendo il componente condiviso si è alzato in un punto solo, e vale per tutte le
tabelle. Il timore sull'agenda si è rivelato infondato: pianificazione e griglia
settimanale non usano quel componente.

---

## ANOMALIE

### 1) La durata ipotizzata in prenotazione deve restare in pianificazione — ✅ FATTO il 07/12 *(su `uat` dall'08/12)*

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

### 2) Mettendo la postazione non si porta dietro tempo e servizio — ✅ FATTO il 07/12 *(su `uat` dall'08/12)*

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

### 3) Da clienti, inserire anche il cane senza fare due giri — ✅ FATTO il 07/12 *(su `uat` dall'08/12)*

- `components/client/ClientForm.tsx` — non contiene nessun campo del cane

Il "cliente + cane in un colpo solo" esiste **solo** nel percorso appuntamento
(`QuickClientForm.tsx` + `QuickDogForm.tsx`). Lui dice "su clienti", quindi
quello non conta: va portato nella scheda di `/clients`.

### 4) Cliente senza telefono: fai completare tutto il resto — ✅ FATTO il 07/12 *(su `uat` dall'08/12)*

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

### 5) Ricerca per numero di telefono — ✅ FATTO il 07/12 *(su `uat` dall'08/12)*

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
| P1 | ordine collaboratori | ✅ fatto *(07/12, su `uat` dall'08/12)* |
| P2 | stesso ordine ovunque | 🟡 ordine fatto, colonne no — 1 domanda aperta |
| P3 | slot diviso per collaboratore | ❌ da fare |
| P4 | tendina nel riquadro di chiusura | ✅ fatto *(07/12, su `uat` dall'08/12)* |
| P5 | saturazione in riprogrammazione | ✅ fatto *(07/12, su `uat` dall'08/12)* — 1 domanda sull'ambito |
| P6 | doppia tendina ricerca cliente | ✅ fatto (tre campi) |
| P7 | export altre tabelle | ✅ fatto *(07/12, su `uat` dall'08/12)* |
| P8 | invertire Pelo/Taglia | ✅ fatto *(07/12, su `uat` dall'08/12)* |
| P9 | tornare indietro da clienti | ✅ fatto *(07/12, su `uat` dall'08/12)* |
| P10 | caratteri più grandi | ✅ fatto *(07/12, su `uat` dall'08/12)* |
| A1 | durata prenotazione↔pianificazione | ✅ fatto *(07/12, su `uat` dall'08/12)* |
| A2 | postazione non porta tempo/servizio | ✅ fatto *(07/12, su `uat` dall'08/12)* |
| A3 | cliente + cane in un giro | ✅ fatto *(07/12, su `uat` dall'08/12)* |
| A4 | cliente senza telefono | ✅ fatto *(07/12, su `uat` dall'08/12)* |
| A5 | ricerca telefono | ✅ fatto *(07/12, su `uat` dall'08/12)* |
| A6 | razze MIX | ⚠️ serve decisione |

**Fatto: 13** (P6 da prima; A1-A5 e P1, P4, P5, P7, P8, P9, P10 il 07/12,
rilasciati su `uat` l'08/12) — **parziale: 1** (P2, ordine sì / colonne no) —
**da fare: 1** (P3) — **in attesa di una decisione: 1** (A6).

Punti non chiusi: **3 su 16**, e due di questi (P2 e A6) aspettano una risposta
sua, non del codice. Resta da scrivere un lavoro solo, il più grosso (P3).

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
sviluppo. Su `dev`, **non su `uat`**:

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

### Lotto 2 — Le cose piccole che si vedono subito — ✅ fatto il 07/12/2026

Tutti e quattro i blocchi, verificati a video sul database di sviluppo. Su `dev`,
**non su `uat`**.

| | punto | commit |
|---|---|---|
| 2A | caratteri delle tabelle e Taglia prima del Pelo | `09ba2c3` |
| 2C | dall'elenco clienti si torna dov'eri | `b9ad84a` |
| 2D | ordine dei collaboratori | `90bdeb2` |
| 2B | tendina collaboratore nella chiusura | `5b863b1`, corretto da `864a4d4` e `841ff49` |

`npx tsc --noEmit` pulito, 52 test verdi, `npm run build` passato. Eslint: nessun
errore nuovo (restano un errore e tredici avvisi preesistenti, in file non
toccati — `ui/sidebar.tsx` e `queries/dashboard.ts`).

**⚠️ Questo lotto porta una migration.** Su `uat` è stata **eseguita
l'08/12/2026, prima del push** (colonna creata e riempita, i quattro utenti
numerati da 1 a 4 nell'ordine alfabetico di allora: a video non cambia niente
finché non è lui a decidere l'ordine). **Su `main` va rifatta, sempre prima del
push.** È l'unica dei quattro lotti: il 3 e il 4A non toccano il database.

```
npm run db:sql:uat drizzle/0010_ordine_collaboratori.sql
```

Non è una raccomandazione di stile: il push su `uat` fa partire il deploy Vercel
da solo, e il login legge la riga dell'utente **prendendo tutte le colonne**
(`lib/auth/auth.ts:23`). Se il codice nuovo arriva online prima della colonna
`sort_order`, nessuno entra più. Quindi: prima la migration sul database di uat,
poi il push.

`drizzle-kit push` **non basta**: crea la colonna ma non la riempie, e
resterebbero tutti a zero, cioè di nuovo in ordine alfabetico a pari merito.

**2A. Caratteri più grandi e Taglia prima del Pelo** (P10, P8) — ✅ *fatto*

- `components/ui/table.tsx` — il corpo da `text-sm` a `text-base` (14 → 16px)
- l'avvertenza sull'agenda non serviva: pianificazione e griglia settimanale
  **non usano** `ui/table`, quindi il cambio tocca solo i nove elenchi
- intestazioni di colonna: una regola sola nel componente. Sei file su nove se la
  riscrivevano uguale (`text-xs` muto, dal restyle) e tre no: col corpo più
  grande quella differenza si vedeva. Ora è nel componente e le ripetizioni sono
  sparite
- testo secondario dentro le righe da 12 a 14px; restano a 12 la pastiglia dei
  dati mancanti e le iniziali dell'avatar, che si dimensionano col cerchio
- larghezza: la tabella dei clienti passa da 1285 a 1337px (+52). Con la barra
  laterale aperta la pagina **debordava già prima** a 1440 (220 + 1285 + 32 ≈
  1537px) e deborda ancora (≈1591): la barra di scorrimento orizzontale non è
  nuova, si è allungata di una cinquantina di pixel. Misurato a video a 1440
- Taglia prima del Pelo in elenchi, schede, export, form e maggiorazioni. **La
  matrice prezzi no** (`ServiceForm.tsx:296`): lì il pelo è un asse, non
  un'etichetta
- l'elenco dei file del punto 8 era incompleto: mancava
  `AppointmentForm.tsx:829,844` (il suggerimento prezzo)
- due trappole trovate strada facendo: nell'export dei clienti le colonne si
  prendevano **per posizione** dalla stessa funzione che disegna la riga
  (`ClientList.tsx:213`), quindi invertire solo quella avrebbe messo la taglia
  sotto l'intestazione "Pelo" senza che niente se ne accorgesse — verificato
  scaricando i due CSV; e nel suggerimento prezzo un cane con la sola taglia
  mostrava `(prezzo: · Taglia Media)`, col separatore attaccato davanti

**2C. Tornare indietro da clienti** (P9) — ✅ *fatto*

- i quattro filtri stanno nell'indirizzo (`?nome=&tel=&cane=&mancanti=1`) e
  l'elenco li legge **già al primo disegno**, non da un effetto: altrimenti per
  un istante si vedrebbe l'elenco intero e la pagina si riposizionerebbe
- l'indirizzo si riscrive al posto della voce corrente (`history.replaceState`),
  non ne aggiunge una: ogni lettera battuta sarebbe stata un passo indietro da
  rifare. Verificato: battere due caratteri non allunga la cronologia
- non `router.replace`, che rifarebbe la pagina sul server rileggendo 947 clienti
  a ogni tasto
- il ritorno "Clienti" nella scheda **c'era già** (il punto 9 qui sopra diceva di
  no): faceva però `router.push('/clients')`, cioè ripartiva in avanti
  sull'elenco vuoto. Ora torna indietro davvero, ma solo se da lì si è arrivati —
  l'elenco lo segna aprendo la scheda (`?da=elenco`). Da un link diretto, dove
  indietro porterebbe altrove, va all'elenco
- verificato: filtro "A", 110 righe, scorro a 1800px, apro un cliente, torno →
  110 righe, filtro "A", di nuovo a 1800px. Vale sia col tasto Indietro del
  browser sia col ritorno della scheda
- da sapere: nome, telefono e nome del cane finiscono ora nell'indirizzo e quindi
  nella cronologia del browser

**2D. Ordine dei collaboratori** (P1, P2 a metà) — ✅ *fatto, con migration*

- `drizzle/0010_ordine_collaboratori.sql`: `users.sort_order`, riempita con
  l'ordine alfabetico di adesso e un conteggio per ogni tenant, così il giorno in
  cui la colonna arriva **non cambia niente a video**
- applicata sul database di **sviluppo**, non su uat (vedi il riquadro sopra)
- le tre query del punto 1 ordinano per `sort_order` e poi per nome
- in Impostazioni → Utenti due frecce spostano di un posto. Lo spostamento
  **rinumera l'elenco intero** invece di scambiare due numeri: con buchi o numeri
  ripetuti lo scambio avrebbe spostato anche persone che nessuno ha toccato
- chi viene creato adesso prende l'ultimo posto: col solo `default 0` ogni
  collaboratore nuovo sarebbe comparso **davanti a tutti** in agenda
- le frecce ci sono anche nelle schede del telefono (`841ff49`): all'inizio no, e
  sotto i 768px l'ordine si sarebbe potuto solo leggere. Provato a 375px: le
  schede si riordinano e la pagina non deborda
- ⚠️ **P2 resta a metà.** Il filtro delle colonne di chi non è in turno
  (`ScheduleGrid.tsx:151`) non è stato toccato: è la sua domanda ancora aperta, e
  finché non risponde le colonne continuano a spostarsi di giorno in giorno
- verificato: sposto Nicola in cima e l'elenco del personale e la tendina del
  collaboratore escono nello stesso ordine (poi rimesso alfabetico su dev)

**2B. Tendina collaboratore nella chiusura** (P4) — ✅ *fatto*

- la tendina è nel riquadro di chiusura, prima del prezzo, e **si salva
  scegliendo**: un secondo bottone accanto a "Conferma e chiudi" ne avrebbe
  confuso il ruolo. La conferma per le sovrapposizioni continua a comparire
- nel corpo "Persona" resta in **sola lettura**, con servizio, postazione e
  orario. Serve: ad appuntamento chiuso il riquadro mostra la chiusura al posto
  della tendina, e senza quella riga non si saprebbe più chi ha fatto il cane
- verificato su un appuntamento di prova, poi cancellato: tendina nell'ordine
  nuovo, scelgo Federica, si salva da sola, la riga in alto la segue, e a chiuso
  "Persona Federica" è ancora lì
- **corretto strada facendo, due volte.** Salvando scegliendo, la tendina si
  muoveva prima che il salvataggio fosse andato, e la conferma per le
  sovrapposizioni apriva due strade in cui restava su un nome mai salvato.
  `864a4d4`: annullando la conferma restava a video il nome scelto mentre la
  riga "Persona" diceva ancora "Non assegnato". `841ff49`: confermando, il
  dialogo si chiude nello stesso clic e il controllo appena scritto leggeva uno
  stato non ancora aggiornato, rimettendo la tendina sul collaboratore vecchio
  mentre il salvataggio riusciva. Provati tutti e due a video su appuntamenti in
  contemporanea, poi cancellati: ora tendina e riga "Persona" dicono la stessa
  cosa in entrambi i casi

### Lotto 3 — Export mancanti — ✅ fatto il 07/12/2026

**3A. Esporta sulle tabelle che ne erano prive** (P7) — ✅ *fatto*

Commit `fd0d21d`. Il pulsante c'era su clienti, cani e agenda; ora è su tutte e
nove le tabelle. Verificati uno per uno a video, confrontando il numero di righe
del file con quelle a schermo:

| dove | file | colonne |
|---|---|---|
| Razze | `razze-<data>.csv` | Nome; **Taglia; Pelo** |
| Servizi | `servizi-<data>.csv` | Nome; Tariffa base; Durata (min); Maggiorazione ogni 30 min |
| Shop | `prodotti-<data>.csv` | Nome; Prezzo; Scorte (pz); Avviso |
| Utenti | `utenti-<data>.csv` | Ordine; Nome; Username; Ruolo; Stato |
| Sedi | `sedi-<data>.csv` | Nome; Indirizzo |
| Postazioni | `postazioni-<sede>-<data>.csv` | Sede; Nome; Servizi; Stato |
| Turni | `turni-<lunedì>_<domenica>.csv` | Collaboratore; Data; Giorno; Sede; Dalle; Alle; Tipo |

Le scelte che non erano scontate:

- **"Tariffa base", non "prezzo"**: è la parola che la tabella usa già, e il
  prezzo vero esce dalla matrice pelo × taglia. Chiamarlo prezzo farebbe credere
  che sia quello che il cliente paga
- **Taglia prima del pelo** anche qui (P8), e le etichette sono quelle condivise:
  prima la tabella delle razze se le riscriveva per conto suo
- **L'ordine degli utenti** è quello deciso dal negozio (2D), non l'alfabeto
- **Qualcosa esce più comodo nel file che a video**: le scorte come numero, con
  l'avviso ("Esaurito", "Scorta bassa") in una colonna sua — in un foglio si
  ordina e si filtra, un colore no — e la durata dei servizi in minuti, un numero
  su cui si può contare
- **Le postazioni** si esportano una sede per volta, dalla pagina della sede dove
  si vedono. La sede sta dentro il file e nel nome del file. Lo stato usa le
  parole della pastiglia a video, "Incompleta" e "Prenotabile": il caso
  "Incompleta" non l'ho potuto provare con dati veri, perché su sviluppo tutte e
  tre le postazioni hanno servizi
- **I turni**: il file ricalca la griglia casella per casella. Dove c'è un turno
  assegnato escono i turni; dove non c'è niente ma esiste una ricorrenza, a video
  compare il suggerimento tratteggiato e nel file esce con "Da ricorrenza" nella
  colonna Tipo. **Restano fuori** gli orari che la griglia propone solo perché il
  negozio è aperto: sono un invito ad aggiungere un turno, non turni di qualcuno,
  e metterli nel file significherebbe inventare turni che nessuno ha assegnato.
  Le ore da ricorrenza invece nel file ci sono, e vanno contate: l'agenda le
  tratta già come turni veri (`queries/staff.ts:217`, stessa regola — se non c'è
  un turno assegnato vale la ricorrenza), quindi escluderle farebbe dire al file
  una cosa diversa da quella che il gestionale usa per riempire le colonne
- il nome del file dei turni porta la settimana, non il giorno in cui si scarica:
  di settimane se ne esportano più d'una e i file devono restare distinguibili

Fuori ambito: la cassa dello shop (`CheckoutClient`) usa la stessa tabella ma è
il banco di vendita, non un elenco da portare via.

### Lotto 4 — I due lavori grossi — 🟡 4A fatto il 07/12/2026, 4B no

**4A. Saturazione nella riprogrammazione** (P5) — ✅ fatto il 07/12/2026, su `uat` dall'08/12

"Ripeti appuntamento" non apre più il form su una data secca: apre la settimana
della proposta con lo stesso semaforo della prenotazione, e il form viene dopo.

Le scelte che non erano scontate:

- **La proposta resta a un clic.** Prima bastava confermare un form già pieno
  con "fra quattro settimane, stessa ora". Obbligare a cercare una cella avrebbe
  peggiorato il caso frequente per migliorare quello raro: ora la proposta è
  scritta in testa — "Di solito si torna dopo quattro settimane: venerdì 18
  dicembre alle 18:00" — con un pulsante **Va bene**, e la stessa cella è
  incorniciata nella griglia e portata in vista da sola
- **La griglia è quella della prenotazione, non una copia.** Stesso componente,
  stessi colori, stessa lettura: i dati della settimana passano ora da un unico
  `hooks/useBookingWeek.ts` che serve sia la vista settimanale sia questa
  scelta. Due copie della stessa query prima o poi raccontano cose diverse
- **Niente cache mentre si sceglie.** La vista settimanale tiene i dati un
  minuto, qui no, e dopo aver creato l'appuntamento la settimana viene
  ricaricata: ripetendo due cani di fila, il secondo deve vedere il posto che il
  primo ha appena occupato
- **Il riquadro si allarga** solo dentro questo passaggio, e torna stretto
  appena si esce: sette colonne in 512px si leggerebbero scorrendo in orizzontale
- **Si può cambiare idea** senza ricominciare: "Scegli un altro giorno" riporta
  alla griglia, e il form riparte sul nuovo quarto d'ora

**Quello che questa griglia non dice**, ed è bene saperlo prima di mostrargliela:
il colore è della **sede**, non della persona. Verde vuol dire che restano
postazioni e collaboratori liberi, non che siano liberi *quel* collaboratore e
*quella* postazione, che il nuovo appuntamento eredita dal vecchio. Se sono
occupati, la segnalazione arriva alla conferma come prima — quel controllo non
l'ho toccato. È esattamente il buco che chiuderebbe P3.

File toccati: `components/booking/BookingWeekPicker.tsx` e
`hooks/useBookingWeek.ts` (nuovi), `components/booking/BookingWeekGrid.tsx`,
`components/booking/BookingCalendar.tsx`,
`components/appointment/AppointmentDetail.tsx`,
`components/schedule/AgendaView.tsx`. **Nessuna migration.**

Provato a video su sviluppo, con due appuntamenti veri:

- **Pluto, 20/11, da pianificare** (senza collaboratore né postazione): cella
  scelta a mano, ritorno alla griglia e seconda scelta — il form riparte sul
  quarto d'ora nuovo — appuntamento creato e poi ritrovato nella griglia della
  stessa settimana, che intanto si era aggiornata
- **SASHA, 22/09, pianificato** (Federica, Postazione 1): "Va bene" porta al
  form con **collaboratore e postazione già dentro**, e ripetendolo una seconda
  volta sullo stesso quarto d'ora la conferma risponde "Lo slot e' gia'
  occupato" con gli orari alternativi. Il controllo di sovrapposizione quindi
  continua a funzionare dopo la scelta dalla griglia
- su telefono è stata provata **la sola apertura** della scelta: la griglia ci
  sta, e il riquadro si apre in cima, sulla proposta

I dati di prova sono stati cancellati.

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
   il 07/12/2026, su `uat` dall'08/12
2. ~~**Lotto 2** — 2A, 2C, 2D, 2B, le cose che si vedono subito~~ ✅ fatto
   il 07/12/2026, su `uat` dall'08/12
3. ~~**Lotto 3** — export sulle tabelle che ne erano prive~~ ✅ fatto
   il 07/12/2026, su `uat` dall'08/12
4. ~~**Rilascio su `uat`** — i quattro lotti in blocco: prima la migration 0010
   sul database di uat, poi il push (che fa partire il deploy da solo)~~ ✅ fatto
   l'08/12/2026; da qui lui ripopola l'agenda come chiede
5. ~~**Lotto 4A** — saturazione quando si riprogramma~~ ✅ fatto il 07/12/2026, su
   `uat` dall'08/12
6. **Lotto 4B** — P3, il più grosso, con le bozze davanti
7. **Lotto 5** — MIX, quando arrivano le sigle

I quattro lotti hanno chiuso dodici punti (A1-A5, P1, P4, P5, P7, P8, P9, P10) e
ne hanno portato uno a metà (P2). Restano aperti **tre punti su sedici**, e due
di quelli (P2 e A6) aspettano una risposta sua. Il rilascio su `uat` è stato
fatto l'08/12/2026 senza aspettare il 4B: era già tutto quello che gli dà
fastidio ogni giorno.

**Le tre domande da fargli**: due sbloccano P2 e A6, la terza dice se il punto 5
è chiuso davvero:

- i collaboratori che non sono in turno quel giorno: la colonna sparisce (come
  adesso) o resta lì vuota?
- razze MIX: quali sigle vuole — tutte e quindici (3 peli × 5 taglie) o solo
  quelle che usa davvero?
- "quando si riprogramma" del punto 5: intendeva il **prossimo appuntamento**
  (fatto) o anche lo **spostamento di uno che esiste già** (non fatto)?

### Vecchi punti ancora aperti (mail 16-17/09/2026)

Da non perdere di vista, anche se non li ha ricitati:

- **vecchio punto 1** — "slot già occupato" dopo aver cancellato e reinserito un
  appuntamento: mai riprodotto. Serve lo screenshot, nella mail le immagini erano
  a corpo vuoto
- **vecchio punto 12** — prenotare fuori orario funziona solo entro ±1h dagli
  orari del negozio: oltre, la griglia non viene proprio disegnata
