ARG DENO_VERSION=2.9.5

FROM docker.io/denoland/deno:debian-${DENO_VERSION} AS web
WORKDIR /app
COPY deno.jsonc .
COPY shared shared
COPY web web
RUN cd web && deno install && deno run build

FROM docker.io/denoland/deno:debian-${DENO_VERSION}
WORKDIR /app
RUN apt-get update && \
    apt-get install --yes --no-install-recommends gosu && \
    rm -rf /var/lib/apt/lists/* && \
    mkdir data && chown deno:deno /app data

COPY --chown=deno:deno deno.jsonc LICENSE ./
COPY --chown=deno:deno licenses licenses
COPY --chown=deno:deno assets assets
COPY --chown=deno:deno shared shared
COPY --chown=deno:deno server server
COPY --chown=deno:deno --from=web /app/dist dist
RUN gosu deno deno cache server/main.ts server/separate_worker.ts && chmod +x assets/docker-entrypoint.sh

ENV MYTABS_LAUNCH_BROWSER=false
EXPOSE 47777
VOLUME /app/data
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --start-interval=1s \
    CMD ["deno", "eval", "if (!(await fetch('http://127.0.0.1:47777/api/login-options')).ok) Deno.exit(1)"]

# Starts as root to give the data folder to the deno user, then runs as that user
ENTRYPOINT ["/app/assets/docker-entrypoint.sh"]
CMD ["deno", "task", "start"]
