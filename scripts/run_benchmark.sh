#!/usr/bin/env bash
set -euo pipefail

CONTAINER="${MONGO_CONTAINER:-blog_lab07_mongo}"
API_URL="${API_URL:-http://localhost:3000}"
OUT_FILE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/docs/benchmark_results.txt"

{
  echo "=== BENCHMARK: MongoDB blog_system (20 000 тестових постів) ==="
  docker exec -i "$CONTAINER" mongosh --quiet blog_system <<'EOF'
db.posts_bench.drop();
const tags = ["mongodb", "nodejs", "docker", "react", "typescript", "postgresql", "caching", "security"];
const cats = ["Веброзробка", "Бази даних", "DevOps", "AI", "Безпека"];
const total = 20000;
const batch = 5000;

for (let i = 0; i < total; i += batch) {
  const docs = [];
  for (let j = 0; j < batch; j++) {
    const id = i + j + 1;
    docs.push({
      title: `Bench Post ${id}`,
      category_name: cats[id % cats.length],
      status: id % 10 === 0 ? "draft" : "published",
      tags: [tags[id % tags.length], tags[(id + 2) % tags.length]],
      views: Int32(id % 5000),
      created_at: new Date(Date.now() - (id % 365) * 86400000)
    });
  }
  db.posts_bench.insertMany(docs);
}

function show(name, cursor) {
  const e = cursor.explain("executionStats");
  print(`${name}: ${e.executionStats.executionTimeMillis} ms | docsExamined=${e.executionStats.totalDocsExamined} | keysExamined=${e.executionStats.totalKeysExamined} | returned=${e.executionStats.nReturned} | stage=${e.queryPlanner.winningPlan.stage}`);
}

print("\n-- ДО індексів (COLLSCAN) --");
show("Q1 category+status+sort(created_at)", db.posts_bench.find({ category_name: "Бази даних", status: "published" }).sort({ created_at: -1 }).limit(20));
show("Q2 multi-tag $all", db.posts_bench.find({ tags: { $all: ["mongodb", "docker"] } }).limit(50));

db.posts_bench.createIndex({ category_name: 1, status: 1, created_at: -1 }, { name: "idx_b_cat_st_dt" });
db.posts_bench.createIndex({ tags: 1 }, { name: "idx_b_tags" });

print("\n-- ПІСЛЯ індексів (IXSCAN) --");
show("Q1 category+status+sort(created_at)", db.posts_bench.find({ category_name: "Бази даних", status: "published" }).sort({ created_at: -1 }).limit(20));
show("Q2 multi-tag $all", db.posts_bench.find({ tags: { $all: ["mongodb", "docker"] } }).limit(50));

db.posts_bench.drop();
EOF

  echo ""
  echo "=== BENCHMARK: HTTP API Cache (MISS vs HIT) ==="
  curl -s -X POST "$API_URL/api/cache/clear" > /dev/null
  echo -n "GET /api/analytics (MISS): "
  curl -s -o /dev/null -D - -w "time=%{time_total}s\n" "$API_URL/api/analytics" | grep -iE '^(x-cache|time=)' | tr '\r\n' ' '
  echo ""
  echo -n "GET /api/analytics (HIT):  "
  curl -s -o /dev/null -D - -w "time=%{time_total}s\n" "$API_URL/api/analytics" | grep -iE '^(x-cache|time=)' | tr '\r\n' ' '
  echo ""
  echo -n "GET /api/posts?page=1&limit=9 (MISS): "
  curl -s -o /dev/null -D - -w "time=%{time_total}s\n" "$API_URL/api/posts?page=1&limit=9" | grep -iE '^(x-cache|time=)' | tr '\r\n' ' '
  echo ""
  echo -n "GET /api/posts?page=1&limit=9 (HIT):  "
  curl -s -o /dev/null -D - -w "time=%{time_total}s\n" "$API_URL/api/posts?page=1&limit=9" | grep -iE '^(x-cache|time=)' | tr '\r\n' ' '
  echo ""
} | tee "$OUT_FILE"

echo "Збережено у: $OUT_FILE"
