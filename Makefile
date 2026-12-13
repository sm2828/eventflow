.PHONY: init-env up down logs seed test-event test-events test-random health

# ── Infrastructure ────────────────────────────────────────────────────────────

init-env:
	@sh scripts/init-env.sh

up: init-env
	docker compose up --build -d
	@echo ""
	@echo "  ✓ EventFlow is starting up"
	@echo "  API:       http://localhost:3000"
	@echo "  Dashboard: http://localhost:5173"
	@echo ""
	@echo "  Waiting for services..."
	@sleep 5
	@$(MAKE) health

down:
	docker compose down

down-v:
	docker compose down -v

logs:
	docker compose logs -f

logs-api:
	docker compose logs -f api

logs-worker:
	docker compose logs -f worker

restart-worker:
	docker compose restart worker

# ── Database ──────────────────────────────────────────────────────────────────

migrate:
	docker compose exec api node_modules/.bin/prisma migrate deploy

seed:
	docker compose exec api api/node_modules/.bin/tsx prisma/seed.ts

studio:
	npx prisma studio

# ── Testing ───────────────────────────────────────────────────────────────────

health:
	@curl -sf http://localhost:3000/health | python3 -m json.tool || echo "API not ready yet"

test-event:
	@sh scripts/local-api.sh /events -d '{"type":"user.signup","payload":{"email":"test@example.com","userId":"usr_abc123"}}' | python3 -m json.tool

test-events:
	@set -e; for type in user.signup order.created payment.processed user.login order.shipped; do \
		sh scripts/local-api.sh /events -d "{\"type\":\"$$type\",\"payload\":{\"email\":\"test@example.com\"}}" > /dev/null; \
		echo "Sent: $$type"; \
	done

list-events:
	@sh scripts/local-api.sh '/events?pageSize=5' | python3 -m json.tool

metrics:
	@sh scripts/local-api.sh /events/metrics | python3 -m json.tool

test-random:
	@python3 scripts/random_test.py
