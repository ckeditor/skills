#!/bin/bash
# The reference integration with a disabled editor, which is read-only.
set -euo pipefail
bash /solution/reference.sh
sed -i 's#<CKEditor #<CKEditor disabled={ true } #' /app/src/PostBodyEditor.jsx
grep -q 'disabled={ true }' /app/src/PostBodyEditor.jsx
