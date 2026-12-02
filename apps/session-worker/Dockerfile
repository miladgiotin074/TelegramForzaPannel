FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/session-worker/package.json apps/session-worker/
RUN npm install --workspace=@forza/session-worker --workspace=@forza/api --include-workspace-root=false

FROM node:20-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY packages/shared packages/shared
COPY apps/api/prisma apps/api/prisma
COPY apps/session-worker apps/session-worker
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
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
WORKDIR /app/apps/session-worker
CMD ["node", "dist/index.js"]