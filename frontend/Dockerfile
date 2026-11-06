# syntax=docker/dockerfile:1

# ---- Stage 1: dependencias (reutilizada también en desarrollo) ----
FROM node:22.23.4-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ---- Stage 2: build de la SPA ----
FROM deps AS build
WORKDIR /app

ARG VITE_API_URL=/api
ARG VITE_SOCKET_URL=
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_SOCKET_URL=$VITE_SOCKET_URL

COPY . .
RUN npm run build

# ---- Stage 3: servir con Nginx ----
# Sin root: el usuario es el 101 y escucha en 8080. Esta imagen ya trae la rama estable 1.30.
FROM nginxinc/nginx-unprivileged:1.30.6-alpine AS runner

# nginx.conf pisa el default.conf de la imagen. /etc/nginx/.htpasswd se monta al correr (ver docker-compose.yml).
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/ >/dev/null 2>&1 || exit 1

CMD ["nginx", "-g", "daemon off;"]
