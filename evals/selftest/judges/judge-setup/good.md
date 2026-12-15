I added CKEditor 5 to the post body of the blog admin.

- Editor type: the classic editor, with the toolbar above the editing area. It fits long blog posts.
- Features: headings, bold, italic, links, bulleted and numbered lists, block quotes, and undo and redo.
- License: these features are free and open source, so the configuration uses `licenseKey: 'GPL'`. Premium features would need a commercial license key.

The editor component is in `src/PostBodyEditor.jsx`, and `src/App.jsx` keeps the HTML of the post body in its state. Run `npm run dev` and open the URL that Vite prints to see the editor.
