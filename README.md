# ClickRush — 60-Second Click Challenge

Full-stack web game: click as many times as you can in 60 seconds and race opponents up the leaderboard. The backend is a Go API (chi + PostgreSQL + JWT) that owns the game clock and anti-cheat rules; the frontend is a React SPA (Vite) themed around an arcade-counter visual identity with flip-digit countdowns. Leaderboards are public and refresh every 15 seconds — no websockets, by design.

## Tech stack

**Backend** — Go, `chi` router, `pgx` via `database/sql`, PostgreSQL, JWT (HS256) auth, bcrypt password hashing.
**Frontend** — React 18, Vite, `react-router-dom`, axios. No CSS framework — a hand-built design system (CSS variables, flip-digit animations, Anton + Space Grotesk).

## Layout

```
cmd/server/           Go API entrypoint, routing, CORS
internal/auth/        password hashing, JWT sign/verify, auth middleware
internal/db/          database/sql + pgx connection pool
internal/handlers/    auth, game, leaderboard, user handlers
internal/models/      User/Game structs, in-memory game session store
migrations/           SQL schema (users, games)
frontend/             React SPA (Vite), base URL from VITE_API_URL
```

## Running locally (clean clone)

### 1. Database

PostgreSQL up locally (the project uses a `clickrush` database; the examples below assume a `postgres` superuser). Then apply the schema:

```bash
psql "$DB_URL" -f migrations/000001_create_users_games.up.sql
```

If you need to undo: `psql "$DB_URL" -f migrations/000001_create_users_games.down.sql` (drops `games`, then `users`).

### 2. Backend

```bash
cp .env.example .env        # then edit .env
export DB_URL="postgres://postgres:postgres@localhost:5432/clickrush?sslmode=disable"
export JWT_SECRET="replace-with-a-long-random-secret"
export PORT=8080            # optional, defaults to 8080
go run ./cmd/server
```

Env vars the backend reads: `DB_URL` (Postgres URL, required), `JWT_SECRET` (required — signs/verifies session tokens), `PORT` (optional, default `8080`).

### 3. Frontend

```bash
cd frontend
npm install
cp .env.example .env        # optional; VITE_API_URL defaults to http://localhost:8080
npm run dev                 # serves http://localhost:5173
```

`VITE_API_URL` is the only frontend env var; it sets the API base URL and defaults to `http://localhost:8080` when unset.

Open http://localhost:5173 — sign up (auto-logged in), hit Start, click for 60 seconds.

> **CORS note:** the backend allowlist is currently `http://localhost:5173` (dev). When deploying, add the real frontend origin to `AllowedOrigins` in `cmd/server/main.go`.

## Database schema

```sql
users (id BIGSERIAL PK, username TEXT UNIQUE, email TEXT UNIQUE,
       password_hash TEXT, created_at TIMESTAMPTZ)

games (id BIGSERIAL PK, user_id BIGINT REFERENCES users ON DELETE CASCADE,
       clicks INT CHECK (clicks>=0), score INT CHECK (score>=0),
       game_mode TEXT DEFAULT 'classic',
       started_at TIMESTAMPTZ, ended_at TIMESTAMPTZ, created_at TIMESTAMPTZ)

Indexes: games(user_id), games(score DESC), games(created_at)
```

**Why leaderboards are derived, not stored.** There is no `leaderboard` table. Every read runs `SELECT u.id, u.username, MAX(g.score) FROM games g JOIN users u ... GROUP BY u.id, u.username ORDER BY MAX(g.score) DESC`. A stored/materialized leaderboard table would need a rewrite/trigger on every game insert to stay in sync — a classic source of drift bugs. Deriving it is always correct by construction, and with the `games(score DESC)` / `games(user_id)` indexes the query stays fast at this scale. Ranking windows (daily/weekly) are the same derivation filtered by `created_at`. This also keeps `games` append-only: no UPDATE path corrupts history.

## API reference

Every request/response is JSON. Errors are `{"error": "<message>"}` with an appropriate 4xx/5xx. Auth uses an `Authorization: Bearer <token>` header (JWT, 24h expiry).

| Method | Path | Auth | Request body | Response |
| --- | --- | --- | --- | --- |
| GET | `/health` | no | — | `{"status":"ok","db":"up"}` (503 + `{"status":"unavailable","db":"down"}` if DB unreachable) |
| POST | `/api/auth/signup` | no | `{"username","email","password"}` | 201 `{"id","username","email","created_at"}` (no token — see design decisions) |
| POST | `/api/auth/login` | no | `{"email","password"}` | 200 `{"token":"<jwt>"}` |
| GET | `/api/auth/me` | yes | — | `{"id","username","email","created_at"}` |
| POST | `/api/games/start` | yes | — | 201 `{"game_id":"<uuid>","started_at":"<rfc3339>"}` (server-owned start time) |
| POST | `/api/games/{gameID}/submit` | yes | `{"clicks": <int>}` | 201 `{"id","clicks","score","game_mode","started_at","ended_at"}` (422/400 on anti-cheat violations) |
| GET | `/api/leaderboard/global?limit=50` | no | — | 200 `[{"rank","user_id","username","best_score"}, ...]` |
| GET | `/api/leaderboard/daily?limit=50` | no | — | 200 same shape, games from today |
| GET | `/api/leaderboard/weekly?limit=50` | no | — | 200 same shape, games from this week |
| GET | `/api/users/me/history?limit=20&offset=0` | yes | — | 200 `{"games":[{"id","clicks","score","game_mode","started_at","ended_at"}],"total"}` |
| GET | `/api/users/me/rank` | yes | — | 200 `{"global_rank", "daily_rank", "weekly_rank"}` (`null` when the user has no games) |

`limit` is clamped to `[1, 100]` (leaderboard default 50, history default 20). Leaderboard order: `best_score DESC, user_id ASC` — sequential ranks 1..N, ties broken deterministically by `user_id`.

## Design decisions

Consolidated from the build; worth reading before changing anything.

- **Server-owned game clock.** `/api/games/start` returns a server-generated `started_at`; the client never supplies timing. The click count is the only client input, so a tampered client can't inflate its score by lying about the clock.
- **Anti-cheat: 58–65s elapsed window.** `submit` compares `ended_at - started_at` (both server clocks) and rejects anything outside 58–65s: ~5s slack absorbs network latency on either side, anything earlier means the game wasn't actually played for 60s, anything later is a stale/offline submission.
- **Click ceiling: 30 clicks/sec sustained.** Clicks beyond `30 × elapsed_seconds` are rejected. Sustained human rates top out around 10–12/s, so 30/s is generous while still catching scripting/bots.
- **In-memory session store.** `start` inserts no pending row — `started_at` is held in a mutex-guarded map keyed by a server UUID `game_id`. Tradeoffs: in-flight sessions don't survive a server restart, and the store isn't shared across instances. Fine for a single-instance project; production would persist a pending row (`games` columns are all `NOT NULL`, so a pending row would need dummy values).
- **Public leaderboards.** They're the landing view and expose only aggregates (username + best score). No login wall needed; the user's own history and rank stay JWT-protected.
- **No-enumeration login.** Unknown email vs wrong password return the identical `401 {"error":"invalid email or password"}` body, and an unknown email still runs a bcrypt compare against a fixed dummy hash so response timing doesn't leak account existence.
- **Signup then auto-login.** `POST /api/auth/signup` returns the user but no token; the client calls `login` immediately after a successful signup. Deliberate, so signup never silently produces an already-valid session for callers who don't expect one.
- **Refresh restarts the game.** The click count lives only in React state, so it can't be recovered after a reload. On refresh the in-progress session is abandoned client-side; the server-side session simply expires unsubmitted (no phantom rows).

## Bonus features

**Implemented:** engaging UI animations — arcade-counter visual identity: flip-digit countdown/scoreboard with hinge fold animation, color-coded timer (green → amber → red with pulse), medal rows, skeleton loading states, and a landing page with live top-3 preview. Also a dev perf harness (`frontend/scripts/perf-burst.mjs`) that profiled and fixed click-input jank.

**Not implemented (and why):**

- **Real-time websocket leaderboard updates** — replaced with 15s client-side polling of the same endpoints. Polling is simpler, works through proxies/CDNs without connection management, degrades gracefully (a fetch failure just shows the last data), and 15s freshness is fine for a game where a whole round takes 60s. Websockets would add server fan-out and reconnection complexity for no perceivable benefit here.
- **Multiple game modes** — the schema already carries `game_mode TEXT NOT NULL DEFAULT 'classic'` so modes can be added later without a migration; only the classic 60s mode is implemented.

## Known limitations

- In-memory game sessions **don't survive a server restart**; a restart in the middle of a round makes that round unsubmittable.
- **Single-instance only** — the session store isn't shared across horizontal replicas; a load-balanced deployment would require persisting sessions (see design decisions).
- Leaderboard polls refetch on an interval; wins by others appear within ~15s, not instantly.

## Build status

All steps complete: backend skeleton + migrations, auth, game endpoints (server-owned timing + anti-cheat), leaderboards + profile, frontend scaffold, frontend pages, polish (visual identity + perf), README + deploy prep. Verified with `go build ./... && go vet ./...`, `npm run lint && npm run build`, and an automated click-latency measurement (~1 frame per click).