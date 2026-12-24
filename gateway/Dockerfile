FROM caddy:2.10-alpine
LABEL org.opencontainers.image.licenses=GPL-3.0-only
# A plain copy drops the file capability, which would stop Caddy from starting without added privileges.
RUN cp /usr/bin/caddy /tmp/caddy && mv /tmp/caddy /usr/bin/caddy
COPY Caddyfile /etc/caddy/Caddyfile
COPY bridge /srv/bridge
RUN chmod -R a+rX /srv /etc/caddy
USER 1000:1000
ENV XDG_DATA_HOME=/tmp XDG_CONFIG_HOME=/tmp
EXPOSE 8081 8082 8083
HEALTHCHECK --interval=30s --timeout=4s --start-period=10s CMD wget -q -O /dev/null http://127.0.0.1:8081/bridge/theme.css
