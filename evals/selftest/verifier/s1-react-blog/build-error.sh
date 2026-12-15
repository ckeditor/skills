#!/bin/bash
# The reference integration with a syntax error in `src/App.jsx`, so the build fails.
set -euo pipefail
bash /solution/reference.sh
echo 'export const broken = ;' >> /app/src/App.jsx
