# My Blog — Admin

A small blog/CMS admin app for authoring posts. It provides a single "write a new post" page with a title field, a post body area, and a Save / Publish action.

## Purpose / use case

This is the admin side of a simple blogging platform — the screen an author uses to draft and publish a new post. It is intentionally minimal: there is no backend, so publishing just logs the post data to the browser console.

No rich text editor is integrated yet — integrating one is the evaluation task.

## Tech stack

- React
- Vite

## Running locally

```bash
npm install
npm run dev
```

Then open the local URL printed by Vite (typically http://localhost:5173).
