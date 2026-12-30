# PSX core: what was checked

Emulator: this package, built to Wasm, with its own BIOS (`bios*.blood`). A BIOS the user loads (kind 3)
replaces it. Ours was written with OpenBIOS as a guide (MIT, `OPENBIOS-LICENSE`), whose program is used nowhere,
not even in the tests.

## 1. How the BIOS works
`bios.blood` builds a ROM of short MIPS stubs. Each ends in a trap, an instruction no real program has, and
`cpu.blood` answers it by running Blood code, only from our own ROM. The code is in `bios_lib` (strings,
memory, printing), `bios_kernel` (events, threads, interrupts), `bios_files` (discs and files) and `bios_pads`
(controllers and memory cards). Everything a game can look at is in the console's own memory, at the addresses Sony's
BIOS uses, because games look there. `intro.blood` draws the start screen.

Different on purpose: discs and memory cards are read directly, not through the drive and the card port, so
loading is quicker; a disc error is logged and the game goes on, where Sony's stops; the ways to replace a
broken card sector or to use a multitap are missing. The disc commands a program can start and wait for, A(78h),
A(7Ch), A(7Eh) and A(81h), end later with their events, as on the console.

The GBA has no ROM at all. `../gba/bios.blood` answers the BIOS calls. Of its sound calls only SoundBias and
MidiKey2Freq do anything, which is enough for games that bring their own sound code. Stop works like Halt.

## 2. BIOS compared
The tests (`bios*_tests.blood`) hold fixed results, as values and digests. They were first checked by making the
same calls on OpenBIOS, and so were 72 small homebrew programs: 71 ended on the same picture, and the last one is
a moving scene. Commercial games were played on ours, saved to a memory card and loaded again.

## 3. ps1-tests (18 pass, 20 fail, 10 not judged)
A pass means every reference TTY line appears in order and/or the picture is pixel-identical at 15 bits
(whole VRAM, or the 320x240 screen where the reference has leftovers elsewhere). cdrom tests ran with a
made-up disc. Lines with measured times count only when every digit is the same: in gpu/bandwidth and
dma/chopping most of ours are within 1 to 5% of the console's. gpu/lines draws one line in a
colour the program never sets. disc-swap waits for someone to open the lid; with a disc changed while it runs, it
goes through to "Disc detected".

| Test | Result | Detail |
| --- | --- | --- |
| cdrom/disc-swap/disc-swap | FAIL | TTY 5/11 lines |
| cdrom/getloc/getloc | FAIL | TTY 32/44 lines |
| cdrom/terminal/terminal | not judged (no automatic reference) |  |
| cdrom/timing/timing | FAIL | TTY 2/19 lines |
| cpu/access-time/access-time | FAIL | TTY 5/22 lines |
| cpu/code-in-io/code-in-io | PASS | TTY 10/10 lines |
| cpu/cop/cop | PASS | TTY 19/19 lines |
| cpu/io-access-bitwidth/io-access-bitwidth | FAIL | TTY 60/64 lines |
| dma/chain-looping/chain-looping | FAIL | TTY 6/10 lines |
| dma/chopping/chopping | FAIL | TTY 2/132 lines |
| dma/dpcr/dpcr | PASS | TTY 14/14 lines |
| dma/otc-test/otc-test | PASS | TTY 15/15 lines |
| gpu/animated-triangle/animated-triangle | not judged (no automatic reference) |  |
| gpu/bandwidth/bandwidth | FAIL | TTY 2/16 lines |
| gpu/benchmark/benchmark | not judged (no automatic reference) |  |
| gpu/clipping/clipping | PASS | VRAM 100.000%, screen 100.000% |
| gpu/clut-cache/clut-cache | PASS | VRAM 100.000%, screen 100.000% |
| gpu/gp0-e1/gp0-e1 | PASS | TTY 12/12 lines |
| gpu/lines/lines | FAIL | VRAM 99.988%, screen 99.917% |
| gpu/mask-bit/mask-bit | PASS | TTY 7/7 lines |
| gpu/quad/quad | PASS | VRAM 100.000%, screen 100.000% |
| gpu/rectangles/rectangles | PASS | VRAM 100.000%, screen 100.000% |
| gpu/texture-flip/texture-flip | PASS | VRAM 100.000%, screen 100.000% |
| gpu/texture-overflow/texture-overflow | PASS | VRAM 100.000%, screen 100.000% |
| gpu/transparency/transparency | PASS | VRAM 14.648%, screen 100.000% |
| gpu/triangle/triangle | PASS | VRAM 100.000%, screen 100.000% |
| gpu/uv-interpolation/uv-interpolation | PASS | VRAM 100.000%, screen 100.000% |
| gpu/version-detect/version-detect | not judged (no automatic reference) |  |
| gpu/vram-to-vram-overlap/vram-to-vram-overlap | PASS | VRAM 100.000%, screen 100.000% |
| gte-fuzz/gte-fuzz | not judged (no automatic reference) |  |
| gte/test-all/test-all | PASS | TTY 5/5 lines |
| input/pad/pad | not judged (no automatic reference) |  |
| mdec/4bit/4bit | FAIL | TTY 17/18 lines, VRAM 100.000%, screen 100.000% |
| mdec/8bit/8bit | FAIL | TTY 9/18 lines, VRAM 100.000%, screen 99.999% |
| mdec/frame/frame-15bit-dma | FAIL | VRAM 96.230%, screen 74.262% |
| mdec/frame/frame-15bit | FAIL | VRAM 96.230%, screen 74.262% |
| mdec/frame/frame-24bit-dma | FAIL | VRAM 86.838%, screen 39.026% |
| mdec/frame/frame-24bit | FAIL | VRAM 79.770%, screen 7.174% |
| mdec/movie/movie-15bit | FAIL | VRAM 91.633%, screen 42.879% |
| mdec/movie/movie-24bit | FAIL | VRAM 86.636%, screen 28.770% |
| mdec/step-by-step-log/step-by-step-log | FAIL | TTY 227/1644 lines |
| spu/memory-transfer/memory-transfer | PASS | TTY 10/10 lines |
| spu/ram-sandbox/ram-sandbox | not judged (no automatic reference) |  |
| spu/stereo/stereo | not judged (no automatic reference) |  |
| spu/test/test | not judged (no automatic reference) |  |
| spu/toolbox/toolbox | not judged (no automatic reference) |  |
| timer-dump/timer-dump | FAIL | TTY 87/283 lines |
| timers/timers | FAIL | TTY 38/111 lines |

Notes: MDEC frame pictures from the DMA variants are within 1 of 31 (15-bit, 100% of channels) and within
3 of 255 (24-bit, 99.6%) of hardware: IDCT rounding. The CPU-read 15-bit variant lacks its last 16-pixel
column: it waits for more output after the final word. The movie tests stop on another animation frame.

## 4. lemon-psx CPU, GTE and GPU programs
The reference pictures use a brighter colour curve and fewer lines, so each was compared through a fitted
per-channel curve. 38 of 57 match on every pixel, among them all CPU and GTE screens, which read PASS. The others
differ at edges and dither pixels, while the ps1-tests triangle, captured on a console, matches exactly:

| Program | Equal pixels |
| --- | --- |
| Demo/printgpu | 42.22% |
| GPU/16BPP/RenderLine | 98.64% |
| GPU/16BPP/RenderPolygon | 93.88% |
| GPU/16BPP/RenderPolygonClip | 96.69% |
| GPU/16BPP/RenderPolygonDither | 94.93% |
| GPU/16BPP/RenderRectangleClip | 99.68% |
| GPU/16BPP/RenderTexturePolygon/15BPP | 95.35% |
| GPU/16BPP/RenderTexturePolygon/CLUT4BPP | 95.35% |
| GPU/16BPP/RenderTexturePolygon/CLUT8BPP | 95.35% |
| GPU/16BPP/RenderTexturePolygon/MASK15BPP | 97.99% |
| GPU/16BPP/RenderTexturePolygonClip/15BPP | 97.48% |
| GPU/16BPP/RenderTexturePolygonClip/CLUT4BPP | 97.48% |
| GPU/16BPP/RenderTexturePolygonClip/CLUT8BPP | 97.48% |
| GPU/16BPP/RenderTexturePolygonClip/MASK15BPP | 97.59% |
| GPU/16BPP/RenderTexturePolygonDither | 73.84% |
| GPU/16BPP/RenderTextureRectangle/15BPP | 98.33% |
| GPU/16BPP/RenderTextureRectangle/CLUT4BPP | 98.33% |
| GPU/16BPP/RenderTextureRectangle/CLUT8BPP | 98.33% |
| GPU/16BPP/RenderTextureRectangle/MASK15BPP | 99.01% |

## 5. Speed
Frames per second in Node on a shared server that was busy with other work, so only a rough guide (a console makes
about 60): Tetrade 206 to 218, 240p Test Suite menu 156 to 173, lemon Cube 317 to 335, gpu/benchmark 170 to 185,
gpu/bandwidth 179 to 356, spu/stereo 269 to 314, mdec/movie 241 to 295.

## 6. Sharper pictures
At 2x and 4x the picture is drawn by the device's GPU (`hires.blood`). At 1x the same code was compared with the
exact drawing, over all of VRAM, in Chromium's software GPU: the ps1-tests GPU programs, 320 random lists of 300
commands and about 22,000 frames of four commercial games were equal. Only shapes that read the very pixels they are
drawing differ. A real GPU may round see-through colours one step differently.

## 7. Robustness
About 2,900 fuzz cases (random I/O writes, random code, broken programs, BIOS, cards, cue sheets) found one
fault, a time overflow in cue sheets, now fixed. The random BIOS calls and disc commands are part of `blood test`.

## 8. Missing or not checked
- Instruction cache timing: programs can read and clear the cache, but code always runs at one speed.
- Drive timing is approximate, and so are the test lines above that fail on time.
- Interlaced pictures are shown whole, without the console's switching between odd and even lines.
- XA sound is resampled in straight lines, not with the console's filter.
- Multitaps, and moving a broken memory card sector.
- Commercial games past their opening parts, and real discs of a game on several discs.
