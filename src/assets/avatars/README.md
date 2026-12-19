# Avatars

Drop square images here (`.png`, `.webp`, `.jpg`, `.svg` or `.gif`, ideally 256×256 or larger) and
they appear in Account → Profile → Avatar after the next build. These are the only avatars offered
(besides initials).

- The file name becomes the avatar's id: `crazy-cat.png` is stored as `pk-crazy-cat`.
- Use lower-case letters, digits and hyphens, at most 39 characters; other files are skipped.
- Only use images you have the right to use. They ship with the app, so everyone can see them.
- Keep each file small (under about 200 KB; `.webp` is best): every image is bundled with the app.
- Removing a file later is safe: anyone who picked it sees their initials instead.
- Images in `moderators/` are a separate pack offered only to moderators (see the README there).
