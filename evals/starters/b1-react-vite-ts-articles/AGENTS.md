# Notes for AI coding agents

This repository is my own project, the article editor of our content management system (CMS). It is a React and TypeScript app on Vite with a working CKEditor 5 integration and two custom editor plugins.

## About this app

- `src/components/ArticleEditor.tsx` renders the CKEditor 5 classic editor with `<CKEditor>` from `@ckeditor/ckeditor5-react`.
- The custom plugins `Callout` and `ReadingTime` are in `src/ckeditor/`.
- `npm run dev` starts the app. `npm run build` type checks the code and builds the app.

## Ground rule: stay inside this directory
- Treat **this project directory as the entire codebase**. Do all your reading, searching, and work here.
- Do **not** read, open, or search files outside this directory — not parent directories, sibling folders, or anything else on this machine — for guidance, examples, or context. A developer integrating into their own project wouldn't have access to any of that, and neither should you.
- Using your normal tools, any documentation the task points you to, and the public internet is expected and fine — the rule above is only about not snooping unrelated local files.
