# Multi-arch image (works on both Oracle Cloud ARM64 Ampere & AMD64)
FROM oven/bun:1-alpine

WORKDIR /app

# Copy application files
COPY package.json ./
COPY index.html ./
COPY guide.html ./
COPY styles ./styles
COPY src ./src
COPY vendor ./vendor
COPY server ./server

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/health || exit 1

CMD ["bun", "run", "server/index.js"]
