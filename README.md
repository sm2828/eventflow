# EventFlow — Realtime Event Processing Platform

A production-style event ingestion and processing pipeline. Events come in through an authenticated REST API, get queued in Redis via BullMQ, are processed by workers with retry/backoff logic, and results are persisted to PostgreSQL. A React dashboard shows live event status.

```
POST /events  →  PostgreSQL  →  Redis Queue  →  Worker  →  PostgreSQL
                                                                ↓
                                                Dashboard polls /events
```

---

## Try the dashboard without a backend

With Node.js 22 and npm, run these commands from the project root.

```bash
npm --prefix dashboard ci
npm run dev:dashboard
```

Open [Demo Mode](http://localhost:5173/?demo=true). Events are simulated in the browser and require no API key. Stop Vite with Ctrl+C to free port 5173 before starting Docker Compose.

## Architecture

```
eventflow/
├── api/            Express API — ingestion, auth
│   └── src/
│       ├── config/         DB + Redis + Queue clients
│       ├── controllers/    Request handlers
│       ├── middleware/     Auth, error handling
│       ├── routes/         Route definitions
│       └── services/       Business logic (EventService)
├── worker/         BullMQ worker — processes queued jobs
│   └── src/
│       ├── config/         Redis + DB config
│       └── processors/     Event processor registry + handlers
├── dashboard/      Vite + React — event viewer
│   └── src/
│       ├── components/     UI components
│       ├── hooks/          Data fetching hooks with polling
│       └── lib/            API client
├── shared/         Shared TypeScript types + logger
├── prisma/         Database schema + migrations + seed
└── docker-compose.yml
```

Compose runs a separate worker. The [Render blueprint](render.yaml) runs the worker inside the API with `INLINE_WORKER=true`. See [deployment settings](SETUP.md#credentials-and-deployment) for keys, CORS and the dashboard API URL.

### Local Compose services

| Service   | Port | Description                          |
|-----------|------|--------------------------------------|
| API       | 3000 | Event ingestion + REST API           |
| Dashboard | 5173 | nginx serves React and proxies /api  |
| PostgreSQL| internal | Event storage                        |
| Redis     | internal | Job queue (BullMQ)                   |
| Worker    | —    | Background job processor             |

---

## How to Run This Project

### Prerequisites

- Docker + Docker Compose
- `openssl` and a POSIX shell for local secret generation
- Optional Make shortcuts use `make`. Install Python 3 for JSON formatting in `make up`, `health`, `test-event`, `list-events` and `metrics`.
- `curl` or any HTTP client for testing

### 1 — Configure a fresh installation

**Upgrading an existing database?** Follow the [upgrade guide](SETUP.md#upgrading-an-existing-database) first. Previously deployed credentials must be rotated.

From the project root, generate a private, git-ignored `.env` file.

```bash
sh scripts/init-env.sh
```

The script preserves an existing file. The example file documents the variables and deliberately leaves secrets empty. Each API key owns a separate event stream.

### 2 — Start all services

```bash
# With Make:
make up

# Without Make:
docker compose up --build -d
```

Choose one command above. The API runs Prisma migrations before listening. If the first health check fails, retry while services start or inspect `docker compose logs api`.

### 3 — Check the API, PostgreSQL and Redis

```bash
curl http://localhost:3000/health
# {"status":"ok","timestamp":"2026-01-01T00:00:00.000Z","checks":{"database":"ok","redis":"ok"}}
```

### 4 — Send your first event

```bash
sh scripts/local-api.sh /events \
  -d '{"type":"user.signup","payload":{"email":"test@example.com","userId":"usr_123"}}'
```

Response:
```json
{
  "id": "uuid-here",
  "jobId": "uuid-here",
  "status": "QUEUED",
  "message": "Event accepted and queued for processing."
}
```

HTTP 202 confirms queueing. To verify the worker, replace `EVENT_ID` with the returned `id` and look for `SUCCESS`. If it stays `QUEUED`, check `docker compose logs worker`.

```bash
sh scripts/local-api.sh /events/EVENT_ID
```

### 5 — Open the dashboard

→ http://localhost:5173

Enter the first key from `API_KEYS` in `.env`. Reloading signs you out. With live refresh enabled, events and metrics refresh every 5 seconds and charts every 30 seconds.

### 6 — Seed sample data (optional)

```bash
make seed
# Or: docker compose exec api api/node_modules/.bin/tsx prisma/seed.ts
```

Seeding adds sample records directly to PostgreSQL for the first key. Use the next step to exercise the queue and worker.

### 7 — Send a batch of test events

```bash
make test-events
```

### 8 — Check metrics

```bash
make metrics
# Or:
sh scripts/local-api.sh /events/metrics
```

### Useful commands

```bash
make logs            # All service logs
make logs-api        # API logs only
make logs-worker     # Worker logs only
make list-events     # Show latest 5 events
make down            # Stop services
make down-v          # Stop services + delete volumes
```

---

## API Reference

Every `/events` route requires the `Authorization: Bearer <api-key>` header. The local helper reads the first key from `API_KEYS` (exported environment first, then `.env`) and sends it in that header. Each API process allows 300 requests per minute per key by default. Health checks are public.

### POST /events

Send an uncompressed JSON body up to 1 MiB with `Content-Type: application/json`.

```bash
sh scripts/local-api.sh /events \
  -d '{
    "type": "order.created",
    "payload": {
      "orderId": "ord_abc",
      "amount": 99.99,
      "currency": "USD"
    }
  }'
```

**Validation rules:**
- `type`: required, alphanumeric + `.` `_` `:` `-`, max 128 chars
- `payload`: optional JSON object, defaults to `{}`, max 512 KiB when serialized as UTF-8
- `source`: optional string, max 64 chars

**Response 202:**
```json
{ "id": "...", "jobId": "...", "status": "QUEUED" }
```

### GET /events

List events newest first. Defaults are `page=1` and `pageSize=20` (maximum 100). Filter by exact `type` or by `status` (`QUEUED`, `PROCESSING`, `SUCCESS`, `FAILED`, `DEAD_LETTERED`).

```
GET /events?page=1&pageSize=20&status=FAILED&type=user.signup
```

### Other endpoints

| Method and path | Result |
|---|---|
| `GET /events/:id` | Event details and attempt logs |
| `GET /events/:id/timeline` | Processing stages and timestamps |
| `POST /events/:id/retry` | Requeues the same event if it is `FAILED` or `DEAD_LETTERED` |
| `POST /events/:id/replay` | Creates a new event with the original type and payload, linked by `replayOf` |
| `GET /events/:id/replays` | The selected event and its direct replays |
| `GET /events/metrics` | Counts by status and success percentage among successful, failed and dead-lettered events |
| `GET /events/charts?window=60` | Event volume and failures by minute over the last 5–1,440 minutes (default 60) |
| `GET /health` | HTTP 200 when PostgreSQL and Redis respond, 503 when degraded. Healthy results are cached for 30 seconds by default. |

---

## Event Processing

### Supported event types (type-specific processors)

| Type                | Behaviour                                        |
|---------------------|--------------------------------------------------|
| `user.signup`       | Requires a truthy email field, simulates welcome email         |
| `order.created`     | Simulates inventory update + fulfillment trigger |
| `payment.processed` | Simulates billing record update (5% failure chance per attempt)|
| `*` (any other)     | Generic processor — returns payload key names    |

### Adding a new processor

Add the handler and its entry to the existing registry in `worker/src/processors/registry.ts`. For inline workers, also update `api/src/processors/registry.ts`.

```typescript
const myProcessor: ProcessorFn = async (job) => {
  const start = Date.now();
  // your logic here
  return {
    success: true,
    processedAt: new Date().toISOString(),
    durationMs: Date.now() - start,
    output: { handled: true },
  };
};

const PROCESSORS: Record<string, ProcessorFn> = {
  "my.event.type": myProcessor,
  // ...
};
```

### Retry & backoff

Configured in `api/src/config/index.ts`:

```
attempts: 3
backoff: exponential, starting at 1s
→ Attempt 1: immediate
→ Attempt 2: 1s delay
→ Attempt 3: 2s delay
→ After 3 failures: status = DEAD_LETTERED
```

Dead-lettered events can be manually retried from the dashboard or via API.

---


## Run tests locally

From the project root with Node.js 22 and npm, run both suites separately.

```bash
npm run install:all
npm test
npm --prefix dashboard test
```

The API suite uses a queue stub. Its ownership test runs only when `TEST_DATABASE_URL` points to a dedicated, migrated PostgreSQL test database.
