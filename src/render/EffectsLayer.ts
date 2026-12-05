// The weapon-effects layer — a WebGL canvas drawn over the flight view's SVG
// world, sharing the view's camera transform.
//
// Why a second canvas instead of a second pass on the backdrop's context: the
// backdrop (src/render/Background.ts) is a full-viewport canvas BEHIND the
// screens and is paused while the flight view is up (FlightScreen.pausesBackground),
// so it cannot draw over the map. The effects layer is its own small canvas
// inside .flight-map-wrap, stacked above the SVG (pointer-events: none), and
// gets the same camera numbers the SVG world group uses (translate(center)
// scale(zoom) translate(-cam)) as uniforms — one program, one dynamic vertex
// buffer, additive blending.
//
// Everything is drawn with shaders — no DOM/SVG shapes:
//   - beams (the pinned reference's velocity-300/400, lifetime-1 "beam"
//     weapons — data/human/weapons.txt:254/:318): glowing quads along the aim
//     with a time-intensity shimmer uniform (uTime) and a life fade;
//   - projectiles: glowing bolts stretched along the velocity — the reference
//     draws its projectile sprites stretched along the velocity too (the spawn
//     offsets the draw position by half the velocity, Hardpoint.cpp:305-308);
//   - impacts and explosions: radial glow flashes plus particle bursts.
//
// The glow colors are an approximation of the reference's sprite art (the
// sprite names are kept on the weapon specs; the pixel art itself is not
// loaded here) — labeled in weaponGlowColor below.

export interface ProjectileView {
  x: number;
  y: number;
  vx: number;
  vy: number;
  // Linear RGB, 0..1.
  color: [number, number, number];
}

interface CameraState {
  camX: number;
  camY: number;
  zoom: number;
  centerX: number;
  centerY: number;
}

// One rendered quad: a corner-set in world space plus per-vertex glow data.
// The vertex payload (10 floats): worldX, worldY, edge, along, kind, r, g, b,
// alpha, seed. `edge`/`along` carry (-1..1, 0..1) for the linear-glow kinds
// and square (-1..1, -1..1) coordinates for the radial kind.
const FLOATS_PER_VERTEX = 10;
const VERTS_PER_QUAD = 6;
const MAX_QUADS = 3000;

// Effect kinds: 0 = bolt (bright head, faded tail along the velocity),
// 1 = radial glow (particles, flashes), 2 = beam (uniform, shimmering).
const VERTEX_SRC = `
attribute vec2 aWorld;
attribute vec2 aEdgeAlong;
attribute float aKind;
attribute vec3 aColor;
attribute float aAlpha;
attribute float aSeed;

uniform vec2 uCam;
uniform float uZoom;
uniform vec2 uCenter;
uniform vec2 uResolution;

varying vec2 vEdgeAlong;
varying float vKind;
varying vec3 vColor;
varying float vAlpha;
varying float vSeed;

void main() {
  // The view's camera transform, shared with the SVG world group:
  // screen = (world - cam) * zoom + center, y down (the flight view's plane).
  vec2 screen = (aWorld - uCam) * uZoom + uCenter;
  vec2 clip;
  clip.x = screen.x / uResolution.x * 2.0 - 1.0;
  clip.y = 1.0 - screen.y / uResolution.y * 2.0;
  gl_Position = vec4(clip, 0.0, 1.0);
  vEdgeAlong = aEdgeAlong;
  vKind = aKind;
  vColor = aColor;
  vAlpha = aAlpha;
  vSeed = aSeed;
}`;

const FRAGMENT_SRC = `
precision mediump float;

varying vec2 vEdgeAlong;
varying float vKind;
varying vec3 vColor;
varying float vAlpha;
varying float vSeed;

uniform float uTime;

void main() {
  float intensity;
  float shimmer = 1.0;
  if (vKind < 0.5) {
    // Bolt: glow across the width, brightest at the head (along = 1).
    float across = 1.0 - abs(vEdgeAlong.x);
    across = pow(max(across, 0.0), 1.6);
    float tail = smoothstep(0.0, 0.85, vEdgeAlong.y);
    intensity = across * (0.15 + 0.85 * tail);
  } else if (vKind < 1.5) {
    // Radial: a soft round glow.
    float d = length(vEdgeAlong);
    intensity = pow(max(1.0 - d, 0.0), 2.2);
  } else {
    // Beam: uniform across the width, with the time-intensity shimmer and a
    // slight taper at the far end.
    float across = 1.0 - abs(vEdgeAlong.x);
    across = pow(max(across, 0.0), 1.4);
    float taper = 1.0 - 0.35 * vEdgeAlong.y;
    shimmer = 0.78 + 0.22 * sin(uTime * 46.0 + vSeed * 31.0);
    intensity = across * taper;
  }
  float alpha = vAlpha * intensity * shimmer;
  if (alpha <= 0.003) discard;
  // Additive blending (ONE, ONE): the color is premultiplied by the alpha.
  gl_FragColor = vec4(vColor * alpha, alpha);
}`;

interface BeamEffect {
  x0: number;
  y0: number;
  aimX: number;
  aimY: number;
  length: number;
  width: number;
  color: [number, number, number];
  born: number;   // ms
  life: number;   // ms
}

interface FlashEffect {
  x: number;
  y: number;
  radius: number;
  color: [number, number, number];
  born: number;
  life: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: [number, number, number];
  born: number;
  life: number;
}

// The glow color for one weapon, keyed off its projectile sprite name (the
// reference's sprite art: projectile/blaster is a warm bolt, the laser sprites
// are blue beams, projectile/meteor a yellow missile). Approximation — the
// sprite pixels are not loaded here. Falls back by category.
export function weaponGlowColor(sprite: string, category: string): [number, number, number] {
  if (sprite.includes('blaster')) return [1.0, 0.55, 0.22];
  if (sprite.includes('laser')) return [0.42, 0.78, 1.0];
  if (sprite.includes('meteor')) return [1.0, 0.76, 0.36];
  if (sprite.includes('javelin') || sprite.includes('rocket') || sprite.includes('torpedo')) {
    return [1.0, 0.62, 0.3];
  }
  if (category === 'Secondary Weapons') return [1.0, 0.7, 0.35];
  return [0.85, 0.85, 0.95];
}

const EXPLOSION_COLOR: [number, number, number] = [1.0, 0.72, 0.42];

export class EffectsLayer {
  private canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext | null;
  private program: WebGLProgram | null = null;
  private buffer: WebGLBuffer | null = null;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private data = new Float32Array(MAX_QUADS * VERTS_PER_QUAD * FLOATS_PER_VERTEX);
  private camera: CameraState = { camX: 0, camY: 0, zoom: 1, centerX: 0, centerY: 0 };
  private beams: BeamEffect[] = [];
  private flashes: FlashEffect[] = [];
  private particles: Particle[] = [];
  private projectiles: readonly ProjectileView[] = [];
  private width = 0;
  private height = 0;
  private destroyed = false;

  constructor(container: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'flight-effects';
    // The context options mirror the backdrop's budget: no MSAA, alpha on so
    // the map shows through, no depth/stencil (2D additive pass).
    this.gl = this.canvas.getContext('webgl', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'low-power',
    }) as WebGLRenderingContext | null;
    container.appendChild(this.canvas);
    if (this.gl) this.init(this.gl);
  }

  // True when the GL context came up — the flight view only calls render when
  // the layer is live (a missing context degrades to no effects, never a crash).
  get available(): boolean {
    return this.gl !== null && this.program !== null;
  }

  private init(gl: WebGLRenderingContext): void {
    const compile = (type: number, src: string): WebGLShader | null => {
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, src);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        console.warn('effects: shader compile failed', gl.getShaderInfoLog(shader));
        gl.deleteShader(shader);
        return null;
      }
      return shader;
    };
    const vs = compile(gl.VERTEX_SHADER, VERTEX_SRC);
    const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT_SRC);
    if (!vs || !fs) {
      this.gl = null;
      return;
    }
    const program = gl.createProgram();
    if (!program) {
      this.gl = null;
      return;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn('effects: program link failed', gl.getProgramInfoLog(program));
      this.gl = null;
      return;
    }
    this.program = program;
    gl.useProgram(program);
    for (const name of ['uCam', 'uZoom', 'uCenter', 'uResolution', 'uTime']) {
      this.uniforms[name] = gl.getUniformLocation(program, name);
    }
    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.clearColor(0, 0, 0, 0);
    gl.disable(gl.DEPTH_TEST);
  }

  // The camera numbers, exactly the SVG world group's transform:
  // translate(center) scale(zoom) translate(-cam).
  setCamera(camX: number, camY: number, zoom: number, centerX: number, centerY: number): void {
    this.camera = { camX, camY, zoom, centerX, centerY };
  }

  // The live projectiles to draw as bolts this frame.
  syncProjectiles(list: readonly ProjectileView[]): void {
    this.projectiles = list;
  }

  addBeam(x0: number, y0: number, aimX: number, aimY: number, length: number, width: number, color: [number, number, number], lifeMs: number): void {
    this.beams.push({ x0, y0, aimX, aimY, length, width, color, born: performance.now(), life: lifeMs });
  }

  // An impact: a short flash plus a small particle burst. `strength` scales
  // both (the reference's hit effects scale with the weapon — Projectile.cpp
  // :330-343 spawns the effect list at the intersection point).
  addImpact(x: number, y: number, color: [number, number, number], strength = 1): void {
    const now = performance.now();
    this.flashes.push({ x, y, radius: 7 + 5 * strength, color, born: now, life: 220 });
    const count = Math.min(10, 4 + Math.round(4 * strength));
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.4 + Math.random() * 0.9;
      this.particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 1.6 + Math.random() * 1.8,
        color,
        born: now,
        life: 260 + Math.random() * 220,
      });
    }
  }

  // A ship destruction: a big flash, a second delayed flash and a wide burst.
  addExplosion(x: number, y: number, strength = 1): void {
    const now = performance.now();
    this.flashes.push({ x, y, radius: 26 + 18 * strength, color: EXPLOSION_COLOR, born: now, life: 380 });
    this.flashes.push({ x, y, radius: 14 + 10 * strength, color: [1.0, 0.92, 0.75], born: now + 90, life: 300 });
    const count = Math.min(26, 12 + Math.round(8 * strength));
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.6 + Math.random() * 1.6;
      this.particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 2.2 + Math.random() * 2.6,
        color: Math.random() < 0.3 ? [1.0, 0.9, 0.7] : EXPLOSION_COLOR,
        born: now,
        life: 420 + Math.random() * 380,
      });
    }
  }

  // Drop every effect (system switch, unmount).
  clear(): void {
    this.beams = [];
    this.flashes = [];
    this.particles = [];
    this.projectiles = [];
  }

  private resizeIfNeeded(): boolean {
    if (!this.gl) return false;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (w === this.width && h === this.height) return true;
    this.width = w;
    this.height = h;
    // Cap the pixel ratio at 1, like the backdrop (Background.ts:90-92).
    this.canvas.width = Math.max(1, Math.round(w));
    this.canvas.height = Math.max(1, Math.round(h));
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    return true;
  }

  // One frame. `nowMs` is the animation clock; effect lifetimes are wall-clock
  // milliseconds (the layer is decoration — it never feeds the simulation).
  render(nowMs: number): void {
    if (this.destroyed || !this.available || !this.gl || !this.buffer || !this.program) return;
    if (!this.resizeIfNeeded()) return;
    const gl = this.gl;
    const program = this.program;
    let n = 0;

    const put = (
      x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number,
      kind: number, color: [number, number, number], alpha: number, seed: number,
    ): void => {
      // The four corners (x0..x3: bottom-left, bottom-right, top-right,
      // top-left) as two triangles, each carrying its glow payload.
      //   linear kinds (0 = bolt, 2 = beam): (edge, along) — edge -1..1
      //   across the width, along 0..1 from tail to head;
      //   radial kind (1 = flash/particle): the full (-1..1, -1..1) square,
      //   so the fragment shader's length() is a centered gradient.
      const payloads: [number, number, number, number][] = kind > 0.5 && kind < 1.5
        ? [
            [x0, y0, -1, -1],
            [x1, y1, 1, -1],
            [x2, y2, 1, 1],
            [x3, y3, -1, 1],
          ]
        : [
            [x0, y0, -1, 0],
            [x1, y1, 1, 0],
            [x2, y2, 1, 1],
            [x3, y3, -1, 1],
          ];
      // Two triangles: corners 0-1-2 and 0-2-3.
      const order = [0, 1, 2, 0, 2, 3];
      for (const idx of order) {
        const [cx, cy, edge, along] = payloads[idx];
        const o = n * FLOATS_PER_VERTEX;
        if (o + FLOATS_PER_VERTEX > this.data.length) return;
        this.data[o] = cx;
        this.data[o + 1] = cy;
        this.data[o + 2] = edge;
        this.data[o + 3] = along;
        this.data[o + 4] = kind;
        this.data[o + 5] = color[0];
        this.data[o + 6] = color[1];
        this.data[o + 7] = color[2];
        this.data[o + 8] = alpha;
        this.data[o + 9] = seed;
        n += 1;
      }
    };

    const quadFrom = (
      cx: number, cy: number, dirX: number, dirY: number, halfLen: number, halfWidth: number,
      kind: number, color: [number, number, number], alpha: number, seed: number,
    ): void => {
      // The quad runs along (dirX, dirY); the perpendicular carries the width.
      const px = -dirY;
      const py = dirX;
      put(
        cx - dirX * halfLen - px * halfWidth, cy - dirY * halfLen - py * halfWidth,
        cx + dirX * halfLen - px * halfWidth, cy + dirY * halfLen - py * halfWidth,
        cx + dirX * halfLen + px * halfWidth, cy + dirY * halfLen + py * halfWidth,
        cx - dirX * halfLen + px * halfWidth, cy - dirY * halfLen + py * halfWidth,
        kind, color, alpha, seed,
      );
    };

    // Beams: uniform glow quads from the muzzle along the aim, fading over
    // their life with the shimmer.
    this.beams = this.beams.filter(b => nowMs - b.born < b.life);
    for (const b of this.beams) {
      const t = (nowMs - b.born) / b.life;
      const alpha = 0.9 * (1 - t) * (1 - t);
      const halfLen = b.length / 2;
      const cx = b.x0 + b.aimX * halfLen;
      const cy = b.y0 + b.aimY * halfLen;
      quadFrom(cx, cy, b.aimX, b.aimY, halfLen, b.width / 2, 2, b.color, alpha, b.born % 97);
    }

    // Projectiles: bolts stretched along the velocity. The reference stretches
    // the projectile sprite along its velocity (the spawn offsets the draw
    // position by half the velocity, Hardpoint.cpp:305-308); the length here
    // scales with the speed, capped so a beam-crossing step cannot smear the
    // screen.
    for (const p of this.projectiles) {
      const speed = Math.hypot(p.vx, p.vy);
      if (speed < 0.0001) continue;
      const dirX = p.vx / speed;
      const dirY = p.vy / speed;
      const halfLen = Math.min(45, Math.max(4, speed * 0.9)) / 2;
      quadFrom(p.x, p.y, dirX, dirY, halfLen, 1.4, 0, p.color, 0.95, (p.x + p.y) % 89);
    }

    // Flashes and particles: radial quads.
    this.flashes = this.flashes.filter(f => nowMs >= f.born && nowMs - f.born < f.life);
    for (const f of this.flashes) {
      const t = (nowMs - f.born) / f.life;
      const radius = f.radius * (0.6 + 0.7 * t);
      const alpha = 0.85 * (1 - t);
      put(
        f.x - radius, f.y - radius, f.x + radius, f.y - radius,
        f.x + radius, f.y + radius, f.x - radius, f.y + radius,
        1, f.color, alpha, f.born % 89,
      );
    }
    this.particles = this.particles.filter(p => nowMs - p.born < p.life);
    for (const p of this.particles) {
      const t = (nowMs - p.born) / p.life;
      // Drift and slow (units per ms → world units; the layer is decorative,
      // so a plain damping is enough).
      const drift = (nowMs - p.born) / 16.67;
      const px = p.x + p.vx * drift * (1 - 0.5 * t);
      const py = p.y + p.vy * drift * (1 - 0.5 * t);
      const size = p.size * (1 - 0.4 * t);
      put(
        px - size, py - size, px + size, py - size,
        px + size, py + size, px - size, py + size,
        1, p.color, 0.8 * (1 - t), p.born % 89,
      );
    }

    gl.clear(gl.COLOR_BUFFER_BIT);
    if (n === 0) return;

    const stride = FLOATS_PER_VERTEX * 4;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.subarray(0, n * FLOATS_PER_VERTEX), gl.DYNAMIC_DRAW);
    const attribute = (name: string, size: number, offset: number): void => {
      const loc = gl.getAttribLocation(program, name);
      if (loc < 0) return;
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset * 4);
    };
    attribute('aWorld', 2, 0);
    attribute('aEdgeAlong', 2, 2);
    attribute('aKind', 1, 4);
    attribute('aColor', 3, 5);
    attribute('aAlpha', 1, 8);
    attribute('aSeed', 1, 9);
    gl.uniform2f(this.uniforms.uCam, this.camera.camX, this.camera.camY);
    gl.uniform1f(this.uniforms.uZoom, this.camera.zoom);
    gl.uniform2f(this.uniforms.uCenter, this.camera.centerX, this.camera.centerY);
    gl.uniform2f(this.uniforms.uResolution, this.width, this.height);
    gl.uniform1f(this.uniforms.uTime, nowMs / 1000);
    gl.drawArrays(gl.TRIANGLES, 0, n);
  }

  destroy(): void {
    this.destroyed = true;
    this.canvas.remove();
    if (this.gl) {
      const ext = this.gl.getExtension('WEBGL_lose_context');
      ext?.loseContext();
    }
    this.gl = null;
    this.program = null;
  }
}
