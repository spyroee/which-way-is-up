// WebGL2 view. Black ground, one light per real building, water, and the shadow that runs ahead of it.
// No engine: one mesh lifted from a texture, one pass of points.
const BIG = 1e9;

const GROUND_VS = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform mat4 uM; uniform sampler2D uG, uW0, uW1; uniform ivec2 uN; uniform int uStep, uCols; uniform float uDx, uLift, uMix;
out vec2 vG; out float vDist;
float dq(float q){ q = q * 255.0 / 36.0; return q * q; }
void main(){
  ivec2 c = min(ivec2(gl_VertexID % uCols, gl_VertexID / uCols) * uStep, uN - 1);
  float z = max(texelFetch(uG, c, 0).r, 0.0);
  float h = mix(dq(texelFetch(uW0, c, 0).r), dq(texelFetch(uW1, c, 0).r), uMix);
  vG = vec2(c) + 0.5; vec2 p = (vG - 0.5 * vec2(uN)) * uDx;
  gl_Position = uM * vec4(p.x, (z + h) * uLift, p.y, 1.0); vDist = gl_Position.w;
}`;

const GROUND_FS = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
in vec2 vG; in float vDist; out vec4 o;
uniform sampler2D uG, uW0, uW1; uniform ivec2 uN; uniform float uT, uMix, uGround, uShadow, uSafe, uTime, uIv, uFar, uReact;
float dq(float q){ q = q * 255.0 / 36.0; return q * q; }
vec4 at(ivec2 c){ return texelFetch(uG, clamp(c, ivec2(0), uN - 1), 0); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); vec4 h = fract(sin(vec4(dot(i,vec2(127.1,311.7)),dot(i+vec2(1,0),vec2(127.1,311.7)),dot(i+vec2(0,1),vec2(127.1,311.7)),dot(i+vec2(1,1),vec2(127.1,311.7))))*43758.5453); return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y); }
void main(){
  vec2 q = vG - 0.5; ivec2 c = ivec2(floor(q)); vec2 f = fract(q);
  vec4 A = at(c), B = at(c + ivec2(1,0)), C = at(c + ivec2(0,1)), D = at(c + ivec2(1,1));
  float z = mix(mix(A.r,B.r,f.x), mix(C.r,D.r,f.x), f.y);
  vec4 w = vec4((1.0-f.x)*(1.0-f.y), f.x*(1.0-f.y), (1.0-f.x)*f.y, f.x*f.y);
  vec4 last = vec4(A.b,B.b,C.b,D.b) - uReact, arr = vec4(A.g,B.g,C.g,D.g);
  float late = smoothstep(0.42, 0.58, dot(w, step(last, vec4(uT)))) * uShadow;
  float everWet = smoothstep(0.4, 0.6, dot(w, step(arr, vec4(5e8))));
  vec2 uv = vG / vec2(uN); float h = mix(dq(texture(uW0, uv).r), dq(texture(uW1, uv).r), uMix);
  float wet = smoothstep(0.10, 0.45, h);
  float sea = step(z, 0.05);
  // contour lines
  float k = z / uIv, fw = fwidth(k), l = 1.0 - smoothstep(0.4, 1.5, abs(fract(k - 0.5) - 0.5) / max(fw, 1e-5));
  float major = 1.0 - step(0.5, abs(mod(floor(k + 0.5), 5.0)));
  l *= (0.35 + 0.65 * major) * (1.0 - smoothstep(0.25, 0.9, fw)) * (1.0 - sea);
  vec2 g = vec2(B.r - A.r, C.r - A.r); float shade = clamp(0.5 + dot(g, vec2(-0.045, -0.065)), 0.0, 1.0);
  vec3 col = vec3(0.016, 0.018, 0.024);
  col += uGround * (vec3(0.030,0.034,0.042) * shade * (1.0 - sea) + l * vec3(0.20,0.22,0.25));
  col += uSafe * (1.0 - everWet) * (1.0 - sea) * (vec3(0.030,0.050,0.034) * shade + l * vec3(0.16,0.34,0.20));
  // the shadow: hatched, so it reads without colour
  float hatch = smoothstep(0.30, 0.46, abs(fract((vG.x + vG.y) * 0.55) - 0.5));
  col = mix(col, vec3(0.42,0.035,0.030) + vec3(0.42,0.05,0.035) * hatch, late * (1.0 - wet) * 0.78 * (1.0 - sea));
  // water
  float n = noise(vG * 1.7 + vec2(uTime * 0.6, uTime * 0.35)) * 0.6 + noise(vG * 4.1 - vec2(uTime * 0.9, 0.0)) * 0.4;
  vec3 wc = mix(vec3(0.030,0.095,0.185), vec3(0.085,0.260,0.430), clamp(h / 9.0, 0.0, 1.0)) * (0.72 + 0.62 * n);
  col = mix(col, wc, wet); col += vec3(0.10,0.20,0.28) * wet * (1.0 - smoothstep(0.45, 1.2, h));
  col = mix(col, vec3(0.010,0.014,0.022), sea * (1.0 - wet));
  vec2 e = min(uv, 1.0 - uv); float fade = smoothstep(0.0, 0.05, min(e.x, e.y)) * (1.0 - smoothstep(uFar * 0.55, uFar, vDist));
  o = vec4(mix(vec3(0.012,0.013,0.017), col, fade), 1.0);
}`;

const LIGHT_VS = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
layout(location=0) in vec4 aP; layout(location=1) in float aS; // x, y, arrival, last | seed
uniform mat4 uM; uniform sampler2D uG; uniform ivec2 uN; uniform float uDx, uLift, uT, uShadow, uTime, uPx, uFade, uOn, uReact, uDim;
out vec3 vC; out float vA;
void main(){
  float z = max(texelFetch(uG, clamp(ivec2(aP.xy), ivec2(0), uN - 1), 0).r, 0.0);
  vec2 p = (aP.xy - 0.5 * vec2(uN)) * uDx; gl_Position = uM * vec4(p.x, z * uLift + 4.0, p.y, 1.0);
  float gone = smoothstep(aP.z, aP.z + uFade, uT), late = smoothstep(aP.w - uReact - uFade * 0.5, aP.w - uReact + uFade * 0.2, uT) * uShadow;
  float on = smoothstep(aS, aS + 0.08, uOn * 1.08), tw = 0.86 + 0.14 * sin(uTime * (0.7 + aS * 2.3) + aS * 90.0);
  vec3 warm = mix(vec3(1.0,0.66,0.30), vec3(1.0,0.84,0.58), fract(aS * 7.3));
  vC = mix(warm * tw, vec3(1.0,0.13,0.09) * 1.25, late); vC = mix(vC, vec3(0.05,0.11,0.20), gone);
  float threatened = step(aP.z, 5e8); vA = on * mix(1.0, mix(0.30, 1.0, threatened), uDim) * mix(1.0, 0.55, gone);
  gl_PointSize = clamp(uPx * (0.85 + 0.5 * fract(aS * 3.7)) / gl_Position.w, 1.6, 30.0) * mix(1.0, 1.35, late * (1.0 - gone));
}`;
const DOT_VS = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
layout(location=0) in vec4 aP; layout(location=1) in vec4 aC; // x, y, size, lift | colour
uniform mat4 uM; uniform sampler2D uG; uniform ivec2 uN; uniform float uDx, uLift, uPx; out vec3 vC; out float vA;
void main(){ ivec2 c = clamp(ivec2(aP.xy), ivec2(0), uN - 1); float z = max(texelFetch(uG, c, 0).r, 0.0); vec2 p = (aP.xy - 0.5 * vec2(uN)) * uDx;
  gl_Position = uM * vec4(p.x, (z + aP.w) * uLift + 8.0, p.y, 1.0); gl_PointSize = clamp(uPx * aP.z / gl_Position.w, 2.0, 60.0); vC = aC.rgb; vA = aC.a; }`;
const LIGHT_FS = `#version 300 es
precision highp float; in vec3 vC; in float vA; out vec4 o;
void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; float a = (1.0 - smoothstep(0.18, 0.42, r)) + 0.34 * pow(max(0.0, 1.0 - r), 2.2); o = vec4(vC * a * vA, 1.0); }`;

// --- small matrix kit, column major
export function persp(fov, asp, n, f) { const t = 1 / Math.tan(fov / 2); return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]; }
export function mul(a, b) { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; }
export function look(e, t, u) {
  const n = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); }, x3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], d = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const f = n([e[0] - t[0], e[1] - t[1], e[2] - t[2]]), s = n(x3(u, f)), v = x3(f, s); return [s[0], v[0], f[0], 0, s[1], v[1], f[1], 0, s[2], v[2], f[2], 0, -d(s, e), -d(v, e), -d(f, e), 1];
}

export class View {
  constructor(canvas) {
    this.canvas = canvas; const gl = this.gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    if (!gl) throw new Error('This page needs WebGL 2.');
    const prog = (vs, fs) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); } gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); } return { p, u }; };
    this.pG = prog(GROUND_VS, GROUND_FS); this.pL = prog(LIGHT_VS, LIGHT_FS); this.pD = prog(DOT_VS, LIGHT_FS);
    this.empty = gl.createVertexArray(); this.cam = { x: 0, y: 0, dist: 4000, pitch: Math.PI / 2, yaw: 0 }; this.fov = 0.62;
    this.look = { lift: 0, ground: 0, shadow: 0, safe: 0, on: 1, dim: 0, react: 0 }; this.dots = new Float32Array(0); this.nLights = 0;
    this.vD = gl.createVertexArray(); this.bD = gl.createBuffer(); gl.bindVertexArray(this.vD); gl.bindBuffer(gl.ARRAY_BUFFER, this.bD); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 32, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 16);
    this.vL = gl.createVertexArray(); this.bL = gl.createBuffer(); gl.bindVertexArray(this.vL); gl.bindBuffer(gl.ARRAY_BUFFER, this.bL); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 20, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 20, 16); gl.bindVertexArray(null);
  }
  tex(unit, w, h, ifmt, fmt, type, data, filter) { const gl = this.gl, t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, data); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; }
  setScene(s) { // s: nx ny dx z arrival last (Float32) + sparse frames
    const gl = this.gl, { nx, ny } = s; this.s = s; for (const t of [this.tG, this.t0, this.t1]) if (t) gl.deleteTexture(t);
    this.ground = new Float32Array(nx * ny * 4); this.fillGround(); this.tG = this.tex(0, nx, ny, gl.RGBA32F, gl.RGBA, gl.FLOAT, this.ground, gl.NEAREST);
    this.w = [new Uint8Array(nx * ny), new Uint8Array(nx * ny)]; this.wk = [-1, -1]; this.t0 = this.tex(1, nx, ny, gl.R8, gl.RED, gl.UNSIGNED_BYTE, this.w[0], gl.LINEAR); this.t1 = this.tex(2, nx, ny, gl.R8, gl.RED, gl.UNSIGNED_BYTE, this.w[1], gl.LINEAR);
    const st = this.step = Math.max(1, Math.ceil(Math.sqrt(nx * ny / 420000))), C = this.cols = Math.ceil(nx / st), Rr = Math.ceil(ny / st), idx = new Uint32Array((C - 1) * (Rr - 1) * 6); let k = 0;
    for (let y = 0; y < Rr - 1; y++) for (let x = 0; x < C - 1; x++) { const a = y * C + x; idx[k++] = a; idx[k++] = a + C; idx[k++] = a + 1; idx[k++] = a + 1; idx[k++] = a + C; idx[k++] = a + C + 1; }
    gl.bindVertexArray(this.empty); this.ib ||= gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW); this.nIdx = idx.length; gl.bindVertexArray(null);
    this.offs = new Uint32Array(s.counts.length + 1); for (let i = 0; i < s.counts.length; i++) this.offs[i + 1] = this.offs[i] + s.counts[i];
    this.size = Math.max(nx, ny) * s.dx; let top = 1; for (let i = 0; i < s.z.length; i += 7) top = Math.max(top, s.z[i]); this.iv = top > 1500 ? 50 : top > 500 ? 20 : 10;
  }
  fillGround() { const s = this.s, g = this.ground, c = (v) => v === Infinity ? BIG : v === -Infinity ? -BIG : v; for (let i = 0; i < s.z.length; i++) { g[i * 4] = s.z[i]; g[i * 4 + 1] = c(s.arrival[i]); g[i * 4 + 2] = c(s.last[i]); g[i * 4 + 3] = 0; } }
  refreshGround() { const gl = this.gl; this.fillGround(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tG); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.s.nx, this.s.ny, gl.RGBA, gl.FLOAT, this.ground); }
  setLights(a) { const gl = this.gl; this.nLights = a.length / 5; gl.bindBuffer(gl.ARRAY_BUFFER, this.bL); gl.bufferData(gl.ARRAY_BUFFER, a, gl.STATIC_DRAW); }
  loadFrame(slot, k) {
    if (this.wk[slot] === k) return; const s = this.s, w = this.w[slot], bw = Math.ceil(s.nx / 16), gl = this.gl; w.fill(0);
    if (k >= 0 && k < s.counts.length) for (let b = this.offs[k]; b < this.offs[k + 1]; b++) { const id = s.ids[b], x0 = (id % bw) * 16, y0 = ((id / bw) | 0) * 16; for (let y = 0; y < 16 && y0 + y < s.ny; y++) w.set(s.depth.subarray(b * 256 + y * 16, b * 256 + y * 16 + Math.min(16, s.nx - x0)), (y0 + y) * s.nx + x0); }
    this.wk[slot] = k; gl.activeTexture(gl.TEXTURE1 + slot); gl.bindTexture(gl.TEXTURE_2D, slot ? this.t1 : this.t0); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, s.nx, s.ny, gl.RED, gl.UNSIGNED_BYTE, w);
  }
  waterAt(t) { // choose the two stored frames around t
    const T = this.s.times; let lo = 0, hi = T.length - 1; if (!T.length || t <= 0) { this.loadFrame(0, -1); this.loadFrame(1, 0); this.mix = 0; return; }
    if (t >= T[hi]) { this.loadFrame(0, hi); this.loadFrame(1, hi); this.mix = 0; return; } while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T[m] <= t) lo = m; else hi = m; }
    if (this.wk[1] === lo && this.wk[0] !== lo) { [this.w[0], this.w[1]] = [this.w[1], this.w[0]]; [this.t0, this.t1] = [this.t1, this.t0]; [this.wk[0], this.wk[1]] = [this.wk[1], this.wk[0]]; }
    this.loadFrame(0, lo); this.loadFrame(1, hi); this.mix = (t - T[lo]) / (T[hi] - T[lo]);
  }
  resize() { const d = Math.min(this.dpr || devicePixelRatio || 1, 2), w = Math.round(this.canvas.clientWidth * d), h = Math.round(this.canvas.clientHeight * d); if (w && h && (this.canvas.width !== w || this.canvas.height !== h)) { this.canvas.width = w; this.canvas.height = h; } }
  matrix() {
    const c = this.cam, asp = this.canvas.width / this.canvas.height, p = Math.max(0.12, Math.min(Math.PI / 2 - 1e-3, c.pitch)), s = this.s; const hx = c.gx === undefined ? 0 : c.gx;
    const tx = c.x, tz = c.y, ty = (c.h || 0) * this.look.lift, e = [tx + c.dist * Math.cos(p) * Math.sin(c.yaw), ty + c.dist * Math.sin(p), tz + c.dist * Math.cos(p) * Math.cos(c.yaw)];
    this.far = c.dist * 4 + this.size; this.eye = e; this.M = mul(persp(this.fov, asp, Math.max(2, c.dist / 60), this.far * 1.5), look(e, [tx, ty, tz], [0, 1, 0])); return this.M;
  }
  toScreen(gx, gy, up = 0) { const s = this.s, M = this.M, i = Math.min(s.ny - 1, Math.max(0, gy | 0)) * s.nx + Math.min(s.nx - 1, Math.max(0, gx | 0)), p = [(gx - s.nx / 2) * s.dx, Math.max(0, s.z[i]) * this.look.lift + up, (gy - s.ny / 2) * s.dx]; const w = M[3] * p[0] + M[7] * p[1] + M[11] * p[2] + M[15]; return [((M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12]) / w * 0.5 + 0.5) * this.canvas.clientWidth, (0.5 - (M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13]) / w * 0.5) * this.canvas.clientHeight, w]; }
  pick(sx, sy) { // screen point -> grid cell, by marching the view ray onto the ground
    const s = this.s, asp = this.canvas.width / this.canvas.height, c = this.cam, t = Math.tan(this.fov / 2), nx = (sx / this.canvas.clientWidth * 2 - 1) * t * asp, ny = (1 - sy / this.canvas.clientHeight * 2) * t, p = Math.max(0.12, Math.min(Math.PI / 2 - 1e-3, c.pitch));
    const f = [-Math.cos(p) * Math.sin(c.yaw), -Math.sin(p), -Math.cos(p) * Math.cos(c.yaw)], r = [Math.cos(c.yaw), 0, -Math.sin(c.yaw)], u = [-Math.sin(p) * Math.sin(c.yaw), Math.cos(p), -Math.sin(p) * Math.cos(c.yaw)], d = [0, 1, 2].map((i) => f[i] + r[i] * nx + u[i] * ny), e = this.eye;
    for (let k = 0, l = 0; k < 4000; k++) { l += c.dist / 700; const x = (e[0] + d[0] * l) / s.dx + s.nx / 2, y = (e[2] + d[2] * l) / s.dx + s.ny / 2, h = e[1] + d[1] * l; const inside = x >= 0 && y >= 0 && x < s.nx && y < s.ny; if (h <= (inside ? Math.max(0, s.z[(y | 0) * s.nx + (x | 0)]) * this.look.lift : 0)) return inside ? [x, y] : null; } return null;
  }
  draw(t, time) {
    const gl = this.gl, s = this.s, k = this.look; this.resize(); gl.viewport(0, 0, this.canvas.width, this.canvas.height); gl.clearColor(0.012, 0.013, 0.017, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); if (!s) return;
    const M = this.matrix(); this.waterAt(t); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tG); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.t0); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.t1);
    const common = (P) => { gl.useProgram(P.p); const u = P.u; gl.uniformMatrix4fv(u.uM, false, M); gl.uniform1i(u.uG, 0); if (u.uW0) { gl.uniform1i(u.uW0, 1); gl.uniform1i(u.uW1, 2); } gl.uniform2i(u.uN, s.nx, s.ny); gl.uniform1f(u.uDx, s.dx); gl.uniform1f(u.uLift, k.lift); if (u.uT) gl.uniform1f(u.uT, t); if (u.uTime) gl.uniform1f(u.uTime, time); if (u.uShadow) gl.uniform1f(u.uShadow, k.shadow); if (u.uReact) gl.uniform1f(u.uReact, k.react); return u; };
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); let u = common(this.pG); gl.uniform1i(u.uStep, this.step); gl.uniform1i(u.uCols, this.cols); gl.uniform1f(u.uMix, this.mix); gl.uniform1f(u.uGround, k.ground); gl.uniform1f(u.uSafe, k.safe); gl.uniform1f(u.uIv, this.iv); gl.uniform1f(u.uFar, this.far);
    gl.bindVertexArray(this.empty); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ib); gl.drawElements(gl.TRIANGLES, this.nIdx, gl.UNSIGNED_INT, 0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); if (k.lift < 0.02) gl.disable(gl.DEPTH_TEST);
    const px = this.canvas.height / (2 * Math.tan(this.fov / 2)); if (this.nLights) { u = common(this.pL); gl.uniform1f(u.uPx, px * (k.size || 26)); gl.uniform1f(u.uFade, k.fade || 25); gl.uniform1f(u.uOn, k.on); gl.uniform1f(u.uDim, k.dim); gl.bindVertexArray(this.vL); gl.drawArrays(gl.POINTS, 0, this.nLights); }
    if (this.dots.length) { gl.disable(gl.DEPTH_TEST); u = common(this.pD); gl.uniform1f(u.uPx, px); gl.bindVertexArray(this.vD); gl.bindBuffer(gl.ARRAY_BUFFER, this.bD); gl.bufferData(gl.ARRAY_BUFFER, this.dots, gl.DYNAMIC_DRAW); gl.drawArrays(gl.POINTS, 0, this.dots.length / 8); }
    gl.depthMask(true); gl.bindVertexArray(null);
  }
}
