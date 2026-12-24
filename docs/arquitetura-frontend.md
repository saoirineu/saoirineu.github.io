# Arquitetura do Frontend

## Visao geral

O frontend fica em `frontend/` e usa React 18, Vite, TypeScript, React Router, TanStack Query, Firebase Auth, Firestore e Tailwind CSS. A aplicacao e uma SPA publicada no GitHub Pages. Nao e mais uma PWA: `main.tsx` ainda remove os service workers e caches deixados pela versao antiga nos navegadores.

## Entradas principais

- `frontend/src/main.tsx`: monta React, Query Client, AuthProvider e Router.
- `frontend/src/App.tsx`: define o shell da aplicacao e as rotas.
- `frontend/src/providers/AuthProvider.tsx`: centraliza sessao e autenticacao.

## Paginas e quem as abre

| Rota | Pagina | Quem |
| --- | --- | --- |
| `/login` | `LoginPage` | todos |
| `/leader-review/:id`, `/payment-review/:id` | `LeaderReviewPage`, `PaymentReviewPage` | quem tem o link enviado por email |
| `/` | `DashboardPage` | contas logadas |
| `/profile` | `ProfilePage` | contas logadas |
| `/events/:slug` | `EventRegistrationPage` | contas logadas; inscreve-se quem tem o perfil ICEFLU aprovado |
| `/works`, `/donations` | `WorksPage`, `DonationsPage` | gestores de igreja e `admin` |
| `/sacrament` | `SacramentPage` | `custodian` (edita), `admin` e gestores (so leitura) |
| `/admin/members`, `/churches` | `MembersPage`, `ChurchesPage` | `admin` |
| `/admin/events`, `/admin/events/:slug/registrations` | `EventsAdminPage`, `EventRegistrationsAdminPage` | `eventadmin` |
| `/admin/users`, `/admin/registrations` | `AdminUsersPage`, `MembershipReviewPage` | `useradmin` |
| `/people`, `/hymnals` | prototipos | `superadmin` com o modo Dev ligado |

`superadmin` abre tudo; `admin` inclui `eventadmin`, mas nao `useradmin`. `/works`, `/donations` e `/sacrament`
abrem para qualquer conta e explicam a quem nao tem acesso para quem sao; as outras paginas restritas passam
por `RoleGate`. Isso so organiza a interface: quem protege os dados sao as regras do Firestore e do Storage.

## Responsabilidades por pasta

- `frontend/src/pages/`: telas de rota.
- `frontend/src/components/`: componentes reutilizaveis de interface.
- `frontend/src/lib/`: acesso ao Firebase e Firestore, tipos de dominio e normalizacao de dados.
- `frontend/src/providers/`: contexto e estado transversal. Alem da sessao: a lingua do site (`useSiteLocale`), os
  papeis da conta (`useSystemRole`), a igreja que ela gere (`useChurchManager`) e o acesso a trabalhos e doacoes
  (`useChurchRecordAccess`).
- `frontend/src/styles/`: entrada de estilos globais.

## Convencoes atuais

- Acesso ao Firestore deve ficar em `frontend/src/lib/`.
- Páginas devem orquestrar query, mutation e composicao visual; mapeamentos e trechos grandes de JSX devem ser extraidos para modulos vizinhos.
- Normalizacao de documentos e remocao de `undefined` devem reutilizar `frontend/src/lib/firestoreData.ts`.
- Ao gravar uma edicao com `updateDoc()`, passe os campos por `deleteEmptied()` (no mesmo arquivo): um campo presente mas `undefined` foi esvaziado no formulario e e apagado do documento; um campo ausente fica como estava. Por isso o formulario deve deixar de fora o que nao mostra. O perfil e diferente: veja `users` em [firestore-schema.md](firestore-schema.md).
- A interface existe em portugues, ingles, espanhol e italiano; cada pagina tem seu objeto de textos por lingua (`copy`). So as duas paginas de administracao de eventos estao apenas em portugues. O estilo segue Tailwind utilitario.
- Os dados sao lidos quando a pagina abre e depois de cada gravacao. Nada se atualiza sozinho quando outra pessoa grava.

## Areas que merecem cuidado

- O motor generico de eventos, descrito em [events.md](events.md) (`frontend/src/lib/events.ts`, `eventRegistrations.ts`, `leaderReview.ts`, `frontend/src/pages/events/`, `EventRegistrationPage.tsx`, `EventsAdminPage.tsx`, `LeaderReviewPage.tsx`) e uma area de evolucao ativa. (O codigo bespoke do Encontro Europeu foi retirado em junho/2026; o EE agora e a instancia `events/encontro-europeu-2026`.)
- A configuracao do Vite e so `frontend/vite.config.ts`. O build confere os tipos dela e grava o que gera em `node_modules/.tmp`. Nao deixe um `vite.config.js` ao lado: o Vite o leria antes do `.ts` (`src/viteConfig.test.ts` acusa isso).

## Validacao recomendada

1. Diagnosticos do editor nos arquivos tocados.
2. `cd frontend && npm run lint && npm run test && npm run build`
3. Separar avisos residuais de falhas reais.

## Estado atual da qualidade

- TypeScript estrito esta habilitado.
- O bundle principal ainda e relativamente grande por causa de dependencias de app e Firebase.
- Rotas ja usam lazy loading; quando necessario, prefira continuar quebrando codigo por rota ou dominio antes de relaxar avisos do build.