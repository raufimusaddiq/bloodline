# PSX core: what was checked

Emulator: this package, built to Wasm, with its own BIOS (`bios*.blood`). A BIOS the user loads (kind 3)
replaces it. Our BIOS was written with OpenBIOS as a guide (MIT, `OPENBIOS-LICENSE`); its program is used nowhere, not even in the tests.

## 1. How the BIOS works
`bios.blood` builds a ROM of short MIPS stubs. Each ends in a trap, an instruction no real program has, and
`cpu.blood` answers it by running Blood code, only from our own ROM. The code is in `bios_lib` (strings,
memory, printing), `bios_kernel` (events, threads, interrupts), `bios_files` (discs and files) and `bios_pads`
(controllers and memory cards). Everything it remembers is in the console's own memory, at the addresses Sony's
BIOS uses, because games look there. `intro.blood` draws the start screen.

Different on purpose: discs and memory cards are read directly, not through the drive and the card port, so
loading is quicker; a disc error is logged and the game goes on, where Sony's stops; the ways to replace a
broken card sector or to use a multitap are missing. A disc command that a program starts by itself (A(78h) to
A(81h)) ends later with its events, as on the console.

The GBA has no ROM at all. `../gba/bios.blood` answers the BIOS calls. Its sound calls do nothing, and Stop
works like Halt.

## 2. BIOS compared
The tests (`bios*_tests.blood`) hold fixed results, as values and digests, that were first checked by making
the same calls on OpenBIOS. Run on both, 71 of 72 small homebrew programs ended on the same picture (the last
one is a moving scene), the 240p Test Suite's menus, patterns and reset matched, and the ps1-tests below gave
the same results. Three commercial games were played on ours, saved to a memory card and loaded again; two of
those saves were loaded on OpenBIOS too.

## 3. ps1-tests (18 pass, 20 fail, 10 not judged)
A pass means every reference TTY line appears in order and/or the picture is pixel-identical at 15 bits
(whole VRAM, or the 320x240 screen where the reference has leftovers elsewhere). cdrom tests ran with a
made-up disc. Lines with measured times count only when every digit is the same: in gpu/bandwidth and
dma/chopping most of ours are within 1 to 5% of the console's. gpu/lines draws one line in a colour the program never sets. disc-swap waits for someone to open the lid; with a disc changed while it runs, it goes through
to "Disc detected".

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
| dma/chopping/chopping | FAIL | TTY 3/132 lines |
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
DMA costs the CPU almost no time, and chopping is ignored, which fails the chopping, chaining and bandwidth
timing tests.

## 4. lemon-psx CPU, GTE and GPU programs
The reference pictures use a brighter colour curve and fewer lines, so each was compared through a fitted
per-channel curve. All CPU and GTE screens are 100% and read PASS. GPU polygon pictures differ at edges and
dither pixels (the hardware-captured ps1-tests triangle matches exactly).

    CPUTest/CPU/ADD/CPUADD                                           320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/ADDI/CPUADDI                                         320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/ADDIU/CPUADDIU                                       320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/ADDU/CPUADDU                                         320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/AND/CPUAND                                           320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/ANDI/CPUANDI                                         320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/DIV/CPUDIV                                           320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/DIVU/CPUDIVU                                         320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/LOADSTORE/LB/CPULB                                   320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/LOADSTORE/LH/CPULH                                   320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/LOADSTORE/LW/CPULW                                   320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/LOADSTORE/SB/CPUSB                                   320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/LOADSTORE/SH/CPUSH                                   320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/LOADSTORE/SW/CPUSW                                   320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/MULT/CPUMULT                                         320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/MULTU/CPUMULTU                                       320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/NOR/CPUNOR                                           320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/OR/CPUOR                                             320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/ORI/CPUORI                                           320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/SHIFT/SLL/CPUSLL                                     320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/SHIFT/SLLV/CPUSLLV                                   320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/SHIFT/SRA/CPUSRA                                     320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/SHIFT/SRAV/CPUSRAV                                   320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/SHIFT/SRL/CPUSRL                                     320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/SHIFT/SRLV/CPUSRLV                                   320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/SUB/CPUSUB                                           320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/SUBU/CPUSUBU                                         320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/XOR/CPUXOR                                           320x240->320x224 at 0,0 100.00%
    CPUTest/CPU/XORI/CPUXORI                                         320x240->320x224 at 0,0 100.00%
    CPUTest/GTE/AVSZ/GTEAVSZ                                         320x240->320x224 at 0,0 100.00%
    CPUTest/GTE/NCLIP/GTENCLIP                                       320x240->320x224 at 0,0 100.00%
    Demo/printgpu/PRINTGPU                                           336x272->320x264 at 8,4 42.22%
    GPU/16BPP/MemoryTransfer/MemoryTransfer16BPP                     320x240->320x224 at 0,0 100.00%
    GPU/16BPP/RenderLine/RenderLine16BPP                             320x240->320x224 at 0,0 98.64%
    GPU/16BPP/RenderPolygon/RenderPolygon16BPP                       320x240->320x224 at 0,0 93.88% (curve not rising)
    GPU/16BPP/RenderPolygonClip/RenderPolygonClip16BPP               320x240->320x224 at 0,0 96.69% (curve not rising)
    GPU/16BPP/RenderPolygonDither/RenderPolygonDither16BPP           320x240->320x224 at 0,0 94.93%
    GPU/16BPP/RenderRectangle/RenderRectangle16BPP                   320x240->320x224 at 0,0 100.00%
    GPU/16BPP/RenderRectangleClip/RenderRectangleClip16BPP           320x240->320x224 at 0,0 99.68%
    GPU/16BPP/RenderTexturePolygon/15BPP/RenderTexturePolygon15BPP   320x240->320x224 at 0,0 95.35% (curve not rising)
    GPU/16BPP/RenderTexturePolygon/CLUT4BPP/RenderTexturePolygonCLUT4BPP 320x240->320x224 at 0,0 95.35% (curve not rising)
    GPU/16BPP/RenderTexturePolygon/CLUT8BPP/RenderTexturePolygonCLUT8BPP 320x240->320x224 at 0,0 95.35% (curve not rising)
    GPU/16BPP/RenderTexturePolygon/MASK15BPP/RenderTexturePolygonMASK15BPP 320x240->320x224 at 0,0 97.99%
    GPU/16BPP/RenderTexturePolygonClip/15BPP/RenderTexturePolygonClip15BPP 320x240->320x224 at 0,0 97.48% (curve not rising)
    GPU/16BPP/RenderTexturePolygonClip/CLUT4BPP/RenderTexturePolygonClipCLUT4BPP 320x240->320x224 at 0,0 97.48% (curve not rising)
    GPU/16BPP/RenderTexturePolygonClip/CLUT8BPP/RenderTexturePolygonClipCLUT8BPP 320x240->320x224 at 0,0 97.48% (curve not rising)
    GPU/16BPP/RenderTexturePolygonClip/MASK15BPP/RenderTexturePolygonClipMASK15BPP 320x240->320x224 at 0,0 97.59% (curve not rising)
    GPU/16BPP/RenderTexturePolygonDither/RenderTexturePolygon15BPPDither 320x240->320x224 at 0,0 73.84%
    GPU/16BPP/RenderTextureRectangle/15BPP/RenderTextureRectangle15BPP 320x240->320x224 at 0,0 98.33%
    GPU/16BPP/RenderTextureRectangle/CLUT4BPP/RenderTextureRectangleCLUT4BPP 320x240->320x224 at 0,0 98.33%
    GPU/16BPP/RenderTextureRectangle/CLUT8BPP/RenderTextureRectangleCLUT8BPP 320x240->320x224 at 0,0 98.33%
    GPU/16BPP/RenderTextureRectangle/MASK15BPP/RenderTextureRectangleMASK15BPP 320x240->320x224 at 0,0 99.01%
    GPU/16BPP/RenderTextureWindowRectangle/15BPP/RenderTextureWindowRectangle15BPP 320x240->320x224 at 0,0 100.00%
    GPU/16BPP/RenderTextureWindowRectangle/CLUT4BPP/RenderTextureWindowRectangleCLUT4BPP 320x240->320x224 at 0,0 100.00%
    GPU/16BPP/RenderTextureWindowRectangle/CLUT8BPP/RenderTextureWindowRectangleCLUT8BPP 320x240->320x224 at 0,0 100.00%
    GPU/16BPP/RenderTextureWindowRectangle/MASK15BPP/RenderTextureWindowRectangleMASK15BPP 320x240->320x224 at 0,0 100.00%
    GPU/24BPP/MemoryTransfer/MemoryTransfer24BPP                     320x240->320x224 at 0,0 100.00%

## 4. Homebrew
Tetrade (disc image): boots, menus, reaches a game, takes input, plays sound.
240p Test Suite (disc image): boots to its menu. Individual test screens not exercised.

## 5. The real page (headless Chromium, ~/game/build.sh with STANDIN=gba)
Tetrade (1440x900 and 390x844), 240p suite, lemon Cube (844x390): 59.2 to 59.4 fps, no new audio
underruns, pause holds, reset restarts.

## Speed in node on the server (frames per second; NTSC needs 59.94)
Tetrade 188-200, 240p menu 212-214, Cube 353-363, gpu/benchmark 199-201,
gpu/bandwidth 296-321, spu/stereo 299-322, mdec/movie 927-959. The 4x goal (240) is missed for several.
Not measured on a phone.

## Robustness
About 2,900 fuzz cases (random I/O writes, random code, broken programs, BIOS, cards, cue sheets): one
trap found (cue time overflow), fixed, none since. blood test 100/100, blood check ok.

## Not checked or missing
No commercial game tried. Memory cards not exercised by any game. No-allocation-while-running not measured
on the joined core. Digital pad only. XA resampling is linear. No i-cache or DMA timing. No CLUT cache.
Interlace field weaving not done.
