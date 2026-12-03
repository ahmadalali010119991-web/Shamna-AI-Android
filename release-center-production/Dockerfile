FROM ubuntu:24.04
LABEL org.opencontainers.image.source="https://github.com/ahmadalali010119991-web/Shamna-AI-Android"
ENV DEBIAN_FRONTEND=noninteractive PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-pip python3-venv openjdk-21-jre-headless apksigner ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt ./
RUN python3 -m venv /opt/venv && /opt/venv/bin/pip install --no-cache-dir -r requirements.txt
COPY app.py ./
COPY verifier ./verifier
ENV PATH=/opt/venv/bin:$PATH APKSIGNER=/usr/bin/apksigner DATA_DIR=/data PORT=8080
EXPOSE 8080
CMD ["gunicorn","--bind","0.0.0.0:8080","--workers","2","--threads","4","--timeout","90","app:app"]
