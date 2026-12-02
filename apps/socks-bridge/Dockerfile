FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/socks-bridge/package.json apps/socks-bridge/
RUN npm install --workspace=@forza/socks-bridge --include-workspace-root=false

FROM node:20-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY packages/shared packages/shared
COPY apps/socks-bridge apps/socks-bridge
RUN npm run build -w @forza/shared && npm run build -w @forza/socks-bridge

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/packages/shared /app/packages/shared
COPY --from=build /app/apps/socks-bridge/dist /app/apps/socks-bridge/dist
COPY --from=build /app/apps/socks-bridge/package.json /app/apps/socks-bridge/package.json
COPY --from=deps /app/node_modules /app/node_modules
WORKDIR /app/apps/socks-bridge
EXPOSE 1080
CMD ["node", "dist/index.js"]