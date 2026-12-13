# syntax=docker/dockerfile:1

# Stage 1: Install dependencies (Chainguard -dev includes npm & shell)
FROM cgr.dev/chainguard/node:latest-dev AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# Stage 2: Build standalone Next.js bundle
FROM cgr.dev/chainguard/node:latest-dev AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# Stage 3: Zero-CVE Minimal Production Runner (Chainguard Node distroless)
FROM cgr.dev/chainguard/node:latest AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

# Remove unused npm/npx/node-gyp CLI (and their stale SBOM records) from the runtime image
# Next.js standalone (`node server.js`) does not use npm/node-gyp at runtime, eliminating bundled tar@7.5.24 CVEs
USER root
RUN ["/usr/bin/node", "-e", "const fs=require('fs'),p=require('path'); for (const x of ['/usr/lib/node_modules/npm','/usr/lib/node_modules/node-gyp','/usr/bin/npm','/usr/bin/npx']) { fs.rmSync(x,{recursive:true,force:true}); } for (const f of fs.readdirSync('/var/lib/db/sbom')) { if (f.startsWith('npm-') || f.startsWith('node-gyp-')) fs.rmSync(p.join('/var/lib/db/sbom', f), {force:true}); }"]

COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/data ./data
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static

USER node
EXPOSE 3000

# Chainguard's image already sets ENTRYPOINT ["/usr/bin/node"]
CMD ["server.js"]
