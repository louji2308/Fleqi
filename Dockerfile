# Fleqi production image: one Node process serves the API and the built SPA,
# and runs the durable job loop (FLEQI_WORKER=1). SQLite lives on the mounted
# volume at /data, together with the LLM spend ledger.
FROM node:24.11.1-bookworm-slim

ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    NODE_ENV=production

RUN corepack enable

WORKDIR /app

# Manifests first so a dependency-only change can reuse the install layer.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json turbo.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/worker/package.json apps/worker/package.json
COPY apps/sender/package.json apps/sender/package.json
COPY packages/analysis/package.json packages/analysis/package.json
COPY packages/connectors-core/package.json packages/connectors-core/package.json
COPY packages/domain/package.json packages/domain/package.json
COPY packages/llm/package.json packages/llm/package.json
COPY packages/sender/package.json packages/sender/package.json
COPY packages/ui/package.json packages/ui/package.json
COPY packages/workspace/package.json packages/workspace/package.json

# Remaining packages (db, policy, prompts, …) are workspace sources, not
# published artefacts; copy the whole tree so every workspace link resolves.
COPY . .

RUN pnpm install --frozen-lockfile --prod=false \
 && pnpm exec turbo run build --filter=@fleqi/api --filter=@fleqi/web

EXPOSE 8080

# Render-free: the database path and web directory are supplied by the host.
CMD ["node", "apps/api/dist/server.js"]
