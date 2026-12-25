# Firestore - Schema e Regras

> O que cada colecao guarda e quem escreve nela. Fonte de verdade para os campos: os tipos em
> `frontend/src/lib/`; para o acesso: `firestore.rules`. Revisado com o codigo em 2026-12-22.
>
> **Em uso:** `users` (+ subcolecoes `consents` e `approvedSnapshots`), `members`, `churches`,
> `churchManagers`, `trabalhos`, `icefluDonations`, `sacramentStocks`, `sacramentItems`,
> `sacramentTransactions`, `events` (+ subcolecoes `registrations` e `capacity`), `catalogs`,
> `settings`, `mailQueue`, `mailEvents`, `mailThrottle`.
> **So com regras, sem codigo que as use:** `pessoas`, `hinarios`, `hinos`, `conceitos`,
> `beverageBatches` (ver [Esbocos sem codigo](#esbocos-sem-codigo)).
> **Removidas:** `europeanGatheringRegistrations` e `europeanGatheringRooms` (junho/2026). O Encontro
> Europeu e hoje `events/encontro-europeu-2026`.

## Colecoes

### mailQueue (fila de envio de email — so Cloud Functions)
Todo email do portal passa por aqui (`deliverOrQueue()` em `functions/src/mailQueueRuntime.ts`);
detalhes em [email-delivery.md](email-delivery.md#the-mail-queue). Nenhum cliente le ou escreve.
- kind, to: string[], subject, text
- to: depois de uma entrega parcial, guarda so os destinatarios que ainda faltam
- deliveries: `{ to, via: 'mailjet' | 'relay', at }[]` — por qual rota cada destinatario recebeu (desde 2026-12-11; ver [email-delivery.md](email-delivery.md#which-route-each-recipient-gets))
- guard: condicao reavaliada antes de cada tentativa (`docField` path/field/oneOf, `emailUnverified` uid, ou
  `leaderReview` path/address/answer: a inscricao ainda indica esse dirigente, que nao respondeu desde entao)
- status: `pending` | `sent` | `cancelled` | `failed`; closedReason?
- attempts, nextAttemptAt (so enquanto `pending`), expiresAt, lastError?, lastErrorAt?, sentAt?
- createdAt, updatedAt
- ids: `verification-{uid}` (um por conta), `leader-resend-{registrationId}` (um por inscricao),
  `{kind}-{eventId}` para gatilhos (idempotente), automatico nos demais

### mailEvents (relatos de entrega do Mailjet — so Cloud Functions)
Bounce, block, spam e unsub recebidos do Event API do Mailjet pela funcao `mailjetEvents`; detalhes em
[email-delivery.md](email-delivery.md#mailjets-delivery-reports). Nenhum cliente le ou escreve (regra padrao).
- event: `bounce` | `blocked` | `spam` | `unsub`; email; time (Timestamp)
- customId, queueId, kind: o email da fila a que o relato se refere (null se nao vinculado)
- messageGuid, error, errorRelatedTo, hardBounce, source
- resent: null | `relay` | `failed`; resendError?; receivedAt
- id: `{event}-{Message_GUID}` (um documento por relato, mesmo que o Mailjet repita o envio)

### mailThrottle (limites de envio por pessoa — so Cloud Functions)
Contadores de `consumeMailAllowance()` em `functions/src/index.ts`; os limites estao em
[email-delivery.md](email-delivery.md#the-mail-queue). Nenhum cliente le ou escreve.
- windowStart (ms), count, updatedAt
- ids: `verify:{uid}`, `approval:{uid}`, `leader:{eventId}:{userId}`

### settings/notifications
Quem recebe o aviso de nova inscricao ICEFLU, alem dos dois enderecos fixos no codigo
(`BASELINE_NOTIFY`). Editado em `/admin/users`; leitura e escrita: `useradmin` e `superadmin`.
- recipientUserIds: string[] (contas), extraEmails: string[], updatedAt

### users (perfil do auth)
- uid (igual ao auth)
- systemRole: `user` | `useradmin` | `eventadmin` | `custodian` | `admin` | `superadmin` (campo legado/primario para compatibilidade). `eventadmin` cria/gerencia eventos; `admin`/`superadmin` o herdam.
- systemRoles: array de privilegios, ex.: `["useradmin", "custodian"]`; ausencia ou `["user"]` significa usuario comum
- adminNote: o que o `useradmin` pede para corrigir, enviado no email de `needs-info` e repetido no aviso aos admins quando a pessoa envia o perfil de novo; so `useradmin` e `superadmin` o escrevem
- approvalStatus: `needs-profile` | `pending` | `approved` | `needs-info`
- approvalSubmittedAt, approvalApprovedAt, approvalApprovedBy
- displayName, email, email2, preferredCommunicationEmail (`login` | `secondary`), phone, mobile, avatarUrl
- memberId: id do documento em `members` usado para preencher o perfil quando o e-mail de login coincide
- identidade Cloud32/socio: surname, firstName, fullName, fiscalCode (codice fiscale para italianos, numero do documento de identidade para os demais), idType (`passport` | `idCard` | `other`, so na variante nao italiana), idTypeOther (texto livre quando idType = `other`), sex (`M` | `F`), birthDate, birthPlace, birthPlaceCode, birthProvince, birthProvinceCode, birthCountry, birthCountryCode, citizenship, citizenshipCountryCodes, nationality, profession
- residencia Cloud32/socio: address, postalCode, city, province, state, region, country, countryCode
- associacao Cloud32/socio: memberCode, memberStatus, group, category, cardNumber, cardExpiry, referenceSeat, originSociety, registrationRequestDate, registrationDate, renewalDate, cancellationDate, hasParticipatedInSantoDaimeWork, firstWorkDate, firstWorkChurchId, firstWorkChurchName, identityDocumentPrimaryName, identityDocumentPrimaryPath, identityDocumentSecondaryName, identityDocumentSecondaryPath, membershipFeeAmount
- doutrina: isInitiated, initiationDate, initiationVenue, initiationChurchId, initiationChurchName, initiatorName, initiatedWith, isSponsor, sponsorChurchIds, sponsorChurchNames, currentChurchId, currentChurchName, originChurchName, doctrineRoles, observations
- legado: gender, genderSelfDescription ainda podem existir em documentos antigos, mas o formulario nao coleta mais esses campos e os remove no proximo salvamento do perfil.
- um texto que a pessoa esvaziou na pagina do perfil fica gravado como `''`. Um campo ausente e preenchido pelo cadastro em `members`, a cada login e ao abrir o formulario; um campo `''` nao. Excecao: `displayName` e `fullName` sao apagados, para que listas e emails usem os outros nomes.
- createdAt, updatedAt

### users/{uid}/approvedSnapshots/{id}
Copia do perfil no momento de cada aprovacao, criada por quem aprova e nunca alterada.
- approvedAt, approvedBy, e os campos do perfil daquele dia (identidade, contato, residencia, igreja,
  fardamento, documento de identidade)

### users/{uid}/consents/{id} (consentimento informado)
Um registro por formulario assinado, valido para qualquer evento. Fonte de verdade: `frontend/src/lib/consents.ts`.
- status: `pending` | `approved` | `rejected`
- uploadedAt, approvedAt?, approvedBy?, documentName, documentPath
- eventId?: apesar do nome, guarda o id da **inscricao** com que o formulario foi enviado; e assim que a
  aprovacao do dirigente encontra o consentimento
- Validade: 12 meses depois do ultimo `approvedAt` (`CONSENT_VALIDITY_MONTHS`; exatamente 12 meses ainda vale)
- Maioridade: o formulario (adultos ou menores) e escolhido pelo `birthDate` do perfil
  (`consentFormVariant`, `CONSENT_MAJORITY_AGE = 18`); um consentimento enviado antes dos 18 anos
  deixa de valer no 18º aniversario (`consentValidUntil`). Derivado, sem campo proprio
- O dono cria `pending`; `useradmin`/`eventadmin` aprovam ou recusam. A aprovacao do dirigente carimba o
  consentimento pelo servidor
- O arquivo enviado com uma inscricao fica no Storage em `events/{eventId}/registrations/{id}/consentDocument-*`

### churches
- name
- city?, state?, country?, lat?, lng?
- category?: `iceflu` | `approaching` (em aproximacao a ICEFLU) | `other` (nao ICEFLU), desde 2026-12-11;
  decide a quota ICEFLU Brasil dos trabalhos. Igrejas gravadas antes nao tem o campo: a categoria vem da
  linhagem (vazia ou "ICEFLU" e `iceflu`, outra e `other`), em `churchCategory()` (`lib/icefluQuota.ts`) e
  `churchCategoryOf()` (rules). Criar: qualquer conta logada; editar e excluir: admins
- linhagem? (campo `lineage`: "ICEFLU" para `iceflu`; o nome livre da outra linha para `other`; ausente para `approaching`)
- leaderName?, leaderEmail?, churchEmail? (o perfil sugere os `leaderName` em "quem me fardou";
  a lista de centros do frontend nao os traz: enquanto um admin nao os preencher em Igrejas, nao ha sugestoes)
- centros ICEFLU Italia catalogados no frontend e persistidos quando possivel: Casa Regina della Pace, Stella Azzurra, Casa Maria delle Rose, Luce di Misericordia, Estrela d'Oriente, Leone Bianco, Céu do Panda
- observations?
- createdAt, updatedAt

### trabalhos (registros de trabalhos realizados)
Registro de um trabalho ja feito, preenchido por um gestor da igreja (ver `churchManagers`).
Especificacao da reuniao de 2026-09-10 (item 2). Fonte de verdade: `frontend/src/lib/works.ts`.
Comportamento, permissoes e limitacoes: [work-records.md](work-records.md).
- churchId, churchName: igreja a que o registro pertence (fixa apos a criacao)
- date: `YYYY-MM-DD` (nao pode ser futura no formulario)
- workTypeId, workTypeLabel: tipo vindo de `catalogs/workTypes`; o label e copiado no momento do
  registro, pois a lista e editavel. `workTypeId == 'other'` usa `workTypeOther` (texto livre)
- officialCalendar: bool, copiado do grupo do tipo (`official`/`other`) ao salvar; `other` e
  sempre false. Fora do calendario oficial a quota minima ICEFLU conta todos os participantes
- venueText?, hymnalText?: luogo e innario, texto livre, opcionais
- attendees: { total, initiated } (inteiros, initiated <= total). A interface mostra `initiated`
  como "Membri ICEFLU"; os "Visitatori" sao derivados como total - initiated e nao sao gravados.
  Ate a reuniao de 2026-10-20 eram "fardati" e "bianchi"; registros anteriores nao foram migrados
- sacraments?: lista de 1 a 2 { stockId, itemId, itemLabel? (datas do feitio em AAAA-MM-DD, formatadas na exibição), quantity, unit: `L`|`kg` },
  desde 2026-12-11: lotes diferentes, cada um de um estoque vinculado a igreja (`sacramentStocks.churchIds`);
  `kg` para itens `gel`. Obrigatorio no formulario (ao menos um). O limite de 2 vem do orcamento de 1000
  expressoes das regras (ver [work-records.md](work-records.md), decisao 19)
- sacrament?: o mesmo objeto, um so lote, nos registros gravados antes; o app o le como lista de um e grava
  `sacraments` (removendo `sacrament`) no proximo salvamento. Um registro nunca tem os dois
- externalSacrament?: `true` (nunca `false`) desde 2026-12-19, "Sacramento di altra provenienza": Daime de fora dos
  estoques ICEFLU. O registro nao tem `sacrament`, `sacraments` nem `contributions`, nada e baixado e nao ha quota
- contributions: { collected } em euros (ausente com `externalSacrament`). A quota ICEFLU Brasil e derivada e nao gravada; o antigo
  `icefluBrazilQuota` digitado (incluia o feitio) saiu com a reuniao de 2026-10-20. Registros
  anteriores a dezembro de 2026 podem ter ainda `venueCost` (custo da estrutura), que nao conta
  mais e some no proximo salvamento
- icefluQuota: as cotas de `catalogs/icefluQuota` em vigor para a categoria da igreja quando o registro
  foi criado; as regras as fixam depois (mudar as cotas ou a categoria nao reescreve trabalhos ja gravados).
  Desde 2026-12-11, conforme a categoria:
  - `{ category: 'iceflu', sharePercent, memberOfficialRate, memberOtherRate, visitorRate }`
  - `{ category: 'approaching', sharePercent, fardatoRate, visitorRate }` (`initiated` sao os fardados)
  - `{ category: 'other' }`: igreja nao ICEFLU, sem quota
  Desde 2026-12-19 as duas primeiras levam tambem `freePlaces: { threshold: 10, atMost: 1, above: 2 }` (gratuidades:
  uma ate 10 participantes, duas acima); registros anteriores nao tem e nao recebem gratuidades.
  Quota devida = maior entre collected x sharePercent% e o minimo: (initiated - gratuidades, nunca abaixo de 0) x
  tarifa (membro no calendario oficial ou fora dele, ou fardado) + visitatori x visitorRate.
  Registros anteriores, sem `category`: { sharePercent, memberRate, visitorRate } (no calendario oficial
  membros x memberRate + visitatori x visitorRate, fora dele total x visitorRate), ou ainda { sharePercent,
  minimumPerPerson }, lido como visitorRate com memberRate 20 e gravado na forma { sharePercent, memberRate,
  visitorRate } no proximo salvamento. Esses registros nao entram nos valores pendentes de Doacoes
- reviewStatus: `pre-approved` | `reviewed`; reviewedAt?, reviewedBy? (so quando `reviewed`)
- finalizedAt?, finalizedBy?: "Approva definitivamente" (desde 2026-12-19), carimbados por quem aprova; depois disso
  os gestores nao editam nem excluem o registro, admins sim e podem remover os dois campos
- createdBy, createdAt, updatedBy, updatedAt
- Efeito colateral: a Cloud Function `onWorkSacramentChange` mantem uma saida por lote em
  `sacramentTransactions/work-{workId}` (o primeiro, ou o `sacrament` antigo) e `work-{workId}-2` (o segundo),
  criadas, reescritas ou removidas junto com o registro.
- Os dois documentos do prototipo antigo (titulo/hinarios/igrejasResponsaveis, sem `churchId`)
  so ficam visiveis a admins.

### icefluDonations (doacoes enviadas a ICEFLU Brasil)
Doacao que uma igreja enviou a ICEFLU Brasil, com comprovante. Item 3 da reuniao de 2026-09-10.
Mesmo modelo de acesso e revisao de `trabalhos`. Fonte de verdade: `frontend/src/lib/donations.ts`;
comportamento e limitacoes: [iceflu-donations.md](iceflu-donations.md).
- churchId, churchName (fixos apos a criacao)
- date: `YYYY-MM-DD`
- amount: number > 0 (euros)
- reason: `transport` (rimborso spese di trasporto e sacramento) | `amazon` (donazioni per progetti ambientali
  e sociali in Amazzonia), desde 2026-12-11. As causais anteriores `feitio` | `membership` | `jurua` ficam
  nas doacoes que as tem (uma edicao pode mante-las), mas nenhuma doacao nova as recebe
- transportMovementIds?: string[] (1..50), so com `transport`: as saidas de transferencia
  (`sacramentTransactions` com `reimbursement`) que a doacao reembolsa; citadas, saem dos valores pendentes
- referenceYear?: int, so com `amazon`: o ano dos trabalhos cujos contributos a doacao paga (escolhido pelo gestor)
- recipient: string (destinatario, texto livre)
- method: `bank-transfer` (bonifico) | `in-person` (a mano)
- receiptPath, receiptName: arquivo em Storage `churches/{churchId}/donations/{donationId}/receipt-*`
  (contabile della banca ou ricevuta del destinatario; PDF/JPG/PNG ate 10 MB; nao sobrescrevivel)
- reviewStatus: `pre-approved` | `reviewed`; reviewedAt?, reviewedBy?
- finalizedAt?, finalizedBy?: "Invia al tesoriere per approvazione" (desde 2026-12-19). Trava a doacao e o comprovante
  para os gestores; a Cloud Function `onDonationSentToTreasurer` escreve a amministrazione.iceflu@santodaime.it.
  Admins podem remover os dois campos
- createdBy, createdAt, updatedBy, updatedAt

### churchManagers/{uid}
Vincula uma conta a igreja em nome da qual ela registra trabalhos e doacoes (primeiro passo do
"login como igreja", item 1.1 de 2026-09-10). Escrita so por admins.
- churchIds: string[] (exatamente 1 desde 2026-12-11; vinculos gravados antes podem ter varias
  igrejas e continuam valendo para todas ate o proximo salvamento), churchNames: string[] (0..1)
- email?, displayName? (denormalizados para o painel admin)
- updatedBy, updatedAt

### catalogs/{catalogId}
Listas de opcoes editaveis por admins; leitura para usuarios verificados.
- `catalogs/workTypes`: items: [{ id, label, category: `official`|`other`, active }]. Enquanto
  o documento nao existe, o app usa o rascunho `DEFAULT_WORK_TYPES` de `lib/workTypes.ts`
  (calendario oficial ainda a revisar). `other` e reservado e sempre oferecido no fim do menu.
- `catalogs/icefluQuota`: { sharePercent (0..100), iceflu: { memberOfficialRate, memberOtherRate, visitorRate },
  approaching: { fardatoRate, visitorRate }, transport: { litreRate, gelKgRate }, updatedBy, updatedAt } (EUR).
  So admins/superadmins escrevem. Sem o documento valem 50%; ICEFLU 0 EUR por membro no calendario oficial,
  20 fora dele, 25 por visitante; em aproximacao 20 por fardado e 25 por visitante; transporte 100 EUR por litro
  e 200 por kg de gel (notas de 2026-12-11), repetidos em `DEFAULT_QUOTA_CATALOG` e em `currentWorkQuota`/
  `currentTransportRate` (rules). Um documento gravado antes de 2026-12-11 ({ sharePercent, memberRate,
  visitorRate }) conserva so a percentagem; as tarifas por categoria tomam os valores padrao ate o proximo salvamento.

### sacramentStocks / sacramentItems / sacramentTransactions (Sacramento)
Controle de estoque do Sacramento. Qualquer conta logada le; so quem tem o papel `custodian` escreve
(cria, edita e exclui tudo, inclusive movimentos de outras pessoas). `admin`/`superadmin` sem `custodian`
veem a pagina mas nao alteram nada: o ICEFLU Italia reserva o registro aos seus custodians (2026-12-02).
Os gestores das igrejas (`churchManagers`) veem na pagina so os estoques vinculados a sua igreja, sem
alterar nada (2026-12-11); o filtro e da pagina, as regras de leitura continuam abertas a qualquer conta logada.
Fonte de verdade dos campos: `frontend/src/lib/sacrament.ts`.
- `sacramentStocks/{id}`: name, location?, notes?, churchIds?, churchNames?, scope, createdAt, updatedAt — locais/depositos
  de estoque. `churchIds` lista as igrejas que o estoque atende (pode ser mais de uma): os gestores delas usam
  o Daime dele nos registros de trabalho. Os custodians alteram o vinculo. `scope`: `european` (o Daime que a
  Stella Azzurra traz do Brasil) | `local` (atende igrejas), desde 2026-12-11. Todo estoque e um ou outro, `local`
  por padrao: os salvos antes sem o campo contam como `local` no portal (`stockScopeOf`), nas regras e em
  `onSacramentTransferEntry`.
- `sacramentItems/{id}`: stockId, degree, concentration?, form (`liquid`|`gel`), originChurchId?,
  originChurchName?, responsiblePerson?, feitioDate?, feitioDateEnd?, notes?, sourceStockId?, sourceStockName?,
  sourceItemId?, createdAt, updatedAt. Os `source*` marcam um lote criado por uma transferencia (de onde veio o Daime).
- `sacramentTransactions/{id}`: itemId, stockId, type (`entry`|`exit`), date, missionaryName?,
  destinationChurchId?, destinationChurchName?, quantity, notes?, createdBy?, createdAt, workId?,
  destinationStockId?, destinationStockName?, transferItemId?, transferEntryId?, sourceStockId?, sourceStockName?,
  transferExitId?, reimbursement?.
  `reimbursement` (2026-12-11): { churchId, churchName?, quantity, unit (`L`|`kg`), rate, amount }, so na saida de
  uma transferencia de um estoque `european` para um `local`: o reembolso do transporte adiantado pela Stella
  Azzurra, a cargo de uma igreja que o estoque de destino atende (o custodian escolhe se houver varias). As regras
  exigem a tarifa em vigor para a unidade (que segue a forma do lote), quantity igual a da saida e
  amount = quantity x rate; depois igreja, unidade e tarifa nao mudam, e uma quantidade corrigida leva o novo amount.
  A pagina sempre o grava quando ele se aplica; as regras nao conseguem exigi-lo.
  Transferencias entre estoques (2026-12-02): a saida tem como destino um estoque, nunca uma igreja
  (`destinationChurch*` so em saidas antigas e nas dos registros de trabalho). Ao salvar, um unico
  `writeBatch` grava a saida, um lote novo no estoque de destino (copia do lote de origem, com `source*`)
  e a entrada desse lote, e se preciso o proprio estoque novo. Saida e entrada se apontam
  (`transferEntryId`/`transferExitId`); corrigir a saida corrige a entrada, excluir a saida desfaz tudo
  (recusado se o lote novo ja teve outros movimentos), e um lote com transferencias nao se exclui sozinho.
  Quando a entrada de uma transferencia de um estoque `european` para um `local` e criada, a Cloud Function
  `onSacramentTransferEntry` envia uma confirmacao ao `leaderEmail` da igreja (a do reembolso, senao a unica
  que o estoque de destino atende); ver [iceflu-donations.md](iceflu-donations.md), decisao 10.
  Movimentos com `workId` (id `work-{workId}` ou `work-{workId}-2`) sao escritos pela Cloud Function a partir do registro
  de trabalho; as regras recusam qualquer escrita de cliente neles, e a pagina nao exclui um lote ou
  estoque que os tenha. `createdBy` e sempre quem registrou e nao muda depois.

### members (socios da associacao)
Colecao unificada a partir das tres planilhas em `data/members/` (registro do cloud,
import compilado e certificados "Primo Lavoro"). Gerada por `scripts/members/build-members.mjs`
e carregada por `scripts/members/seed-members.mjs`. Doc id = Codice Fiscale quando existe;
senao `email-<hash>` ou `name-<hash>`.
- identidade: surname, firstName, fullName, fiscalCode, sex, birthDate (ISO), birthPlace, birthProvince, birthCountry
- contato: email, email2, phone, mobile
- residencia: address, postalCode, city, province, region, country
- associacao: memberCode, memberStatus, group, category, cardNumber, cardExpiry, referenceSeat, originSociety, profession, nationality, citizenship
- datas: registrationRequestDate, registrationDate, renewalDate, cancellationDate
- certificados: firstWorkDate (data do certificado "Primo Lavoro" mais antigo; o array de certificados nao e guardado pois so traz a data)
- proveniencia/merge: sources[] ({ file: `complete`|`importer`|`certificates`, code (id do registro na fonte), line (linha 1-based na planilha) }), needsReview (bool), reviewReasons (string[]), conflicts ({ campo: string[] }), superseeded ({ campo: string[] } com valores antigos rejeitados automaticamente ou na revisao manual), possibleDuplicateIds (string[]), reviewedBy?, reviewedAt?, createdAt, updatedAt
- Precedencia de merge: `ELENCO COMPLETO SOCI CLOUD.xlsx` e a fonte principal — seus valores vencem e o importer (`ImporterAnagrafichePF compilato.xlsx`) so preenche campos ausentes; excecao e a data de iscrizione (`registrationDate`), na qual o importer tem precedencia. Valores distintos dentro da mesma fonte resolvem pelo registro mais recente; os descartados ficam em `superseeded[campo]`. Certificados ("Primo Lavoro") casam por email somente quando o nome do sujeito tambem confere (emails de familia sao compartilhados), depois por nome. Registros que compartilham email mas tem nomes claramente diferentes ficam separados e ligados via `possibleDuplicateIds`, com `reviewReasons` incluindo `family-email` para revisao manual na UI admin.

### events/{eventId}
Eventos com inscricao. O funcionamento (etapas, emails, vagas, calculo do valor) esta em
[events.md](events.md). Fonte de verdade: `frontend/src/lib/events.ts`.
- id do documento = slug (unico e fixo)
- title: { pt, en, es, it }; slug; status: `draft` | `published` | `closed` | `archived`; kind: `single` | `multi`
- capacityMode: `total` | `rooms`; totalSlots; rooms: [{ id, name, capacity, pricePerPlace?, mealsIncluded?, linenIncluded? }].
  Desde 2026-12-14 cada tipo de quarto tem preco por vaga e por noite (substitui `lodgingNightRate`, exigido pelo
  formulario) e diz se inclui alimentacao e roupa de cama: `mealsNightRate` so se cobra nos tipos sem alimentacao
  (e de quem vem so as refeicoes), o extra de roupa de cama so se oferece nos tipos sem ela. Nomes unicos.
  `id` (desde 2026-12-25): o nome com que o tipo foi salvo pela primeira vez, ou um slug dele se tiver "/"; nao muda
  quando o tipo e renomeado. E o que as inscricoes guardam em `capacityBucket` e o id do documento em `capacity`. Num
  evento salvo antes, sem `id`, vale o nome, e o formulario o grava no proximo salvamento
- cautionDepositRate (0..1, padrao 0.30): a caucao e mostrada na pagina e nao e gravada na inscricao
- payment: { beneficiary, iban, swift, causale }
- works: [{ id, label{pt,en,es,it}, dateTime, category?: `cura|official` }]
- pricing: { lodgingNightRate, mealsNightRate, extraLinen, worksByCount: { anyone[], initiated[], iceflu[] },
  worksMode?: `byCount|byMembership`, membershipRates?: { italia: { cura, official }, foreign: { cura, official },
  visitor } }. Com `byMembership` (desde 2026-12-14, trabalhos da Stella Azzurra) cada trabalho escolhido custa a
  tarifa da sua `category` para o vinculo declarado na inscricao; o visitante paga `visitor` por qualquer trabalho
- resources?: { programUrl?, directionsUrl? }, cada um um link por lingua
- consentPolicy?: `standard` (padrao) | `noviceOnly`: quem precisa enviar o consentimento assinado
- checkInSuggested?, checkOutSuggested?; createdBy, createdAt, updatedAt

### events/{eventId}/registrations/{id}
Uma inscricao. Fonte de verdade: `frontend/src/lib/eventRegistrations.ts`.
- Escritos por quem se inscreve, enquanto `pending`: locale, firstName, lastName, email?, phone?, phoneCountryCode?,
  country, church, centerLeader, centerLeaderEmail, isInitiated, isIcefluMember, isNovice,
  attendanceMode (`lodging` | `meals` | `spiritual`), checkIn?, checkOut?, selectedWorks: string[], needsExtraLinen,
  membership?: `iceflu-italia` | `iceflu-foreign` | `none` (eventos `byMembership`; `isIcefluMember` segue a resposta),
  capacityBucket? (`total`, ou no modo `rooms` o `id` do tipo de quarto; pode ser trocado enquanto `pending` desde 2026-12-19),
  contribution: { nights, lodging, meals?, spiritualWorks, extras, total } (`meals` so no modo `rooms`; nos eventos
  por vagas totais a alimentacao fica dentro de `lodging`),
  identityDocument*/paymentProof*/consentDocument* (Name e Path; arquivos em `events/{eventId}/registrations/{id}/`)
- userId, eventId, submittedAt: fixos
- status: `pending` | `approved` | `under-review` | `payment-overdue` | `rejected` | `archived`.
  `pending`, `under-review` e `approved` ocupam vaga
- Decisao do dirigente, so pelo servidor (`leaderRespond`): leaderApproval: `approved` | `approved-interview` |
  `approved-psychologist` (nao mais oferecida) | `rejected`; leaderApprovalRespondedAt; interview: { required:
  `none|standard|psychologist`, status?: `awaiting|approved|rejected`, resolvedAt?, resolvedBy? };
  leaderComments: [{ text, at, forPerson? }], com `forPerson` nos textos sobre como fazer a entrevista, enviados a
  pessoa por email (desde 2026-12-25); os outros a pagina mostra so aos `eventadmin`. O resultado da entrevista muda tambem leaderApproval, para `approved` ou `rejected`
  (desde 2026-12-23)
- leaderReviewBlocked?: `self-nominated`, leaderReviewBlockedAt?: a pessoa indicou o proprio email como dirigente e
  nenhum link foi enviado. So pelo servidor; sai quando o endereco e corrigido ou um `eventadmin` confirma o envio
- paymentApproval?: `approved` | `rejected`, paymentApprovalRespondedAt?: pelo servidor (`paymentRespond`) ou por um `eventadmin`

### events/{eventId}/capacity/{bucket}
Vagas por contador: `total`, ou um por tipo de quarto (o `id` dele). Mantidos pela Cloud Function
`onRegistrationCapacityChange`; quem se inscreve so le. Uma inscricao `pending` recusada (pelo dirigente ou no
pagamento) nao ocupa vaga.
- capacity, reserved, available, updatedAt

## Indices compostos
Nenhum. As consultas usam um campo por vez (indice automatico) e a pagina ordena o resultado; por isso
`firebase.json` nao declara indices. A excecao e a fila de email, que filtra e ordena pelo mesmo `nextAttemptAt`.

## Regras
A verdade esta em `firestore.rules` e `storage.rules`, cobertas por [tests/rules](../tests/rules/README.md).
Principios:
- O que nao tem regra propria e recusado.
- "Logado" quer dizer com email confirmado (`isSignedIn()`).
- Os papeis vem de `users/{uid}`. So `superadmin` os muda; nenhum endereco de email da privilegios.
- `useradmin` nao vem com `admin`. `custodian` nao vem com nenhum outro papel.

| Colecao | Quem escreve | Quem le |
| --- | --- | --- |
| `users` | o dono (sem papeis nem aprovacao); `useradmin` aprova; `superadmin` muda papeis | o dono, `useradmin`, `admin` |
| `approvedSnapshots` | `useradmin` cria; ninguem altera | o dono, `useradmin` |
| `consents` | o dono cria; `useradmin` e `eventadmin` decidem | o dono, `useradmin`, `eventadmin` |
| `members` | `admin` | `admin`, e cada pessoa o registro com o seu email |
| `churches` | qualquer conta logada cria; `admin` edita e exclui | ver as regras |
| `churchManagers` | `admin` | `admin` e a propria conta |
| `trabalhos`, `icefluDonations` | gestores da igreja e `admin`; ver [work-records.md](work-records.md#permissions) e [iceflu-donations.md](iceflu-donations.md#permissions) | os mesmos |
| `sacrament*` | so `custodian`; os movimentos `work-*`, so o servidor | contas logadas |
| `events` | `eventadmin` | todos, se `published`; quem tem conta, se `closed`; `eventadmin`, sempre |
| `registrations` | o dono enquanto `pending`, com o evento `published`; `eventadmin` | o dono, `eventadmin` |
| `catalogs` | `admin` | contas logadas |
| `settings` | `useradmin` | `useradmin` |
| `mailQueue`, `mailEvents`, `mailThrottle` | so o servidor | so o servidor |

Uma escrita pode avaliar no maximo 1000 expressoes. Os trabalhos chegam perto desse limite: ver
[work-records.md](work-records.md), decisao 19, antes de acrescentar uma verificacao. As inscricoes
tambem: corrigir uma com todos os campos deixa livres cerca de 60 (medido em 2026-12-25).

## Esbocos sem codigo
Da primeira ideia do projeto. As regras existem, mas nenhuma pagina le ou grava estas colecoes
(remove-las e a tarefa 17 do [roadmap](roadmap.md)).
- `pessoas`: nome, apelido?, papeis (SKOS), igreja, bio, contatos, status
- `hinarios`: titulo, autor, descricao, temas; `hinos`: titulo, hinario, autor, tema, letra, fonte, midiUrl?
- `conceitos`: label, definition, scopeNote, broader, narrower, related
- `beverageBatches`: o antigo registro de lotes de bebida, substituido por `sacramentItems`
