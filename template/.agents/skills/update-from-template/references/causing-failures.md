# How to cause failures in the preview

Run these snippets in the page that you check, in the preview.

## A page without a connection

```js
document.head.insertAdjacentHTML(
  "beforeend",
  `<meta http-equiv="Content-Security-Policy" content="connect-src 'none'">`,
);
```

Replacing `window.fetch` is not enough, because it does not affect the auth client. Reload the page
to connect it again.

## A photo that cannot be loaded

Upload a photo on the account page as the test user, and take its id and size from the address of
the image, `/_media/<id>/<size>`. Put both in this snippet:

```js
await fetch("/_media/api/images/<id>", { method: "DELETE" });
await fetch("/_media/<id>/<size>", { cache: "reload" });
```

The second request replaces the copy in the browser's cache, which would still show the photo.
Reload the page to see the result. Afterwards, remove the photo from the account.
