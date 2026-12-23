# Work records ("lavori fatti")

Status (2026-12-22): **live.** First deployed on 2026-09-16 (item 2 of the 2026-09-10 meeting),
with later changes from the 2026-10-20 meeting (on 2026-11-08) and the December 2026 notes (the
last on 2026-12-19). The decisions below are in the order they were taken, and a later one can
replace an earlier one: for the quota, read decisions 15 and 24. Item 3 (donations) is documented
in [iceflu-donations.md](iceflu-donations.md); what is still open is under
[Not implemented](#not-implemented). The meeting notes themselves are not in this repository.

Churches record the spiritual works they have already held: date, work type, participants,
the Daime used and the contributions collected. The portal works out the share owed to ICEFLU
Brazil. The Daime used is taken out of the church's
stock in the Sacrament ledger automatically.

Field-level schema lives in [firestore-schema.md](firestore-schema.md); this document covers
behaviour, design decisions, and limits.

## The spec, and how each field maps

> Data, luogo (facoltativo), lavoro (menu a tendina: calendario ufficiale + de cura + São
> Miguel, mesa branca, umbandaime, altro), innario (per scritto, facoltativo), totale
> partecipanti, totale fardati, totale bianchi (calcolato del totale - fardati), daime usato
> (colegato allo loro stock), quantità di daime, totale contributi raccolti, quota per ICEFLU
> Brasile (incluso feitio).

| Spec | Field | Notes |
| --- | --- | --- |
| data | `date` | `YYYY-MM-DD`; the form rejects future dates |
| luogo (facoltativo) | `venueText` | free text, optional |
| lavoro (menu) | `workTypeId`, `workTypeLabel`, `workTypeOther` | menu from `catalogs/workTypes`; "Altro" adds a free-text description |
| innario (per scritto, facoltativo) | `hymnalText` | free text, optional |
| totale partecipanti | `attendees.total` | whole number |
| totale fardati → membri ICEFLU | `attendees.initiated` | whole number, ≤ total; relabelled, see below |
| totale bianchi → visitatori (calcolato) | — | shown as total − membri ICEFLU, **not stored** |
| daime usato (collegato allo stock) | `sacraments[].stockId`, `sacraments[].itemId` | one or two batches, each from a stock linked to the church (decision 19); required, unless the Sacrament came from elsewhere (decision 22) |
| quantità di daime | `sacraments[].quantity`, `sacraments[].unit` | per batch: litres, or kg for gel batches |
| totale contributi raccolti | `contributions.collected` | EUR |
| quota per ICEFLU Brasile (incluso feitio) | — | entered by hand until the 2026-10-20 changes; now worked out (below) |

Every field the spec does not mark optional is required in the form.

The 2026-10-20 meeting renamed the two counts *Membri ICEFLU* and
*Visitatori* in every language (the notes write *visitanti*). Only the labels changed: the field
is still `attendees.initiated`, and the arithmetic and the rules are the same. Records saved
before the change were not migrated, so their count is of fardati.

### Contributions and calendar (2026-10-20 meeting)

> Lavori -> Contributi: aggiungi costo di affitto della struttura, contributi netti (totale
> contributo - costo della struttura). Quota per ICEFLU Brasile (percentuale), fisso a 50%, solo
> l'admin può cambiare; quota per ICEFLU Brasile (in Euro): contributi netto x percentuale; quota
> (minima) per ICEFLU Brasile per ciascun visitante: 25 euro; quota (minima): 25 x numero di
> visitanti. Lavori -> Lavoro: per ciascun lavoro viene scritto calendario ufficiale / fuori
> calendario ufficiale; se è fuori, la quota minima è sul numero totale di partecipanti.

The venue cost and net contributions were removed by the December 2026 notes:

> Eliminiamo i campi «Costo di affitto della struttura» e «Contributi netti». La quota
> percentuale si calcola sul totale dei contributi raccolti. Il valore iniziale resta al 50%, con
> la possibilità per me di modificarlo. Per la quota minima da riconoscere a ICEFLU Brasil,
> impostiamo 20 € per membro ICEFLU e 25 € per visitatore. Il portale deve moltiplicare ciascun
> importo per il relativo numero di partecipanti e sommare i due risultati. [...] La quota dovuta
> a ICEFLU Brasil resta il maggiore tra la quota percentuale e la quota minima calcolata.
> Accanto al campo «Membri ICEFLU» aggiungiamo una nota per chiarire che le chiese ICEFLU
> indicano i membri che versano la mensalità e che le chiese in avvicinamento indicano nello
> stesso campo il numero dei fardati.

The rates in this table are the first ones. Since 2026-12-11 they depend on the church's category
(decision 15), and since 2026-12-19 free places come off the minimum (decision 24).

| Spec | Field | Notes |
| --- | --- | --- |
| contributi raccolti | `contributions.collected` | EUR, required (0 if none); the only contribution figure |
| quota per ICEFLU Brasile (percentuale) | `catalogs/icefluQuota.sharePercent` | 50 until an admin changes it; each record keeps a copy in `icefluQuota` |
| quota per ICEFLU Brasile (in Euro) | — | collected × percentage, **not stored** |
| quota minima per membro ICEFLU | `memberRate`, only in records saved before 2026-12-11 | €20; now one rate per category |
| quota minima per visitatore | `visitorRate`, only in records saved before 2026-12-11 | €25; now one rate per category |
| quota minima | — | official calendar: members × €20 + visitors × €25; outside it: all participants × €25; **not stored** |
| calendario ufficiale / fuori | `officialCalendar` | copied from the work type's group when the record is saved |
| nota accanto a «Membri ICEFLU» | — | under the field: ICEFLU churches count members paying the mensalidade, churches in the process of joining count their fardados |

The church owes the larger of the share and the minimum. The form and each record show what the
amount was based on.

## Decisions

Taken with the requester on 2026-09-16:

1. **Who records: church managers.** An admin links an account to a church
   (`churchManagers/{uid}`). That account records works for that church only. This is the
   first step towards item 1.1 (logging in on behalf of a church), not a replacement for it.
   Until 2026-12-11 an account could manage several churches; see decision 13.
2. **Daime comes from the church's own stock and is deducted.** A stock can be linked to a
   church, and one stock can serve several churches (`sacramentStocks.churchIds`). Saving a
   work books an exit movement in the ledger.
3. **The work-type menu is a draft that admins edit.** The official calendar entries were
   drafted, not taken from an ICEFLU source, and are editable in the portal.
4. **No approval gate.** Records are saved `pre-approved` and count straight away. Admins mark
   them `reviewed` ("revisionato e approvato").

For the 2026-10-20 items (points marked *to confirm* read the meeting notes and were not yet
checked with the requester):

5. **One set of rates for every church**, changed only by admins and superadmins (requester,
   2026-10-22). It is a single document, `catalogs/icefluQuota`, edited in
   *Lavori → Quote e rimborsi*. Since 2026-12-11 the minimums depend on the church's category
   (decision 15); the percentage is still common.
6. **The church owes the larger of the share and the minimum** (confirmed by the December 2026
   notes).
7. **The worked-out share replaces the hand-entered quota**, and "incluso feitio" is gone. Since
   December 2026 the share is taken on everything collected, with no venue cost.
8. **Official calendar or not comes from the work type's group** in *Tipi di lavoro*
   (*Calendario ufficiale* / *Altri lavori*); "Altro" is always outside it. The record keeps a
   copy, as it does the type's label. *To confirm.*
9. **A record keeps the rates it was created with**, through later edits too, so changing the
   rates does not rewrite what past works owed.

For the December 2026 notes (requester, 2026-12-02):

10. **The rates stay admin-only**, the note's "per me" notwithstanding.
11. **Outside the official calendar every participant is charged the visitor rate**, as before;
    only official-calendar works use members × €20 + visitors × €25. (Records made before
    2026-12-11 only: decision 15 replaces this for new ones.)
12. **Records saved before December 2026 are worked out by the new rules.** They are not
    rewritten: the app reads their stored `venueCost` as gone and their single
    `minimumPerPerson` as the visitor rate, with €20 for members (`normalizeIcefluQuota`). Their
    next save stores that reading, the only rate change the rules allow (`upgradedWorkQuota`);
    a review alone leaves the old shape in place.

From the requester's note on church managers' access (2026-12-11):

> Associamo a ogni account gestore una sola chiesa. Il gestore può consultare e registrare i
> lavori della propria chiesa e accedere alle relative donazioni. Nella schermata dei lavori vede
> il registro, mentre le impostazioni di gestori, tipi di lavoro e quote restano riservate agli
> amministratori. Nell'area Sacramento, il gestore può consultare le scorte collegate alla sua
> chiesa in sola lettura.

13. **One church per manager account.** The rules accept a grant only with exactly one church,
    and *Gestori delle chiese* offers a single church menu. Grants saved earlier with several
    churches were not migrated: they keep covering all of them (the rules' `managesChurch` still
    reads the whole list) until an admin opens one, and the panel says that saving keeps only the
    church chosen.
14. **Managers consult their church's stocks on the Sacramento page, read-only.** The page,
    previously custodian/admin-only, lists a manager only the stocks whose `churchIds` include
    their church, without any edit control. Works and donations already behaved as the note asks;
    only the copy changed.

From the requester's note on church categories and ICEFLU Brazil quotas (2026-12-11):

> Nella scheda della chiesa prevediamo tre categorie, ICEFLU, in avvicinamento e non ICEFLU.
> Per le prime due: percentuale comune del 50% sul totale dei contributi raccolti; chiese ICEFLU
> con quota minima di 0 € per membro ICEFLU nei lavori del calendario ufficiale, 20 € fuori
> calendario e 25 € per visitatore in entrambi i casi; chiese in avvicinamento con 20 € per
> fardato e 25 € per visitatore. [...] Applichiamo queste funzioni alle nuove registrazioni.

15. **The church's category decides the quota.** `churches.category` is `iceflu`, `approaching`
    or `other`, chosen in the church's form. A new work copies the rates in force for its church's
    category (`workQuotaForCategory`; the rules compare with `currentWorkQuota`):
    - ICEFLU: members × (€0 in the official calendar, €20 outside it) + visitors × €25;
    - joining: fardati × €20 + visitors × €25, with no calendar distinction;
    - not ICEFLU: no quota (`{ category: 'other' }`), the form says so.
    The share is the larger of that minimum and 50% of everything collected. Every amount is in
    `catalogs/icefluQuota` and admin-editable. Changing a church's category or the rates later
    does not rewrite works already recorded.
16. **Churches saved before categories take theirs from their line**: none recorded or "ICEFLU"
    is ICEFLU, any other line is not ICEFLU (`churchCategory()` and `churchCategoryOf()` in the
    rules). No church is "joining" until an admin says so.
17. **The form's wording follows the category**: «Membri ICEFLU» / «Quota minima per membro
    ICEFLU» for ICEFLU churches, «Fardati» / «Quota minima per fardato» for joining ones. The
    explanatory note under the participants is gone.
18. **Only new records follow these rules.** Records made earlier keep their stored rates and
    the earlier computation (decisions 11–12) and are left out of the outstanding amounts shown
    on Donations (see [iceflu-donations.md](iceflu-donations.md)).

### Several types of Sacrament in one work (2026-12-11, second note)

> Il campo «Daime usato» deve permettere di inserire più tipi di Sacramento, indicando per
> ciascuno la quantità utilizzata e la scorta di provenienza. Al salvataggio, il portale deve
> scalare ogni quantità dalla scorta corrispondente.

19. **Up to two batches per work**, each with its own quantity, from any stock linked to the
    church (liquid and gel, two degrees, or two stocks). Each batch gets its own exit movement
    (see *Daime deduction*). The limit comes from the security rules: a write may evaluate at
    most 1000 expressions, and a new record already takes about 610 for a manager and 660 for
    an admin before its Daime is checked. Each batch adds about 120 (it reads its batch and
    its stock). With two batches from two stocks, 150 expressions are left for a manager and
    98 for an admin (measured on the emulator on 2026-12-11; the rules suite fails if a change
    overflows it). A third batch does not fit. Allowing more would mean moving the batches
    into documents of their own, each checked by its own write.
20. **Records saved before keep their single `sacrament`.** The app reads it as a one-batch list
    and saves it as `sacraments` the next time the record is saved. A batch saved again unchanged
    passes the rules even if its stock has since been unlinked from the church, as before.

### After the meetings of 2026-12-11 and with the Lisbon church (notes of 2026-12-14 and 2026-12-17)

> Mostrare il nome del gestore come riportato nel suo profilo, ordinare le chiese
> alfabeticamente su una riga ciascuna. — Nel menu «Seleziona lotto», aggiungere l'opzione
> «Sacramento di altra provenienza» […] lascia vuota la sezione Contributi e salta il calcolo.
> Accanto a «Modifica» ed «Elimina», aggiungere il pulsante «Approva definitivamente» per il
> gestore della chiesa. Aggiungere anche «Esporta in Excel» per scaricare le righe selezionate.
> — Spetta una gratuità fino a 10 partecipanti e due da 11 in su. […] le gratuità si scalano
> solo dal numero dei fardati, fino a concorrenza dei fardati presenti.

21. **Managers are shown by their profile name** (first name and surname, else the full name,
    else the account's name), listed by church in alphabetical order; the account picker is
    sorted too. The church checklist on the Sacrament page shows one church per row.
22. **"Sacramento di altra provenienza"** is the last option of the first batch menu. The
    record stores `externalSacrament: true` and neither batches nor `contributions`: no stock is
    deducted (`onWorkSacramentChange` sees no batch), the Contributi section is not shown, and
    no quota is worked out, so the record adds nothing to the church's outstanding amounts. The
    record still keeps the rates in force (decision 9), in case it is switched back to a batch
    from the stocks. The option is offered while the work has a single batch row.
23. **"Approva definitivamente"** stamps `finalizedAt`/`finalizedBy`. From then on the church's
    managers can neither edit nor delete the record; admins still can, and can lift the
    approval ("Riapri"). The button is shown to everyone who can record works, admins included,
    and a manager may give it to a record an admin already reviewed, which keeps its review (a
    write that changes only the approval stamp and the editor). It is separate from the admin
    review (decision 4): the review says ICEFLU Italia checked the figures, the definitive
    approval says the church will not change them.
24. **Free places** («gratuità»): one up to 10 participants, two from 11. They come off the ICEFLU
    members (or the fardati, for joining churches) when the minimum is worked out, never more
    than those present and never off the visitors: with 20 participants, 12 fardati and €20 /
    €25, the minimum is (12 − 2) × €20 + 8 × €25 = €400. The form shows them read-only once the
    total is entered. They travel with the rates (`icefluQuota.freePlaces`, fixed at 10/1/2 in
    both `FREE_PLACES` and the rules), so records saved before 2026-12-19 keep their minimum.
    The note speaks of fardati; the same reduction is applied to ICEFLU churches' members
    (to confirm with the requester). They apply in and outside the official calendar; ICEFLU
    members in it pay nothing anyway, so there they change nothing.
25. **"Esporta in Excel"** downloads the ticked records that the filters show as an `.xlsx` file:
    one row per record, headed in the page's language, with dates as dates and amounts as
    numbers, so they add up in Excel. The file is built in the browser
    ([lib/xlsx.ts](../frontend/src/lib/xlsx.ts)), without a library.

## How it works

### Collections

| Collection | Written by | Purpose |
| --- | --- | --- |
| `trabalhos/{id}` | managers of the record's church, admins | the work records |
| `churchManagers/{uid}` | admins | the church an account acts for |
| `catalogs/workTypes` | admins | the work-type menu |
| `catalogs/icefluQuota` | admins | the ICEFLU Brazil share and minimums per church category, and the transport refund rates |
| `sacramentStocks/{id}.churchIds` | custodians | the churches a stock serves |
| `sacramentTransactions/work-{workId}`, `work-{workId}-2` | the `onWorkSacramentChange` Cloud Function | the Daime exits for a record, one per batch |

The collection keeps its Portuguese name `trabalhos`, as recorded in
[VOCABULARY.md](../VOCABULARY.md). It previously held a dev-only prototype with a different
shape (title, start time, durations, men/women counts, legacy `beverageBatches`); the
prototype page was replaced.

### Permissions

| Action | Church manager | Admin / superadmin | Anyone else |
| --- | --- | --- | --- |
| Read records | own churches only | all | no (not public) |
| Create a record | own churches, always `pre-approved` | any church | no |
| Edit a record | own churches, until approved definitively; the record goes back to `pre-approved` | any; review status kept | no |
| Mark reviewed / unreviewed | no | yes | no |
| Approve definitively | own churches, in their own name | yes | no |
| Lift the definitive approval | no | yes | no |
| Delete a record | only while `pre-approved` and not approved definitively | always | no |
| Assign church managers | no | yes | no |
| Edit the work-type menu | no | yes | no |
| Set the ICEFLU Brazil rates | no | yes | no |
| See stocks on the Sacramento page | their church's, read-only | all, read-only unless custodian | custodians: all |
| Link a stock to churches | no | only with the custodian role | custodians |
| Write Daime ledger movements | never directly | only with the custodian role | custodians |

`useradmin` and `eventadmin` get nothing here beyond what other members have. Rules also
enforce, for any writer:

- the record's church, author and creation time cannot change after creation;
- `initiated ≤ total`; numbers are non-negative and bounded; contributions are just the amount
  collected (an old record's `venueCost` may stay as it was, never be written anew);
- a new record carries the ICEFLU rates in force (50% / €20 / €25 while `catalogs/icefluQuota`
  does not exist), and nobody can change them afterwards, admins included, except for the
  one-time upgrade of a pre-December-2026 record described in decision 12;
- one or two different batches; each belongs to the named stock, that stock is linked to the
  record's church, and the unit matches the batch (`kg` for gel, `L` otherwise). This check
  runs only when the Daime fields change, so unlinking a stock later does not lock existing
  records. The rules check managers before admins, to keep this within their budget
  (decision 19);
- a `reviewed` status can only be stamped by the admin giving it;
- a record with `externalSacrament: true` names no batch and has no `contributions`; any other
  record has both, and does not carry the flag as `false`;
- the definitive approval is stamped by whoever gives it, at the time of the write, never on a
  new record, and changes only together with the editor fields when a manager gives it to a
  reviewed record.

The rules suite in [tests/rules/firestore.test.ts](../tests/rules/firestore.test.ts)
("work records are church-scoped") encodes all of the above. The outside-Sacrament and
approval checks added on 2026-12-19 still fit the expression budget (decision 19): the guard
passes for every role, also when approving or correcting a record with two batches. The
remaining headroom was not measured again.

### Daime deduction

Managers are not allowed to write to `sacramentTransactions`; that ledger stays
custodian-only (no client may write a work's movement, custodians included). Instead, [`onWorkSacramentChange`](../functions/src/index.ts) runs on every
write to `trabalhos/{workId}` and keeps one exit movement per batch, at an id given by the
batch's position: `sacramentTransactions/work-{workId}` for the first (the id single-batch
records always had), `work-{workId}-2` for the second:

- record created with Daime → one exit movement per batch;
- a batch's quantity or the batch itself, or the record's date, work type or church name
  changed → those movements rewritten (one transaction for all of them);
- a batch added or removed → its movement written or deleted; removing the first of two moves
  the second into the first id;
- record deleted → its movements deleted;
- other edits (review status, hymnal, contributions…), or an old single batch saved again as
  a one-batch list → nothing written.

The derivation is pure and unit-tested in
[functions/src/workSacrament.ts](../functions/src/workSacrament.ts). The movement carries
`workId`; the Sacrament page labels it "Registro de trabalho" and hides its edit/delete
buttons, since the next save of the record would overwrite any change made there.

### User interface

- **`/works`** ([WorksPage.tsx](../frontend/src/pages/WorksPage.tsx),
  [pages/works/](../frontend/src/pages/works/)), linked in the nav bar for managers and admins.
  Anyone else who opens it sees a message saying who the page is for.
- **Record form**: church (preselected when the account manages one church), date, work type,
  place, hymnal, participants with computed "visitatori" and the note on what "Membri ICEFLU"
  counts, Daime batch with its current balance, quantity and contributions collected. Under the
  work type it says whether the work is in the official calendar. The percentage share is worked
  out as soon as the amount is valid, independently of the participant counts. The percentage and
  both minimum rates stay visible; the minimum is calculated once the work type and valid counts
  are entered, and the final amount due is the larger of the share and the minimum. It
  warns, without blocking, when the quantity exceeds the recorded balance.
- **Records list**: filters by church, year and review status; a totals row (works,
  participants, ICEFLU members, litres/kg, contributions, ICEFLU quota) over the filtered
  records. Each record shows its calendar and what its quota was based on, and a badge once
  approved definitively. Checkboxes (with "select all") choose the records to export.
- **Admin tabs**: *Gestori delle chiese* (pick an account and its church), *Tipi di lavoro*
  (rename, regroup, reorder, deactivate, add; "Altro" is built in and always last) and
  *Quote e rimborsi* (the common percentage; the minimums for ICEFLU and joining churches; the
  transport refund per litre and per kg of gel).
- **Sacrament page**: *Chiese collegate* checklist when creating or editing a stock (custodians),
  showing city/country so churches registered under the same name can be told apart. Managers
  reach the page from the nav bar and see only their church's stocks, with batches and movements
  but no buttons to change them; a manager whose church has no linked stock is told to ask the
  custodians.
- UI copy is in pt/en/es/it ([copy.ts](../frontend/src/pages/works/copy.ts)). Work-type names
  are single-language (Portuguese proper names).

## Rolling it out

1. `make deploy-backend` — rules and the Cloud Function together. Deploy the function **before**
   anyone records a work: records saved while it is missing never get a movement (see
   [limitations](#ledger-and-stock)).
2. Deploy the frontend as usual.
3. On the Sacrament page, open *Modifica scorta* on each stock and tick the churches it
   serves (several are allowed), and make sure it holds batches. Tick the same church entry
   used for the managers in step 4: the registry has churches with the same name, told apart
   by the city/country shown next to them. Until a church has a linked stock with a batch, its
   managers can only record works with *Sacramento di altra provenienza* (decision 22).
4. In *Lavori → Gestori delle chiese*, link the managers' accounts.
5. In *Lavori → Tipi di lavoro*, have ICEFLU Italia correct the draft and press save. Until
   the list is saved the app uses the built-in draft and shows a notice saying so.
6. Optionally delete the two leftover prototype records; only admins see them.

For the 2026-10-20 changes, deploy the rules (`make firestore-rules`) and the frontend together:
the new form writes fields the old rules refuse, and the old form writes the hand-entered quota
the new rules refuse. Nothing needs migrating: no work had been recorded in production by
2026-10-23 (`onWorkSacramentChange` had not run since it was deployed). Saving
*Quote ICEFLU Brasile* is optional while the rates stay at 50% and €25.

For the 2026-12-11 changes (church categories, stock scopes, transport refunds, the new donation
reasons), deploy the Firestore rules and the frontend together: the old form writes work rates
and donation reasons the new rules refuse, and the new form writes fields the old rules refuse.
Then, in the app:

1. In *Chiese*, set each church's category; until then it follows its line (decision 16).
2. On the Sacrament page, mark the European stock(s) (*Modifica scorta → Tipo di scorta*).
   Every other stock is local: since the second 2026-12-11 note a stock is one or the other,
   and one saved without a scope counts as local. Transfers from a European stock to a local
   one carry a transport refund.
3. Optionally review *Lavori → Quote e rimborsi* and press save, which also replaces a catalog
   saved in the earlier shape.

For several batches per work and the transfer email (second note of 2026-12-11), deploy in this
order: first the Cloud Functions (`make deploy-functions`), then the Firestore rules and the
frontend together. The old `onWorkSacramentChange` does not read `sacraments`: run against a
record saved by the new form, it would delete the record's movement and book nothing. The new
function reads both shapes, and the new rules still accept a single `sacrament` from a browser
on the old page. Nothing needs migrating.

## Limitations

### Data and scope

- **The official calendar is unverified.** `DEFAULT_WORK_TYPES` in
  [lib/workTypes.ts](../frontend/src/lib/workTypes.ts) is a first draft (Concentração, Santa
  Missa, Reis, São Sebastião, São José, June feasts, Passagem and Aniversário do Mestre,
  Padrinho Sebastião, Finados, Conceição, Natal, Ano Novo). Dates and entries need review.
- **What is still owed is shown on the Donations page, not here.** It compares the works of this
  year and the last with the donations that name that year
  ([iceflu-donations.md](iceflu-donations.md), decision 9). Works recorded before 2026-12-11 are
  left out.
- **A record's rates cannot be corrected.** It keeps the rates it was created with; if those were
  wrong, the record has to be deleted and entered again.
- **Money is always EUR**; there is no currency field.
- **Hymnal and place are free text**, not linked to a hymnal catalogue or the church registry.
- **Not collected**: start time, duration, men/women split, first-timers, children (all
  discussed in earlier meetings, not in this spec), and fardati since the 2026-10-20 relabel.
- **Records are independent of `events`**: a work held during the European Gathering is not
  linked to the event or its registrations.
- **No report page.** The Excel export (decision 25) gives one row per record; there is no
  per-church or per-year report beyond the list filters.
- **Every record is loaded at once** (no pagination). Fine at the current volume.

### Ledger and stock

- **A work takes its Daime either from the stocks or from elsewhere, not both.** With
  *Sacramento di altra provenienza* (decision 22) nothing is deducted, the amount used is not
  recorded, and no contributions or quota are either.
- **Balance is a warning, not a limit.** Rules cannot check stock levels, so a record can
  drive a batch negative.
- **The deduction is eventually consistent and not self-healing.** The movement appears a
  moment after the save, so a balance shown right after saving can be stale. The function has
  no retry and there is no repair script (task 12 in [roadmap.md](roadmap.md); unlike `scripts/recount-event-capacity.mjs` for
  event capacity). If the function fails, or was not deployed when a record was saved, the
  movement stays missing. Saving the record again without changes does not fix it; changing
  and restoring the quantity does.
- **Editing a batch does not touch the records that used it.** Work movements are closed to
  every client (since 2026-12-02), and the page refuses to delete a batch or stock that has
  one. But a custodian can still edit a used batch's details, and a record whose movement went
  missing (see above) does not block deleting its batch.
- **Stock data is visible to all signed-in members.** Stocks, batches and movements were
  already readable by any verified account. The Sacramento page shows a manager only their
  church's stocks and the work form only offers those, but that is a filter in the page, not in
  the rules: a direct API read still returns every stock.

### Review and audit

- **No notifications.** Nobody is emailed when a record is created, edited, reviewed or approved
  definitively; item 4
  (verification by `iceflu@santodaime.it`) is not implemented.
- **No review comments or "needs changes" state** — only `pre-approved` and `reviewed`.
- **No edit history.** Only the last editor and time are kept. When a manager edits a reviewed
  record, the figures the admin reviewed are lost (unlike member profiles, which keep approved
  snapshots). Admin edits keep the `reviewed` status.
- **Rules trust some denormalised values**: `churchName`, `workTypeLabel`, `officialCalendar`
  and the batch label are copied from the client and not checked against their source.
  `workTypeId` is not checked against the catalogue. A wrong `officialCalendar` changes who the
  ICEFLU minimum counts; the form always sets it from the type, so only a direct API write could.
- **"Not in the future" is checked in the browser only**, against the browser's clock; the
  rules only check the date format.

### Managers

- **Managers are personal accounts**, not church logins (item 1.1). They need a verified
  email but not an approved ICEFLU membership.
- **Only admins/superadmins assign managers**, from a plain dropdown of every account (no
  search). Removing a manager does not touch the records they created.
- **One church per manager** since 2026-12-11 (decision 13). An account that acts for two
  churches needs a second account. Grants saved before then may still list several churches.

### Legacy and side effects

- **The two prototype records cannot be edited** in the new form (they have no church); admins
  can only delete them.
- **The Churches page** (admins only) counts works per church by `churchId`; the "works as venue"
  count was removed.
- **The nav bar reads `churchManagers/{uid}`** for every signed-in account to decide whether to
  show the link (a single small document, cached by React Query).

### Testing

- Covered: the rules, on the emulator; the ledger derivation, form helpers, the ICEFLU quota,
  the work-type catalogue, the export rows and the spreadsheet writer.
- Not covered: React components, the Cloud Function against a real Firestore, and an
  end-to-end run against Firebase. The UI was checked visually at desktop and phone widths with
  sample data only.

## Not implemented

From the 2026-09-10 meeting, still open (tasks 22 to 25 in [roadmap.md](roadmap.md)):

| Item | What | Relation to this work |
| --- | --- | --- |
| 0 | Review of church registrations | none yet |
| 1 | Portal membership for people who are not ICEFLU Italia members | none |
| 1.1 | Logging in on behalf of a church | `churchManagers` is the starting point |
| 4 | Verification of the records by `iceflu@santodaime.it` | `reviewStatus` exists; no notification or dedicated reviewer role |

Item 3 (donations sent to ICEFLU Brazil) is implemented separately: see
[iceflu-donations.md](iceflu-donations.md).

Follow-ups that came out of this work:

- a recount/repair script for work movements, modelled on `scripts/recount-event-capacity.mjs`;
- ~~export of records for the association's accounts~~: done as "Esporta in Excel" (decision 25);
- edit history or reviewed snapshots, if reviewed figures must be preserved.
