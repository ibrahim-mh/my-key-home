# MyKeyHome

A private house you walk through in 3D. Write on the walls, label the doors,
lock up, and find everything where you left it, even 20 years later.

You only pick a name. The game makes the key, shows it to you, and keeps the
house open on that browser, so coming back takes one tap. That also means anyone
who uses that browser can walk in: press **Leave**, then **Lock on this browser**
to make it ask for the key. Several people can each have their own house on one
device. House names can always be read by anyone using the device.

Nobody else can enter. There is no account. A house stays on the device unless you
choose **Keep my house online**, and then only the locked house is sent; see **Kept
online**. A photo you choose to turn into furniture is the one other thing that can
leave; see **Your own furniture**.

## Play

Needs Node.js. Then open http://localhost:5290

    npm start

Always use this same address: the browser keeps houses per address, so they do
not show up on another port. If another program is using it, close that first.

Houses made before 24 December 2026 are at the old address, port 5178. To move
one: `npm run start:old`, open http://localhost:5178, go in and **Save house file**.
Then `npm start` and use **Open a saved house** at the new address.

Run the tests with `npm test`.

## Walking

Tap or click where you want to go: the character finds the way there (`app/src/path.js`)
and the view follows. A tap on a closed door walks to it and opens it. A tap on a
wall, a mirror or an open door walks to it, and then its button is waiting. On a phone, dragging on the left half
is a joystick under the thumb, and dragging on the right half looks around. On a computer,
W A S D and the arrow keys work too, and a click on something near uses it at once.

## Building a room

Walk into a room and press **Build room**. Add walls, windows and furniture, drag
them with a finger or the mouse, and turn, resize or colour them. The doorway
always stays free, so a room can never lock you out.

## The makeup room

The first door on the left. Tap the mirror, or press **Look in the mirror**, to
change clothes, hair and hat, put on makeup, or press **Draw on my face** and use
the same brushes as on the walls. A wardrobe opens the clothes. Both can stand in
any room: they are in **Build room**. The boy and the girl each keep their own look.

## Your own furniture

**My own 3D** puts your real furniture in the room, from a photo or a `.glb` file.
Type how long the thing really is. The game shrinks the model and keeps it inside the
locked house.

A photo is turned into 3D by [Stable Fast 3D](https://huggingface.co/spaces/stabilityai/stable-fast-3d),
a free public demo that may be slow, limited or gone one day. The game asks first, and
sends only the part you cut out. This happens in `app/photo.html`, a separate page in a
sandboxed frame: the browser does not let it read the houses, the keys or the game, and
it can reach only that service. Check the service's licence before selling anything
made with it.

## Kept online

Optional, for each house. The game locks the house first and sends the locked house to
our server, again after a minute's pause in the playing and when you leave. On another
device, **Bring my house with its key** needs only the key.

- The server never gets the key, the name or anything inside. The address of a house is
  made from its key (HKDF-SHA256, empty salt, info `mykeyhome online address 1`, 32
  bytes as base64url), and the server stores only a fingerprint of that. It can see
  that a locked house exists, how big it is and the day it was last saved. Cloudflare,
  which runs it, sees internet addresses, as every host does.
- Only keys made by the game can go online, because a key someone made up can be guessed.
- A lost key cannot be recovered by anyone.
- Changed on two devices at once? Nothing is overwritten. The online one stays, and the
  other becomes a second house in the list.
- **Take it off the internet** deletes the online copy. **Change the key** moves it.

## The server

In `server/`: a Cloudflare Worker, with the locked houses in KV and a small list in D1.
It is meant for the Workers Free plan, where all three stop with an error at their limits
instead of charging. R2 has more room, but charges above its free amount, so it is not used.
The server's own limits (`LIMITS` in `server/houses.js`) are just inside the free ones.
It writes no logs.

To run it on this computer:

    cd server
    npm install
    npm run setup:local
    npm start

`app/src/server.js` holds its address, and `connect-src` in `app/index.html` must have
the same one. While it is empty the game does not mention keeping houses online.

To put it online the first time, in `server/`: `npx wrangler login`, then
`npx wrangler kv namespace create mykeyhome-houses` and `npx wrangler d1 create mykeyhome`.
Put both ids in `wrangler.jsonc`, then run
`npx wrangler d1 migrations apply mykeyhome --remote` and `npx wrangler deploy`.

## On a phone

The game is ready to be added to the Home Screen and to open without internet,
but it must first be served from an `https` address. GitHub Pages does that: every
push to `main` is tested and then `app/` goes online
(`.github/workflows/pages.yml`). Run `npm run release` before every push, so
phones notice the new version. A player gets it the next time they open the game,
or when they press **Leave**. Never clear the browser's data to get an update: that
also deletes the houses in it. Only the empty game goes online this way.

## Keeping it for 20 years

- Keep two things away from the browser: the key and the house file. Together they
  open the house in any browser with **Open a saved house**. One without the other
  is useless, and nobody can recover a lost key. For a house kept online the key is
  enough, but a file of your own does not depend on our server still being there.
- Houses are stored in the browser (IndexedDB). Clearing its data deletes them, and
  browsers sometimes do that by themselves. Safari can do it after a week without
  a visit, but not to the app on the Home Screen.
- The file holds the house as it was when you saved it. A yellow dot on **Save
  house file** means there are newer changes, so save it again.
- While a house is kept open, its key is stored in the browser next to it. The
  house file never contains the key.
- **Change the key** makes a new key. House files saved before that still open
  with the old one.

## The saved file

Written down so a copy can be opened without this game. It is JSON, and every
binary value is base64:

- `kdf`: PBKDF2 with SHA-256, using `salt` and `iterations`, over the key as
  UTF-8 text (Unicode NFKC). It gives 32 bytes.
- `cipher`: AES-256-GCM with a 12-byte `iv`.
- `data`: the encrypted bytes, with the 16-byte GCM tag at the end.

Decrypted, it is JSON again. `rooms` holds the furniture of each room that was
changed (`app/src/layout.js` explains the numbers). `me` is `boy` or `girl`. `models` holds
the player's own 3D models (`app/src/own.js` explains them). `surfaces` holds each wall and door with the date
(`at`) and `items`, in the order they were made: `text` (`v` is the words), `pen`
and `spray` strokes, `stamp` and `fill` (the wall's colour). Sizes and positions
are in metres from the top-left corner. `test/crypto.test.js` has a working
example that opens a house without the game's code.

## Where things are

- `app/src/crypto.js`: locking and unlocking the house
- `app/src/saver.js`, `store.js`: saving, copies and importing
- `app/src/online.js`, `server/houses.js`: the online copy, on both sides
- `app/src/world.js`: the rooms, doors and walls
- `app/src/layout.js`, `things.js`, `builder.js`: furniture, windows and building
- `app/src/look.js`, `face.js`, `character.js`, `dresser.js`: what you can wear, the
  painted face, the person, and the screen in front of the mirror
- `app/src/glb.js`, `straight.js`, `own.js`: the player's own 3D models
- `app/photo.html`: a photo becomes a 3D file
- `app/src/surface.js`, `stamps.js`, `editor.js`: writing and painting on walls
- `app/src/main.js`: walking, camera, buttons and the front door
- `app/sw.js`, `manifest.webmanifest`, `icons/`: installing and offline use
- `app/vendor/`: Three.js 0.188.0, copied in so nothing is downloaded
