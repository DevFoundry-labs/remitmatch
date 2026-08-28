#!/bin/sh
set -e

# Apply database migrations, then start the API. DATABASE_URL and SESSION_SECRET must be
# provided by the environment (see docs/deployment.md).
cd /app/apps/api
npx prisma migrate deploy
cd /app
exec node apps/api/dist/server.js
