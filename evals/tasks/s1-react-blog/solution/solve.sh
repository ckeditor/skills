#!/bin/bash
# A correct integration of CKEditor 5, for the `oracle` agent of Harbor. `evals/scripts/selftest.js` uses it to show
# that the build and mount checks pass for a correct project.
set -euo pipefail
cd /app

npm install --no-audit --no-fund ckeditor5@49.2.1 @ckeditor/ckeditor5-react@12.0.0

cat > src/PostBodyEditor.jsx <<'JSX'
import { CKEditor } from '@ckeditor/ckeditor5-react';
import { Bold, BlockQuote, ClassicEditor, Essentials, Heading, Italic, Link, List, Paragraph } from 'ckeditor5';

import 'ckeditor5/ckeditor5.css';

const config = {
	licenseKey: 'GPL',
	plugins: [ Essentials, Paragraph, Heading, Bold, Italic, Link, List, BlockQuote ],
	toolbar: [ 'heading', '|', 'bold', 'italic', 'link', 'bulletedList', 'numberedList', 'blockQuote', '|', 'undo', 'redo' ]
};

export default function PostBodyEditor( { value, onChange } ) {
	return <CKEditor editor={ ClassicEditor } config={ config } data={ value } onChange={ ( event, editor ) => onChange( editor.getData() ) } />;
}
JSX

node --input-type=module -e "
import { readFileSync, writeFileSync } from 'node:fs';
const file = 'src/App.jsx';
const source = readFileSync( file, 'utf8' )
	.replace( \"import './App.css'\", \"import './App.css'\nimport PostBodyEditor from './PostBodyEditor.jsx'\" )
	.replace( /<textarea[\s\S]*?\/>/, '<PostBodyEditor value={body} onChange={setBody} />' );
writeFileSync( file, source );
"
grep -q PostBodyEditor src/App.jsx
