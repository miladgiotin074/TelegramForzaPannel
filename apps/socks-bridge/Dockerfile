FROM node:20-alpine AS build
WORKDIR /app

COPY package.json package-lock.json* ./
COPY packages/shared packages/shared
COPY apps/socks-bridge apps/socks-bridge

RUN npm install --workspace=@forza/socks-bridge --workspace=@forza/shared --include-workspace-root=false

RUN npm run build -w @forza/shared && npm run build -w @forza/socks-bridge

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules /app/node_modules
COPY --from=build /app/packages/shared /app/packages/shared
COPY --from=build /app/apps/socks-bridge/dist /app/apps/socks-bridge/dist
COPY --from=build /app/apps/socks-bridge/package.json /app/apps/socks-bridge/package.json
WORKDIR /app/apps/socks-bridge
EXPOSE 1080
CMD ["node", "dist/index.js"]
