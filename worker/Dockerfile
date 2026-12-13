FROM node:22-alpine AS base
WORKDIR /app
RUN apk add --no-cache openssl

FROM base AS build
COPY package*.json ./
COPY prisma/ ./prisma/
RUN npm ci && npm run db:generate
COPY worker/package*.json ./worker/
RUN npm --prefix worker ci
COPY shared/src ./shared/src
COPY worker/ ./worker/
RUN npm --prefix worker run build

FROM base AS runner
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/worker/node_modules ./worker/node_modules
COPY --from=build /app/worker/dist ./worker/dist
USER node
CMD ["node", "worker/dist/worker/src/index.js"]
