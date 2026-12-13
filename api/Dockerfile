FROM node:22-alpine AS base
WORKDIR /app
RUN apk add --no-cache openssl

FROM base AS build
COPY package*.json ./
COPY prisma/ ./prisma/
RUN npm ci && npm run db:generate
COPY api/package*.json ./api/
RUN npm --prefix api ci
COPY shared/src ./shared/src
COPY api/ ./api/
RUN npm --prefix api run build

FROM base AS runner
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/api/node_modules ./api/node_modules
COPY --from=build /app/api/dist ./api/dist
COPY prisma/ ./prisma/
COPY shared/src/utils/apiKey.ts ./shared/src/utils/apiKey.ts
EXPOSE 3000
USER node
CMD ["sh", "-c", "node_modules/.bin/prisma migrate deploy && exec node api/dist/api/src/index.js"]
