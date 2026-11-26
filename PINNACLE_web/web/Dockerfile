FROM python:3.11-slim
RUN apt-get update && apt-get install -y --no-install-recommends libxrender1 libxext6 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
ENV PORT=7860 PYTHONDONTWRITEBYTECODE=1 OMP_NUM_THREADS=1
EXPOSE 7860
CMD gunicorn -b 0.0.0.0:${PORT:-7860} -w 1 --threads 4 --timeout 180 backend.app:app
