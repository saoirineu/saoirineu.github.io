# Donations to ICEFLU Brazil

Status (2026-12-22): **live.** Covers item 3 of the 2026-09-10 meeting, with the changes the
requester asked for in December 2026 (the last deployed on 2026-12-19). The meeting notes
themselves are not in this repository.

Churches record the donations they sent to ICEFLU Brazil, each with proof of payment. It is
the companion of [work records](work-records.md) and shares its access model: the church's
managers record, admins review. Field-level schema lives in
[firestore-schema.md](firestore-schema.md).

## The spec, and how each field maps

> Data, importo, causale (menu a tendina: copertura feitio, associativo, Juruá),
> destinatário, allegare contabile della banca (se bonifico) o ricevuta del destinatario (se
> a mano).

| Spec | Field | Notes |
| --- | --- | --- |
| data | `date` | `YYYY-MM-DD`; the form rejects future dates |
| importo | `amount` | EUR, > 0; accepts "350,50" |
| causale (menu) | `reason` | since 2026-12-11 `transport` or `amazon` (see below); earlier `feitio` (copertura feitio), `membership` (associativo), `jurua` (Juruá) |
| destinatário | `recipient` | free text |
| bonifico / a mano | `method` | `bank-transfer` or `in-person`; implied by the spec's two kinds of proof |
| contabile / ricevuta | `receiptPath`, `receiptName` | one PDF/JPG/PNG up to 10 MB; the label follows `method` |

Every field is required, including the receipt.

## Decisions

Taken without asking, by following the model already chosen for work records:

1. **Donations belong to a church.** The meeting frames items 2 and 3 as acting "in the name
   of a church" (item 1.1), so the same church managers who record works record donations.
2. **Same review lifecycle.** Saved `pre-approved`; admins mark them reviewed; a manager's
   edit sends a reviewed donation back to pre-approved; managers delete only pre-approved ones.
3. **The reason menu is fixed** in code, not an admin-editable list (since 2026-12-11, the two
   reasons below).
4. **The receipt is mandatory**, since the spec asks for it on every donation.

### Transport refunds, Amazon projects and outstanding amounts (2026-12-11)

From the requester's note:

> Nell'area Donazioni, per le chiese lasciamo solo due causali: 1. Rimborso spese di trasporto e
> sacramento 2. Donazioni per progetti ambientali e sociali in Amazzonia. [...] Quando il gestore
> seleziona «Rimborso spese di trasporto e sacramento», deve poter indicare la movimentazione (o
> anche più di una) a cui si riferisce il rimborso. Una volta saldata, la voce esce dagli importi
> in sospeso. In alto, per ciascuna chiesa, mostriamo il totale ancora da rimborsare per il
> trasporto [...]. Per i contributi dei lavori spirituali, mostriamo il sospeso dell'anno
> precedente, quello dell'anno in corso e il totale dei due.

5. **Two reasons for new donations**: `transport` (*Rimborso spese di trasporto e sacramento*)
   and `amazon` (*Donazioni per progetti ambientali e sociali in Amazzonia*). Feitio coverage,
   membership and Juruá are no longer offered; donations that have them keep them, and an edit
   may keep them, but the rules refuse them on new donations. Feitio costs are handled outside
   the portal.
6. **Where the transport refund comes from.** Stocks are European or local
   (`sacramentStocks.scope`), local by default: the stock forms offer only those two, and a stock
   saved before the field existed counts as local (requester's note, 2026-12-11). When a custodian transfers Daime from a European stock to a local
   one, the exit carries a `reimbursement`: quantity × €100 per litre or €200 per kg of gel
   (admin-editable in *Lavori → Quote e rimborsi*), charged to a church the destination stock
   serves. The custodian picks it when the stock serves several (preselected when only one); a
   destination that serves no church blocks the transfer. The rate is fixed when booked;
   correcting the quantity recomputes the amount at that rate.
7. **A transport refund names the transfers it settles** (`transportMovementIds`, at least one).
   The form lists the church's unsettled transfers and fills the amount with their sum unless
   the manager typed one. A transfer is settled as soon as a donation names it, before review.
8. **An Amazon donation names the year of works it pays** (`referenceYear`), chosen by the
   manager: the current or the previous year.
9. **Outstanding amounts, at the top of the page**, for the manager's church or, for admins,
   every church with something to show ([balance.ts](../frontend/src/pages/donations/balance.ts)):
   - transport: the total of unsettled transfers, with the list expandable;
   - works: for the previous and the current year, the ICEFLU Brazil share of that year's works
     (by work date) less the Amazon donations naming that year, never below zero, and the total
     of the two years. Only works recorded with a church category's rates count (works of
     non-ICEFLU churches owe nothing; older works are left out), as the note applies these
     functions to new records.

### Transfer confirmation email (2026-12-11, second note)

> Quando il portale registra il trasferimento e crea il lotto nella scorta di destinazione,
> invia una conferma all'indirizzo del dirigente locale indicato nella scheda della chiesa
> destinataria. [...] Per il mittente, useremo l'email stock@santodaime.eu appena sarà fatta.

10. **A European-to-local transfer emails the local church's leader.** The Cloud Function
    `onSacramentTransferEntry` ([index.ts](../functions/src/index.ts), content in
    [transferMail.ts](../functions/src/transferMail.ts)) runs when a transfer's entry is created
    in the destination stock. It writes to the `leaderEmail` of the church's record (*Chiese*),
    or, when the leader has none, to the church's own `churchEmail` (requester's note,
    2026-12-14).
    The church is the one charged with the transport refund, otherwise the only church the
    destination stock serves. The email gives the date, the source and destination stocks, the
    type of Sacrament (degree, concentration, form, origin and feitio), the quantity, the new
    batch's reference (its id) and, when there is one, the refund. Like the portal's other
    emails, it is written in Italian, Portuguese, Spanish and English, with an English subject,
    and it goes through the mail queue ([email-delivery.md](email-delivery.md)).
    - No email for transfers between two stocks of the same kind, or from a stock not marked
      European (logged as `MAIL_TRANSFER_SKIPPED`, with the reason). None when the church has
      neither a `leaderEmail` nor a `churchEmail`, or the destination serves no church or
      several and none is charged. Those cases log `MAIL_TRANSFER_NO_LEADER_EMAIL` or
      `MAIL_TRANSFER_NO_CHURCH`; a send to the church's address logs
      `MAIL_TRANSFER_TO_CHURCH_EMAIL`.
    - The transfer form names the address the email will go to (the leader's, or the
      church's), or warns in red that the church has neither. Saving with no address asks for
      confirmation first (requester's note, 2026-12-11), on a new transfer and on a plain exit
      turned into one. It does not block: only admins can add the address in *Chiese*, and the
      custodian's transfer need not wait.
    - **Adding the address afterwards sends nothing.** The email is decided when the transfer is
      saved. This is why no email reached Assisi in the 2026-12-11 test: every transfer of
      2026-12-11 and 2026-12-13 logged `MAIL_TRANSFER_NO_LEADER_EMAIL`, and the address was
      entered later. A transfer saved without an address has to be told by hand, or undone and
      made again.
    - Correcting a transfer later sends nothing. Undoing it while the email is still queued
      cancels the email.
    - **Sender:** for now the portal's usual one. Moving to `stock@santodaime.eu` once that
      mailbox exists needs a sender carried per email through the queue and the Mailjet call,
      the santodaime.eu domain validated in Mailjet (SPF/DKIM), and a decision for the PHP
      fallback relay, which sends only as its own santodaime.it address.

### Sending to the treasurer, and the export (2026-12-17)

> Accanto a «Modifica» ed «Elimina», aggiungere il pulsante «Invia al tesoriere per
> approvazione». Quando il gestore lo preme, il Portale rende definitiva la registrazione e
> blocca ogni ulteriore modifica. Lo stesso pulsante deve attivare l'invio automatico di
> un'email a amministrazione.iceflu@santodaime.it, con la richiesta al tesoriere di approvare
> la donazione. Aggiungere anche qui «Esporta in Excel» per le righe selezionate.

11. **"Invia al tesoriere per approvazione"** stamps `finalizedAt`/`finalizedBy`, the same
    fields as the definitive approval of a work. From then on the church's managers can neither
    edit nor delete the donation, nor remove its receipt; admins still can, and can lift the
    lock ("Riapri"). Admins see the button too; a donation already reviewed can be sent.
12. **The treasurer is emailed by the server.** `onDonationSentToTreasurer`
    ([index.ts](../functions/src/index.ts), content in
    [treasurerMail.ts](../functions/src/treasurerMail.ts)) runs when `finalizedAt` appears and
    writes, in Italian, to `amministrazione.iceflu@santodaime.it`: church, date, amount,
    reason (with the year, or the number of transfers refunded), recipient, method, the
    receipt's file name, who sent it, and a link to the Donations page. The receipt is not
    attached; the treasurer opens it in the portal, which needs an account with access to
    donations (an admin). The email goes through the mail queue; lifting the lock before it
    leaves cancels it, and sending the donation again after a lift sends a new one.
13. **"Esporta in Excel"** downloads the ticked donations the filters show, as for works:
    date, church, amount (a number), reason, year, transfers refunded, recipient, method,
    receipt, review status and the day it was sent to the treasurer.

## How it works

### Data

| Where | What |
| --- | --- |
| `icefluDonations/{id}` (Firestore) | the donation record |
| `churches/{churchId}/donations/{donationId}/receipt-*` (Storage) | the proof of payment |

Saving a new donation picks the document id first, uploads the receipt into that donation's
folder, then writes the record. If the write fails the uploaded file is deleted. Replacing a
receipt on edit uploads the new file, saves, then deletes the old one. Deleting a donation
removes the record, then its receipt.

### Permissions

| Action | Church manager | Admin / superadmin | Anyone else |
| --- | --- | --- | --- |
| Read donations and receipts | own churches only | all | no |
| Record a donation, upload a receipt | own churches, always `pre-approved` | any church | no |
| Edit a donation | own churches, until sent to the treasurer; goes back to `pre-approved` | any; review status kept | no |
| Mark reviewed / unreviewed | no | yes | no |
| Send to the treasurer | own churches, in their own name | yes | no |
| Lift the lock | no | yes | no |
| Delete a donation | only while `pre-approved` and not sent to the treasurer | always | no |
| Delete a receipt | unless a reviewed or sent donation still points at it | always | no |

Rules also enforce, for any writer:

- the receipt path is inside *this* donation's folder under *its* church, and the file is named
  `receipt-*` (`hasValidDonation` in [firestore.rules](../firestore.rules));
- reason and method come from the fixed lists (an earlier reason only if unchanged); a
  transport refund names 1–50 transfers and no year, an Amazon donation a year and no
  transfers; the amount is positive; the recipient is not blank; church, author and creation
  time never change;
- a receipt is a PDF, JPG or PNG of at most 10 MB and **cannot be overwritten in place**: in
  Storage an upload over an existing file counts as a create, which would otherwise let a
  manager swap the proof of a reviewed donation ([storage.rules](../storage.rules)).

Covered by [tests/rules/firestore.test.ts](../tests/rules/firestore.test.ts) ("ICEFLU
donations are church-scoped") and
[tests/rules/storage.test.ts](../tests/rules/storage.test.ts) ("donation receipts are
church-scoped").

### User interface

- **`/donations`** ([DonationsPage.tsx](../frontend/src/pages/DonationsPage.tsx),
  [pages/donations/](../frontend/src/pages/donations/)), linked in the nav bar next to Works
  for church managers and admins; anyone else sees who the page is for.
- **Outstanding amounts** above the form (decision 9).
- **Form**: church (preselected for a manager of one church, fixed once saved), date, amount,
  reason (with the transfers to tick, or the reference year), recipient, method (bank transfer /
  by hand), receipt upload with the existing
  compression and preview. When editing, the current receipt is linked and a new file is only
  needed to replace it.
- **List**: filters by church, year, reason and review status; totals overall and per reason
  for the filtered donations (earlier reasons only where donations have them); each donation
  links its receipt and shows the transfers it refunds or its reference year, and a badge once
  sent to the treasurer. Checkboxes (with "select all") choose the donations to export.
- Copy in pt/en/es/it ([copy.ts](../frontend/src/pages/donations/copy.ts)).
- Access and the church list are shared with the works page through
  [useChurchRecordAccess](../frontend/src/providers/useChurchRecordAccess.ts).

## Rolling it out

1. `make firebase-rules` (Firestore and Storage rules), or `make deploy-backend` together with
   the work-records functions. The transfer email (decision 10) and the treasurer's email
   (decision 12) need `make deploy-functions`, and a `leaderEmail` or `churchEmail` on each
   church that local stocks serve.
2. Deploy the frontend.
3. Church managers are the same as for works: assign them in *Lavori → Gestori delle chiese*.
   Unlike works, donations need no stock setup.

## Limitations

- **Outstanding amounts are computed in the browser** from every work, donation and transfer the
  viewer can read; nothing is stored. They count only records made under the 2026-12-11 rules.
  An overpayment for one year does not cover another, and older years than the previous one are
  not shown.
- **Settled means named, not paid.** A transfer leaves the outstanding amounts once a donation
  names it, whatever the amount sent; an admin who finds the donation wrong has to edit it. If a
  custodian deletes a transfer a donation names, the donation keeps the dangling id and the list
  shows "—" for it (custodians cannot read donations to check).
- **The refund is booked by the page, not required by the rules.** The rules check a refund
  that is there (rate in force, unit from the batch's form, a church the destination serves,
  quantity × rate) but cannot require one on a European-to-local transfer.
- **Fixed reasons, no "other".** A donation for any other purpose cannot be recorded until the
  list is extended in code (`DONATION_REASONS`) and in the rules.
- **Recipient is free text**, not a list of ICEFLU bodies or people.
- **One receipt per donation.** No second page, no separate transfer order and receipt.
- **Replaced receipts are deleted.** If a manager replaces the receipt of a reviewed donation,
  the proof the admin reviewed is gone; there is no edit history (same as work records).
- **EUR only**; no currency field, no exchange rate for donations sent in reais.
- **Only donations *to* ICEFLU Brazil**, and only from churches: a donation made by the
  association itself, or received by a church, has nowhere to go.
- **No dedicated reviewer**: the treasurer is emailed (decision 12) but approves through an
  admin account; item 4 (verification by `iceflu@santodaime.it`) is otherwise still open.
- **Orphaned receipts are possible.** Deleting a file after a failed save or a replacement is
  best effort; a failure leaves an unreferenced file in Storage (harmless, readable only by the
  church's managers and admins).
- **"Not in the future" is a browser check**, like for works.
- **Not covered by tests**: React components and an end-to-end upload against Firebase. The
  UI was checked visually with sample data at desktop and narrow widths.
