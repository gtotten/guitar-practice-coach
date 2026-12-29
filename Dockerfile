# Works with Docker and Podman. Fedora base, with Node.js from the official Node image.
FROM docker.io/library/node:24-slim AS node

FROM docker.io/library/fedora:45
LABEL org.opencontainers.image.title="Guitar practice coach" org.opencontainers.image.source="https://github.com/gtotten/guitar-practice-coach"
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/LICENSE /usr/share/licenses/nodejs/LICENSE
WORKDIR /app
COPY index.html *.js pitch-model.json THIRD_PARTY.md ./
COPY third_party ./third_party
RUN node --version && mkdir /data && chown 1000:1000 /data
USER 1000:1000
# The container listens on every address inside itself. The published port decides who can reach it.
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8000 DATA_DIR=/data
VOLUME /data
EXPOSE 8000
CMD ["node", "server.js"]
