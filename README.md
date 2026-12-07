# Choose Your Story 📄✏️

Remember folding a sheet of paper, writing a story on it, and letting a friend pick which flap to open next? This is that, on digital paper.

* **Read**: each page arrives as a folded note that unfolds. Pick a choice, and the paper folds back up and the next page unfolds.
* **Create**: anyone can make a story on sheets that look like paper (plain, lined, grid, dotted or kraft):
  * **Page size**: one fold square (¼ sheet, the classic folded-paper size and the default), a tiny ⅛ note, a half sheet or a full sheet. Changing it later resizes everything to fit.
  * **Cover page**: an optional cover that readers see first, with an "Open the story" button. It also becomes the picture on the story's card.
  * **Click to edit**: click anything already on the page to change it, even with the pen out. A tap picks it up, and dragging across it still draws.
  * **Drawing**: pen (pressure-sensitive with a stylus), highlighter, eraser, line, arrow, rectangle and oval (outlined or filled), 12 colors plus any custom color, adjustable size, undo and redo
  * **Text**: boxes you can place anywhere, with 7 fonts (handwriting, marker, typewriter, storybook…), bold, italic, underline, strikethrough, color for individual words, alignment, sticky-note and card backgrounds, and rotation
  * **Pictures**: add from your photo library or files, **paste** (Ctrl+V or ⌘V, or the paste button), or drag and drop; then move, resize, rotate, layer, and "tape" them to the page
  * **Pages and choices**: link pages with choices, make new pages straight from a choice, mark the start page, preview, and get warnings about loose ends
* **Publish or unpublish**: published stories appear for everyone. Only the author can edit their own stories.
* Works on phones, tablets and desktops.

## Running it

The site is plain HTML, CSS and JavaScript. There is no build step.

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>. Until Firebase is connected, it runs in **demo mode**, which saves to your browser only and includes an example story.

## Connecting Firebase (so everyone can share stories)

See **[FIREBASE_SETUP.md](FIREBASE_SETUP.md)**. In short:

1. Create a Firebase project and add a web app.
2. Paste its config into `js/firebase-config.js`.
3. Enable **Anonymous** sign-in.
4. Create a Firestore database and publish `firestore.rules`.
5. Deploy with `firebase deploy`, or use GitHub Pages.

## Files

| File | What it does |
| --- | --- |
| `index.html` | Page shell |
| `css/styles.css` | All styling: paper textures, creases, fold animation |
| `js/app.js` | Router and story library |
| `js/reader.js` | Reading view |
| `js/editor.js` | Story maker (drawing, text, pictures, pages, choices) |
| `js/paper.js` | Renders a page and does the fold/unfold animation |
| `js/store.js` | Saves and loads from Firebase, or from the browser in demo mode |
| `js/sanitize.js` | Cleans everything loaded from the database (anyone can upload!) |
| `js/sample.js` | Example story for demo mode |
| `js/firebase-config.js` | **Your Firebase config goes here** |
| `firestore.rules` | Who can read and write what |
| `firebase.json`, `firestore.indexes.json` | Firebase Hosting and index config |

## Keyboard shortcuts (story maker)

`V` select · `P` pen · `M` highlighter · `E` eraser · `L` line · `A` arrow · `R` rectangle · `O` oval · `T` text · `Ctrl+Z` / `Ctrl+Shift+Z` undo/redo · `Delete` removes the selected item · `Ctrl+S` save · `Ctrl+V` paste a picture

When reading, press `1`–`9` to pick a choice and `Backspace` to go back.
