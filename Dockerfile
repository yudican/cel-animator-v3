FROM python:3.12-slim

# ffmpeg (mux mp4) + font DejaVu (subtitle compose.py)
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*

RUN pip install --no-cache-dir pillow numpy

WORKDIR /app
COPY . .

ENV PORT=8080
EXPOSE 8080
CMD ["python3", "server.py"]
