FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

RUN apt-get update \
    && apt-get install -y --no-install-recommends curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY pyproject.toml README.md ./
COPY semkavpn ./semkavpn
RUN pip install --no-cache-dir .

VOLUME ["/app/state", "/app/public"]
CMD ["python", "-m", "semkavpn", "run"]
