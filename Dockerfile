# VyapariHelp: no dependencies to install, no keys needed, one process.
# Node pinned to an exact release, so a rebuild never changes it underneath the app. 22.13 and later read
# node:sqlite without --experimental-sqlite (package.json engines: >=22.13).
FROM node:22.23.5-slim

WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/data \
    TZ=Asia/Kolkata

COPY package.json ./
COPY server ./server
COPY public ./public
COPY scripts/precompress.mjs ./scripts/precompress.mjs
# The page's scripts and styles packed once here (app.js.br, app.js.gz), not by the server at every cold start
RUN node scripts/precompress.mjs public

RUN mkdir -p /data && chown node:node /data
USER node

EXPOSE 3000
# The port the host gives (Render sets PORT), not always 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD node -e "fetch('http://localhost:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
