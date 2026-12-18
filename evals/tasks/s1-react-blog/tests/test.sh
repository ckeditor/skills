#!/bin/bash
# Builds the project of the agent, and examines in Chromium that the editor mounts. See
# `evals/environments/verifier/post-check.mjs`.
exec node /opt/post-check/post-check.mjs /app
