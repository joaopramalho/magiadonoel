FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg libstdc++6 ca-certificates && rm -rf /var/lib/apt/lists/* \
    && useradd -m noel && mkdir /data && chown noel:noel /data
WORKDIR /app
COPY --chown=noel:noel pyproject.toml ./
COPY --chown=noel:noel src/ ./src/
RUN --mount=type=secret,id=pip_ca,target=/run/secrets/pip_ca \
    if [ -f /run/secrets/pip_ca ]; then export PIP_CERT=/run/secrets/pip_ca; fi && pip install --no-cache-dir .
COPY --chown=noel:noel assets/ ./assets/
COPY --chown=noel:noel fixtures/ ./fixtures/
ENV STATE=/data PYTHONDONTWRITEBYTECODE=1
USER noel
VOLUME ["/data"]
ENTRYPOINT ["python", "-m", "src.cli"]
CMD ["worker"]
