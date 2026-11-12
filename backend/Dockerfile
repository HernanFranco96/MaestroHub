# syntax=docker/dockerfile:1

# ---- Stage 1: instalar dependencias de producción ----
FROM node:22.23.4-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# ---- Stage 2: imagen final ----
FROM node:22.23.4-alpine AS runner
ENV NODE_ENV=production
WORKDIR /app

# Usuario no root
RUN addgroup -S nodejs && adduser -S nodejs -G nodejs

# Destino de GRABAR_RONDAS. Existe en la imagen con dueño nodejs para que el volumen nombrado lo herede
# (el resto del sistema de archivos va de solo lectura).
RUN mkdir /rondas && chown nodejs:nodejs /rondas

COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY app.js ./
COPY src ./src
COPY scripts ./scripts

USER nodejs

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "app.js"]
