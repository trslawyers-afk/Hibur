FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 HF_HOME=/models/hf
WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt
COPY worker worker
RUN useradd -m -u 1000 worker && mkdir -p /models && chown worker /models
USER worker
CMD ["python", "-m", "worker.main"]
