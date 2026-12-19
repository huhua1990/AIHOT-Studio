#!/usr/bin/env bash
set -euo pipefail

# Idempotently provision an isolated database and role for a single AIHOT scene.
# Usage: ./init-scene-db.sh <scene_id> <db_password> [pg_container] [pg_superuser]

SCENE_ID="${1:?usage: $0 <scene_id> <db_password> [pg_container] [pg_superuser]}"
DB_PASSWORD="${2:?usage: $0 <scene_id> <db_password> [pg_container] [pg_superuser]}"
PG_CONTAINER="${3:-aihot-shared-pg-postgres-1}"
PG_SUPERUSER="${4:-postgres}"

if [[ ! "$SCENE_ID" =~ ^[a-z0-9][a-z0-9-]*$ ]]; then
  echo "Invalid scene_id: $SCENE_ID (must match ^[a-z0-9][a-z0-9-]*$)" >&2
  exit 1
fi

DB_NAME="aihot_${SCENE_ID//-/_}"
DB_ROLE="aihot_${SCENE_ID//-/_}"
ESCAPED_PW="${DB_PASSWORD//\'/\'\'}"

docker exec -i "$PG_CONTAINER" psql -v ON_ERROR_STOP=1 -U "$PG_SUPERUSER" -d postgres <<SQL
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${DB_ROLE}') THEN
    CREATE ROLE ${DB_ROLE} WITH LOGIN PASSWORD '${ESCAPED_PW}';
  ELSE
    ALTER ROLE ${DB_ROLE} WITH LOGIN PASSWORD '${ESCAPED_PW}';
  END IF;
END
\$\$;
SQL

EXISTS=$(docker exec "$PG_CONTAINER" psql -tAc "SELECT 1 FROM pg_database WHERE datname='${DB_NAME}'" -U "$PG_SUPERUSER" -d postgres)
if [[ "$EXISTS" != "1" ]]; then
  docker exec "$PG_CONTAINER" psql -v ON_ERROR_STOP=1 -U "$PG_SUPERUSER" -d postgres -c "CREATE DATABASE ${DB_NAME} OWNER ${DB_ROLE};"
fi

docker exec "$PG_CONTAINER" psql -v ON_ERROR_STOP=1 -U "$PG_SUPERUSER" -d "$DB_NAME" \
  -c "GRANT ALL PRIVILEGES ON DATABASE ${DB_NAME} TO ${DB_ROLE};" \
  -c "ALTER SCHEMA public OWNER TO ${DB_ROLE};"

echo "Provisioned database '${DB_NAME}' and role '${DB_ROLE}'."
