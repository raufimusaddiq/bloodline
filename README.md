<p align="center">
  <a href="https://games.musaddiqr.com"><img src=".github/bloodline.png" alt="A crimson controller, playing cards and chip stacks on Bloodline’s stone altars" width="100%"></a>
</p>

<h1 align="center"><img src=".github/pad.svg" alt="" width="114"><br>Bloodline</h1>

<p align="center">
  <b>Five consoles and a poker table in your browser.</b><br>
  Emulators (PSX, GBA, NES, SNES, GBC) stay local on your device. Board games load on demand — starting with <b>Bloody Poker</b>. Game engines, rendering, audio and the server are written in <a href="https://blood-lang.org">Blood</a>.
</p>

<p align="center"><a href="https://games.musaddiqr.com"><b>Enter the crypt → games.musaddiqr.com</b></a></p>

---

Choose **Emulators** to open a local game, or **Board games** to play Bloody Poker.
The browser downloads the poker table, controls and Wasm module when you open poker.

## <img src=".github/pad.svg" alt="" height="16"> Bloody Poker

Play solo against Jev, or choose **Host Room** for two to six players. Blinds, bets
and balances use play chips. Chips have no cash value.

### Playing with friends

1. Create an online room. **Host approval** and **Humans only** are on by default. You can
   also set a room password. Use a unique password for the game. Turn off **Humans only** to allow bots.
2. Use **Copy Invite** to share the room link, or send the six-character room code.
   Guests can open the link or enter the code under **Join Room**. Share any password separately.
3. Approve the guests you recognise and decline the rest. You can remove a seated player
   before the game starts. **Lock room** stops new joins and leaves existing requests for review.
4. Each guest confirms they're ready. The host starts the hand once all requests are resolved
   and at least two players are seated. Starting counts as the host's confirmation.

If you disable approval, anyone with the room code and any required password can take an open
seat before the room locks. Removing someone revokes their seat; lock the room to stop them from
applying again. To reconnect, reload the same tab. The game remembers your seat there while
the room is still in memory. Leaving explicitly releases it. Rooms do not survive a server restart.

### How the deal works

This is an **AI-directed variant of No-Limit Texas Hold’em**. The Blood server shuffles one
52-card deck, deals two private cards per player, validates bets, scores hands and splits pots.
Jev makes two kinds of decisions:

- **CPU player:** choose a legal move using that bot’s two cards, its playing style and the public table.
- **Bandar (dealer):** choose one of six three-card flops, then one of eight candidates for each of
  the turn and river. Bandar sees the candidates and public betting history. It never receives hole
  cards. The server returns unselected cards to the deck and shuffles before drawing again.

The board depends on Jev’s choices, even at an all-human table. Players can see one another’s names
in the room. The server uses seat identifiers for humans in Jev requests. LiteRouter can forward
these requests to TypeSafe, including the acting bot’s cards in each CPU request.

**Hosting:** keep the LiteRouter key on the server. The default Docker target is
`http://literouter:20128/v1/systemone` on the shared private network. Set `SYSTEMONE_API_KEY`
using the host’s secret store, with access limited to `typesafe/jev-latest`. The default
`SYSTEMONE_MODEL` is `jev-latest`. Keep secrets out of the checkout, web assets and invite links.

If Jev is unavailable the hand waits. Choose **Retry Jev** to retry the same decision.
The log shows request counts and latency for the hand.

## <img src=".github/pad.svg" alt="" height="16"> Emulators

Your game files and saves stay on your device. The browser runs the emulator locally.
No game files or console makers’ BIOS files are included.

- **Phone, keyboard or controller.** Touch buttons and sticks, keys you can change, and gamepads with sticks and rumble that work the menus too.
- **Two can play.** A second controller is player 2 on PSX, NES and SNES.
- **Saves stay with you.** They are kept in the browser. Export them, or bring PSX memory cards, GBA/NES/GBC `.sav` files and SNES `.srm` saves from other emulators.
- **Sharper 3D.** Picture in the pause menu draws PSX games at 2x or 4x on your device's GPU. 1x is the console's own picture, and the game goes back towards it when the device can't keep up.
- **Your own BIOS, if you like.** Bloodline has its own for PSX. You can load a 512 KB one instead; it stays in your browser.
- **Share the kill.** A story or post picture with your paused game hung in the hall.

## <img src=".github/pad.svg" alt="" height="16"> Blood types

Every console gets its own altar. What each accepts so far:

| Console | Files |
| --- | --- |
| **PSX** | `.chd` `.pbp` `.cue`+`.bin` `.bin` `.iso` `.img` `.ccd`+`.img` `.mds`+`.mdf` `.toc`+`.bin` `.ecm` `.m3u` `.exe` `.psexe` `.ps-exe` |
| **PSX, picked together with the disc** | `.sbi` |
| **GBA** | `.gba` `.agb` `.bin` |
| **NES** | `.nes` (iNES 1.0 and NES 2.0) |
| **SNES** | `.sfc` `.smc` `.swc` `.fig` (LoROM, HiROM and ExHiROM) |
| **GBC** | `.gbc` `.gb` (DMG and Game Boy Color) |
| **All** | `.zip` `.7z` |
| **PSX memory cards** | Any plain 128 KB card (`.mcr` `.mcd` `.mc` `.srm`), `.gme` `.vgs` `.mem` `.vmp` |
| **GBA saves** | `.sav` of 512 bytes, or 8, 32, 64 or 128 KB |
| **NES saves** | `.sav` matching the cartridge's battery-backed memory, up to 32 KB |
| **SNES saves** | `.srm` matching the cartridge's SRAM, 2 to 128 KB |
| **GBC saves** | `.sav` matching cartridge RAM, plus an optional 44- or 48-byte clock trailer on MBC3. Clock-only cartridges use just the trailer. |

NES, SNES and GBC saves follow the cartridge when you rename it or switch between a raw file and an archive.

For PSX, `.chd` (version 5) is the best choice: one small file that starts at once. A disc inside a `.zip` or `.7z`
is unpacked into the browser's own storage. Many games start while the rest of the disc unpacks.
If the game needs a part that isn't ready, it waits and shows progress. The browser removes the
unpacked files when the game stops or at the next start.

An `.m3u` is picked together with the discs it lists. A game on several discs starts with the first. A `.pbp` that holds several plays only its first. When it asks for the next one, pause and choose Change disc.

## <img src=".github/pad.svg" alt="" height="16"> Anatomy

| Organ | What it does |
| --- | --- |
| [`psx/`](psx) | The PSX: processor, 3D maths, graphics, sound, video, disc drive, and [its own BIOS](psx/RESULTS.md#1-how-the-bios-works) |
| [`gba/`](gba) | The GBA: processor, graphics, sound, cartridges, and its BIOS calls written in Blood |
| [`nes/`](nes) | The NES: 6502 processor, 2C02 PPU, 2A03 APU, and common mappers (0, 1, 2, 3, 4, 7, 9, 10, 11, 66, 71) |
| [`snes/`](snes) | The SNES: 65C816 processor, S-PPU1/2 (Modes 0–7), SPC700 with IPL boot ROM, S-DSP, DMA/HDMA |
| [`gbc/`](gbc) | The Game Boy Color: Sharp SM83 processor, DMG/CGB scanline PPU (double-speed, HDMA, dual VRAM), 4-channel stereo APU, ROM/MBC1/MBC2/MBC3+RTC/MBC5 |
| [`poker/`](poker) | Bloody Poker canvas renderer, procedural gothic cards, blood-drip showdown FX, and 48 kHz SFX (loaded `poker.wasm`, 0 imports) |
| [`unpack/`](unpack) | Opens discs and archives: CHD, PBP, ZIP, 7z and the rest |
| [`menu/`](menu) | Draws the two sections (Emulators & Board games), altars, signs, blood and share pictures |
| [`server/`](server) | The web server, authoritative Bloody Poker room engine, and `/v1/systemone` Jev client |
| [`web/`](web) | The thin skin of HTML, CSS and JavaScript (`poker.html`/`poker.js`/`poker.css` load on demand). [`INTERFACE.md`](web/INTERFACE.md) is the pact every core follows |

The emulators, Bloody Poker renderer, unpacker and menu are built to WebAssembly. The server is a native program.

## <img src=".github/pad.svg" alt="" height="16"> Blood test

Draw a sample from every package:

```sh
for p in psx gba nes snes gbc poker unpack menu server; do (cd $p && blood test && blood check) || break; done
```

`blood test` runs the tests. `blood check` verifies types and ownership.

## <img src=".github/pad.svg" alt="" height="16"> Transfusion

You need [Blood](https://blood-lang.org) 0.0.25. Every package or workspace names the version it wants, and Blood fetches it.

```sh
./build.sh                # builds everything into dist/
./dist/server dist        # then open http://localhost:8080
```

`./build.sh test` runs the blood tests, checks and lint first. Run the server on the machine that built it, or in the container, which brings the C library it needs.
`compose.yml` is the live site's setup, for the `dist/` that `./build.sh` made: it joins an existing Docker network called `idx_default`, so
change that to your own.

## <img src=".github/pad.svg" alt="" height="16"> Controls

| | PSX | GBA | NES | SNES | GBC |
| --- | --- | --- | --- | --- | --- |
| **Move** | Arrows | Arrows | Arrows | Arrows | Arrows |
| **Buttons** | Z cross, X circle, A square, S triangle | X A, Z B | X A, Z B | Z B, X A, A Y, S X | X A, Z B |
| **Shoulders** | W L1, E R1, Q L2, R R2 | A L, S R | — | Q L, W R | — |
| **Start, Select** | Enter, Backspace | Enter, Backspace | Enter, Backspace | Enter, Backspace | Enter, Backspace |

Sound starts with a click, tap or keypress. The menu’s Sound button remembers mute on this device.

These are the keys to start with; you can change them. P or Esc pauses, M mutes, F is full screen. On a controller, hold Select and Start to pause.

PSX games that know the sticks turn them on by themselves. For the others, the left stick works as the
arrows, and Analog in the pause menu switches the sticks on. On a touch screen both sticks appear once they are
on; tap one twice and hold it for L3 or R3.

## <img src=".github/pad.svg" alt="" height="16"> Open wounds

The PSX, GBA, NES, SNES and GBC run free homebrew at full speed, but this is young blood:

- **Only a handful of commercial games have been tried,** and only their opening parts. Others may not start, or may show glitches.
- **PSX timing is approximate.** [`psx/RESULTS.md`](psx/RESULTS.md) lists the hardware tests, passed and failed.
- **GBA and GBC have no link cable.**
- **NES supports common mappers** (0, 1, 2, 3, 4, 7, 9, 10, 11, 66, 71); exotic mappers are not yet implemented.
- **SNES enhancement chips** (Super FX, SA-1, DSP-1, etc.) are not yet implemented.
- **GBC supports ROM-only, MBC1, MBC2, MBC3+RTC and MBC5;** specialty mappers (MBC6, MBC7, HuC1, Pocket Camera) are not yet implemented.

## <img src=".github/pad.svg" alt="" height="16"> Donors

- **[OpenBIOS](https://github.com/grumpycoders/pcsx-redux)** guided our own PSX BIOS. Its program is used nowhere, not even in the tests. [MIT licence](psx/OPENBIOS-LICENSE).
- **[ps1-tests](https://github.com/JaCzekanski/ps1-tests)** by Jakub Czekański (MIT) and **[PeterLemon/PSX](https://github.com/PeterLemon/PSX)** are the hardware tests we measure against. Neither is included.
- **[OpenMono](https://github.com/anomalyco/openmono)** is the typeface, under the [SIL Open Font License](web/fonts/OFL.txt).
- **Shinonome**, a public domain font by Yasuyuki Furukawa after a design by Toshihiro Takada, kept by /efont/, gives the PSX BIOS its Japanese characters; its other letters are **misc-fixed**, from the X Window System.
- **[Blood](https://blood-lang.org)** runs through all of it. The Blood mark on the page is theirs.

## <img src=".github/pad.svg" alt="" height="16"> Blood oath

Bloodline is free under the [MIT licence](LICENSE). The donors above keep their own terms.

PlayStation, Game Boy Advance, Game Boy Color, Nintendo Entertainment System (NES) and Super Nintendo Entertainment System (SNES) are trademarks of Sony and Nintendo. This project has no connection to either.
