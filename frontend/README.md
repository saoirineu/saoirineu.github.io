# Pod Frontend

SPA 100% client-side (GitHub Pages), usando React + Vite + TypeScript, Firebase Auth (Google / Email) e Firestore. Estilização com Tailwind.

## Requisitos
- Node 22 e npm (a versao usada na publicacao).
- Projeto Firebase configurado, com Auth, Firestore, Storage e as Cloud Functions de `functions/`.

## Configuração
1) Crie `.env.local` com base em `.env.example` (valores do Firebase; `VITE_BASE_PATH` fica `/`, porque o portal tem dominio proprio).
2) Instale dependências:
	- `npm install`

## GitHub Pages
O deploy usa GitHub Actions e injeta a configuração pública do Firebase por Repository Variables, não por arquivos versionados. Configure em `Settings > Secrets and variables > Actions > Variables`:

- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`
- `VITE_BASE_PATH`

Esses valores `VITE_*` entram no bundle estático do navegador; trate-os como configuração pública. Chaves privadas, service accounts, SMTP e tokens devem ficar fora de `VITE_*` e continuar em Firebase Secrets, GitHub Secrets ou arquivos locais ignorados.

## Scripts
- `npm run dev` – ambiente de desenvolvimento.
- `npm run build` – build de produção (inclui `tsc -b`).
- `npm run preview` – pré-visualização do build.
- `npm run lint` – checagem eslint.
- `npm run test` – testes dos modulos auxiliares (Vitest).

## Estrutura
- `src/` – app React (routes, pages, providers, lib/firebase, estilos Tailwind).
- `public/` – ícones e arquivos estáticos.
- `vite.config.ts` – base ajustável para GitHub Pages e rotas estáticas.

## Mais
- Estrutura, páginas e convenções: [docs/arquitetura-frontend.md](../docs/arquitetura-frontend.md).
- O que falta fazer: [docs/roadmap.md](../docs/roadmap.md).
