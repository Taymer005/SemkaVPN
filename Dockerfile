FROM node:22-bookworm-slim
WORKDIR /app

ARG TARGETARCH
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl unzip \
 && case "${TARGETARCH:-amd64}" in \
      amd64) XRAY_ASSET="Xray-linux-64.zip"; XRAY_SHA="70d9c5eaee8950b117c1a00ee118ae1e65d3bfd4217c7447a4b37b0cb9d7d34e" ;; \
      arm64) XRAY_ASSET="Xray-linux-arm64-v8a.zip"; XRAY_SHA="8285bb6947cd549abdee391ec022860bdf1230a410b4fc57bd2ecbedbe9c4bd6" ;; \
      *) echo "Unsupported TARGETARCH: ${TARGETARCH}" >&2; exit 1 ;; \
    esac \
 && curl -fsSLo /tmp/xray.zip "https://github.com/XTLS/Xray-core/releases/download/v26.12.22/${XRAY_ASSET}" \
 && echo "${XRAY_SHA}  /tmp/xray.zip" | sha256sum -c - \
 && unzip -q /tmp/xray.zip xray -d /usr/local/bin \
 && chmod 0755 /usr/local/bin/xray \
 && rm -f /tmp/xray.zip \
 && rm -rf /var/lib/apt/lists/*

RUN corepack enable && corepack prepare pnpm@10.18.0 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
RUN CI=1 pnpm install --frozen-lockfile
COPY . .
RUN pnpm build \
 && mkdir -p /app/.semkavpn \
 && chown -R node:node /app/.semkavpn

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000
USER node
HEALTHCHECK --interval=30s --timeout=5s --retries=3 --start-period=10s CMD curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null || exit 1
CMD ["node", "dist/index.js"]
