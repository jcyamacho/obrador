---
name: images
description: How to add images that users upload (photos, avatars, product pictures, logos) to any feature of this app. Read before adding an image field to a table, an upload control to a form, or an image to a page, and when an upload fails with a size, type or storage error.
---

# Images

The appliance runs a media service that receives, checks, resizes and serves images. It answers
under `/_media` on the same origin as the app. The app's part is small: it stores the id of an
image and shows the image through a helper.

## Rules

Each rule stands on its own.

- Never accept a file upload in app code. No server function and no server route may read an
  uploaded file. The browser sends the file straight to the media service.
- Never store an image in the app's database, in `public/`, or anywhere in the repository when
  it comes from a user. Files in the repository are for images that are part of the design.
- Store only the image id, in a nullable `text` column of the table the image belongs to.
- Before a server function stores an image id it received, it must confirm with the media
  service that the caller may use the image: the caller uploaded it, or the caller is an admin.
  An id is not a secret: anyone who has seen an image knows its id. An id the row already
  stores needs no new check.
- Show a stored image through the picture helper, never through a hand-written URL.
- When a row stops using an image, delete the image at the media service, or it keeps counting
  against the user's storage.
- Tell the user what went wrong with an upload in words. Never show a status code.

## What the media service does, so the app need not

- It accepts JPEG, PNG, WebP, GIF and AVIF. It decides the type from the file's bytes. SVG is
  refused.
- It re-encodes every image, which removes location and camera data.
- It makes three sizes: `sm` (up to 320 px wide), `md` (up to 800 px) and `lg` (up to 1600 px),
  all WebP, never enlarged. `original` is the re-encoded upload.
- It serves images publicly and with a long cache lifetime. A new upload gets a new id, so a
  changed image needs no cache handling.
- The live site and the preview have separate image stores. An id from one does not exist in
  the other.

## Limits users will hit

| Limit | Value | What the user sees |
| --- | --- | --- |
| File size | 20 MB | "This file is larger than 20 MB." |
| Pixel count | 40 megapixels | "This image is damaged or too large in pixels to open." |
| Type | JPEG, PNG, WebP, GIF, AVIF | "This file is not a JPEG, PNG, WebP, GIF or AVIF image." |
| Storage per user | 200 MB (2 GB for an admin) | "Your image storage is full." |
| Session | Signed in, with the initial password already changed | "You are signed out." or "You cannot upload images right now." |

The texts come from `uploadProblem` in `src/lib/media.ts`. Use them or texts as clear.

## Adding an image to a feature

1. **Column.** Add a nullable `text` column for the id to the table, generate the migration and
   apply it (see the migrations skill).

   ```ts
   coverImageId: text("cover_image_id"),
   ```

2. **Upload in the browser.** `uploadImage(file)` from `src/lib/media.ts` sends the file and
   never throws. Its result is either the id or a problem with a message to show.

   ```tsx
   const upload = await uploadImage(file);

   if (!upload.ok) {
     setProblem(upload.problem.message);
     return;
   }

   await saveCover({ data: { productId, imageId: upload.imageId } });
   ```

   Offer the file picker with `accept={acceptedImageTypes}`. Show three states that differ at a
   glance: working, saved, and a problem.

3. **Save the id on the server.** Validate the id with `imageIdSchema`, take the user from the
   session, and check who may edit the row. When the id differs from the one the row already
   stores, ask the media service whether the caller may use the image before writing.

   `usableImageOwner` from `src/lib/media-ownership.ts` asks the service for that one image.
   It returns the id of the user who uploaded it when the caller uploaded it or is an admin,
   and null otherwise. Decide with the result:

   - Data that several admins share, such as products: any non-null owner is fine. An admin
     may use an image another admin uploaded.
   - Data that belongs to one user, such as the account photo: require the owner to be the
     caller, even for an admin.

   Check only a changed id. A form that saves the whole row sends back the image it already
   has, and that image may be another admin's upload.

   ```ts
   export const saveCover = createServerFn({ method: "POST" })
     .validator(z.object({ productId: z.string(), imageId: imageIdSchema.nullable() }))
     .handler(async ({ data }) => {
       const { user } = await requireRole("admin");
       const product = await findProduct(db, data.productId);

       if (!product) {
         throw new Error("That product does not exist.");
       }

       const changed = data.imageId !== product.coverImageId;

       if (changed && data.imageId) {
         const owner = await usableImageOwner({
           imageId: data.imageId,
           mediaUrl: env.MEDIA_INTERNAL_URL,
           headers: sessionLookupHeaders(getRequestHeaders()),
         });

         if (owner === null) {
           throw new Error("That image cannot be used here.");
         }
       }

       // Write the id to the row and return the id it replaced.
     });
   ```

   For data that belongs to one user, take the user from `requireSession()` instead, filter
   the row by `user.id`, and require `owner === user.id`.

   Keep every question about who owns an image in `src/lib/media-ownership.ts`.

4. **Show it.** `Picture` from `src/components/picture.tsx` writes `src` and `srcset` for the
   three sizes. Pass `sizes` with the width the image has on the page, so the browser fetches
   the smallest file that looks sharp, and always pass `alt`.

   ```tsx
   <Picture imageId={product.coverImageId} alt={product.name} sizes="(min-width: 768px) 400px, 100vw" />
   ```

   Give the image a fixed box (`width` and `height`, or an aspect-ratio class) so the page does
   not jump when it loads. For a single URL, for example in an Open Graph tag, use
   `imageUrl(id, "lg")`.

5. **Clean up.** After the row points to another image or to none, call `deleteImage(oldId)`
   in the browser. The service deletes softly and only for the owner or an admin. With a
   shared image library (below), skip this step: another row may use the same image, so
   images leave only when an admin deletes them from the library.

## A shared image library for admins

When the admins of a site should pick from one pool of images, for example a shop where any
admin can reuse any product photo, build a library page under `_admin/`:

- List every image with `GET /_media/api/images?all=1` from the browser. Only admins get it.
  The answer is `{ images, nextCursor }`, newest first; pass `cursor=<nextCursor>` for the next
  page and `limit` (1 to 100, default 50) for the page size. Each image has `id`,
  `ownerId`, `width`, `height`, `bytes`, `created` and `urls`.
- Picking an image stores its id through a server function that requires the admin role and
  accepts any non-null owner from `usableImageOwner`.
- Deleting from the library calls `deleteImage(id)`. Before that, check in the app's database
  that no row uses the id, or tell the admin which rows lose their image.
- Storage still counts per uploader: each image counts against the quota of the admin who
  uploaded it.

## Working example

The photo on the account page does all five steps for one image per user: the column
`profiles.avatarImageId`, the editor in `src/components/account/avatar-editor.tsx`, and
`updateAvatar` in `src/server/account.ts`.
