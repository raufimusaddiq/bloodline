// The hardware renderer's half in the page, for the worker or the page itself: it compiles the shaders
// the core hands over and replays the core's command stream. What to draw is all in psx/hires.blood.
"use strict";

// makeGl(canvas, core exports, core handle, { scale, onlost }) switches the running core over and
// returns the renderer, or null when this device cannot. See web/INTERFACE.md.
self.makeGl = function (canvas, x, h, opts) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "high-performance" });
  if (!gl || gl.isContextLost()) return null;
  const WORDS = 20;
  const made = [];
  const keep = (thing, drop) => { made.push([drop, thing]); return thing; };
  const release = () => { while (made.length) { const [drop, thing] = made.pop(); gl[drop](thing); } };

  const room = {};
  // A buffer in the core's memory, kept and only ever grown. The view is remade after every call.
  function buffer(name, bytes) {
    let b = room[name];
    if (!b || b.size < bytes) {
      if (b) x.blood_free(b.ptr, b.size);
      const size = Math.max(bytes, b ? b.size * 2 : 4096);
      const ptr = x.blood_alloc(size, 16) >>> 0;
      if (!ptr) throw new Error("Not enough memory for the hardware renderer.");
      b = room[name] = { ptr, size };
    }
    return b.ptr;
  }

  function program(first) {
    const out = keep(gl.createProgram(), "deleteProgram");
    for (const i of [0, 1]) {
      const at = buffer("shader", 16384);
      const n = x.core_gpu_shader(first + i, at, 16384) >>> 0;
      const shader = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER);
      gl.shaderSource(shader, new TextDecoder().decode(new Uint8Array(x.memory.buffer, at, n).slice()));
      gl.compileShader(shader);
      gl.attachShader(out, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(out);
    if (gl.getProgramParameter(out, gl.LINK_STATUS)) return out;
    for (const s of gl.getAttachedShaders(out) || []) console.warn("shader", gl.getShaderInfoLog(s));
    console.warn("program", gl.getProgramInfoLog(out));
    return null;
  }

  function texture(unit, format, w, hgt) {
    const t = keep(gl.createTexture(), "deleteTexture");
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, hgt);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return t;
  }
  function target(...textures) {
    const f = keep(gl.createFramebuffer(), "deleteFramebuffer");
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    textures.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    gl.drawBuffers(textures.map((t, i) => gl.COLOR_ATTACHMENT0 + i));
    return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE ? f : null;
  }
  // Instances of `count` uvec4, from a buffer that is refilled and orphaned at every draw.
  function instances(count) {
    const array = keep(gl.createVertexArray(), "deleteVertexArray"), data = keep(gl.createBuffer(), "deleteBuffer");
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, data);
    for (let i = 0; i < count; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribIPointer(i, 4, gl.UNSIGNED_INT, count * 16, i * 16);
      gl.vertexAttribDivisor(i, 1);
    }
    return { array, data };
  }

  // Units: 0 native, 1 palettes, 2 a transfer waiting for its mask test, 3 and 4 the big target.
  const native = texture(0, gl.R16UI, 1024, 512), palettes = texture(1, gl.R16UI, 256, 1024), stage = texture(2, gl.R16UI, 1024, 512);
  const nativeTarget = target(native), paletteTarget = target(palettes);
  const limit = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), ...gl.getParameter(gl.MAX_VIEWPORT_DIMS));
  let scale = 0, bigTarget = null;
  for (const s of [4, 2, 1]) {
    if (s > (opts.scale || 1) || 1024 * s > limit) continue;
    while (gl.getError() !== gl.NO_ERROR) {}
    const mark = made.length;
    bigTarget = target(texture(3, gl.RGBA8, 1024 * s, 512 * s), texture(4, gl.R8UI, 1024 * s, 512 * s));
    if (bigTarget && gl.getError() === gl.NO_ERROR) { scale = s; break; }
    while (made.length > mark) { const [drop, thing] = made.pop(); gl[drop](thing); }
  }
  const prim = program(0), resolve = program(2), show = program(4);
  if (!scale || !nativeTarget || !paletteTarget || !prim || !resolve || !show) { release(); return null; }
  const shift = Math.log2(scale);

  const uniform = (p, name) => gl.getUniformLocation(p, name);
  const samplers = (p, list) => { gl.useProgram(p); for (const [name, unit] of list) gl.uniform1i(uniform(p, name), unit); };
  samplers(prim, [["u_native", 0], ["u_clut", 1], ["u_stage", 2], ["u_shift", shift]]);
  samplers(resolve, [["u_big", 3], ["u_bigmask", 4], ["u_shift", shift]]);
  samplers(show, [["u_big", 3], ["u_native", 0], ["u_shift", shift]]);
  const passAt = uniform(prim, "u_pass"), areaAt = uniform(show, "u_area"), sizeAt = uniform(show, "u_size");
  const prims = instances(5), rects = instances(1), empty = keep(gl.createVertexArray(), "deleteVertexArray");
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2);
  gl.disable(gl.DITHER);
  gl.activeTexture(gl.TEXTURE5);

  const stats = { uploads: 0, copies: 0, batches: 0, targets: 0, resolves: 0, bytes: 0, shows: 0 };
  let bound = false, lost = false, gone = false, off = false;
  let curProg = null, curVao = null, curBuf = null, curReadFb = null, curUnit = 5;
  let blendEnabled = false, blendMode = -1, curPass = -1;
  let memBuf = null, memU32 = null, memU16 = null, readBuf = null;
  function views() {
    const buf = x.memory.buffer;
    if (buf !== memBuf) {
      memBuf = buf;
      memU32 = new Uint32Array(buf);
      memU16 = new Uint16Array(buf);
    }
  }
  function useProg(p) { if (curProg !== p) { curProg = p; gl.useProgram(p); } }
  function bindVao(v) { if (curVao !== v) { curVao = v; gl.bindVertexArray(v); } }
  function bindBuf(b) { if (curBuf !== b) { curBuf = b; gl.bindBuffer(gl.ARRAY_BUFFER, b); } }
  function setPass(pass) { if (curPass !== pass) { curPass = pass; gl.uniform1i(passAt, pass); } }
  function setBlend(mode) {
    if (mode < 0) {
      if (blendEnabled) { gl.disable(gl.BLEND); blendEnabled = false; }
      return;
    }
    if (!blendEnabled) { gl.enable(gl.BLEND); blendEnabled = true; }
    if (blendMode !== mode) {
      blendMode = mode;
      if (mode === 0) {
        gl.blendEquation(gl.FUNC_ADD);
        gl.blendFuncSeparate(gl.ONE, gl.SRC_ALPHA, gl.ONE, gl.ZERO);
      } else {
        gl.blendEquation(gl.FUNC_REVERSE_SUBTRACT);
        gl.blendFunc(gl.ONE, gl.ONE);
      }
    }
  }
  function ensureReadNative() {
    if (curReadFb !== nativeTarget) {
      curReadFb = nativeTarget;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, nativeTarget);
    }
  }
  // Changing the target is what costs on a tiled GPU, so it is only done when needed, and counted.
  function draw(f, w, hgt) {
    if (bound === f) return;
    bound = f;
    stats.targets++;
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, f);
    gl.viewport(0, 0, w, hgt);
  }
  function upload(unit, left, y, w, hgt, halves, offset) {
    if (curUnit !== unit) {
      curUnit = unit;
      gl.activeTexture(gl.TEXTURE0 + unit);
    }
    gl.texSubImage2D(gl.TEXTURE_2D, 0, left, y, w, hgt, gl.RED_INTEGER, gl.UNSIGNED_SHORT, halves, offset);
    stats.bytes += w * hgt * 2;
    stats.uploads++;
  }

  function batch(words, at, kind, count) {
    draw(bigTarget, 1024 * scale, 512 * scale);
    useProg(prim);
    bindVao(prims.array);
    bindBuf(prims.data);
    gl.bufferData(gl.ARRAY_BUFFER, words, gl.STREAM_DRAW, at, count * WORDS);
    stats.bytes += count * WORDS * 4;
    stats.batches++;
    // Source + destination * source alpha covers opaque, average, add and add a quarter at once.
    if (!kind) {
      setBlend(0);
      setPass(0);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 12, count);
      return;
    }
    setBlend(1);
    setPass(kind === 2 ? 1 : 0);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 12, count);
    if (kind === 2) {
      // The texels without the blend bit of the same primitives, which do not overlap.
      setBlend(-1);
      setPass(2);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 12, count);
    }
  }

  function replay(words, halves, base, len, most) {
    const end = base + len;
    for (let i = base; i < end;) {
      const op = words[i++];
      if (op === 1) {
        const kind = words[i], count = words[i + 1];
        batch(words, i + 2, kind, count);
        i += 2 + count * WORDS;
      } else if (op === 2) {
        const to = words[i], left = words[i + 1], y = words[i + 2], w = words[i + 3], hgt = words[i + 4];
        i += 5;
        upload(to ? 2 : 0, left, y, w, hgt, halves, i << 1);
        i += (w * hgt + 1) >> 1;
      } else if (op === 3) {
        const count = words[i++];
        draw(nativeTarget, 1024, 512);
        useProg(resolve);
        setBlend(-1);
        bindVao(rects.array);
        bindBuf(rects.data);
        gl.bufferData(gl.ARRAY_BUFFER, words, gl.STREAM_DRAW, i, count * 4);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
        stats.resolves++;
        stats.bytes += count * 16;
        i += count * 4;
      } else if (op === 4) {
        const row = words[i], count = words[i + 1], rows = words[i + 2];
        i += 3;
        upload(1, 0, row, count, rows, halves, i << 1);
        i += (count * rows) >> 1;
      } else if (op === 5) {
        const row = words[i], sx = words[i + 1], sy = words[i + 2], dx = words[i + 3], count = words[i + 4];
        i += 5;
        draw(paletteTarget, 256, 1024);
        ensureReadNative();
        stats.copies++;
        gl.blitFramebuffer(sx, sy, sx + count, sy + 1, dx, row, dx + count, row + 1, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      } else if (op === 6) {
        const dx = words[i], dy = words[i + 1], w = words[i + 2], hgt = words[i + 3], flags = words[i + 4];
        i += 5;
        off = (flags & 1) !== 0;
        // No more dots than the page has room for: each one is copied twice on its way to the screen.
        const cw = Math.min(w * scale, most ? most[0] : Infinity), ch = Math.min(hgt * scale, most ? most[1] : Infinity);
        if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
        bound = false;
        draw(null, cw, ch);
        useProg(show);
        setBlend(-1);
        bindVao(empty);
        gl.uniform4i(areaAt, dx, dy, ch, flags);
        gl.uniform2f(sizeAt, w * scale / cw, hgt * scale / ch);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        stats.shows++;
      } else throw new Error("Unknown command from the core: " + op);
    }
  }

  // Draws what the core has collected, and with `visible` shows the picture, in at most `most` = [w, h] dots.
  function run(visible, most) {
    if (gone) return;
    const n = x.core_gpu_end(h, visible ? 1 : 0) >>> 0;
    if (!n) return;
    const at = buffer("stream", n * 4);
    x.core_gpu_take(h, at, n);
    if (lost || gl.isContextLost()) return;
    views();
    replay(memU32, memU16, at >>> 2, n, most);
  }

  // Hands the core the VRAM it asks for, when it asks. False when it wants nothing, or the GPU is gone.
  function read() {
    const at = buffer("wanted", 16);
    if (gone || lost || gl.isContextLost() || !x.core_gpu_wanted(h, at, 4)) return false;
    views();
    const base = at >>> 2;
    const left = memU32[base], top = memU32[base + 1], w = memU32[base + 2], hgt = memU32[base + 3];
    run(false);
    const out = buffer("vram", w * hgt * 2);
    const need = w * hgt * 4;
    if (!readBuf || readBuf.length < need) readBuf = new Uint32Array(Math.max(need, readBuf ? readBuf.length * 2 : 4096));
    views();
    const outAt = out >>> 1;
    ensureReadNative();
    // The rectangle wraps around VRAM.
    for (let row = 0; row < hgt;) {
      const y = (top + row) & 511, rows = Math.min(hgt - row, 512 - y);
      for (let col = 0; col < w;) {
        const x_ = (left + col) & 1023, cols = Math.min(w - col, 1024 - x_);
        gl.readPixels(x_, y, cols, rows, gl.RGBA_INTEGER, gl.UNSIGNED_INT, readBuf);
        let src = 0;
        for (let j = 0; j < rows; j++) {
          const dst = outAt + (row + j) * w + col;
          for (let i = 0; i < cols; i++, src += 4) memU16[dst + i] = readBuf[src];
        }
        col += cols;
      }
      row += rows;
    }
    bound = false;
    x.core_gpu_supply(h, out, w * hgt);
    return true;
  }

  // A mark in the GPU's queue. Work can be handed over faster than a slow GPU does it, and then the
  // picture falls behind the player's hands: the host marks every tick and waits while `behind`.
  const marks = [];
  let late = 0;                   // how long the last mark took
  function mark() {
    if (gone || lost) return;
    const m = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (m) marks.push({ m, at: performance.now() });
    gl.flush();
  }
  function behind() {
    // After a second a mark counts as passed: a browser that never tells must not stop the game.
    while (marks.length && (performance.now() - marks[0].at > 1000 || gl.getSyncParameter(marks[0].m, gl.SYNC_STATUS) !== gl.UNSIGNALED)) {
      late = performance.now() - marks[0].at;
      gl.deleteSync(marks.shift().m);
    }
    return marks.length > 2;
  }

  function close() {
    while (marks.length) gl.deleteSync(marks.pop().m);
    canvas.removeEventListener("webglcontextlost", onLost);
    for (const b of Object.values(room)) x.blood_free(b.ptr, b.size);
    memBuf = memU32 = memU16 = readBuf = null;
    release();
    gone = true;
  }
  const onLost = e => { e.preventDefault(); lost = true; if (opts.onlost) opts.onlost(); };
  canvas.addEventListener("webglcontextlost", onLost);

  x.core_gpu_mode(h, 1);
  run(true);

  return {
    scale,
    stats,
    // The console has its display off, as of the last picture shown.
    get off() { return off; },
    get lost() { return lost || gl.isContextLost(); },
    run,
    read,
    mark,
    get late() { return late; },
    behind,
    // Before core_picture: brings the shown part of VRAM back to the core.
    picture() { x.core_gpu_want(h, 2); read(); },
    // Back to the software renderer, with VRAM if the GPU still has it.
    stop() {
      x.core_gpu_want(h, 1);
      read();
      x.core_gpu_mode(h, 0);
      close();
    },
  };
};
