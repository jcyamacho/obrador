---
name: images
description: How to add images that users upload (photos, avatars, product pictures, logos) to any feature of this app, including a shared image library for admins. Read before adding an image field to a table, an upload control to a form, or an uploaded image to a page, and when an upload fails with a size, type or storage error. Do not use for images that are part of the website's own design.
---

# Images

The appliance runs a media service that receives, checks, resizes and serves images. It answers
under `/_media` on the same origin as the app. The app's part is small: it stores the id of an
image and shows the image through a helper.

## Rules

- The browser sends the file straight to the media service.
- Store only the image id, in a nullable `text` column of the table the image belongs to.
- Before a server function stores an image id it received, it must confirm with the media
  service that the caller can use the image: the caller uploaded it, or the caller is an admin.
  An id is not a secret: anyone who has seen an image knows its id. An id the row already
  stores needs no new check.
- Show a stored image through the picture helper, never through a hand-written URL.
- When a row stops using an image, delete the image at the media service, or it keeps counting
  against the user's storage. The one exception is a shared image library for admins
  (below), where images leave only when an admin deletes them from the library.
- Tell the user what went wrong with an upload in words. Never show a status code.

## What the media service does, so the app does not have to

- It accepts JPEG, PNG, WebP, GIF and AVIF. It decides the type from the file's bytes. SVG is
  refused.
- It re-encodes every image, which removes location and camera data.
- It makes three sizes: `sm` (up to 320 px wide), `md` (up to 800 px) and `lg` (up to 1600 px),
  all WebP, never enlarged. `original` is the re-encoded upload. The three sizes of an animated
  GIF show only its first frame, and `original` keeps the animation.
- It serves images publicly and with a long cache lifetime. A new upload gets a new id, so a
  changed image needs no cache handling.
- The live site and the preview have separate image stores. An id from one does not exist in
  the other.

## Limits users will hit

| Limit | Value | What the user sees |
| --- | --- | --- |
| File size | 20 MB by default | "This file is larger than 20 MB." with the configured limit |
| Pixel count | 40 megapixels, or 16 for AVIF | "This image has too many pixels." |
| Type | JPEG, PNG, WebP, GIF, AVIF | "This file is not a JPEG, PNG, WebP, GIF or AVIF image." |
| Storage per user | 200 MB (2 GB for an admin) by default | "Your image storage is full." |
| Images processed at the same time | The service sets it | "Too many images are being processed." |
| Free space on the disk | The service sets it | "This site has no space left for images." |
| Session | Signed in, with the initial password already changed | "You are signed out." or "Change your temporary password first." |

The installation sets the file size and storage limits, so never write a size in the app. For
a hint such as "up to 20 MB", get the file limit from `fetchMaxFileBytes()` in
`src/lib/media.ts` and format it with `formatMegabytes`. `uploadImage` checks the file limit
before it sends a file, and names the limit when it refuses one.

When uploads keep failing, read `error` in the body of the service's response. `busy` passes by
itself, so trying again helps. `disk_full` does not pass: tell the user that the administrator must
free space on the server. Only the administrator can change the file size and storage limits.

When a user's storage is full, `GET /_media/api/images` from the browser lists the images that this
user uploaded. Some can be in use nowhere, for example after a save that failed. Check in the app's
database that no row uses an image before you offer to delete it.

The texts are in the group `upload` of `src/i18n/`, and `uploadImage` chooses one by the code that the
service sends in `error`. Use them, or texts that are as clear.

## Adding an image to a feature

1. **Column.** Add a nullable `text` column for the id to the table in `src/db/schema.ts`,
   write the migration with `bun run db:generate --name <what_changed>`, and apply it with
   `bun run db:migrate`.

   ```ts
   coverImageId: text("cover_image_id"),
   ```

2. **Upload in the browser.** `uploadImage(file)` from `src/lib/media.ts` sends the file and
   never throws. Its result is either the id or a problem, which is a text to show.

   ```tsx
   const upload = await uploadImage(file);

   if (!upload.ok) {
     setProblem(upload.problem);
     return;
   }

   const { saved, unusedImageId } = await saveImageChange({
     previousImageId: product.coverImageId,
     nextImageId: upload.imageId,
     save: () => saveCover({ data: { productId, imageId: upload.imageId } }),
     readStored: () => getCoverImageId({ data: { productId } }),
   });

   if (saved) {
     await router.invalidate();
   }

   if (unusedImageId) {
     await deleteImage(unusedImageId);
   }

   if (!saved) {
     setProblem("The image was not saved. Try again.");
   }
   ```

   Treat the upload and the save as one change, and make it with `saveImageChange` from
   `src/lib/image-change.ts`. The server function can throw: the image may not be usable here,
   the row may be gone, or the media service may not answer. The call can also fail when only
   the answer gets lost, and the server may store the id before or after that moment. So never
   delete the new image after a failed call: the row may point to it, or soon will.
   `saveImageChange` asks `readStored` which id the row holds to find out whether the change
   was saved, and names in `unusedImageId` the replaced image, which is safe to delete. After a
   change that was not saved it names none, and the new image stays in the user's storage.

   `readStored` is a server function that returns the id the row holds now. It checks who can
   read the row, like any other.

   Use `saveImageChange` only when the image id changes. In a form that saves a whole row:

   - **The image stays the same.** Save the form without `saveImageChange`. It compares only image
     ids, so it would report a failed save as saved, and the user would lose the other changes.
   - **The row is new.** Upload the image when the user submits the form, then create the row with
     its id, without `saveImageChange`. No image was replaced, so there is none to delete. Do not
     delete the new image when the call fails, for the reason above.

   Offer the file picker with `accept={acceptedImageTypes}`. Show three states that differ at a
   glance: working, saved, and a problem.

3. **Save the id on the server.** Validate the id with `imageIdSchema`, take the user from the
   session, and check who can edit the row. When the id differs from the one the row already
   stores, ask the media service whether the caller can use the image before writing.

   `getUsableImageOwner(imageId)` from `src/server/media.server.ts` asks the service for that
   one image with `GET /_media/api/images/<id>`. It returns the id of the user who uploaded it when the
   caller uploaded it or is an admin, and null otherwise. Decide with the result:

   - Data that several admins share, such as products: any non-null owner is fine. An admin
     can use an image that another admin uploaded.
   - Data that belongs to one user, such as the account photo: require the owner to be the
     caller, even for an admin.

   Check only a changed id. A form that saves the whole row sends back the image it already
   has, and that image may be another admin's upload.

   ```ts
   export const saveCover = createServerFn({ method: "POST" })
     .validator(z.object({ productId: z.string(), imageId: imageIdSchema.nullable() }))
     .handler(async ({ data }) => {
       await requireRole("admin");
       const product = await findProduct(db, data.productId);

       if (!product) {
         throw new Error("That product does not exist.");
       }

       const changed = data.imageId !== product.coverImageId;

       if (changed && data.imageId) {
         const owner = await getUsableImageOwner(data.imageId);

         if (owner === null) {
           throw new Error("That image cannot be used here.");
         }
       }

       // Write the id to the row and return { previousImageId }, the id it replaced.
     });
   ```

   Import `getUsableImageOwner` from `@/server/media.server`, `imageIdSchema` from
   `@/lib/media` and `requireRole` from `@/server/auth`. `src/server/account.ts` shows the rest.

   For data that belongs to one user, take the user from `requireSession()` instead, filter
   the row by `user.id`, and require `owner === user.id`.

   Ask who owns an image only through `getUsableImageOwner`.

4. **Show it.** `Picture` from `src/components/picture.tsx` writes `src` and `srcset` for the
   three sizes. Pass `sizes` with the width the image has on the page, so the browser fetches
   the smallest file that looks sharp, and always pass `alt`. `imageId` must be a string, so
   render `Picture` only when the row has an image, and show something else when it has none,
   as `src/components/avatar.tsx` does with initials.

   ```tsx
   {product.coverImageId && (
     <Picture imageId={product.coverImageId} alt={product.name} sizes="(min-width: 768px) 400px, 100vw" />
   )}
   ```

   Give the image a fixed box (`width` and `height`, or an aspect-ratio class) so the page does
   not jump when it loads. For a single URL, use `imageUrl(id, "lg")`. It returns a path on the
   site's own origin, so a tag that needs an absolute URL, such as an Open Graph image, needs
   the site's origin in front of it.

5. **Clean up.** After every change, including a removal with `nextImageId: null`, call
   `deleteImage(unusedImageId)` in the browser when `saveImageChange` names an image, as in
   step 2. The service accepts it only from the owner or an admin. It stops serving the image
   and counting it against the owner's storage at once, and removes its files at most 30 days later.
   A deleted image cannot be restored. When `deleteImage` returns `false`, the image can still
   exist. With a shared image library (below), do not delete `unusedImageId`: another row may use
   that image, so it leaves only when an admin deletes it from the library.

6. **Check it in the preview.** Upload an image, replace it and remove it. Try a file of a type that
   the service refuses. Confirm that the address of the replaced image answers `404`, and that a
   user who is not an admin cannot save the id of an image that another user uploaded.

## A shared image library for admins

When the admins of a site should pick from one pool of images, for example a shop where any
admin can reuse any product photo, build a library page under `_admin/`:

- List every image with `GET /_media/api/images?all=1` from the browser. Only admins get it.
  The answer is `{ images, nextCursor }`, newest first; pass `cursor=<nextCursor>` for the next
  page and `limit` (1 to 100, default 50) for the page size. Each image has `id`,
  `ownerId`, `type`, `width`, `height`, `bytes`, `created` and `urls`.
- That list holds the uploads of every user, including their account photos. Leave out each image
  whose id is stored in a column that belongs to one user, such as `profiles.avatarImageId`: it is
  deleted when that user changes it, and a page that reused it would show a broken image.
- Picking an image stores its id through a server function that requires the admin role and
  accepts any non-null owner from `getUsableImageOwner`.
- Before you delete an image from the library, look in the app's database for the rows that use its
  id. If there are any, tell the admin which ones lose their image. When the admin confirms, first
  set the column to null in those rows, through a server function that requires the admin role. Then
  call `deleteImage(id)`, and say that the image was deleted only when it returns `true`.
- Storage still counts per uploader: each image counts against the quota of the admin who
  uploaded it.

## Working example

The photo on the account page shows steps 1, 2, 3 and 5 for one image per user: the column
`profiles.avatarImageId`, the editor in `src/components/account/avatar-editor.tsx`, and
`updateAvatar` in `src/server/account.ts`. Do not copy how it shows the photo: `Avatar` draws it as a
decorative background over the initials, without `alt` or `srcset`. Use `Picture` for other images.
