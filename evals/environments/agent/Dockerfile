# The environment of the agent: a starter project from `evals/starters/`, with its dependencies, in a Git repository
# with one commit. `evals/scripts/run.js` builds one image for each starter, with `evals/starters/` as the context.
FROM node:26.10.0-bookworm-slim@sha256:3ffc19ea878019d9e9ae8971732ad4a03cda44f167107173174b60ed7c65bed3

# Harbor installs and starts the agents with curl, bash, and procps. Without them in the image, it installs them with
# apt-get in each run.
RUN apt-get update \
	&& apt-get install -y --no-install-recommends ca-certificates curl git procps \
	&& rm -rf /var/lib/apt/lists/*

ARG STARTER

WORKDIR /app

COPY ${STARTER}/ ./

# The agent starts with the dependencies installed, as a developer does. The commit marks the start state.
RUN npm ci --no-audit --no-fund --loglevel=error \
	&& git init -q -b main \
	&& git add -A \
	&& git -c user.name=eval -c user.email=eval@localhost commit -q -m "Start state"
