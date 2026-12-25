<div align="center">
  <img src="./public/icon-512.png" width="84" height="84" alt="KanbAi logo" />
  <h1>KanbAi</h1>
  <p><strong>Your day in one list, your projects on boards, and an agent that keeps both current.</strong></p>
  <p><sub><strong>Self-hosted</strong> · open source (MIT) · Docker-ready · Next.js + Prisma</sub></p>
</div>

---

You open **Today** and see what is overdue, what is due, what is coming, and
what you wrote down but haven't placed yet. Tasks and board tickets share that
list, with one checkbox each. Projects live on Kanban **Boards**, and **Plan**
puts everything that has a day on a calendar. An **AI agent** (Hermes, Claude
Code, Codex, …) works with KanbAi over a plain REST API: it reads your day, adds
what you dictate, moves tickets and marks them done. Everything it does is
listed under its name. Agents call KanbAi; KanbAi never calls them back.

## The four surfaces

- **Today:** the page for the morning. Quick-add understands dates, priority and boards in English and Hebrew (`Call the bank tomorrow
  !high #Personal`, `לקבוע תור לרופא מחר`), with server-side Whisper dictation.
  Sections: Overdue · Today · Tomorrow · This week · Later · Inbox · Done today.
  Tickets with a due date show up here on their own, and a task becomes a board
  ticket from its menu.
- **Plan:** a month and a week view. Drag tasks and tickets onto a day, and show
  your own calendar (any iCal link) underneath.
- **Boards:** one per project. Columns have semantic stages
  (Ideas / Backlog / In Work / Done), sub-states and WIP limits. Tickets have
  labels, priorities, due dates, subtasks and comments. There is a week view, and
  a board can have a public read-only link.
- **Agents:** paste one brief into your agent's chat and it connects itself.
  `GET /api/v1/today` gives the whole day in one call; `POST /tickets`,
  `/move {"stage":"done"}` and `/comments` do the rest. There are no webhooks or
  signing secrets. An activity feed shows every agent action, and its changes can
  be taken back: a snapshot before each session, a 30-day trash, and boards that
  are archived instead of deleted.

## Features

- Quick-add in plain English or Hebrew, undo on every completion and deletion,
  and a list that rolls over at midnight without a reload
- **Works offline** as an installed app: Today opens from the device with what
  was last loaded; completing, adding, rescheduling and deleting are queued
  locally and synced in order when the connection returns (idempotent, so a
  retry never duplicates). A small pill shows offline / syncing / synced
- Drag-and-drop Kanban with optimistic updates (dnd-kit), keyboard & touch support
- Agent API (`/api/v1`) with scoped **Bearer keys**, stored as hashes
- `GET /api/v1/today` returns the whole day (overdue / today / tomorrow /
  upcoming, note inbox, done today) in the workspace timezone
- Forgiving writes: address columns by name or stage, labels by name, dates as
  `YYYY-MM-DD`; every agent action lands in the activity feed and is undoable
- Human-or-agent assignees, labels, priorities, due dates, comments, activity log
- Black and white with one vermilion accent, in light and dark, with paper-craft
  illustrations
- **Public, read-only board links** to share progress without a login
- Per-board ticket **#numbers**, WIP limits, custom columns
- SQLite for zero-config local dev; swap to Postgres for production

## Tech stack

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS v4 · Prisma 6 +
SQLite · dnd-kit · Zod · lucide-react.

## Getting started

> **Prereqs:** Node 20+ and npm.
>
> **Note:** avoid cloning into a cloud-synced folder (iCloud Drive, Dropbox).
> Background sync can corrupt `node_modules`.

```bash
git clone git@github.com:ilanKushnir/kanbai.git
cd kanbai

npm install
cp .env.example .env            # then edit if you like

npx prisma migrate dev          # create the SQLite db + schema
npm run db:seed                 # demo workspace, boards, notes, + a Hermes agent

npm run dev                     # http://localhost:3000
```

The seed prints a **Hermes API key** once. Copy it to try the agent API:

```bash
curl http://localhost:3000/api/v1/me -H "Authorization: Bearer <key>"
```

You land on **Today** on every device.

## Self-host with Docker

The image bundles everything and keeps SQLite on a named volume, so your data
survives restarts and rebuilds. You don't need an external database.

```bash
# 1. Set a strong key pepper in docker-compose.yml (or an .env):
#    openssl rand -hex 32   →   KANBAI_KEY_PEPPER
# 2. Build & run:
docker compose up -d --build
# 3. Open http://<host>:3000
```

To load the demo data (boards, notes, a Hermes agent) on first boot, set
`KANBAI_SEED=true` in `docker-compose.yml` for the first `up`, then set it back
to `false`. The container runs `prisma migrate deploy` automatically on every
start, so upgrades just need a rebuilt image.

**Prebuilt image:** on every push to `main` a GitHub Action runs the tests, starts
the image to check it, and publishes `ghcr.io/ilankushnir/kanbai:latest`. To skip local builds, swap `build: .` in
`docker-compose.yml` for `image: ghcr.io/ilankushnir/kanbai:latest` and run
`docker compose pull && docker compose up -d`.

Settings, as environment variables (local development reads them from `.env`,
see [`.env.example`](.env.example)):

| Variable | What it does |
| --- | --- |
| `DATABASE_URL` | Where the SQLite file lives. In the image: `file:/app/data/kanbai.db` |
| `KANBAI_KEY_PEPPER` | Long random secret mixed into the API key hashes. Changing it disconnects every agent |
| `NEXT_PUBLIC_APP_URL` | The app's public address, shown to agents |
| `KANBAI_AGENT_URL` | Optional. A LAN address for agents, to skip a CDN's bot filters |
| `KANBAI_TZ` | Optional. The time zone that decides what "today" is. Default `Asia/Jerusalem` |
| `KANBAI_WHISPER_ENDPOINT` | Optional. Transcription URL of a self-hosted Whisper, for dictation |
| `KANBAI_WHISPER_API_KEY` | Optional. Its key, if it needs one |
| `KANBAI_SEED` | Optional. `true` loads the demo data when the container starts |

Want a quick, no-Compose run:

```bash
docker build -t kanbai .
docker run -d -p 3000:3000 \
  -e DATABASE_URL="file:/app/data/kanbai.db" \
  -e KANBAI_KEY_PEPPER="$(openssl rand -hex 32)" \
  -v kanbai-data:/app/data \
  --name kanbai kanbai
```

**Prefer Postgres?** Set `provider = "postgresql"` in
[`prisma/schema.prisma`](prisma/schema.prisma), point `DATABASE_URL` at your
Postgres service, add it to `docker-compose.yml`, and re-run migrations.

## Accounts, roles & access

Sessions live in the database and passwords are hashed with scrypt. There is no
external auth service. Ten wrong passwords in 15 minutes pause sign-in for that
person and address.

- **First run is open:** the very first account created at `/signup` becomes the
  **instance (system) admin** and owns a global control panel at **`/admin`**
  (every workspace, user, board). After that, **sign-up is invite-only**.
- **Accounts = workspaces.** Within one: **owner → admin → member**.
- **Invites** (Members → Invite) come in two kinds: *join this workspace* (as a
  member or admin) or *create their own account* (a separate workspace they own).
  Invite links work for 14 days and can be revoked.
- **Per-board access:** members only see the boards you grant them (view or edit);
  owners/admins see all boards in their workspace. Agent management is owner/admin
  only.
- **System admin** can disable users, grant/revoke instance admin, and delete
  workspaces from `/admin`.

The seed creates a demo system admin, **`you@kanbai.app` / `kanbai1234`** (printed
when you run `npm run db:seed`). For a fresh production deploy, skip the seed and
just open the app; you'll be sent to `/signup` to create your admin account.

## Connecting an agent

1. Go to **Agents → Add agent** and copy the **connect brief**.
2. Paste it into your agent's chat. It holds a one-time code (not the key), so
   it is safe in any chat: the agent trades it at `POST /api/v1/connect` for its
   own key, stores it, and installs the skill from `/api/v1/skill.md`
   (Hermes: `hermes skills install <url>`).
3. The Agents page flips to **Connected**. Done. Running KanbAi behind a CDN?
   Set `KANBAI_AGENT_URL` to a LAN origin so agents skip its bot filters.

Full spec and a daily playbook: **[docs/AGENT_PROTOCOL.md](./docs/AGENT_PROTOCOL.md)**.

The core loop:

```
morning   → GET  /api/v1/today                     overdue / today / tomorrow / inbox
dictate   → POST /api/v1/tickets {"boardId","title","column":"Backlog","dueDate":"2026-10-20"}
done      → POST /api/v1/tickets/{id}/done
capture   → POST /api/v1/notes {"body":"…"}  …later  POST /api/v1/notes/{id}/promote
```

## Security model

- API keys are random, prefixed (`kbai_live_…`), and stored only as a **salted
  SHA-256 hash**. The plaintext is shown once.
- Keys are **scoped**; calls without the needed scope get `403`. An agent with
  an owner reaches that person's boards and notes, and only that person can get
  its key.
- Every resource is workspace-scoped; cross-workspace access returns `404`.
- Agents never hard-delete: boards archive, tickets/notes go to a 30-day trash,
  and the first agent write of a session takes a restorable snapshot.

## Scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run build` / `start` | Production build / serve |
| `npm test` / `npm run lint` | Tests (on a throwaway database) and lint |
| `npm run db:migrate` | Create/apply a migration |
| `npm run db:seed` | Seed demo data (prints a Hermes key) |
| `npm run db:studio` | Open Prisma Studio |
| `npm run db:reset` | Reset the database |

## Project structure

```
prisma/                 schema, migrations, seed
src/
  app/
    (app)/              app shell + today / plan / boards / agents / settings pages
    api/                internal API (UI) + /api/v1 (agents)
  components/           brand, ui primitives, today, plan, board, agents, settings
  lib/
    services/           tickets, notes, boards, agenda, activity-feed (shared business logic)
    crypto.ts           API-key hashing
    tz.ts               workspace-timezone calendar helpers
docs/AGENT_PROTOCOL.md  the agent integration spec + daily playbook
```

## Roadmap

Board templates · agent-proposed due dates · realtime
board updates (SSE) · object storage for attachments · Postgres deploy guide.

## License

MIT, see [LICENSE](./LICENSE).

---

<div align="center"><sub>powered by KWS</sub></div>
