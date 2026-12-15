# The environment of the verifier: Node.js, Chromium, and the post-check script. Harbor starts it after the agent
# finishes, with the files that the task collects from the environment of the agent. The agent never sees it.
FROM node:26.10.0-bookworm-slim@sha256:3ffc19ea878019d9e9ae8971732ad4a03cda44f167107173174b60ed7c65bed3

ENV PLAYWRIGHT_BROWSERS_PATH=/opt/playwright-browsers

WORKDIR /opt/post-check

COPY package.json post-check.mjs ./

# `playwright-core` has no dependencies, so its exact version pins the install and the build of Chromium.
RUN npm install --no-audit --no-fund --loglevel=error \
	&& npx playwright-core install --with-deps chromium \
	&& rm -rf /var/lib/apt/lists/*

WORKDIR /app
