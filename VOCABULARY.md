# Domain Vocabulary

Mapping between English identifiers used in code and the terms people use, in Portuguese and,
where the notes are in Italian, Italian. Fields are described in
[docs/firestore-schema.md](docs/firestore-schema.md).

## People

| English (code)    | Portuguese (domain) | Notes |
|-------------------|---------------------|-------|
| `isInitiated`     | fardado             | Boolean — whether a member has received fardamento |
| `initiationDate`  | fardamentoData      | Date string (YYYY-MM-DD) |
| `initiationVenue` | fardamentoLocal     | Free-text place name |
| `initiationChurchId` | fardamentoIgrejaId | Reference to a church document |
| `initiationChurchName` | fardamentoIgrejaNome | Denormalized church name |
| `initiatorName`   | fardadorNome        | Name of the padrinho/madrinha who gave fardamento |
| `initiatedWith`   | fardadoComQuem      | Other people initiated at the same ceremony |
| `isSponsor`       | padrinhoMadrinha    | Boolean — whether the member acts as padrinho or madrinha |
| `sponsorChurchIds` | padrinhoIgrejasIds | Churches where the member sponsors initiates |
| `sponsorChurchNames` | padrinhoIgrejasNomes | Denormalized names |
| `doctrineRoles`   | papeisDoutrina      | Free-text roles in the doctrine (e.g. músico, fiscal) |
| `observations`    | observacoes         | General free-text notes |
| `currentChurchId` | igrejaAtualId       | |
| `currentChurchName` | igrejaAtualNome   | |
| `originChurchName` | igrejaOrigemNome   | |

## Works (Spiritual Works / Ceremonies)

| English (code)         | Portuguese (domain)        | Notes |
|------------------------|----------------------------|-------|
| `Work`                 | Trabalho (realizado)       | Record of a work already held (Italian: lavoro fatto) |
| `work.churchId`        | trabalho.igrejaId          | Church the record belongs to |
| `work.date`            | trabalho.data              | `YYYY-MM-DD` |
| `workTypeId` / `workTypeLabel` | tipoTrabalho       | From `catalogs/workTypes` (calendário oficial, cura, São Miguel, mesa branca, umbandaime); `other` + `workTypeOther` |
| `venueText`            | localTexto                 | Free-text place (luogo) |
| `hymnalText`           | hinarioTexto               | Free-text hymnal(s) (innario) |
| `attendees.total`      | participantes.total        | |
| `attendees.initiated`  | participantes.fardados     | Shown as ICEFLU members (Membri ICEFLU) since the 2026-10-20 meeting; visitors (visitatori) = total − initiated, derived |
| `officialCalendar`     | calendarioOficial          | From the work type's group when saved; changes what each ICEFLU member counts for in the minimum |
| `sacraments[].itemId` / `quantity` | daimeUsado / quantidade | One or two batches from stocks linked to the church; `unit` L or kg. Older records have a single `sacrament` |
| `externalSacrament`    | sacramento di altra provenienza | Daime from outside the ICEFLU stocks: nothing deducted, no contributions |
| `contributions.collected` | contribuicoesRecebidas  | EUR |
| `icefluQuota`          | cotasIceflu                | Rates copied from `catalogs/icefluQuota` at creation, by the church's category; the quota owed is derived |
| `icefluQuota.freePlaces` | gratuidades / gratuità   | Participants who do not count for the minimum |
| `reviewStatus`         | estadoRevisao              | `pre-approved` (pré-aprovado) or `reviewed` (revisado e aprovado) |
| `finalizedAt` / `finalizedBy` | aprovação definitiva / approvazione definitiva | The church's managers can no longer change the record |
| `ChurchManager`        | gestorDaIgreja             | `churchManagers/{uid}`: account acting for a church |

## Donations to ICEFLU Brazil

| English (code)      | Portuguese / Italian (domain)            | Notes |
|---------------------|------------------------------------------|-------|
| `Donation`          | doação à ICEFLU Brasil / donazione       | `icefluDonations/{id}` |
| `amount`            | valor / importo                          | EUR |
| `reason`            | motivo / causale                         | `transport` (rimborso spese di trasporto e sacramento), `amazon` (progetti in Amazzonia). Before 2026-12-11: `feitio`, `membership`, `jurua` |
| `transportMovementIds` | movimentações reembolsadas / movimentazioni | The transfers a `transport` donation refunds |
| `referenceYear`     | ano de referência / anno di riferimento  | The year of works an `amazon` donation pays |
| `finalizedAt`       | enviada ao tesoureiro / inviata al tesoriere | Locks the donation and emails the treasurer |
| `recipient`         | destinatário / destinatario              | Free text |
| `method`            | forma de envio / modalità                | `bank-transfer` (bonifico), `in-person` (a mano) |
| `receiptPath`       | comprovante / contabile, ricevuta        | Bank statement for a transfer, recipient's receipt by hand |

## Churches

| English (code)   | Portuguese (domain) | Notes |
|------------------|---------------------|-------|
| `Church`         | Igreja              | A ceremonial house / centro |
| `church.name`    | igreja.nome         | |
| `church.category` | categoria          | `iceflu`, `approaching` (em aproximação / in avvicinamento), `other` (não ICEFLU) |
| `church.lineage` | igreja.linhagem     | e.g. ICEFLU, Barquinha, UdV |
| `church.leaderName` / `leaderEmail` | dirigente | Receives the transfer confirmations |
| `observations`   | observacoes         | |

## Sacrament

| English (code)      | Portuguese / Italian (domain) | Notes |
|---------------------|-------------------------------|-------|
| `SacramentStock`    | estoque / scorta              | A deposit; serves one or more churches |
| `stock.scope`       | tipo de estoque / tipo di scorta | `european` (brought from Brazil) or `local` |
| `SacramentItem`     | lote / lotto                  | A batch; `liquid` or `gel` |
| `item.degree`       | grau / grado                  | |
| `item.feitioDate`   | data do feitio                | When the batch was made |
| `SacramentTransaction` | movimento                  | `entry` or `exit` |
| `reimbursement`     | reembolso do transporte / rimborso | On a transfer from a European stock to a local one |
| `custodian`         | custodian                     | The only role that writes this area |

## Events

| English (code)      | Portuguese / Italian (domain) | Notes |
|---------------------|-------------------------------|-------|
| `Event`             | evento                        | `encontro-europeu-2026` is the European Gathering |
| `Registration`      | inscrição / iscrizione        | |
| `centerLeader`      | dirigente                     | Leader of the person's reference church; approves the registration |
| `leaderApproval`    | decisão do dirigente          | |
| `interview`         | entrevista / colloquio conoscitivo | Asked by the leader before deciding |
| `paymentProof`      | comprovante / contabile       | |
| `cautionDepositRate` | caução / caparra             | Share of the total |
| `isNovice`          | primeira vez / prima volta    | First time at a work |
| `consent`           | consentimento informado / consenso informato | Signed form, valid 12 months |
| `capacityBucket`    | tipo de quarto / tipo di camera | |

## Association

| English (code)      | Portuguese / Italian (domain) | Notes |
|---------------------|-------------------------------|-------|
| `Member`            | sócio / socio                 | `members`: the association's register, separate from portal accounts (`users`) |
| `fiscalCode`        | codice fiscale                | For non-Italians, the number of the identity document |
| `referenceSeat`     | sede di riferimento           | |
| `approvalStatus`    | estado da inscrição ICEFLU    | On `users`: `needs-profile`, `pending`, `approved`, `needs-info` |

## Church Usage Stats

| English (code)          | Portuguese (domain)   | Notes |
|-------------------------|-----------------------|-------|
| `worksResponsible`      | trabalhosResponsavel  | Works where this church was responsible |
| `membersCurrentChurch`  | pessoasAtuais         | Members currently affiliated |
| `membersInitiationChurch` | pessoasFardamento   | Members who were initiated here |

## Collections (Firestore)

| English (collection name)          | Portuguese (original)        |
|------------------------------------|------------------------------|
| `users`                            | `usuarios`                   |
| `churches`                         | `igrejas`                    |
| `trabalhos`                        | `trabalhos` (collection name kept; all field names migrated) |
| `churchManagers`                   | `gestoresIgrejas`            |
| `catalogs`                         | `catalogos`                  |
| `icefluDonations`                  | `doacoesIceflu`              |
| `sacramentStocks`                  | no earlier name              |
| `sacramentItems`                   | replaced `bebidaLotes` / `beverageBatches` |
| `sacramentTransactions`            | no earlier name              |
| `members`                          | no earlier name              |
| `events`                           | replaced `encontroEuropeuInscricoes` and `encontroEuropeuQuartos` |

## Migration status

All code identifiers, Firestore collection names, and Firestore field names are now in English.
No bridge mappings remain in the codebase.
