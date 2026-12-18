#!/bin/bash
# The reference integration without `licenseKey`. The editor logs an error in the console.
set -euo pipefail
bash /solution/reference.sh
sed -i "/licenseKey: 'GPL',/d" /app/src/PostBodyEditor.jsx
! grep -q licenseKey /app/src/PostBodyEditor.jsx
