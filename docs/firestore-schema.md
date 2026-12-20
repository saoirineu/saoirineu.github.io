# Firestore - Schema e Regras

> Este documento mistura colecoes **implementadas** (com codigo em `frontend/src/lib/`) e
> esbocos **planejados** (sem codigo ainda). Os nomes de colecao abaixo refletem o que o
> codigo realmente usa; secoes sem backing de codigo estao marcadas como `(planejado — sem
> codigo ainda)`. Fonte de verdade para campos: os tipos em `frontend/src/lib/`.
>
> **Implementadas:** `users`, `churches`, `beverageBatches`, `trabalhos`, `members`, `events`
> (+ subcolecoes `registrations`/`capacity`), `users/{uid}/consents`, `sacramentItems`,
> `sacramentStocks`, `sacramentTransactions`, `churchManagers`, `catalogs`, `icefluDonations`, `mailQueue`, `mailEvents`.
> **Planejadas:** `pessoas`, `hinarios`, `hinos`, `conceitos`.
> **Removidas:** `europeanGatheringRegistrations` e `europeanGatheringRooms` (cutover do Encontro
> Europeu para `events/encontro-europeu-2026`; código e regras retirados — junho/2026).

## Colecoes

### mailQueue (fila de envio de email — so Cloud Functions)
Todo email do portal passa por aqui (`deliverOrQueue()` em `functions/src/mailQueueRuntime.ts`);
detalhes em [email-delivery.md](email-delivery.md#the-mail-queue). Nenhum cliente le ou escreve.
- kind, to: string[], subject, text
- to: depois de uma entrega parcial, guarda so os destinatarios que ainda faltam
- deliveries: `{ to, via: 'mailjet' | 'relay', at }[]` — por qual rota cada destinatario recebeu (desde 2026-12-11; ver [email-delivery.md](email-delivery.md#which-route-each-recipient-gets))
- guard: condicao reavaliada antes de cada tentativa (`docField` path/field/oneOf, ou `emailUnverified` uid)
- status: `pending` | `sent` | `cancelled` | `failed`; closedReason?
- attempts, nextAttemptAt (so enquanto `pending`), expiresAt, lastError?, lastErrorAt?, sentAt?
- createdAt, updatedAt
- ids: `verification-{uid}` (um por conta), `{kind}-{eventId}` para gatilhos (idempotente), automatico nos demais

### mailEvents (relatos de entrega do Mailjet — so Cloud Functions)
Bounce, block, spam e unsub recebidos do Event API do Mailjet pela funcao `mailjetEvents`; detalhes em
[email-delivery.md](email-delivery.md#mailjets-delivery-reports). Nenhum cliente le ou escreve (regra padrao).
- event: `bounce` | `blocked` | `spam` | `unsub`; email; time (Timestamp)
- customId, queueId, kind: o email da fila a que o relato se refere (null se nao vinculado)
- messageGuid, error, errorRelatedTo, hardBounce, source
- resent: null | `relay` | `failed`; resendError?; receivedAt
- id: `{event}-{Message_GUID}` (um documento por relato, mesmo que o Mailjet repita o envio)

### users (perfil do auth)
- uid (igual ao auth)
- systemRole: `user` | `useradmin` | `eventadmin` | `custodian` | `admin` | `superadmin` (campo legado/primario para compatibilidade). `eventadmin` (Parte 2, Fase 1 — entregue) cria/gerencia eventos; `admin`/`superadmin` o herdam. Ver `events-eventadmin-design.md` §1.
- systemRoles: array de privilegios, ex.: `["useradmin", "custodian"]`; ausencia ou `["user"]` significa usuario comum
- consentimentos (Parte 2, planejado): subcolecao `users/{uid}/consents/{id}` — ver secao "Parte 2" abaixo
- approvalStatus: `needs-profile` | `pending` | `approved` | `needs-info`
- approvalSubmittedAt, approvalApprovedAt, approvalApprovedBy
- displayName, email, email2, preferredCommunicationEmail (`login` | `secondary`), phone, mobile, avatarUrl
- memberId: id do documento em `members` usado para preencher o perfil quando o e-mail de login coincide
- identidade Cloud32/socio: surname, firstName, fullName, fiscalCode (codice fiscale para italianos, numero do documento de identidade para os demais), idType (`passport` | `idCard` | `other`, so na variante nao italiana), idTypeOther (texto livre quando idType = `other`), sex (`M` | `F`), birthDate, birthPlace, birthPlaceCode, birthProvince, birthProvinceCode, birthCountry, birthCountryCode, citizenship, citizenshipCountryCodes, nationality, profession
- residencia Cloud32/socio: address, postalCode, city, province, state, region, country, countryCode
- associacao Cloud32/socio: memberCode, memberStatus, group, category, cardNumber, cardExpiry, referenceSeat, originSociety, registrationRequestDate, registrationDate, renewalDate, cancellationDate, hasParticipatedInSantoDaimeWork, firstWorkDate, firstWorkChurchId, firstWorkChurchName, identityDocumentPrimaryName, identityDocumentPrimaryPath, identityDocumentSecondaryName, identityDocumentSecondaryPath, membershipFeeAmount
- doutrina: isInitiated, initiationDate, initiationVenue, initiationChurchId, initiationChurchName, initiatorName, initiatedWith, isSponsor, sponsorChurchIds, sponsorChurchNames, currentChurchId, currentChurchName, originChurchName, doctrineRoles, observations
- legado: gender, genderSelfDescription ainda podem existir em documentos antigos, mas o formulario nao coleta mais esses campos e os remove no proximo salvamento do perfil.
- createdAt, updatedAt

### pessoas (planejado — sem codigo ainda)
- nome, apelido?
- papeis: string[] (taxonomia SKOS)
- igrejaRef: ref(igrejas)?
- bio, contatos
- status: ativo/inativo
- createdAt, updatedAt

### churches
- nome
- localizacao: { cidade, uf, pais?, coords? }
- category?: `iceflu` | `approaching` (em aproximacao a ICEFLU) | `other` (nao ICEFLU), desde 2026-12-11;
  decide a quota ICEFLU Brasil dos trabalhos. Igrejas gravadas antes nao tem o campo: a categoria vem da
  linhagem (vazia ou "ICEFLU" e `iceflu`, outra e `other`), em `churchCategory()` (`lib/icefluQuota.ts`) e
  `churchCategoryOf()` (rules). Criar: qualquer conta logada; editar e excluir: admins
- linhagem? (campo `lineage`: "ICEFLU" para `iceflu`; o nome livre da outra linha para `other`; ausente para `approaching`)
- leaderName?, leaderEmail?, churchEmail?
- centros ICEFLU Italia catalogados no frontend e persistidos quando possivel: Casa Regina della Pace, Stella Azzurra, Casa Maria delle Rose, Luce di Misericordia, Estrela d'Oriente, Leone Bianco, Céu do Panda
- responsaveis: ref[](pessoas)
- contatos
- createdAt, updatedAt

### hinarios (planejado — sem codigo ainda)
- titulo
- autorRef: ref(pessoas)
- descricao
- temas: string[] (SKOS)
- createdAt, updatedAt

### hinos (planejado — sem codigo ainda)
- titulo
- hinarioRef: ref(hinarios)
- autorRef: ref(pessoas)
- tema: string[] (SKOS)
- letra, fonte, midiUrl?
- createdAt, updatedAt

### beverageBatches
- loteId (ex.: ano-localidade-seq)
- ano, localidade
- grau, concentracao
- insumos: { rainhaVariedade, jagubeVariedade, agua? }
- quantidade, recipiente, armazenamento, condicoesArmazenamento
- responsaveis: ref[](pessoas)
- destinoUso: ref[](igrejas) ou texto
- analiseSensorial: { cor, viscosidade, gosto, cheiro }
- analiseQuimica: { campos livres }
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

### conceitos (planejado — sem codigo ainda; opcional, espelho SKOS/OWL)
- id (URI ou slug)
- label, definition, scopeNote, broader, narrower, related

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

### europeanGatheringRegistrations / europeanGatheringRooms (removidas)
> **Retiradas (junho/2026).** O Encontro Europeu virou a primeira instância de `events`
> (`events/encontro-europeu-2026` + subcoleções `registrations`/`capacity`). As coleções
> bespoke `europeanGatheringRegistrations` e `europeanGatheringRooms`, a página admin dedicada,
> o gatilho de e-mail e as regras correspondentes foram removidos. Inscrições e capacidade agora
> vivem inteiramente sob `events/{eventId}`.

## Indices compostos sugeridos
- pessoas: papeis+status; igrejaRef+status
- churches: localizacao.cidade+localizacao.uf
- hinarios: autorRef; temas
- hinos: hinarioRef; autorRef; tema+hinarioRef
- beverageBatches: ano+localidade; grau+ano; responsaveis
- trabalhos: churchId (igualdade simples, indice automatico; a ordenacao por data e feita no cliente)
- events/{eventId}/registrations: status+submittedAt; attendanceMode+submittedAt
- members: needsReview+fullName; memberStatus+fullName (listagem e filtros admin)

## Regras (esboco)
- Leitura: `allow read: if true;` (ou restrita a auth conforme politicas de privacidade).
- Escrita geral: `allow create, update: if request.auth != null;` mais validacao de campos/tipos.
- trabalhos: leitura/escrita por admins ou por gestores da igreja do registro (`managesChurch`); gestores so
  gravam `pre-approved` (editar um registro revisado o devolve a `pre-approved`) e so excluem pre-aprovados;
  o lote precisa pertencer a um estoque vinculado a igreja. Nao ha leitura publica (valores e uso de Daime).
- beverageBatches: escrita apenas para responsaveis ou admins (claim).
- users: cada uid edita apenas seu perfil; leitura publica opcional.
- members: escrita apenas para admins; leitura para admins ou para o usuario autenticado cujo e-mail do token coincide com `email`/`email2` do documento (prefill do perfil; dados pessoais sensiveis).
- `users.systemRole`/`users.systemRoles` deve ser alterado apenas por superadmin; `useradmin` aprova usuarios (`approvalStatus`) mas nao concede privilegios. `renato.fabbri@gmail.com` atua como bootstrap superadmin.
- Storage (se usar): uploads apenas autenticados; path por uid ou por colecao; validar tipo/tamanho.

## Notas de modelagem
- Campos que referenciam taxonomias (papel, temas) devem usar labels/ids SKOS para alinhar UI/tooltips.
- `trabalhos` segue a especificacao de 2026-09-10: data, luogo, tipo de trabalho, innario, participantes (total/membros ICEFLU, que eram fardados ate a reuniao de 2026-10-20), Daime (lote do estoque da igreja + quantidade), contributi raccolti e quota ICEFLU Brasile. A reuniao de 2026-10-20 acrescentou o custo da estrutura, as contribuicoes liquidas, a quota calculada (cotas em `catalogs/icefluQuota`) e o calendario oficial. As notas de 2026-12-11 fizeram as cotas dependerem da categoria da igreja (`churches.category`).
- Perfil do usuario cobre fardado? (bool), data e quem fardou (ref), igreja de fardamento e vinculos.
- Inscricoes de eventos vivem em `events/{eventId}/registrations` (anexos no Firebase Storage, path administrativo guardado); `events/{eventId}/capacity/{bucket}` eh o agregado publico de vagas.
- Ha privilegios administrativos cumulativos no app: `useradmin` aprova usuarios, `custodian` gerencia Sacramento, `eventadmin` cria/gerencia eventos, `admin` visualiza dados operacionais (e herda `eventadmin`), enquanto `superadmin` tambem gerencia privilegios de usuarios.
- Parte 1 (entregue) do encontro europeu: o formulario publico nao coleta mais `roomNumber`; mostra um agregado de "vagas de participacao" (soma de `europeanGatheringRooms`). A caucao (caution deposit) e derivada (30% do total) e exibida na UI, **nao** e armazenada em `contribution` (a regra de criacao fixa `contribution` em `{nights, lodging, spiritualWorks, extras, total}`). Trabalhos atuais: sex 25, sab 26, seg 28, qua 30 de setembro, 19:00.

## Parte 2 — planejado (ver `events-eventadmin-design.md`)

Ordem: `eventadmin` -> ledger de consentimento -> decisoes do dirigente -> eventos genericos.
Fase 1 (`eventadmin`) **entregue**; o restante ainda **nao existe** (verdade de projeto a implementar).

### Papel `eventadmin` (§1) — entregue
- `SystemRole` privilegiado, paralelo a `useradmin`/`custodian`. Cria/gerencia eventos;
  `admin`/`superadmin` herdam (`hasRequiredRole`/`isEventAdmin`).
- Regras: `isEventAdmin() = isAdmin() || hasStoredRole('eventadmin')`; `eventadmin` consta nas
  allow-lists `hasValidUserSystemRole`/`hasValidUserSystemRoles` (cap de tamanho = 6).
- Atribuicao na UI admin de usuarios (somente superadmin altera privilegios).

### `users/{uid}/consents/{id}` — ledger de consentimento informado (item A, §3) — Fase 2 entregue
- status: `pending` | `approved` | `rejected`
- uploadedAt, approvedAt?, approvedBy?, documentName, documentPath, eventId?
- Regra de validade: consentimento e exigido na inscricao quando nao ha consentimento `approved`
  ou o ultimo `approvedAt` tem mais de 12 meses (`consentRequired`, `CONSENT_VALIDITY_MONTHS = 12`;
  exatamente 12 meses ainda vale). Anchor de envelhecimento: o `approvedAt` mais recente `approved`.
- Maioridade: o formulario (adultos ou menores) e escolhido pelo `birthDate` do perfil
  (`consentFormVariant`, `CONSENT_MAJORITY_AGE = 18`); um consentimento enviado antes dos 18 anos
  deixa de valer no 18º aniversario (`consentValidUntil`). Derivado de `uploadedAt` + `birthDate`,
  sem campo novo no documento.
- Regras: dono cria `pending` (payload validado, `uploadedAt == request.time`); transicao para
  `approved`/`rejected` apenas por `isUserAdmin()`/`isEventAdmin()` (o fluxo do dirigente da Fase 3
  e server-side via callable). Leitura: dono/admin/eventadmin.
- Storage: o arquivo do consentimento fica em `events/{eventId}/registrations/{id}/consentDocument-*`
  (path da inscricao); o ledger apenas referencia esse `documentPath`/`documentName`.
- Pendente da Fase 3: aprovacao terminal do dirigente carimba o consentimento como `approved`.
  Ate la, `consentRequired` retorna `true` para todos (nenhum consentimento aprovado ainda).

### `events/{eventId}` — eventos genericos (item C, §2) — Fase 4a: doc + regras entregues
- **Doc id = slug** (Firestore garante unicidade). Lib `events.ts`: tipos, `slugify`,
  `validateEventInput`, CRUD. Regras: `read` se `isEventAdmin()` ou `status=='published'`;
  `write` se `isEventAdmin()`. Subcolecoes `registrations`/`capacity` ficam para a Fase 4c.
- title: { pt, en, es, it }; slug; status: `draft|published|closed|archived`; kind: `single|multi`
- capacityMode: `total|rooms`; totalSlots; rooms: [{ name, capacity, pricePerPlace?, mealsIncluded?, linenIncluded? }].
  Desde 2026-12-14 cada tipo de quarto tem preco por vaga e por noite (substitui `lodgingNightRate`, exigido pelo
  formulario) e diz se inclui alimentacao e roupa de cama: `mealsNightRate` so se cobra nos tipos sem alimentacao
  (e de quem vem so as refeicoes), o extra de roupa de cama so se oferece nos tipos sem ela. Nomes unicos (cada
  tipo e um bucket de `capacity`)
- cautionDepositRate (0..1, default 0.30); payment: { beneficiary, iban, swift, causale }
- works: [{ id, label{pt,en,es,it}, dateTime, category?: `cura|official` }]; pricing: { lodgingNightRate, mealsNightRate,
  extraLinen, worksByCount: { anyone[], initiated[], iceflu[] }, worksMode?: `byCount|byMembership`,
  membershipRates?: { italia: { cura, official }, foreign: { cura, official }, visitor } }. Com `byMembership`
  (desde 2026-12-14, trabalhos da Stella Azzurra) cada trabalho escolhido custa a tarifa da sua `category` para o
  vinculo declarado na inscricao; o visitante paga `visitor` por qualquer trabalho
- checkInSuggested, checkOutSuggested, registrationOpensAt, registrationClosesAt; createdBy
- Subcolecoes (Fase 4c.2 — regras + CRUD entregues; falta o renderer 4c.3):
  - `events/{eventId}/registrations/{regId}`: mesmos campos de `europeanGatheringRegistrations`
    hoje + `eventId` + `capacityBucket` (no modo `rooms`, o tipo de quarto escolhido; o dono pode troca-lo
    enquanto `pending` desde 2026-12-19) + `membership?`: `iceflu-italia|iceflu-foreign|none` (eventos `byMembership`;
    `isIcefluMember` segue a resposta). `contribution.meals?` (so no modo `rooms`): a alimentacao, que nos eventos
    por vagas totais continua dentro de `lodging`. Regra: dono enquanto `pending` + eventadmin.
  - `events/{eventId}/capacity/{bucket}`: espelha `europeanGatheringRooms`
    (`capacity/reserved/available/updatedAt`); `capacityMode:'total'` usa bucket `total`, `rooms`
    usa um bucket por quarto. Leitura publica; escrita com invariante (ver hardening em
    `events-eventadmin-design.md` §7.3).
- Regras: `events/{id}` read se `published` ou `isEventAdmin()`, write se `isEventAdmin()`;
  registrations como hoje (dono cria/edita enquanto `pending`, admin gerencia); capacity
  transacional validado contra o doc do evento.
- Migracao (strangler): `events/encontro-europeu-2026` seedado das constantes atuais; pagina
  EG migra por ultimo. Encontro Europeu vira a primeira instancia de `events`.

### Decisao do dirigente em duas fases (item B, §4) — Fase 3 entregue
- `leaderApproval`: `approved` | `approved-interview` | `approved-psychologist` | `rejected`
  (as duas de entrevista nao sao terminais).
- `interview` (no doc da inscricao): { required: `none|standard|psychologist`,
  status: `awaiting|approved|rejected`, resolvedAt?, resolvedBy? }. Gravado server-side pela
  callable `leaderRespond` (Admin SDK — sem regra de cliente nova).
- Fase 2: a igreja de referencia envia `interviewOutcome` (`approved|rejected`) na mesma pagina
  tokenizada quando `interview.status == 'awaiting'`. O `eventadmin` ve o badge
  "Aguardando entrevista/psicólogo" no admin.
- Aprovacao terminal (direta `approved` ou fase 2 `approved`) carimba o consentimento do usuario
  (`users/{uid}/consents` com `eventId == registrationId`) como `approved` — fecha o
  comportamento interino da Fase 2.
