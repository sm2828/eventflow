# EventFlow — Setup Guide

## Prerequisites

- Docker Desktop (Mac/Windows) or Docker Engine + Compose plugin (Linux)
- `openssl` for local secrets and `curl` for testing
- That's it — no Node.js needed locally

---

## Step 1 — Unzip and enter the project

```bash
unzip eventflow.zip
cd eventflow
```

---

## Step 2 — Create your .env file

```bash
sh scripts/init-env.sh
```

This generates independent secrets with private file permissions and preserves existing files. The API requires random keys of 32–256 URL-safe characters. Use `openssl rand -hex 32` for each additional key. Separate keys with commas and no spaces.

If you have existing data, follow [Upgrading an existing database](#upgrading-an-existing-database) before starting the new API.

---

## Step 3 — Build and start everything

```bash
docker compose up --build
```

This will:
1. Pull PostgreSQL and Redis images
2. Build the API, Worker, and Dashboard images (~2-3 minutes first time)
3. Run `prisma migrate deploy` to create the database schema
4. Start all 5 services

Leave this terminal running so you can watch the logs. Open a second terminal for the commands below.

---

## Step 4 — Confirm everything is healthy

Wait until you see `API server started` in the logs, then:

```bash
curl http://localhost:3000/health
```

Expected response:
```json
{"status":"ok","checks":{"database":"ok","redis":"ok"}}
```

If you see `"degraded"`, wait another 10 seconds and try again — PostgreSQL takes a moment on first boot.

---

## Step 5 — Send your first event

```bash
sh scripts/local-api.sh /events \
  -d '{"type":"user.signup","payload":{"email":"hello@example.com","userId":"usr_001"}}'
```

Expected response:
```json
{
  "id": "...",
  "jobId": "...",
  "status": "QUEUED",
  "message": "Event accepted and queued for processing."
}
```

---

## Step 6 — Open the Dashboard

→ **http://localhost:5173**

Enter the first API key in `.env`. You should see your event appear within a few seconds. It will cycle through `QUEUED → PROCESSING → SUCCESS`.

The dashboard auto-refreshes every 5 seconds.

---

## Step 7 — Send more test events (optional)

```bash
make test-events
```

---

## Step 8 — Check metrics

```bash
sh scripts/local-api.sh /events/metrics
```

---

## Useful commands

```bash
# View all logs
docker compose logs -f

# View only API logs
docker compose logs -f api

# View only worker logs
docker compose logs -f worker

# List recent events
sh scripts/local-api.sh '/events?pageSize=5'

# Retry a failed event (replace ID)
sh scripts/local-api.sh /events/REPLACE_ID/retry -X POST

# Stop everything
docker compose down

# Stop and wipe all data (full reset)
docker compose down -v
```

---

## Ports

| Service   | URL                        |
|-----------|----------------------------|
| Dashboard | http://localhost:5173       |
| API       | http://localhost:3000       |
| Health    | http://localhost:3000/health|
| PostgreSQL| Compose network only              |
| Redis     | Compose network only              |

---

## Credentials and deployment

- Each bearer token grants read and write access to its own stream, including metrics, replays and retries. Only the SHA-256 identifier is written to event records. Unowned legacy events remain private. The legacy `api_keys` table does not grant access.
- The dashboard holds the key in memory until sign-out or refresh. Never distribute a production key to demo visitors. Remove any old dashboard key from hosting settings, rebuild the dashboard and invalidate cached bundles.
- Configure `API_KEYS`, `DATABASE_URL`, and `REDIS_URL` privately on the API host. Use TLS for remote services. Set `CORS_ORIGINS` to exact dashboard origins, comma-separated without trailing slashes. Omit it for same-origin deployments. Set only the public HTTPS `VITE_API_URL` on a separately hosted dashboard.
- The Render blueprint uses the inline worker. Compose runs a separate worker. The API accepts 300 authenticated requests per minute per key per process by default. Adjust `REQUESTS_PER_MINUTE` as needed. Use an upstream limit for unauthenticated traffic and aggregate limits across replicas.
- To revoke a key, remove it from `API_KEYS` and restart every API instance. A new key starts an empty stream. The local helper and seed use the first configured key.

## Upgrading an existing database

1. Stop old API and worker writers and back up the database. Treat previously used tokens as disclosed. Replace them with independent random keys in your secret store. Rotate any exposed database or Redis passwords at the service and update the connection strings. Changing the Compose password alone does not change an existing Postgres role.
2. For a database created by the previous schema push workflow, use a trusted shell with Node.js and the correct `DATABASE_URL` exported. Run the following from the repository root. The comparison must report no differences. If it reports drift, reconcile it before marking the baseline. A fresh empty database needs only `npm run db:migrate`.

   ```sh
   npm ci
   npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --exit-code
   ```

3. Only for an existing matching schema without Prisma migration history, mark the baseline once. Then deploy the credential migration before restarting writers.

   ```sh
   npx prisma migrate resolve --applied 0_init
   npm run db:migrate
   ```

   For Compose with a private database, build the new API image and start Postgres and Redis alone. Replace `npx prisma` in these commands with `docker compose run --rm --no-deps api node_modules/.bin/prisma` and use `migrate deploy` for the last step.

4. The migration hashes existing values in `events.apiKeyId` and `api_keys.key` once. It preserves ownership. To transfer history after rotation, map the previous fingerprint to the new fingerprint only after verifying the owner. Both are `sha256:` followed by the lowercase SHA-256 hex digest of the exact token bytes. Use a parameterized update of `events.apiKeyId` restricted to that previous fingerprint. Never assign all historical events to a shared key. Protect backups and logs that may contain old secrets.

## Security tests

Run `npm run install:all` followed by `npm test`. Set `TEST_DATABASE_URL` to a dedicated, migrated PostgreSQL test database to include ownership tests. The tests substitute a queue stub and clean up their own generated events.

## What to build next

**Idempotency keys** — Deduplicate repeated submissions per stream. Use a short expiration and return the original response for matching retries.

### Medium priority (reliability improvements)

**5. Stalled job recovery**
If the worker crashes mid-job, the event stays `PROCESSING` forever. Add a startup check:
```typescript
// On worker boot, find events stuck in PROCESSING > 5 min and reset to QUEUED
await prisma.event.updateMany({
  where: { status: 'PROCESSING', updatedAt: { lt: new Date(Date.now() - 5 * 60_000) } },
  data: { status: 'QUEUED' }
});
```

**6. Webhook delivery**
The most natural next feature: after processing, `POST` the result to a customer-configured URL (like Stripe webhooks). You'd need:
- A `Destination` model (url, secret, eventTypes[])
- A `WebhookDelivery` model (status, attempts, responseCode)
- A second BullMQ queue: `webhook-deliveries`

**7. Schema validation per event type**
Before queuing, validate payloads against a JSON Schema:
```typescript
const schemas: Record<string, ZodSchema> = {
  'user.signup': z.object({ email: z.string().email(), userId: z.string() }),
  'order.created': z.object({ orderId: z.string(), amount: z.number() }),
};
```

**8. Observability**
- Add a `/metrics` endpoint exposing Prometheus format
- Key metrics: `events_ingested_total`, `events_processing_duration_ms`, `queue_depth`, `worker_errors_total`
- Ship structured logs to Datadog/Loki/CloudWatch

### Nice to have

**9. Scale workers horizontally**
```bash
docker compose up --scale worker=3
```
BullMQ handles distributed locking automatically — this already works, just try it.

**10. Event replay**
```bash
# Replay all FAILED events of a given type
POST /events/replay { "type": "payment.processed", "status": "FAILED" }
```

**11. CLI tool**
```bash
eventflow send user.signup --payload '{"email":"x@y.com"}'
eventflow status evt_abc123
eventflow replay --type order.created --since 2024-01-01
```

**12. BullMQ Board UI**
Add [bull-board](https://github.com/felixmosh/bull-board) for a built-in queue inspector — see job details, retry from the UI, inspect failures. Drop-in with ~10 lines:
```typescript
import { createBullBoard } from '@bull-board/api';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { ExpressAdapter } from '@bull-board/express';
const serverAdapter = new ExpressAdapter().setBasePath('/queues');
createBullBoard({ queues: [new BullMQAdapter(eventQueue)], serverAdapter });
app.use('/queues', serverAdapter.getRouter());
```

---

## How to Talk About This in Interviews

**30-second summary:**
> "It's a distributed event ingestion pipeline — similar to how Stripe webhooks or Segment work internally. Events come in through an authenticated REST API, get persisted to Postgres first so we never lose them, then queued in Redis via BullMQ. A separate worker service processes them with type-specific handlers and exponential backoff retries. Failed events get dead-lettered instead of silently dropped. A React dashboard shows live status across all events."

**Three design decisions worth highlighting:**

1. **Write-before-enqueue** — The event hits Postgres before the queue. If Redis has a hiccup between the write and the enqueue, a startup reconciliation job can find `QUEUED` events with no corresponding job and re-enqueue them. You never lose data.

2. **Processor registry pattern** — Adding support for a new event type is one function, zero changes to existing code. It's the Open/Closed principle applied to an event pipeline.

3. **Separate API and worker processes** — They scale independently. A traffic spike means you add API containers. A processing backlog means you add workers (`docker compose up --scale worker=5`). BullMQ's distributed locking ensures no double-processing.

**Common follow-up questions:**

- *"What happens if the worker crashes mid-job?"* → BullMQ detects stalled jobs (no heartbeat after 30s) and re-queues them automatically. We also track `attempts` in Postgres.
- *"How do you prevent duplicate events?"* → Idempotency keys (not yet built — a good answer is to describe how you'd add it).
- *"How would you scale this to 10k events/second?"* → Partition by event type into separate queues, run workers per partition, use Redis Cluster for queue HA, PgBouncer for DB connection pooling.
