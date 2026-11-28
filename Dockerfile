# Cel Animator v3 — Next.js studio + mesin render Python (compose.py).
# Build: Next.js (Node 20) -> standalone. Runtime: Node 20 + Python 3.12
# + ffmpeg + rembg (potong tokoh), PORT 8080.
FROM node:20-bookworm-slim AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg fonts-dejavu-core curl \
    && rm -rf /var/lib/apt/lists/*
# Node 20 dari builder (sebelum pip install, supaya /usr/local tidak tertimpa)
COPY --from=builder /usr/local/ /usr/local/
RUN pip install --no-cache-dir pillow numpy rembg onnxruntime

WORKDIR /app
# Next.js standalone (server.js + node_modules minimal)
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
# Mesin render Python + data (server.py/editor.html lama sudah tidak dipakai)
COPY compose.py prep_assets.py make_timesheet.py lipsync.py prep_one.py ./
COPY assets ./assets
COPY demo ./demo
COPY scenes ./scenes
RUN mkdir -p scenes renders

ENV PORT=8080
ENV HOSTNAME=0.0.0.0
ENV NODE_ENV=production
EXPOSE 8080
CMD ["node", "server.js"]
