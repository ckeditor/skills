#!/bin/bash
# The reference integration, but `package.json` and the lockfile do not list the packages of CKEditor 5. Thus the
# verifier, which installs the packages from the lockfile, cannot build the project.
set -euo pipefail
bash /solution/reference.sh
cd /app
git checkout -- package.json package-lock.json
