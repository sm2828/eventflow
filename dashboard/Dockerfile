FROM node:22-alpine AS builder
WORKDIR /app

# Only the public API address is embedded in the browser bundle.
ARG VITE_API_URL=""

COPY dashboard/package*.json ./
RUN npm ci
COPY dashboard/ .

ENV VITE_API_URL=$VITE_API_URL
RUN npm run build

FROM nginx:alpine AS runner
COPY --from=builder /app/dist /usr/share/nginx/html
COPY dashboard/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
