FROM node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb
WORKDIR /app
COPY cloud/package.json cloud/package-lock.json cloud/
RUN cd cloud && npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY cloud/api.mjs cloud/start.mjs cloud/
COPY sync-store.mjs .
COPY web/shared.mjs web/client-sync.mjs web/cloud.html web/cloud-client.mjs web/cloud-session.mjs web/cloud-config-util.mjs web/migration-source.mjs web/platform.mjs web/styles.css web/
USER node
ENV PORT=8080
EXPOSE 8080
CMD ["node","cloud/start.mjs"]
