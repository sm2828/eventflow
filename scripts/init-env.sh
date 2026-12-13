#!/bin/sh
set -eu
umask 077
if [ -e .env ]; then
  echo "Keeping existing .env"
  exit 0
fi
postgres=$(openssl rand -hex 32)
redis=$(openssl rand -hex 32)
token=$(openssl rand -hex 32)
set -C
cat > .env <<ENV
POSTGRES_USER=eventflow
POSTGRES_DB=eventflow
POSTGRES_PASSWORD=$postgres
REDIS_PASSWORD=$redis
API_KEYS=$token
REQUESTS_PER_MINUTE=300
ENV
echo "Created private .env. Use its API_KEYS value in the local dashboard."
