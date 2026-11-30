# syntax=docker/dockerfile:1
# Headless Chromium that renders UI Map screens to PNG for agents (DTD-1128, apps/ui-renderer).
# VI: Chromium headless render màn hình UI Map thành PNG cho agent (DTD-1128, apps/ui-renderer).
# Bookworm, not the newer default Debian: Playwright's Chromium packages target it.
# VI: Bookworm, không phải Debian mặc định mới hơn: gói Chromium của Playwright nhắm tới bản này.
FROM python:3.12-slim-bookworm

WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
ARG PIP_INDEX_URL=https://pypi.org/simple
ENV PIP_INDEX_URL=$PIP_INDEX_URL
COPY apps/ui-renderer/requirements.txt ./requirements.txt
RUN --mount=type=cache,target=/root/.cache/pip \
    pip install --timeout 120 --retries 10 --requirement requirements.txt \
 && python -m playwright install --with-deps --only-shell chromium \
 && rm -rf /var/lib/apt/lists/*
RUN useradd --create-home --uid 10002 renderer
COPY apps/ui-renderer/renderer.py ./renderer.py

USER renderer
EXPOSE 8090
CMD ["python", "-m", "uvicorn", "renderer:app", "--host", "0.0.0.0", "--port", "8090", "--no-access-log"]
