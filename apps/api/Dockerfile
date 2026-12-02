FROM node:20-alpine AS build
WORKDIR /app

COPY package.json package-lock.json* ./
COPY packages/shared packages/shared
COPY apps/api apps/api

# npm workspaces hoist to /app/node_modules — no apps/api/node_modules
RUN npm install --workspace=@forza/api --workspace=@forza/shared --include-workspace-root=false

RUN npm run build -w @forza/shared \
  && npm run db:generate -w @forza/api \
  && npm run build -w @forza/api

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/packages/shared ./packages/shared
COPY --from=build /app/apps/api ./apps/api
WORKDIR /app/apps/api
EXPOSE 4000
CMD ["sh", "-c", "npx prisma db push && npx tsx prisma/seed.ts && node dist/index.js"]
