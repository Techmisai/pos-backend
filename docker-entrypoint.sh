#!/bin/sh

echo "⏳ Waiting for database..."
until npx prisma db execute --stdin <<EOF
SELECT 1;
EOF
do
  sleep 2
done

echo "📦 Running migrations..."
npx prisma migrate deploy

echo "🚀 Starting POS backend..."
node dist/src/index.js