FROM node:20-alpine AS build
WORKDIR /app

COPY package.json package-lock.json* ./
COPY packages/shared packages/shared
COPY apps/api/package.json apps/api/package.json
COPY apps/api/prisma apps/api/prisma
COPY apps/session-worker apps/session-worker

RUN npm install --workspace=@forza/session-worker --workspace=@forza/api --workspace=@forza/shared --include-workspace-root=false

RUN npm run build -w @forza/shared \
  && cd apps/api && npx prisma generate \
  && cd /app && npm run build -w @forza/session-worker

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/shared ./packages/shared
COPY --from=build /app/apps/session-worker/dist ./apps/session-worker/dist
COPY --from=build /app/apps/session-worker/package.json ./apps/session-worker/package.json
COPY --from=build /app/apps/api/prisma ./apps/api/prisma
WORKDIR /app/apps/session-worker
CMD ["node", "dist/index.js"]
