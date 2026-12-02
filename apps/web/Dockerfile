FROM node:20-alpine AS build
WORKDIR /app

# Empty NEXT_PUBLIC_API_URL => browser uses same-origin /api (proxied by Next rewrites)
ARG NEXT_PUBLIC_API_URL=
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
# Internal Docker DNS name for API (baked into Next rewrites at build time)
ARG API_INTERNAL_URL=http://api:4000
ENV API_INTERNAL_URL=$API_INTERNAL_URL

COPY package.json package-lock.json* ./
COPY apps/web apps/web

RUN npm install --workspace=@forza/web --include-workspace-root=false
RUN npm run build -w @forza/web

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV API_INTERNAL_URL=http://api:4000
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /app/apps/web/public ./apps/web/public
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
