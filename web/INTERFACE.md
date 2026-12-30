# Core interface

`psx.wasm`, `gba.wasm`, `nes.wasm`, `snes.wasm` and `gbc.wasm` export the same functions, apart from the few marked below and PSX's
`core_debug_*`, which the page never calls: they are for measuring a core from outside. The host is
`worker.js`. The cores are `psx/surface.blood`, `gba/surface.blood`, `nes/surface.blood`, `snes/surface.blood` and `gbc/surface.blood`.

## Building a core

- Package name and namespace: `psx`, `gba`, `nes`, `snes` or `gbc`, in the folder of that name.
- The exports live in `<package>/surface.blood`.
- `package.blood` needs `ffi: Ffi { symbols: ["core_*"] }`.
- Build, from inside the folder: `blood build psx --release --opt 3 --target wasm32-unknown-unknown --emit cdylib -o ../dist/psx.wasm`.
- The module must instantiate with **no imports** (the host passes `{}`).
- The core runs in a Web Worker, single threaded. No SharedArrayBuffer.

## Conventions

- Handle: `std.hot.box_new` gives a `u64` (a `BigInt` in JavaScript). Each export takes it out with
  `std.hot.try_box_take` and puts it back with `defer { std.hot.box_put(..) }`.
- Buffers: the host allocates with the runtime's `blood_alloc(bytes, 16)`, writes or reads, and frees
  with `blood_free(ptr, bytes)`. A Blood `[T]` or `mut [T]` parameter arrives as two arguments:
  pointer and **element count**.
- The host calls `__wasm_call_ctors()` once if it is exported. Memory views are rebuilt after calls,
  since memory can grow.
- Blood 0.0.27 and later retire a Wasm instance after a trap. Discard it and its handles;
  even `blood_free` can trap again. A normal error return still allows cleanup.
- Booleans are `u32`, 1 for yes. A refused file sets the text read by `core_last_error`; other calls that
  return 0, for a buffer that is too small for example, may not.

## Exports

```blood
core_create() -> u64
core_load(handle: u64, kind: u32, data: [u8]) -> u32
core_disc_file(handle: u64, index: u32, size: u32) -> u32
core_disc_wanted(handle: u64) -> i32
core_disc_place(handle: u64, lba: u32, mut out: [u32]) -> u32
core_disc_supply(handle: u64, lba: u32, data: [u8]) -> u32
core_buttons(handle: u64, pad: u32, mask: u32)
core_sticks(handle: u64, pad: u32, rx: u32, ry: u32, lx: u32, ly: u32)
core_run_frame(handle: u64) -> u32
core_picture_width(handle: u64) -> u32
core_picture_height(handle: u64) -> u32
core_picture(handle: u64, mut out: [u32]) -> u32
core_audio_frames(handle: u64) -> u32
core_audio(handle: u64, mut out: [f32]) -> u32
core_frame_rate(handle: u64) -> f64
core_save_size(handle: u64, card: u32) -> u32
core_save_read(handle: u64, card: u32, mut out: [u8]) -> u32
core_save_changed(handle: u64, card: u32) -> u32
core_reset(handle: u64)
core_last_error(handle: u64, mut out: [u8]) -> u32

// GBA and GBC only
core_clock(handle: u64, secs: f64)

// PSX only
core_analog(handle: u64, pad: u32) -> u32
core_analog_press(handle: u64)
core_rumble(handle: u64, pad: u32) -> u32
core_disc_swap(handle: u64, on: u32)

// PSX only: the hardware renderer (see below)
core_gpu_mode(handle: u64, on: u32)
core_gpu_shader(index: u32, mut out: [u8]) -> u32
core_gpu_end(handle: u64, show: u32) -> u32
core_gpu_take(handle: u64, mut out: [u32]) -> u32
core_gpu_want(handle: u64, what: u32)
core_gpu_wanted(handle: u64, mut out: [u32]) -> u32
core_gpu_supply(handle: u64, data: [u16]) -> u32

// PSX only, for measuring
core_debug_gpu(handle: u64, port: u32, words: [u32])
core_debug_tty(handle: u64, mut out: [u8]) -> u32
core_debug_vram(handle: u64, mut out: [u8]) -> u32
core_debug_cpu(handle: u64, mut out: [u8]) -> u32
```

## Order of calls

1. `core_create`.
2. PSX only, if the user has one: `core_load(3, bios)`. A refused BIOS is reported; the game still loads.
3. The game, one of:
   - GBA: `core_load(1, rom)`, the whole file, at most 32 MB.
   - NES: `core_load(1, rom)`, the whole `.nes` file (iNES 1.0 or NES 2.0), at most 16 MB.
   - SNES: `core_load(1, rom)`, the whole `.sfc`/`.smc`/`.swc`/`.fig` file, at most 16 MB plus optional 512-byte copier header.
   - GBC: `core_load(1, rom)`, the whole `.gb` or `.gbc` file, 32 KiB to 8 MiB.
   - PSX program: `core_load(2, exe)`, the whole file.
   - PSX with a cue: `core_disc_file(i, size)` for each `FILE` line of the cue, in cue order from 0,
     then `core_load(4, cue_text)`.
   - PSX lone image: `core_disc_file(0, size)`, then `core_load(7, head)` with the first
     `min(size, 65536)` bytes. The core decides the sector size (2352 or 2048).
   - PSX with a `.sbi` (LibCrypt data): `core_load(8, sbi)` after the disc. GetlocP then reports the
     last unlisted sector while the head is on a listed one.
4. Saves, if the browser has them: `core_load(5, card1)`, `core_load(6, card2)`. GBA, NES, SNES and GBC have only 5.
5. GBA and GBC clocks: `core_clock(secs)` at boot and when play resumes. GBA takes local time
   in seconds since 1970. GBC takes UTC epoch seconds and catches up only time its RTC hasn't
   already counted during play.
6. Frames.

A game that is refused ends the session. A refused BIOS, `.sbi` or save is only reported.

`core_load` kinds: 1 cartridge ROM (GBA, NES, SNES, GBC), 2 PSX EXE, 3 PSX BIOS, 4 cue text, 5 save or memory card 1,
6 memory card 2, 7 disc head, 8 `.sbi`. The core copies what it keeps; the buffer is freed after the call.

Kinds 5 and 6 can also arrive later (the user imports a save). The host then calls `core_reset`.
A PSX card is exactly 131072 bytes. A GBA save is 512, 8192, 32768, 65536 or 131072 bytes; accept
the file as given even if the save type is not detected yet. The NES and SNES cores validate imports
against the loaded cartridge's persistent memory size. NES 2.0 saves contain only nonvolatile PRG RAM.
For mixed RAM, the core also accepts the earlier combined dump and keeps only the persistent prefix.
The worker reports the accepted save size so the page stores that same prefix on manual import.
A GBC save holds the cartridge's battery-backed RAM. An MBC3 timer adds a 48-byte trailer:
five live and five latched registers (32-bit little-endian), then a 64-bit UTC timestamp.
The loader also accepts RAM alone or a 44-byte trailer with a 32-bit timestamp.

## Frames

`core_run_frame` returns:

| Code | Meaning |
| --- | --- |
| 0 | One video frame ran. |
| 1 | It needs a disc sector and stopped early. Calling again without supplying returns 1 again. |
| 2 | It cannot go on. `core_last_error` says why, if the core knows. |
| 3 | PSX, hardware renderer only: the program reads VRAM that only the GPU has. Call `gl.read()`, then run again. |

Before each frame the host sends `core_buttons` and `core_sticks` for pads 0 and 1, but not again when it
only supplied a disc sector. A tap shorter than
a frame is still sent as pressed for one frame.

The host runs 0 to 4 frames per screen refresh, steered by how full the sound buffer is, and reads the
picture only after the last one. A PSX game that is black and silent at the start, or for more than 20 refreshes
later on, is loading: it runs as many frames as fit in 24 ms until it shows or plays something, for at most 3600
frames. Leave work that only the picture needs to `core_picture`, so skipped frames cost less.

## Disc

After code 1: `core_disc_wanted` gives the LBA (or -1), `core_disc_place(lba, out)` fills
`out = [file index, byte offset, byte length]` (3 elements), the host reads exactly that slice and
calls `core_disc_supply(lba, bytes)`, then `core_run_frame` again. The LBA is the core's own number;
the host only passes it back. A length may cover several sectors. The host allows 256 reads per
frame attempt.

To change discs in a running game, the host calls `core_disc_file` for the new files, `core_disc_swap(1)`,
`core_load` of kind 4 or 7, `core_disc_swap(0)`, and kind 8 if there is a `.sbi`. The console is not reset: its lid opens, and
closes two seconds later on the new disc. A refused disc leaves the old one in.

## Picture

`core_picture` writes `width * height` pixels, row by row, as `0xAABBGGRR` (bytes R, G, B, A, alpha
255) and returns the count, or 0 if `out` is too small. The host's buffer holds 1024 x 576 pixels.
The size may change between frames. The page shows PSX, NES and SNES at 4:3, GBA at 3:2 and GBC at 10:9 (160 × 144).
NES outputs 256 x 240. SNES outputs 256 x 224 (or 256 x 239 in overscan and 512 x 224 / 512 x 239 in hi-res).

## The hardware renderer (PSX)

The software rasteriser is the default. `web/gl.js` draws the same picture with WebGL2, at 1, 2 or 4
times the size. What to draw is decided in `psx/hires.blood`, which also holds the shaders
(`hires_shaders.blood`); `gl.js` compiles them and replays a command stream. `worker.js`
uses it when the player picks 2x or 4x in the pause menu (`sharp` in `boot`, or `{t:"sharp", scale}`), and answers
`sharp` with the scale it got.

```js
importScripts("gl.js");                       // or a <script> on the page
const gl = makeGl(canvas, x, h, { scale: 2, onlost });
```

`canvas` is an `OffscreenCanvas` or a canvas element that has no 2D context: a canvas keeps the first
kind of context it was given, so this needs its own. `x` is the core's exports and `h` its handle.
`makeGl` switches the running core over and shows the picture at once. It returns null, and changes
nothing, without WebGL2. `gl.scale` is the scale in use, which is less than asked where the device
cannot hold the larger target.

| When | Call |
| --- | --- |
| `core_run_frame` returned 0 | `gl.run(false)`, for every frame, shown or not |
| `core_run_frame` returned 3 | `gl.read()`, then `core_run_frame` again. False means the GPU is lost. |
| A picture is to be seen | `gl.run(true)` in place of `core_picture`. The canvas becomes the picture's size times the scale, or smaller with `gl.run(true, [w, h])`, the dots there is room for. |
| A tick that ran frames is over | `gl.mark()`. While `gl.behind()`, run no more frames: the GPU is a few ticks late. |
| `core_picture` is needed (to look for a black screen) | `gl.picture()` first. The result is at the console's own size. |
| The player goes back to Original | `gl.stop()`: VRAM comes back and the software rasteriser takes over |
| Another scale | `gl.stop()`, then `makeGl` again |
| `onlost`, `gl.lost` after a run, or `gl.read()` false | `gl.stop()`. Only uploads are left in VRAM; the game draws the rest again. |

`core_reset` and a disc swap keep the renderer on. `gl.off` says that the console had its display off at
the last `gl.run(true)`. Do not call `core_picture` to look for a black screen while the renderer is on:
without `gl.picture()` it shows only what was uploaded, and `gl.picture()` stalls the GPU.

### Command stream

`core_gpu_end(show)` finishes the stream and returns its length in words; `core_gpu_take` copies it out
and empties it. With `show` it ends in command 6. Words are little-endian `u32`.

| Command | Words after it |
| --- | --- |
| 1 batch | blend, count, then `count` instances of 20 words |
| 2 native | 0 for VRAM or 1 for the staging texture, x, y, w, h, then `w * h` 16-bit pixels |
| 3 resolve | count, then x, y, w, h for each rectangle to copy from the big target into VRAM |
| 4 palettes | first row, colours in each, rows, then the 16-bit colours |
| 5 palette from VRAM | row, source x, source y, destination x, count |
| 6 show | display x, display y, width, height, flags (1 display off, 2 24-bit) |

Blend 0 is `source + destination * source alpha`, which serves opaque pixels, the average, the sum and
the sum with a quarter. 1 is reverse subtraction. 2 is reverse subtraction of textured shapes, drawn
twice: once for the pixels that subtract, once for those that do not. An instance is five `uvec4`
attributes, expanded to 12 vertices; their meaning is written down only in `hires.blood` and the vertex
shader.

`core_gpu_wanted` fills `out = [x, y, w, h]` (a rectangle that may wrap around VRAM) when the core needs
pixels, and `core_gpu_supply` takes them row by row. `core_gpu_want` asks for all of VRAM (1) or the shown
picture (2). `core_gpu_shader` gives vertex and fragment text in pairs: 0 and 1 draw, 2 and 3 resolve, 4
and 5 show. `gl.js` does all of this.

## Containers: `unpack.wasm`

`worker.js` fetches `unpack.wasm` and `unpack.js` only when a picked file needs them. The source is the
`unpack/` workspace: `formats/` does the reading (and is tested natively), `wasm/` is the module.
Its one import is `env.host_read(file: u32, at: f64, ptr, length) -> u32`, which copies bytes of a
picked file or of one copied out of an archive. The exports are in `unpack/wasm/surface.blood`; `unpack.js` wraps them:

- `open(console)` returns `{ kind, files, cue, note }`. `kind` is `cue`, `image` or `exe`, with virtual
  files that are read at any offset (the worker feeds them to the core like picked files), or
  `extract`: archive members to copy out with `extract(i, sink)` and hand to `settle`.
- `settle(files)` takes what was copied out and returns the game, or `extract` again for something a
  sheet names that was not copied yet. `open` answers from the archive's directory: it reads a sheet
  only when that is cheap (any zip, or the first 8 MB of a `.7z` folder), and otherwise picks the
  likely disc files and checks them in `settle`, so a solid folder is normally decoded once.
- `card(bytes)` returns the 128 KB PSX card inside an emulator's save file, or null.
- `piece(i)` returns a view of the next bytes of member `i`, valid until the next call into Wasm.
  Keep calling until it returns null: the last call checks the stream and checksum. `extract(i, sink)`
  does this for a whole member.

On first boot, a large plain image, with or without a cue, can start after the first part.
A second worker runs the same `worker.js` with `{t:"copy", files, scratch, round}`. It writes the cue
first, then closes each part of about 8 MiB in OPFS before sending its File in `{t:"part", i, blob}`.
The emulator worker joins the parts as Blobs. A read beyond the available bytes returns null;
the core stays at code 1 and the next tick retries the read. The page shows `wait` progress until
the read succeeds. `complete` ends the copy. A late `failed` flushes saves and stops the game
with the error. Leaving stops both workers.

Without nested workers, for a late cue in a solid archive, or when another format needs random
access during opening, the emulator worker unpacks the files in full. Change disc also checks
the replacement in full before it lets go of the old disc.

The worker messages for opening and changing games, besides `boot` (the rest are at the end of `worker.js`): `{t:"probe", console, files}` answers `probed` (and, for cartridges, the
file from the archive) and `{t:"card", data}` answers `card`; either may answer `failed`. A running
game sends `progress` while it unpacks. `{t:"swap"}`, with the same disc fields as `boot`, answers
`swapped`. `{t:"analog"}` presses the pads' Analog button. The worker sends `pads` when the game switches
the sticks on or off, or wants a controller to shake. The page names a folder `unpack-…` in OPFS for each game
from an archive (`scratch` in `boot`), holds a Web Lock of that name, and removes folders that no lock holds.

## Sound

Interleaved stereo `f32` in -1..1 at 48000 Hz. `core_audio_frames` is the number of stereo frames
waiting. `core_audio(out)` copies up to `out.len() / 2` frames, **removes** them, and returns how many.
The host takes after every video frame. Cap what waits at about one second.

## Frame rate

`core_frame_rate` is about 59.82 or 59.93 (NTSC), 49.75 or 49.99 (PAL), 59.73 (GBA/GBC), 60.0988 (NES/SNES NTSC), or 50.0070 (NES/SNES PAL). It is read every tick.

## Saves

`core_save_size(card)` is 0 when there is no such card. `core_save_read` copies it all and returns the
length. `core_save_changed(card)` is a counter that moves whenever the game writes the card. Loading a
card with `core_load` may or may not move it. The host writes to IndexedDB only when it moves (at most four
times a second for each card), on pause, and on leaving the page.

NES, SNES and GBC use the console and a local SHA-256 digest of the unpacked cartridge for both storage
and Web Locks. Skip the SNES copier header using the same rule as the core. Renaming a game or putting
it in a different archive preserves the save. Filename-only keys from early builds are ambiguous and
are never loaded automatically.

## Buttons

`mask` has a 1 for each held button, in the console's own bit order.

| Bit | PSX | GBA | NES | SNES | GBC |
| --- | --- | --- | --- | --- | --- |
| 0 | Select | A | A | B | A |
| 1 | L3 | B | B | Y | B |
| 2 | R3 | Select | Select | Select | Select |
| 3 | Start | Start | Start | Start | Start |
| 4 | Up | Right | Up | Up | Right |
| 5 | Right | Left | Down | Down | Left |
| 6 | Down | Up | Left | Left | Up |
| 7 | Left | Down | Right | Right | Down |
| 8 | L2 | R | | A | |
| 9 | R2 | L | | X | |
| 10 | L1 | | | L | |
| 11 | R1 | | | R | |
| 12 | Triangle | | | | |
| 13 | Circle | | | | |
| 14 | Cross | | | | |
| 15 | Square | | | | |

`core_sticks` values are 0..255 with 128 at rest, x then y, right stick then left. Keys and
touch buttons leave them at 128; the touch sticks move those of pad 0. The PSX pads are DualShocks, which start without their sticks: `core_analog` is 1 once the
game has switched them on, or the player has with `core_analog_press`, which a game can lock. Until then, and
always on GBA, NES, SNES and GBC, the host turns the left stick into arrow presses.

`core_rumble` is what the game asks of the motors now: bits 0 to 7 are the big one's strength, bit 8 the
small one.

## Reset and errors

`core_reset` restarts the game and keeps the media, the BIOS and the saves. `core_last_error` copies
UTF-8 text into `out` (512 bytes) and returns its length. These texts are shown to the player, so
write them plainly. A Wasm trap ends the session with a crash message.

## Board games: Bloody Poker (`poker.wasm`, on demand)

`poker.wasm`, `poker.html`, `poker.js`, and `poker.css` are **not** referenced by `index.html`. They are fetched
lazily from `/v/<version>/` only when the user opens **Board games → Bloody Poker** (or visits
`/?poker=<CODE>`). `poker.wasm` instantiates with `{}` (zero imports).

Exports in `poker/surface.blood`:

```blood
poker_create() -> u64
poker_resize(handle: u64, css_w: f32, css_h: f32, dpr: f32)
poker_font(handle: u64, bytes: [u8]) -> u32
poker_flags(handle: u64, bits: u32)          // 1 sound on, 2 reduced motion, 4 restoring a seat (skip transition and sound)
poker_set_state(handle: u64, json: [u8]) -> u32
poker_tick(handle: u64, ms: f32)
poker_width(handle: u64) -> u32
poker_height(handle: u64) -> u32
poker_css_scale(handle: u64) -> f32
poker_read_pixels(handle: u64, mut out: [u32]) -> u32
poker_read_sound(handle: u64, mut out: [f32]) -> u32
```

Authoritative room endpoints in `server/poker_api.blood` (all responses enforce `server_secure`
CSP headers and `Cache-Control: no-store`):

- `POST /api/poker/rooms` — create Vs CPU or Online room
- `POST /api/poker/rooms/join` — join an online room by `roomCode` and optional `password`
- `POST /api/poker/rooms/lobby` — manage requests, seats, readiness and admission
- `POST /api/poker/rooms/start` — host starts hand (optional `fillCpus`)
- `POST /api/poker/rooms/action` — submit human action (`fold`/`check`/`call`/`bet`/`raise`/`allin`)
- `POST /api/poker/rooms/step` — request one CPU decision or one Bandar draw
- `POST /api/poker/rooms/next` — deal next hand (optional `rebuy`)
- `GET /api/poker/rooms/state?code=<code>&rev=<rev>` — seat-scoped table view (`hole: null` for every other seat until showdown; folded seats stay hidden)
- `POST /api/poker/rooms/leave` — release a seat and transfer host duties if necessary. Leaving folds a live hand; an all-in hand remains eligible until settlement.

### Private rooms

Guests can follow an invitation or enter the six-character code under **Join Room**.
When approval is off, anyone with the code and any required password can take an open seat.
**Lock Room** blocks new requests. Removing a player revokes their seat but allows them
to apply again while the room is open. Leaving releases your seat; restarting the server
clears every room.

Online lobbies start with `requireApproval: true` and `humansOnly: true` by default.
An explicit nonzero `cpuCount` opts into bots unless `humansOnly: true` is also set, which
is rejected. In humans-only mode `fillCpus` is refused, and a solo host cannot start a game.
The host is ready by starting; each seated guest must choose Ready. The host can explicitly
fill open seats in rooms that allow bots.

Room passwords are optional, nonblank UTF-8 text up to 128 bytes when set. The server
stores only a salted Argon2id verifier in memory. It runs up to two password jobs at
a time and allows six failed joins per room in a 30-second window. Blood’s standard
cryptography is pre-alpha and unaudited. Use a unique game password and HTTPS outside
localhost. The room code is the only part of an invitation that goes into a URL. Passwords go only in the create/join
POST body. Never put the password or the seat token in a log, invite, or Jev request.

`/join` returns a normal seat with HTTP 200, or HTTP 202 with `seat: 255` and `state.pending`
while waiting for host approval. Pending players see only the waiting status; poll `/state`
with the returned `X-Seat-Token` to receive the assigned seat on approval. `/leave` cancels
a pending request. A revoked token can no longer read state or act. Reloading the same tab
resumes the existing request or seat without resending the password.

`POST /api/poker/rooms/lobby` requires `roomCode`, `expectedRev`, and `action`. Only the host
sees the pending `requests` list. Each entry contains a display name and `id`, never a token.
Use `requestId` for `approve` or `reject`, `seat` for `kick`, or `lock` / `unlock` for new
admissions. Guests use `action: "ready"` with a boolean `ready`. Guests can confirm from the same lobby snapshot.
Host actions require the latest revision or return 409; refresh before repeating them. Lobby changes stop when the host deals.
All wagers, stacks and pots are integer chip counts. Blood supplies `legal.canAllIn` and,
when raising is legal, `legal.halfPotTo` and `legal.potTo`. These are total bets for the street.
The host sees `canFillCpus` only in a lobby with open seats and bots enabled.
The browser binds these values to the controls in `poker.html`.

#### Hosting Bloody Poker

Caddy terminates public HTTPS. The server uses `tls.Disabled` for its HTTP client:
it only talks to the private LiteRouter endpoint or a loopback test service.

The server sends Jev requests to LiteRouter at `http://literouter:20128/v1/systemone` on
the private Docker network. Supply `SYSTEMONE_API_KEY` through the host’s secret store.
Set `SYSTEMONE_MODEL` to a model the key can access, such as `typesafe/jev-1.16.0`.
The default is `jev-latest`. Keep credentials out of the checkout and browser assets.

Each table uses a single shuffled 52-card deck. As dealer, Jev chooses one of six possible
flops, then one of eight candidates for each of the turn and river. The server returns
unused cards to the deck and shuffles before drawing again. LiteRouter can forward these
requests to TypeSafe. The privacy rules below apply to both bots and the dealer.

If Jev is unavailable, the hand waits. **Retry Jev** repeats the same decision.
The Chip Ledger shows the hand’s request count and latency.

### Jev and room state

Use `X-Seat-Token` from the create/join response for a seat’s private view. The invite contains
only the room code. A player can return to a live room in the same browser tab. The server is
authoritative for every move and settlement. A bet or raise amount is the total wager for that
street. An uncalled excess goes back to its owner and does not count as a win.

Human `/action` and `/next` commands require `expectedRev` from the displayed snapshot.
A stale or missing revision returns 409 without changing the table. Refresh before acting again.
`pot` includes all live `bet` amounts. At street close, `collectionRev` identifies the latest
nonempty sweep; seat `collected` and `returned` split that wager into matched and uncalled chips.
`won` excludes refunds. The viewer's `handName` reflects their current made hand.

Each `POST /api/poker/rooms/step` carries `{roomCode, expectedRev}`. The browser normally steps
from the solo player or online host. The server reserves one decision per table revision and
calls LiteRouter outside the table lock. A stale request returns the current view. A second request
while the same decision is in progress returns `202` with the current view. A result for an old
hand or revision cannot change play. On a failed decision, `503 jev_unavailable` includes the
unchanged hand; a manual retry sends `retry: true` with that revision. A retry uses the same
candidate cards. The server never substitutes an automatic bet or deal.

`state.jevStats` records `requests`, `failures`, `lastMs`, `totalMs`, `inFlight` and `retryRequired`.
A request counts when the decision starts, including a retry. Only the hand’s timing and request
metadata change on a failed call. These counters reset at the next deal.

The server sends a System One `choice` question with either the `action` or `deal` key. It
accepts only a key in the supplied criteria. The dealer sees the candidate card identities, board,
pot, seat positions, wagers, stacks and the current hand’s public action history. No private human
cards, human display names or seat tokens are sent to Jev. In an `action` question, only the acting CPU’s
own private cards are included. Because Jev decides which board to show, this is an AI-directed
variant even with zero CPU players.
