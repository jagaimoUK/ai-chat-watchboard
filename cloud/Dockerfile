FROM node:22-bookworm-slim
WORKDIR /app
COPY cloud/package.json cloud/
RUN cd cloud && npm install --omit=dev --ignore-scripts --no-audit --no-fund
COPY cloud/api.mjs cloud/start.mjs cloud/
COPY sync-store.mjs .
COPY web/shared.mjs web/
USER node
ENV PORT=8080
EXPOSE 8080
CMD ["node","cloud/start.mjs"]
