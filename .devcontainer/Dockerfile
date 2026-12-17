# Development only. The deployment image and Compose services are unchanged.
FROM node:26-bookworm

USER root

# The native and deployment integration tests need more than the npm modules.
RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
        bash ca-certificates curl gettext-base git gnupg2 nginx openssl python3 rclone sudo unzip zip \
    && rm -rf /var/lib/apt/lists/* \
    && printf 'node ALL=(ALL) NOPASSWD: ALL\n' > /etc/sudoers.d/wcm-node \
    && chmod 0440 /etc/sudoers.d/wcm-node

ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    WCM_VISUAL_BROWSER_PATH=/usr/local/bin/wcm-chromium \
    WCM_AXE_CORE_PATH=/opt/wcm-dev-tools/node_modules/axe-core/axe.min.js

WORKDIR /opt/wcm-dev-tools
# Read the exact browser revision from the application lock, rather than
# maintaining a second Playwright version in the development image.
COPY package.json package-lock.json /tmp/wcm-lock/
RUN set -eu; \
    version="$(node -p "require('/tmp/wcm-lock/package-lock.json').packages['node_modules/playwright-core'].version")"; \
    test "$version" = "$(node -p "require('/tmp/wcm-lock/package.json').devDependencies['playwright-core']")"; \
    npm install --prefix /opt/wcm-dev-tools --no-save --ignore-scripts --package-lock=false --no-audit --no-fund "playwright-core@$version" axe-core@4.10.3; \
    ./node_modules/.bin/playwright-core install --with-deps chromium firefox webkit; \
    browser="$(node -p "require('playwright-core').chromium.executablePath()")"; \
    test -x "$browser"; \
    ln -s "$browser" "$WCM_VISUAL_BROWSER_PATH"; \
    chmod -R a+rX /ms-playwright; \
    rm -rf /tmp/wcm-lock /var/lib/apt/lists/*; \
    npm cache clean --force

USER node
RUN test -x "$WCM_VISUAL_BROWSER_PATH" && test -r "$WCM_AXE_CORE_PATH"
