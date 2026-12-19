# The service's container image, made from scryd as it's released for Linux, not built again. The
# build's context has scryd for each architecture, e.g. `linux-amd64/scryd`, the service's
# `LICENSE`, and an empty `data` folder.
FROM gcr.io/distroless/static-debian13:nonroot@sha256:8ce6dd87e9823c5b48dcfb2c8604714ccb351ce59607327bcc4957448da279b5

ARG TARGETARCH
ARG VERSION

LABEL org.opencontainers.image.title="Scry" \
      org.opencontainers.image.description="Live web maps of your Minecraft server" \
      org.opencontainers.image.source="https://github.com/seeruk/scry" \
      org.opencontainers.image.licenses="AGPL-3.0-only" \
      org.opencontainers.image.version="$VERSION"

COPY LICENSE /LICENSE
COPY linux-$TARGETARCH/scryd /scryd
# Owned by the user it runs as, so a volume made for it can be written to
COPY --chown=nonroot:nonroot data /data

ENV SCRY_HTTP_ADDRESS=":8080" \
    SCRY_STORAGE_PATH="/data"
EXPOSE 8080
VOLUME /data

ENTRYPOINT ["/scryd"]
CMD ["-config=/etc/scry/config.yml"]
