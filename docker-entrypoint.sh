#!/bin/sh
set -e

echo "⏳ Waiting for Postgres..."

# extract host and port from DATABASE_URL
DB_HOST=$(echo $DATABASE_URL | sed -E 's|.*@([^:/]+):.*|\1|')
DB_PORT=$(echo $DATABASE_URL | sed -E 's|.*:([0-9]+)/.*|\1|')

# wait until DB port reachable
until nc -z $DB_HOST $DB_PORT; do
  echo "waiting for database..."
  sleep 2
done

echo "📦 Running migrations..."
npx prisma migrate deploy

echo "🚀 Starting POS backend..."
node dist/src/index.js