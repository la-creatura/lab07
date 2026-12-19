#!/usr/bin/env bash
set -euo pipefail

CONTAINER="${MONGO_CONTAINER:-blog_lab07_mongo}"

echo "=== Ініціалізація БД 'blog_system' ==="
docker exec "$CONTAINER" mongosh --quiet /database/01_schema_and_indexes.js
docker exec "$CONTAINER" mongosh --quiet /database/02_seed_data.js
docker exec "$CONTAINER" mongosh --quiet /database/03_aggregations.js
echo "=== Готово ==="
