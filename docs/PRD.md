# PRD — Asterism

<!-- The PRD owns the "what" and the "why". Technology choices live in ARCHITECTURE.md; look and brand live in DESIGN.md. -->

## Background

People who keep a diary or a scrapbook enjoy the object as much as the content: a cover of their own, the weight of the paper, a sticker pressed down with a thumb. Digital tools give them a flat canvas and a row of templates instead. The result can be shared, but making it feels like office work, and the diary itself usually sits behind an account on someone else's server.

Asterism gives that pleasure back. A visitor finds one closed leather book in a night sky, joins the unlit stars on its cover into a figure of their own, and the line turns to gold, the clasp gives way, and the book opens. Its pages are theirs to fill with writing, stickers, photos, and drawings. There is one book and nothing to choose: everybody gets the same one, made as well as it can be, and nobody's looks the same, because nobody draws the same figure. It stays on the visitor's own device, and any page of it, or all of it, can leave as a picture, a document, a short video, or a book file a friend can open and leaf through.

## Goals

1. A first-time visitor sees the book at once and is on its first page within 15 seconds, by doing something they enjoy and without instructions.
2. The book is still there, unchanged, when the visitor comes back, and can be carried to another device in one file.
3. Any page, and the whole book, can leave in a form that suits where it goes: a feed, a story, a chat, a printer, or a friend's hands.
4. The visit feels like handling a real and slightly magical book: nobody mistakes it for a template editor.
5. Every feature works on a laptop, a tablet, and a phone. The laptop comes first, because that is where making a book is most comfortable.

## Non-Goals

- Accounts, sign-in, and storage on a server. The book lives in the visitor's browser (FR-23).
- A link that opens a book for someone else, a public gallery, comments, and working on one book together. A book file does the first without a server (FR-46).
- Selling anything: no payments, no paid stickers, no advertisements.
- Several books, and a choice of cover, leather, or template. There is one book.
- Decorating the cover beyond its constellation and its title. A visitor's time goes to the pages.
- Astronomy. The sky is a place, not a lesson: its stars are not real ones, and nothing is said about signs or fate.
- A lock or a PIN on a book (`docs/SECURITY.md`, Data Protection).
- Generated content: Asterism writes and draws nothing on the visitor's behalf.
- Printing and binding services.

## User Personas

When their needs conflict, the Decorator comes first: that persona uses every feature, so serving it serves the others.

### The Diarist

Writes for themselves, a few times a week, mostly in the evening. Wants a private place that feels like a notebook of their own, in handwriting they like. Held back by applications that ask for an account before the first sentence, and by not knowing who can read the entries.

### The Decorator

Loves scrapbooks, washi tape, and stickers, and collects ready-made ones. Wants to compose a page by hand: layer, tilt, tear, and overlap. Held back by paper supplies that cost money and by digital tools that snap everything to a grid.

### The Sharer

Posts to Instagram, TikTok, or WhatsApp. Wants a page that looks handmade and a clip of it being turned, in the right size without cropping. Held back by having to film a real book or rebuild the look in a video editor.

## Functional Requirements

<!-- One row per requirement. Numbers are never reused; documents and commits refer to these numbers. -->

Withdrawn with the first theme, and never used again: FR-02 to FR-07, FR-21, FR-31, FR-34. Withdrawn before it was built, with the idea of several books: FR-35, FR-39, FR-42.

### From arriving to an open book

| ID | Requirement | Persona | Priority |
| --- | --- | --- | --- |
| FR-47 | **One book, seen at once.** Whoever arrives sees the book: closed, in the middle of the sky, with nothing before it and nothing to choose. Its gold and its leather answer the pointer. | All | Must |
| FR-38 | **Join the stars.** On the cover of a book never opened lie unlit stars, and one short line says what to do. The visitor draws from star to star, by dragging, by tapping one star after another, or by keyboard, in any figure they like: 3 to 12 stars. The line turns to gold as it is drawn. The last star can be taken back, and from the third star on a button ends the figure and opens the book. A control draws a figure for those who would rather not. | All | Must |
| FR-43 | **Opening.** When the figure is finished, light runs over the gold, the clasp gives way, the cover swings, light comes out of the pages and settles, and the book lies open and ready to fill: about 3 seconds. A click makes the same movement run on to its end quickly; it never jumps. The figure stays on the cover for good. | All | Must |
| FR-40 | **Coming back.** The book waits closed with its gold on it; one click opens it at the page where it was last left. | All | Must |
| FR-41 | **A page lights a star.** In the sky around the book one star lights for each filled page, counted by the most the book ever had, so none goes out until a new book is started. | Diarist, Decorator | Must |
| FR-08 | **Title.** The book may have a title of up to 60 characters. It is never asked for: a quiet field above the open book and below the closed one takes it at any time. It is stamped in gold on the cover and names the PDF, the video, and the book file. The cover carries the constellation and the title and nothing else. | All | Must |
| FR-09 | **Starting a new book.** Below a closed book that has its figure stands a quiet "Start a new book", always in sight. The new book takes the place of the old one: after a dialog that names the title and the number of filled pages and offers to save the book's file first, the gold leaves the cover and rises into the sky, the pages are blank, the title is gone, the stars on the cover are unlit and can be joined again, and the page stars in the sky go out. This change takes 2 seconds and is always seen in full. "My stickers" (FR-32) stay. | All | Must |

### Filling a page

| ID | Requirement | Persona | Priority |
| --- | --- | --- | --- |
| FR-10 | An open book is ready to fill at once. In a book without any item the first page carries one short invitation, which goes with the first item and is in no export. The laptop shows two facing pages; the phone shows one page at a time. | All | Must |
| FR-11 | **Write.** A tap on the page starts a text box in place, typed with the device's own keyboard. A text box can be moved, resized, and tilted. It stops growing at the bottom of the page and then offers to continue in a new text box on the next page. | Diarist | Must |
| FR-12 | **Text bar and text panel.** At the selected text stands a small bar with what is used most: typeface, size, bold, italic, underline, colour, alignment. One button on it opens the text panel beside the book with everything: the ready styles (FR-44), size, weight, letter spacing, line spacing, colour, finish (FR-45), and alignment. Only the weights a typeface has are offered. On the phone the bar stands on the keyboard and the panel rises from below. | Diarist, Decorator | Must |
| FR-44 | **Ready styles.** Eight finished styles of writing, each a typeface, size, spacing, colour, and finish that belong together (`DESIGN.md`, Ready Styles). One tap applies one, and everything in it can still be changed. | All | Must |
| FR-45 | **Ink or foil.** Writing is printed in ink or stamped in gold or silver foil. | Decorator | Must |
| FR-13 | **Sticker catalogue.** A panel of stickers made for Asterism, in named groups, themed and general (`DESIGN.md`, Stickers), with search. A sticker is peeled off and pressed onto the page by drag or by tap, then moved, resized, and tilted. Every page takes any mix of writing, stickers, photos, tape, and drawing, one over another. | Decorator | Must |
| FR-33 | **Tape.** Tape is pulled from a roll in the sticker catalogue to any length and angle. Its pattern does not stretch and its ends are torn. | Decorator | Must |
| FR-14 | **Photos.** Pictures from the device are placed on the page, cropped, and given a mount: none, white border, photo corners, taped, or torn edge. | All | Must |
| FR-32 | **Cut out.** A visitor cuts a photo into a sticker by drawing the cutting line by hand; the result gets the pale die-cut edge of a paper sticker. It is kept in the group "My stickers" for further use. Taking it out of that group changes no page. | Decorator | Must |
| FR-15 | **Draw.** Freehand drawing with a pen, a marker, gold ink, and an eraser, by mouse, finger, or stylus, in a choice of colours and widths. | Decorator, Diarist | Must |
| FR-16 | **Paper.** Each page's paper can be changed, or that of all pages at once: plain, plain with texture, lined, squared, or dotted, each in white, cream, grey, or black, and nothing more. A new book starts with plain white paper, and an added page takes the paper of the page before it. On lined and squared paper writing sits by itself on the lines, a little above them; text that is tilted goes free. | All | Must |
| FR-17 | **Pages.** The book starts with 12 pages. Pages can be added, removed, and put in another order, up to 60, from an overview that also jumps to a page. | All | Must |
| FR-18 | Pages turn by a button, by dragging a page corner, by the arrow keys, or by a swipe, and the paper bends as it turns. | All | Must |
| FR-19 | Every item on a page can be brought forward, sent back, duplicated, and removed. | Decorator | Must |
| FR-20 | Undo and redo cover every change to the book since it was opened, and end when it is closed. | All | Must |

### Keeping and sharing

| ID | Requirement | Persona | Priority |
| --- | --- | --- | --- |
| FR-22 | Changes are saved by themselves within a second. The interface shows whether the last change is saved. | All | Must |
| FR-23 | The book is kept in the visitor's browser only. No text, photo, or drawing is sent to a server. | Diarist | Must |
| FR-30 | When storage is full or refused, the visitor is told at once, in plain words, and can still save the open book as a file. | All | Must |
| FR-37 | A book that is open in one tab cannot be filled in another; the second tab says so. | All | Must |
| FR-46 | **The book file.** The book is saved as one file of its own format, `.asterism`, which goes to a friend by any chat, mail, or drive, and is opened only in Asterism: by a button, or by dropping it on the window. The book in it appears closed, with its own gold, is opened with one click, and is read and leafed through without any tool in the way. The reader's own book is not touched, and nothing of the file is stored. "Make it my book" puts it in the place of the reader's own, after a dialog that offers to save that one first; a reader without a book of their own gets no dialog. This is also how a book moves from a laptop to a phone. | Sharer, Diarist | Must |
| FR-24 | **Backup.** The same file is the backup. The interface says plainly that the book lives in this browser, and a quiet note beside the closed book reminds the visitor when it has changed on more than 10 pages, or 14 days have passed since its last file while it changed. The reminder never appears while a page is being filled. | All | Must |
| FR-25 | **Share as a picture.** One page, two facing pages, or every page at once, as PNG, in three shapes: the pages themselves (one page 3:4, 1080×1440; two pages 3:2, 2160×1440), a story (9:16, 1080×1920), and a square post (1:1, 1080×1080). In the last two the page lies on a background the visitor picks: the night sky, the ivory chart, or a map colour. | Sharer | Must |
| FR-26 | **Share as a document.** The whole book, cover included, as PDF. Its pages are pictures: their text cannot be searched or copied. | All | Must |
| FR-27 | **Share as a video.** A silent clip that looks like someone opening the book, upright 9:16 and up to 30 seconds: the constellation on the cover lights up, the cover opens, the pages the visitor picked turn, about ten turns at most, and the book closes, before the living sky by night or on the ivory chart. A browser that cannot make video says so and offers the picture and the document. | Sharer | Must |
| FR-28 | A finished file goes to the device's share menu where the browser has one, and can always be downloaded. The share panel says in one line what each form is good for. | Sharer | Must |
| FR-36 | **The Asterism mark.** The story, the square post, and the video carry the application's name, small, beside the page. The visitor can turn it off, and the choice is remembered. A picture of the pages themselves and the PDF never carry it. | Sharer | Must |

### Everywhere

| ID | Requirement | Persona | Priority |
| --- | --- | --- | --- |
| FR-01 | A visible link leads to the contact section of the main application, to report a problem (the workspace's STACK.md, Public use). | All | Must |
| FR-48 | **A living sky.** The sky around the book moves by itself on every device: the chart turns, star mist flows, stars twinkle, now and then a star falls; by day the shadows of clouds cross the paper. Its depths also follow the pointer on a laptop and a finger on a phone. Behind the open book the same sky goes on, dimmer and slower, and still seen to move. One small button holds it still, and the choice is remembered. | All | Must |
| FR-29 | Theme mode: dark is the night sky, light is the ivory printed star chart, and system follows the device. The default is dark. The choice is remembered. The pages of a book look the same in every mode. | All | Must |

## Non-Functional Requirements

Performance, devices, and the frame rate of the 3D scene follow the Quality bar of the workspace's `STACK.md`; the rows below add to it.

| ID | Requirement | Measure |
| --- | --- | --- |
| NFR-01 | Interface language | English |
| NFR-02 | Earnings | None of any kind |
| NFR-03 | Drawing feels immediate | A stroke, and the line between stars, follows the pointer within 50 ms on a laptop and on a phone |
| NFR-04 | A page is sharp while it is being filled | Text is drawn by the browser itself at the device's full pixel density |
| NFR-05 | What is exported is what was on the page | The exported picture and the page on the screen match in a visual test: same line breaks, same positions within 1 px at 1080 px wide |
| NFR-06 | Large books stay usable | A book of 60 pages and 100 photos opens within 2 s and turns a page without a pause over 100 ms on a laptop |
| NFR-07 | Export time | A PDF of 24 pages within 15 s, a 15-second video within 30 s, on a laptop; progress is shown and the export can be cancelled |
| NFR-08 | Accessibility | WCAG 2.2 level AA for the interface; every feature works by keyboard except those that are the path of a hand: drawing (FR-15) and cutting out (FR-32) |
| NFR-09 | Works without WebGPU | The same scene on WebGL 2; without either, the book appears flat with every feature present |
| NFR-10 | Every asset is finished work | Each sticker, tape, paper, and ready style, and the book itself, meets the six points of `DESIGN.md` (Craft of Every Asset), shown by its rendering at 64 px, at full size, and beside its group; every one is made for Asterism, and no placeholder is in `v1.0.0` |
| NFR-11 | The highest visual quality without giving up performance, on any device | The frame rates of the workspace's `STACK.md` (Quality bar) are held with every effect of `DESIGN.md` present. Where both cannot be had, every alternative is tried first; a trade-off that remains is the PO's to decide and is never made silently |
| NFR-12 | The first act waits for nothing | The book is seen and its first star answers the pointer as soon as the page is painted, before any 3D code has loaded |

## Success Metrics

There is no target number. Asterism succeeds when the PO, handling it at staging and in production, finds the quality and the impression they wanted. Cloudflare Web Analytics counts visits for information only, and nothing is measured about what visitors do inside a book (FR-23).

## Release Scope

`v1.0.0` holds every requirement above. Next, once the PO asks: sound, installing the application and using it without a connection. Deferred without a number: links that open a book, storage in the cloud with an account, and more than one book.
