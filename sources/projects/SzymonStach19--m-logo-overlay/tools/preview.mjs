// The logo layer as the KOMBI draws it: the app's own fragment shader (shader.js logoFs) run in WebGL on the strip,
// its alpha composited over a background (a photo of the stock cluster, or a dark panel), saved as a PNG.
//   PLAYWRIGHT=<path to playwright/index.mjs> node tools/preview.mjs <out.png> [background image] [logoLift] [logoSize] [shadow off|light|strong]
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = require(path.join(ROOT, 'apps/szs_mlogo/config.js'));
const S = require(path.join(ROOT, 'apps/szs_mlogo/shader.js'));
const ST = require(path.join(ROOT, 'apps/szs_mlogo/stages.js'));
const L = require(path.join(ROOT, 'apps/szs_mlogo/logic.js'));
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');

const [out, bg, lift, size, shadow] = process.argv.slice(2);
const v = { logoLift: Number(lift || 160), logoSize: Number(size || 40), bright: 100, shadow: shadow || 'light' };
const box = L.boxOf(v, ST.LOGO, cfg), sh = L.shadowOf(v, box), px = ST.logoPixels();
const bgData = bg ? 'data:image/' + path.extname(bg).slice(1) + ';base64,' + fs.readFileSync(bg).toString('base64') : null;
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader'] });
const p = await b.newPage();
const png = await p.evaluate(async (a) => {
    const R = a.strip, gl = document.createElement('canvas').getContext('webgl', { premultipliedAlpha: false, preserveDrawingBuffer: true });
    gl.canvas.width = R.w; gl.canvas.height = R.h; gl.viewport(0, 0, R.w, R.h);
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    const pr = gl.createProgram();
    // v_uv y down, as cluster-render's quad: (0,0) at the layer's top left
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec2 a; varying vec2 v_uv; void main(){ v_uv = vec2(a.x * 0.5 + 0.5, 0.5 - a.y * 0.5); gl_Position = vec4(a, 0.0, 1.0); }'));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, a.fs)); gl.linkProgram(pr); gl.useProgram(pr);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    const raw = Uint8Array.from(atob(a.px), (c) => c.charCodeAt(0));
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, a.lw, a.lh, 0, gl.RGBA, gl.UNSIGNED_BYTE, raw);
    [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach((k) => gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR));
    [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach((k) => gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE));
    gl.uniform1i(gl.getUniformLocation(pr, 'u_logo'), 0);
    a.halos.forEach((h, i) => {
        gl.activeTexture(gl.TEXTURE1 + i); const t2 = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t2);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, a.hw, a.hh, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, Uint8Array.from(atob(h), (c) => c.charCodeAt(0)));
        [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach((k) => gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR));
        [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach((k) => gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE));
        gl.uniform1i(gl.getUniformLocation(pr, i ? 'u_haloS' : 'u_haloL'), 1 + i);
    });
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform4fv(gl.getUniformLocation(pr, 'u_box'), a.box);
    gl.uniform4fv(gl.getUniformLocation(pr, 'u_shadow'), a.sh);
    gl.uniform1f(gl.getUniformLocation(pr, 'u_bright'), 1); gl.uniform1f(gl.getUniformLocation(pr, 'u_alive'), 1);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    const out = new Uint8Array(R.w * R.h * 4); gl.readPixels(0, 0, R.w, R.h, gl.RGBA, gl.UNSIGNED_BYTE, out);
    // readPixels is bottom-up
    const layer = new ImageData(R.w, R.h);
    for (let y = 0; y < R.h; y++) layer.data.set(out.subarray((R.h - 1 - y) * R.w * 4, (R.h - y) * R.w * 4), y * R.w * 4);
    const c = document.createElement('canvas'); c.width = 1920; c.height = 720; const g = c.getContext('2d');
    g.fillStyle = '#0d0f12'; g.fillRect(0, 0, 1920, 720);
    if (a.bg) { const im = new Image(); im.src = a.bg; await im.decode(); const k = Math.max(1920 / im.width, 720 / im.height); g.drawImage(im, (1920 - im.width * k) / 2, (720 - im.height * k) / 2, im.width * k, im.height * k); }
    else { g.strokeStyle = 'rgba(255,255,255,0.18)'; g.setLineDash([8, 8]); g.strokeRect(R.x + 0.5, R.y + 0.5, R.w - 1, R.h - 1); }
    const lc = document.createElement('canvas'); lc.width = R.w; lc.height = R.h; lc.getContext('2d').putImageData(layer, 0, 0);
    g.drawImage(lc, R.x, R.y);
    return c.toDataURL('image/png');
}, { strip: cfg.strip, fs: S.logoFs(cfg.strip, ST.LOGO, ST.HALO), halos: ['light', 'strong'].map((k) => ST.haloPixels(k).toString('base64')), hw: ST.HALO.w, hh: ST.HALO.h, px: px.toString('base64'), lw: ST.LOGO.w, lh: ST.LOGO.h, box, sh, bg: bgData });
fs.writeFileSync(out, Buffer.from(png.split(',')[1], 'base64'));
await b.close();
console.log('wrote ' + out + ' (box ' + box.join(' ') + ')');
