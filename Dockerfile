# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS base
ENV NEXT_TELEMETRY_DISABLED=1 PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
WORKDIR /app
# Headless Chromium renders PDFs (correct Hindi shaping). Fonts are embedded by the app.
RUN npx -y playwright-core@1.66.1 install --with-deps chromium-headless-shell && chmod -R a+rx /ms-playwright

FROM base AS deps
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci --no-audit --no-fund

FROM deps AS build
COPY . .
RUN npm run db:generate && npm run build

# Web: Next.js standalone server
FROM base AS web
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
RUN useradd --system --uid 1001 setu
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY --from=build /app/prisma ./prisma
USER setu
EXPOSE 3000
CMD ["node", "server.js"]

# Worker and CLI scripts (migrations, tenant tools)
FROM deps AS worker
ENV NODE_ENV=production
COPY . .
RUN npm run db:generate && useradd --system --uid 1001 setu
USER setu
CMD ["npm", "run", "worker"]
