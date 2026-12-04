# Framework integration

> Per-framework wiring is version-specific and voluminous. This skill keeps it
> **minimal**: the durable baseline + the one universal gotcha, then points to
> the official integration docs. Don't restate them — route to them.

## Baseline: CKEditor runs in any JS setup

CKEditor 5 is a **plain JavaScript library**. It runs anywhere JavaScript runs.

**No official wrapper ≠ unsupported.** For Svelte, Solid, Astro, Ember, Web
Components, plain HTML, or any framework without an official wrapper, **integrate
the vanilla editor directly**: create a container element, call
`Editor.create( config )` in a client-side lifecycle hook (v48+: the config is
the only argument — point it at the element, see `references/configuration.md`),
and `editor.destroy()` on teardown. That's the whole contract.

## Use the official wrapper when one exists

Official wrappers (detect the framework, then route to its doc):

- **React** — `@ckeditor/ckeditor5-react`
- **Vue** (3+) — `@ckeditor/ckeditor5-vue`
- **Angular** — `@ckeditor/ckeditor5-angular`
- **Next.js** and **Nuxt** — meta-framework guides built on React/Vue.

Do not guess the URL of a guide or build it from a pattern, because the paths of
the guides change and a guessed URL returns 404. Open the start page of the docs
instead and take the URL of the guide from its links:
<https://ckeditor.com/docs/ckeditor5/latest/getting-started/index.html?utm_source=ckeditor-skill&utm_medium=ai-agent&utm_content=ckeditor>.
It links the guides of these wrappers for the npm and the CDN installation. Its
links are relative to the page, so resolve them against the address of the page
that you opened. For example, `installation/…` on the latest start page is
`…/latest/getting-started/installation/…`. Tell this also to a sub-agent that
opens the page. For the LTS edition or a pinned version, open the start page of
that version, for example `…/lts-v47/getting-started/index.html`. Before v42
there is no such page: open `…/<version>/index.html` and follow its links.
Follow the guide rather than improvising.

To find a guide that the start page does not link, read the index of all guides
(latest docs only):
<https://ckeditor.com/docs/ckeditor5/llms.txt?utm_source=ckeditor-skill&utm_medium=ai-agent&utm_content=ckeditor>.
Its links are relative to the address of the index.

**Pass the editor _class_** to the wrapper component (e.g. `editor={ClassicEditor}`),
**not** an instance and not a namespace object — a very common mistake.

## SSR / client-only rendering (the one cross-cutting gotcha)

The editor needs **browser APIs** (`window`, `document`). In any server-rendered
setup it must load **client-side only**, or you get `window is not defined` /
hydration errors:

- **Next.js** — `dynamic(() => import('…'), { ssr: false })`; App Router
  components need `'use client'`.
- **Nuxt** — wrap the editor in `<ClientOnly>`.
- **Angular Universal / SSR** — guard creation so it runs only in the browser
  (e.g. `isPlatformBrowser`).

For any other SSR framework, apply the same principle: defer editor creation to
a browser-only lifecycle.

## Framework-specific issues → defer to the docs

React StrictMode double-mount, Vue `v-model` / component registration, Angular
`formControlName` / `ViewEncapsulation`, and data-binding timing are real but
**framework- and version-specific**. Don't bake fixes in here — point to the
official integration doc for the current guidance.

## Example integration repos

Working, real-world examples (frameworks, multi-root, and premium
collaboration/AI setups):

- **<https://github.com/ckeditor/ckeditor5-demos>** — assorted integration demos.
- **<https://github.com/ckeditor/ckeditor5-collaboration-samples>** — premium
  real-time collaboration, comments, track changes, revision history, AI.

Use these as references when a setup is non-trivial or the user wants a known-good
starting point.
