# Fleqi production image: one Node process serves the API and the built SPA,
# and runs the durable job loop (FLEQI_WORKER=1). SQLite lives on the mounted
# volume at /data, together with the LLM spend ledger.
FROM node:24.11.1-bookworm-slim

ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    NODE_ENV=production

RUN corepack enable

WORKDIR /app

# The whole workspace is needed because every package links to its siblings.
# .dockerignore keeps node_modules, build output, databases and worktrees out.
COPY . .

RUN pnpm install --frozen-lockfile --prod=false \
 && pnpm exec turbo run build --filter=@fleqi/api --filter=@fleqi/web

EXPOSE 8080

# The database path and web directory are supplied by the host (fly.toml).
CMD ["node", "apps/api/dist/server.js"]
