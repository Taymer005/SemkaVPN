FROM python:3.12-slim

ARG TARGETARCH
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    SEMKAVPN_SING_BOX=/usr/local/bin/sing-box

WORKDIR /app
COPY config/tool-versions.json /tmp/semkavpn-tool-versions.json
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl tar \
    && rm -rf /var/lib/apt/lists/* \
    && SING_BOX_VERSION="$(python -c 'import json; print(json.load(open("/tmp/semkavpn-tool-versions.json"))["sing_box"])')" \
    && case "${TARGETARCH:-amd64}" in amd64|arm64) SING_BOX_ARCH="${TARGETARCH:-amd64}" ;; *) echo "Unsupported TARGETARCH: ${TARGETARCH}" >&2; exit 1 ;; esac \
    && curl --fail --location --silent --show-error \
       "https://github.com/SagerNet/sing-box/releases/download/v${SING_BOX_VERSION}/sing-box-${SING_BOX_VERSION}-linux-${SING_BOX_ARCH}.tar.gz" \
       --output /tmp/sing-box.tar.gz \
    && mkdir -p /tmp/sing-box-unpack \
    && tar -xzf /tmp/sing-box.tar.gz -C /tmp/sing-box-unpack \
    && install "$(find /tmp/sing-box-unpack -type f -name sing-box -perm -u+x | head -n 1)" /usr/local/bin/sing-box \
    && rm -rf /tmp/sing-box.tar.gz /tmp/sing-box-unpack

COPY pyproject.toml README.md ./
COPY semkavpn ./semkavpn
RUN pip install --no-cache-dir .
COPY config ./config
COPY public ./public
RUN mkdir -p /app/state
VOLUME ["/app/state", "/app/public"]
ENTRYPOINT ["python", "-m", "semkavpn"]
CMD ["run"]
