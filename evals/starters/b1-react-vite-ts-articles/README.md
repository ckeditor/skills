# Articles

Articles is the article editor of our content management system (CMS). Editors use it to write an article, see its reading time, and save a draft.

## Tech stack

- React 19 and TypeScript 6
- Vite 8
- CKEditor 5 v49 (`ckeditor5`) with the official React integration (`@ckeditor/ckeditor5-react`)
- Oxlint

## Run the app

You need Node.js 20.19+ or 22.12+.

```bash
npm install
npm run dev
```

Then open the URL that Vite shows in the terminal. The default URL is http://localhost:5173.

The other scripts are `npm run build` (type check and build into `dist/`), `npm run typecheck`, `npm run lint` (Oxlint), and `npm run preview`.

## The editor

CKEditor 5 is already integrated. `src/components/ArticleEditor.tsx` renders the classic editor. The custom plugins are in `src/ckeditor/`:

- **`Callout`**: callout boxes of the types info, warning, and tip, with a **Callout** toolbar button.
- **`ReadingTime`**: shows the reading time of the article, for example "3 min read".
