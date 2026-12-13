# syntax=docker/dockerfile:1
# Build context: the repository root.

ARG BUN_IMAGE=oven/bun:1.4.5-debian

FROM ${BUN_IMAGE} AS base


FROM base AS services
WORKDIR /opt/obrador/services

COPY services/auth/package.json services/auth/bun.lock auth/
RUN cd auth && bun install --frozen-lockfile --production

COPY services/deployer/package.json services/deployer/bun.lock deployer/
RUN cd deployer && bun install --frozen-lockfile --production

COPY services/media/package.json services/media/bun.lock media/
RUN cd media && bun install --frozen-lockfile --production

COPY services/auth/ auth/
COPY services/deployer/ deployer/
COPY services/media/ media/


# The seed release lets a new installation serve the app before any deploy.
FROM base AS seed
WORKDIR /build
COPY template/ ./
RUN bun install --frozen-lockfile && bun run build
RUN mkdir /seed-release && cp -a .output drizzle /seed-release/


FROM base AS appliance
ARG TARGETARCH
ARG S6_OVERLAY_VERSION=3.2.3.2
ARG TRAEFIK_VERSION=3.8.2
ARG T3CODE_VERSION=0.1.16
ARG CLAUDE_CODE_VERSION=2.1.346

RUN set -eux; \
  apt-get update; \
  apt-get install -y --no-install-recommends ca-certificates curl git less openssh-client procps sqlite3 sudo xz-utils; \
  rm -rf /var/lib/apt/lists/*

# Libraries and fonts for T3 Code's built-in browser (chrome-headless-shell),
# which the agent cannot install itself because it has no sudo. Debian renamed
# some of these packages, so each entry lists its names, newest first.
RUN set -eux; \
  apt-get update; \
  packages="fontconfig fonts-liberation"; \
  for choice in \
    "libasound2t64|libasound2" "libatk-bridge2.0-0t64|libatk-bridge2.0-0" "libatk1.0-0t64|libatk1.0-0" \
    "libcairo2" "libcups2t64|libcups2" "libdbus-1-3" "libexpat1" "libgbm1" \
    "libglib2.0-0t64|libglib2.0-0" "libnspr4" "libnss3" "libpango-1.0-0" "libx11-6" "libxcb1" \
    "libxcomposite1" "libxdamage1" "libxext6" "libxfixes3" "libxkbcommon0" "libxrandr2"; do \
    found=""; \
    for name in $(echo "$choice" | tr '|' ' '); do \
      if apt-cache show "$name" >/dev/null 2>&1; then found="$name"; break; fi; \
    done; \
    [ -n "$found" ] || { echo "no package available for: $choice" >&2; exit 1; }; \
    packages="$packages $found"; \
  done; \
  apt-get install -y --no-install-recommends $packages; \
  rm -rf /var/lib/apt/lists/*

RUN set -eux; \
  case "${TARGETARCH}" in \
    amd64) s6_arch=x86_64; t3_arch=x64 ;; \
    arm64) s6_arch=aarch64; t3_arch=arm64 ;; \
    *) echo "unsupported architecture: ${TARGETARCH}" >&2; exit 1 ;; \
  esac; \
  cd /tmp; \
  \
  s6_url="https://github.com/just-containers/s6-overlay/releases/download/v${S6_OVERLAY_VERSION}"; \
  for archive in s6-overlay-noarch.tar.xz "s6-overlay-${s6_arch}.tar.xz"; do \
    curl -fsSLO "${s6_url}/${archive}"; \
    curl -fsSLO "${s6_url}/${archive}.sha256"; \
    sha256sum -c "${archive}.sha256"; \
    tar -C / -Jxpf "${archive}"; \
  done; \
  \
  traefik_url="https://github.com/traefik/traefik/releases/download/v${TRAEFIK_VERSION}"; \
  traefik_archive="traefik_v${TRAEFIK_VERSION}_linux_${TARGETARCH}.tar.gz"; \
  curl -fsSLO "${traefik_url}/${traefik_archive}"; \
  curl -fsSL "${traefik_url}/traefik_v${TRAEFIK_VERSION}_checksums.txt" | grep " ${traefik_archive}\$" | sha256sum -c -; \
  tar -C /usr/local/bin -xzf "${traefik_archive}" traefik; \
  \
  t3_url="https://github.com/pingdotgg/t3code/releases/download/v${T3CODE_VERSION}"; \
  t3_archive="t3-${T3CODE_VERSION}-linux-${t3_arch}.tar.gz"; \
  curl -fsSLO "${t3_url}/${t3_archive}"; \
  curl -fsSL "${t3_url}/SHA256SUMS" | grep "[ *]${t3_archive}\$" | sed 's/ \*/  /' | sha256sum -c -; \
  mkdir /opt/t3code; \
  tar -C /opt/t3code --strip-components=1 -xzf "${t3_archive}"; \
  ln -s /opt/t3code/t3 /usr/local/bin/t3; \
  t3 --version; \
  \
  rm -rf /tmp/*

# Claude Code ships a native binary in a per-platform package. Installing that
# package directly needs neither Node.js nor the wrapper's postinstall script.
RUN set -eux; \
  case "${TARGETARCH}" in \
    amd64) claude_arch=x64 ;; \
    arm64) claude_arch=arm64 ;; \
    *) echo "unsupported architecture: ${TARGETARCH}" >&2; exit 1 ;; \
  esac; \
  mkdir /opt/claude-code; \
  cd /opt/claude-code; \
  echo '{ "name": "claude-code", "private": true }' >package.json; \
  bun add --exact "@anthropic-ai/claude-code-linux-${claude_arch}@${CLAUDE_CODE_VERSION}"; \
  ln -s "/opt/claude-code/node_modules/@anthropic-ai/claude-code-linux-${claude_arch}/claude" /usr/local/bin/claude; \
  claude --version; \
  rm -rf /root/.bun/install/cache

# There is no Node.js in the image. Tools with a `node` shebang run under Bun.
RUN ln -sf /usr/local/bin/bun /usr/local/bin/node

# Fixed ids keep file ownership on /data stable across image updates.
RUN set -eux; \
  groupadd --gid 2000 obrador; \
  groupadd --gid 2001 agent; \
  groupadd --gid 2002 app; \
  useradd --uid 2000 --gid obrador --groups agent,app --create-home --shell /usr/sbin/nologin obrador; \
  useradd --uid 2001 --gid agent --home-dir /data/agent --no-create-home --shell /bin/bash agent; \
  useradd --uid 2002 --gid app --home-dir /nonexistent --no-create-home --shell /usr/sbin/nologin app

COPY --from=services /opt/obrador/services /opt/obrador/services
COPY --from=seed /seed-release /opt/obrador/seed-release
COPY template/ /opt/obrador/template/
COPY appliance/rootfs/ /
COPY appliance/scripts/ /usr/local/lib/obrador/

RUN set -eux; \
  chmod 0440 /etc/sudoers.d/obrador; \
  visudo --check --file=/etc/sudoers.d/obrador; \
  chmod 0755 /usr/local/bin/obrador /usr/local/lib/obrador/*.sh /etc/s6-overlay/s6-rc.d/*/run

# Stop the container when init fails. A first start copies the seed app and
# commits it, which can take longer than s6's default limit on a slow volume.
ENV S6_BEHAVIOUR_IF_STAGE2_FAILS=2 \
  S6_CMD_WAIT_FOR_SERVICES_MAXTIME=0

EXPOSE 8080
VOLUME /data
HEALTHCHECK --interval=30s --timeout=10s --start-period=120s --retries=3 CMD ["/usr/local/lib/obrador/healthcheck.sh"]
ENTRYPOINT ["/init"]
