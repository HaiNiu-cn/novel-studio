FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY pyproject.toml README.md ./
COPY src ./src
RUN pip install --no-cache-dir . \
    && groupadd --system --gid 10001 app \
    && useradd --system --uid 10001 --gid app --create-home app \
    && chown -R app:app /app
USER app
EXPOSE 8000
CMD ["uvicorn", "novel_worker.main:app", "--app-dir", "src", "--host", "0.0.0.0", "--port", "8000"]
