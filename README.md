# MyKeyHome

A private house you walk through in 3D. Write on the walls, label the doors,
lock up, and find everything where you left it, even 20 years later.

Several people can each have their own house on one device, with their own key.
House names can be read by anyone using the device; everything inside is locked.

Nobody else can enter. There is no account and no server, and the page is not
able to send anything anywhere.

## Play

Needs Node.js. Then open http://localhost:5290

    npm start

Always use this same address: the browser keeps houses per address, so they do
not show up on another port. If another program is using it, close that first.

Houses made before 24 December 2026 are at the old address, port 5178. To move
one: `npm run start:old`, open http://localhost:5178, go in and **Save a copy**.
Then `npm start` and use **Open a saved copy** at the new address.

Run the tests with `npm test`.

## Building a room

Walk into a room and press **Build room**. Add walls, windows and furniture, drag
them with a finger or the mouse, and turn, resize or colour them. The doorway
always stays free, so a room can never lock you out.

## On a phone

The game is ready to be added to the Home Screen and to open without internet,
but it must first be served from an `https` address. GitHub Pages does that: every
push to `main` is tested and then `app/` goes online
(`.github/workflows/pages.yml`). Run `npm run release` before every push, so
phones notice the new version. Only the empty game goes online.
Houses stay on the device they were made on.

## Keeping it for 20 years

- Houses are stored in the browser (IndexedDB). Clearing the browser's data deletes it,
  and browsers sometimes do that by themselves, so use **Save a copy** and keep
  the file somewhere safe.
- The copy is locked with your key. A lost key cannot be recovered by anyone.
- **Change the key** at the front door needs the current key. Copies saved before
  the change still open with the old key.

## The saved file

Written down so a copy can be opened without this game. It is JSON, and every
binary value is base64:

- `kdf`: PBKDF2 with SHA-256, using `salt` and `iterations`, over the key as
  UTF-8 text (Unicode NFKC). It gives 32 bytes.
- `cipher`: AES-256-GCM with a 12-byte `iv`.
- `data`: the encrypted bytes, with the 16-byte GCM tag at the end.

Decrypted, it is JSON again. `rooms` holds the furniture of each room that was
changed (`app/src/layout.js` explains the numbers). `surfaces` holds each wall and door with the date
(`at`) and `items`, in the order they were made: `text` (`v` is the words), `pen`
and `spray` strokes, `stamp` and `fill` (the wall's colour). Sizes and positions
are in metres from the top-left corner. `test/crypto.test.js` has a working
example that opens a house without the game's code.

## Where things are

- `app/src/crypto.js`: locking and unlocking the house
- `app/src/saver.js`, `store.js`: saving, copies and importing
- `app/src/world.js`: the rooms, doors, furniture and character
- `app/src/layout.js`, `things.js`, `builder.js`: furniture, windows and building
- `app/src/surface.js`, `stamps.js`, `editor.js`: writing and painting on walls
- `app/src/main.js`: walking, camera, buttons and the front door
- `app/sw.js`, `manifest.webmanifest`, `icons/`: installing and offline use
- `app/vendor/`: Three.js 0.188.0, copied in so nothing is downloaded
