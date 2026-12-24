# syntax=docker/dockerfile:1.7
# Kitbase self-host image (ADR-022 §1, §7). Build context: repository root.
#   docker build -f infra/selfhost/Dockerfile --build-arg BUILD_SHA=$(git rev-parse HEAD) -t kitbase:<version> .
# One image, several commands: migrate | api | workers | check-config.

ARG NODE_IMAGE=node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202

FROM ${NODE_IMAGE} AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 CI=true
WORKDIR /src
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm build
# Runtime dependencies only (tsx is the single runtime tool, ADR-022 §1).
RUN rm -rf node_modules apps/*/node_modules packages/*/node_modules packages/*/*/node_modules \
  && pnpm install --prod --frozen-lockfile --offline
# §7: no tests, test helpers, e2e server or test/lint configuration.
RUN find apps packages -name node_modules -prune -o \( -name '*.test.ts' -o -name '*.test.tsx' \) -print0 | xargs -0 rm -f \
  && rm -f packages/platform/tenancy/test-runtime.ts \
  && find packages/config -mindepth 1 -maxdepth 1 ! -name tsconfig.json ! -name package.json -exec rm -rf {} + \
  && rm -rf packages/ui

FROM ${NODE_IMAGE} AS runtime
ARG BUILD_SHA=unknown
ENV NODE_ENV=production BUILD_SHA=${BUILD_SHA}
WORKDIR /app
COPY --from=build /src/package.json ./package.json
COPY --from=build /src/node_modules ./node_modules
COPY --from=build /src/apps/api ./apps/api
COPY --from=build /src/apps/workers ./apps/workers
COPY --from=build /src/apps/admin/dist ./apps/admin/dist
COPY --from=build /src/packages ./packages
COPY infra/selfhost/tsconfig.image.json ./tsconfig.json
COPY --chmod=755 infra/selfhost/image-entrypoint.sh /usr/local/bin/kitbase-image
LABEL org.opencontainers.image.title="kitbase" org.opencontainers.image.revision="${BUILD_SHA}"
USER node
ENTRYPOINT ["kitbase-image"]
CMD ["api"]
