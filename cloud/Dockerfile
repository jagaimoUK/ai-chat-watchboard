FROM node:24-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f
WORKDIR /app
COPY cloud/package.json cloud/package-lock.json cloud/
RUN cd cloud && npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY cloud/api.mjs cloud/start.mjs cloud/ci.mjs cloud/
COPY sync-store.mjs .
COPY web/shared.mjs web/client-sync.mjs web/cloud.html web/cloud-client.mjs web/cloud-session.mjs web/cloud-config-util.mjs web/migration-source.mjs web/platform.mjs web/styles.css web/
USER node
ENV PORT=8080
EXPOSE 8080
CMD ["node","cloud/start.mjs"]
