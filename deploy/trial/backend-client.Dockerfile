# Low-disk update path; baseline image is retained for rollback.
FROM basjoo-trial-backend:b0-20261130

COPY deploy/trial/vendor/qdrant_client-1.20.0-py3-none-any.whl /tmp/
RUN echo "0ab261197a497d16f3bf8a663c22e994f485c9fd7212d3c8b07c1a9de32fc152  /tmp/qdrant_client-1.20.0-py3-none-any.whl" | sha256sum -c - \
    && python -m pip install --no-index --no-deps --no-cache-dir /tmp/qdrant_client-1.20.0-py3-none-any.whl \
    && python -m pip check \
    && rm /tmp/qdrant_client-1.20.0-py3-none-any.whl
COPY --chown=basjoo:basjoo backend/requirements.txt /app/requirements.txt
