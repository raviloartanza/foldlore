# Security — Asterism

<!-- SECURITY owns what is protected and how in this application. The security baseline every application shares lives in the workspace's STACK.md and is not repeated here; the general architecture lives in ARCHITECTURE.md. A section that does not apply keeps its heading and says why in one line. -->

## Assets and Threats

| Asset | Threat | Answer |
| --- | --- | --- |
| What a visitor writes, pastes, and draws: private by nature | A script that is not ours runs in the page and sends the book away | No third-party script except Cloudflare's analytics; the content security policy below allows no other address to run code or receive data |
| The same | The owner of Asterism, or its host, reads it | It never leaves the browser (PRD FR-23); no server route accepts it |
| The place a photo was taken | A shared picture or book file gives away a home address | Photos are written anew on import, without metadata (Input Validation) |
| The visitor's book as a whole | It is lost: storage cleared, full, or removed by the browser | Automatic saving, a warning when storage fails, the book file and its reminder (PRD FR-22, FR-24, FR-30) |
| The visitor's browser | A book file made to do harm is opened | The file is read as data and checked field by field (Input Validation) |

Who might attack: someone who sends a visitor a prepared book file or picture, or someone who gets code into a dependency. Friends are meant to send each other book files (PRD FR-46), so a file from someone else is the ordinary case and not the exception. There is no account to steal and no database to break into.

## Trust Boundaries

| Boundary | Check |
| --- | --- |
| A file from the device to a book (photo, book file) | Type, size, and content checks before anything is stored |
| Browser storage to the application | Each record is read through the same schema as a book file; one that does not fit is set aside and reported, never guessed at |
| Text a visitor typed to the page, a picture, or a PDF | Always text: set through `textContent` or a form control, drawn with `fillText`, never as HTML |
| The application to the internet | Nothing crosses but the application's own files and Cloudflare's analytics |

## Authentication and Authorization

Does not apply: there are no accounts, and nothing on the server belongs to a visitor. Whoever uses the same browser profile can open the book in it; the interface says so where it explains the book file.

## Data Protection

- The book is private data. It is kept in the browser's storage, not encrypted by Asterism, and protected by the device's own lock. Asterism offers no lock and no PIN, because one without encryption would only look safe, and the interface says so where it explains the book file.
- A book file is not encrypted either; the panel that saves it says that whoever has the file can read the book and pass it on.
- A book file holds only the photos and cut-outs that stand on its pages, never the rest of "My stickers".
- A book opened from a file is held in memory only, until the visitor makes it their own.
- Starting a new book or replacing the book deletes its record, its pages, and every photo that no cut-out in "My stickers" uses.
- Analytics see an address and a visit, never a title: the book's title is in no URL, no page title, and no log.

## Secrets Management

Does not apply: Asterism has no key, no outside service, and no secret, in staging and in production alike.

## Input Validation

- **Photos.** Accepted: JPEG, PNG, and WebP by content and not by name, up to 40 MB and 50 megapixels. Each one is decoded by the browser, scaled to at most 2,048 px on its longer side, and written anew, which leaves its metadata behind; the original is not kept. SVG files are refused, because an SVG can carry a script.
- **Book files.** The same checks for a friend's book and for one's own backup. The header, the version, and the length of the manifest are checked first, then the size of the whole file. The manifest is checked against a schema that lists every field, with ranges for every number and lengths for every text; an unknown field is dropped, a wrong one stops the import with a sentence that says so. Each photo's offset and length must lie inside the file, and its bytes go through the same path as a photo from the device. The format holds nothing compressed besides the photos, so a small file cannot unpack into a huge one.
- **Numbers.** Positions, sizes, and angles are held inside fixed ranges, so that a file cannot ask for a canvas the browser cannot give.
- **Lines and strokes.** A constellation has 3 to 12 stars inside its square. The number of points in a drawing, a cutting line, and a page has an upper limit, on input and on import alike.
- **Address.** The application reads no parameter from its address.

## Content Security Policy

Stricter than the host's (STACK.md, Headers), set in the Next.js configuration and its proxy, with a new nonce for each response:

| Directive | Allows |
| --- | --- |
| `default-src` | `'self'` |
| `script-src` | `'self'`, the nonce, `https://static.cloudflareinsights.com` |
| `style-src` | `'self'`, `'unsafe-inline'`, because items are placed with inline styles |
| `img-src`, `media-src` | `'self'`, `blob:`, `data:` |
| `font-src`, `connect-src` | `'self'` |
| `worker-src` | `'self'` |
| `form-action`, `frame-ancestors`, `object-src` | `'none'` |
| `base-uri` | `'self'` |

`Permissions-Policy` turns off the camera, the microphone, and the location, which Asterism does not use.

## Dependencies

Every package runs in the same page as a visitor's diary, so each one is a way in. Asterism keeps to those `docs/ARCHITECTURE.md` (Technology Stack) names, and a new one is the Tech Lead's decision, never the Engineer's.

## Logging and Audit

The server logs requests for static files only. The application sends no errors anywhere: a failure is shown to the visitor, and the console never holds text, titles, or file names from a book.

## Review Checklist

- [ ] No new request leaves the browser, and the content security policy is unchanged or stricter.
- [ ] Nothing a visitor typed or loaded reaches `innerHTML`, `dangerouslySetInnerHTML`, or an SVG that is parsed as markup.
- [ ] Every new field of a book is in the schema, with its range or its length, and in the test that opens a damaged book file.
- [ ] A photo with a location in its metadata has none after import; the test still proves it.
- [ ] No title, text, or file name is written to the console, a URL, or the page title.
- [ ] No package was added that `docs/ARCHITECTURE.md` does not name.
