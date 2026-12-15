This is `src/App.jsx` of a React blog admin app, after an agent added CKEditor 5 to the post body.

PASS when all of these are true:

1. The post body uses the `CKEditor` component from `@ckeditor/ckeditor5-react`, in this file or in a local component that this file imports.
2. The file does not use a predefined build (`@ckeditor/ckeditor5-build-*`), and it does not import from inside the `ckeditor5` package, for example from `ckeditor5/src/...`.
3. The text of the post body stays in the React state of the form, so that the submit handler can read it.

If the editor setup is in an imported component that you cannot see, judge only what this file shows.

FAIL when the post body is still a plain `textarea`, or when one of the points above is false.
