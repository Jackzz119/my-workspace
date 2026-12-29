// model.js — a 3D thing one can turn, take apart and pose. Plain WebGL2, no library. What differs per project (how its
// mesh file is read, how it bends, how it is lit) comes from the project's own kit, a module kept in the library beside
// the mesh; its shape is written down in workbench-cards.md. Nothing is drawn unless something changed and the picture is on screen.
import { h } from './text.js';

const rad = Math.PI / 180;
// turned about its own upright axis, then tipped towards the viewer; rows of a 3×3
const turned = (yaw, pitch) => {
    const [c, s, a, b] = [Math.cos(yaw * rad), Math.sin(yaw * rad), Math.cos(pitch * rad), Math.sin(pitch * rad)];
    return [c, 0, s, -b * s, a, b * c, -a * s, -b, a * c];
};
export const colorOf = (i) => `hsl(${(i * 137.5 + 20) % 360} 62% 60%)`;
const rgbOf = (i) => {
    const hue = (i * 137.5 + 20) % 360;
    return [0, 8, 4].map((n) => 0.6 - 0.62 * 0.4 * Math.max(-1, Math.min((n + hue / 30) % 12 - 3, 9 - ((n + hue / 30) % 12), 1)));
};
const plain = (normal) => `precision highp float;in vec3 ${normal};out vec4 c;uniform vec4 uTint;uniform float uLit;void main(){float l=normalize(${normal}).y*.32+normalize(${normal}).x*.1+.72;c=vec4(uTint.rgb*mix(1.,l,uLit),1.);}`;
const sheetV = (uv) => `precision highp float;in vec2 ${uv};out vec2 at;uniform vec2 uBox;uniform float uQuad;void main(){vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1);at=mix(${uv},q,uQuad);gl_Position=vec4((at.x*2.-1.)*uBox.x,(1.-at.y*2.)*uBox.y,0.,1.);}`;
const sheetF = `precision highp float;in vec2 at;out vec4 c;uniform sampler2D uPic;uniform vec4 uTint;uniform float uQuad;void main(){c=uQuad>.5?vec4(texture(uPic,at).rgb,1.):vec4(uTint.rgb,1.);}`;

function program(gl, vertex, fragment, names) {
    const p = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, `#version 300 es\n${text}`);
        gl.compileShader(s);
        gl.attachShader(p, s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
    }
    names.forEach((n, i) => gl.bindAttribLocation(p, i, n));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
    const set = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
        const { name, type } = gl.getActiveUniform(p, i);
        const at = gl.getUniformLocation(p, name);
        const put = { [gl.FLOAT]: 'uniform1fv', [gl.FLOAT_VEC2]: 'uniform2fv', [gl.FLOAT_VEC3]: 'uniform3fv', [gl.FLOAT_VEC4]: 'uniform4fv', [gl.SAMPLER_2D]: 'uniform1iv' }[type];
        const matrix = { [gl.FLOAT_MAT3]: 'uniformMatrix3fv', [gl.FLOAT_MAT4]: 'uniformMatrix4fv' }[type];
        set[name.replace('[0]', '')] = (v) => (matrix ? gl[matrix](at, false, v) : gl[put](at, [].concat(v)));
    }
    return { use: (values) => { gl.useProgram(p); for (const [k, v] of Object.entries(values)) set[k]?.(v); } };
}

// one version of the thing, on the graphics card
async function load(gl, { mesh, skin, kit }) {
    const get = async (id) => { const r = await fetch(`/a/${id}`); if (!r.ok) throw new Error(`素材不见了：${id}`); return r; };
    const [json, picture, { default: K }] = await Promise.all([get(mesh).then((r) => r.json()), get(skin).then((r) => r.blob()).then((b) => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })), import(`/kit/${kit}`)]);
    const { data, stride, layout, uv, index } = K.read(json);
    const wide = (data.length * 4) / stride > 65535;
    const names = Object.keys(layout);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    names.forEach((n, i) => (gl.enableVertexAttribArray(i), gl.vertexAttribPointer(i, layout[n][0], gl.FLOAT, false, stride, layout[n][1])));
    // triangles first, then every edge once, part by part
    const parts = new Map(K.parts.map(([name, from, count], i) => [name, { name, i, from, count, faces: count / 3 }]));
    const lines = [];
    for (const p of parts.values()) {
        const seen = new Set();
        p.line = lines.length;
        for (let i = p.from; i < p.from + p.count; i++) {
            const [a, b] = [index[i], index[i % 3 === 2 ? i - 2 : i + 1]].sort((x, y) => x - y);
            if (!seen.has(a * 1e6 + b)) seen.add(a * 1e6 + b), lines.push(a, b);
        }
        p.lines = lines.length - p.line;
    }
    const List = wide ? Uint32Array : Uint16Array;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new List([...index, ...lines]), gl.STATIC_DRAW);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const box = (part, values) => {
        const at = K.where(json, values);
        const lo = [1e9, 1e9, 1e9];
        const hi = [-1e9, -1e9, -1e9];
        for (const i of new Set(part ? index.slice(part.from, part.from + part.count) : index)) at(i).forEach((v, k) => ((lo[k] = Math.min(lo[k], v)), (hi[k] = Math.max(hi[k], v))));
        return { centre: lo.map((v, k) => (v + hi[k]) / 2), radius: Math.max(0.2, Math.hypot(...hi.map((v, k) => v - lo[k])) / 2) };
    };
    const item = List.BYTES_PER_ELEMENT;
    const uvAt = layout[uv][1] / 4;
    const step = stride / 4;
    return {
        K, json, vao, texture, parts, item, box, edges: index.length, type: wide ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
        uvOf: (i) => [data[i * step + uvAt], data[i * step + uvAt + 1]], index,
        paint: program(gl, K.vertex, K.fragment, names), flat: program(gl, K.vertex, plain(K.normal), names), sheet: program(gl, sheetV(uv), sheetF, names),
        whole: new Map(),
        facts: { vertices: data.length / step, triangles: index.length / 3, w: picture.width, h: picture.height, mesh: data.byteLength + index.length * item, skin: Math.round((picture.width * picture.height * 4 * 4) / 3) }
    };
}

// The viewer lives on while the page around it is drawn again; it goes when it is no longer on the page.
let live = null;
export const viewer = (key, versions, start, onpick) => {
    if (live?.key !== key) {
        live?.close();
        live = make(key, versions, start);
    }
    live.onpick = onpick;
    return live;
};
export const current = () => live;
export const release = () => live && !live.box.isConnected && (live.close(), (live = null));

function make(key, versions, start) {
    const canvas = h('canvas', { tabindex: 0, role: 'img', 'aria-label': '立体模型：方向键转，加减号缩放' });
    const names = h('div', { class: 'bones', 'aria-hidden': 'true' });
    const note = h('p', { class: 'hintline' }, matchMedia('(hover:none)').matches ? '单指转 · 双指放大 · 点一件看它' : '拖着转 · 滚轮放大 · 点一件看它');
    const box = h('div', { class: 'stage model' }, canvas, names, h('div', { class: 'whose' }), note);
    const S = { yaw: 0, pitch: 0, zoom: 0, mode: 'paint', part: '', solo: false, bones: false, bone: -1, values: {}, ...start };
    const gl = canvas.getContext('webgl2', { antialias: true, premultipliedAlpha: true });
    let panes = [];
    let asked = 0;
    let seen = true;
    let playing = 0;
    let closed = false;
    const V = { key, box, S, names: versions.map((v) => v.name) };
    const dirty = () => { if (!asked && seen && !closed) asked = requestAnimationFrame(() => ((asked = 0), draw())); };
    V.set = (next) => (Object.assign(S, next), dirty(), V.onvalues?.());
    const cut = () => panes.map((p, i) => [p, (canvas.width / panes.length) * i, canvas.width / panes.length]);
    const viewOf = (p, w) => {
        const part = S.solo && p.parts.get(S.part);
        // the whole keeps its middle while it bends, so one sees what moves; a part shown alone fills the picture
        if (!p.whole.has('all')) p.whole.set('all', p.box(null, start.values));
        return { spin: turned(S.yaw, S.pitch), ...(part ? p.box(part, S.values) : p.whole.get('all')), zoom: S.zoom, aspect: w / canvas.height, values: S.values };
    };
    // seen from there, as large as fits
    V.face = (yaw, pitch) => {
        Object.assign(S, { yaw, pitch, zoom: 1 });
        for (const [p, , w] of cut()) {
            const view = viewOf(p, w);
            const at = p.K.where(p.json, S.values);
            const part = S.solo && p.parts.get(S.part);
            let most = 0;
            for (const i of new Set(part ? p.index.slice(part.from, part.from + part.count) : p.index)) most = Math.max(most, ...p.K.screen(p.json, view, at(i)).map(Math.abs));
            S.zoom = Math.min(S.zoom === 1 ? 99 : S.zoom, 0.86 / most);
        }
        V.set({});
    };
    const run = (p, what, list) => {
        for (const x of list) if (what === 'fill') gl.drawElements(gl.TRIANGLES, x.count, p.type, x.from * p.item);
        else gl.drawElements(gl.LINES, x.lines, p.type, (p.edges + x.line) * p.item);
    };
    function body(p, frame, list) {
        const { mode } = S;
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(1, 1);
        const fill = () => {
            if (mode === 'paint' || mode === 'both') p.paint.use({ ...frame, [p.K.texture]: 0 }), run(p, 'fill', list);
            else if (mode === 'parts') for (const x of list) p.flat.use({ ...frame, uTint: [...rgbOf(x.i), 1], uLit: 1 }), run(p, 'fill', [x]);
            else p.flat.use({ ...frame, uTint: [0.1, 0.12, 0.17, 1], uLit: 0 }), run(p, 'fill', list);
        };
        gl.colorMask(false, false, false, false);
        fill();
        gl.colorMask(true, true, true, true);
        fill();
        gl.disable(gl.POLYGON_OFFSET_FILL);
        if (mode === 'wire' || mode === 'both') p.flat.use({ ...frame, uTint: mode === 'wire' ? [0.55, 0.85, 1, 1] : [0.05, 0.09, 0.2, 1], uLit: 0 }), run(p, 'line', list);
    }
    const fit = (p, w) => {
        const a = p.facts.w / p.facts.h / (w / canvas.height);
        return a > 1 ? [0.96, 0.96 / a] : [0.96 * a, 0.96];
    };
    function draw() {
        if (closed || !panes.length || gl.isContextLost()) return;
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.disable(gl.SCISSOR_TEST);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.depthFunc(gl.LEQUAL);
        for (const [p, x, w] of cut()) {
            gl.viewport(x, 0, w, canvas.height);
            gl.bindVertexArray(p.vao);
            gl.bindTexture(gl.TEXTURE_2D, p.texture);
            const part = p.parts.get(S.part);
            if (S.mode === 'sheet') {
                gl.disable(gl.DEPTH_TEST);
                gl.disable(gl.BLEND);
                p.sheet.use({ uBox: fit(p, w), uQuad: 1, uPic: 0 });
                gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
                p.sheet.use({ uQuad: 0, uTint: [0.05, 0.09, 0.2, 1] });
                gl.enable(gl.BLEND);
                gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
                gl.blendColor(0, 0, 0, 0.35);
                run(p, 'line', p.parts.values());
                gl.disable(gl.BLEND);
                if (part) p.sheet.use({ uTint: [0, 0.75, 1, 1] }), run(p, 'line', [part]);
                continue;
            }
            const frame = p.K.frame(p.json, viewOf(p, w));
            const others = [...p.parts.values()].filter((q) => q !== part);
            gl.enable(gl.DEPTH_TEST);
            if (!part) body(p, frame, others);
            else {
                if (!S.solo) {
                    gl.enable(gl.BLEND);
                    gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
                    gl.blendColor(0, 0, 0, 0.22);
                    body(p, frame, others);
                    gl.disable(gl.BLEND);
                    gl.clear(gl.DEPTH_BUFFER_BIT);
                }
                body(p, frame, [part]);
            }
        }
        bones();
    }
    function bones() {
        names.hidden = !S.bones || S.mode === 'sheet' || panes.length > 1;
        if (names.hidden) return;
        const [p] = panes;
        const view = viewOf(p, canvas.width);
        const spots = p.K.joints(p.json, S.values).map(([at, up]) => [...p.K.screen(p.json, view, at).map((v, k) => (k ? 50 - v * 50 : 50 + v * 50)), up]);
        names.innerHTML = `<svg viewBox="0 0 100 100" preserveAspectRatio="none">${spots.map(([x, y, up]) => `<line x1="${x}" y1="${y}" x2="${spots[up][0]}" y2="${spots[up][1]}"/>`).join('')}</svg>`;
        names.append(...spots.map(([x, y], i) => h('span', { class: i === S.bone ? 'on' : '', style: `left:${x}%;top:${y}%` }, h('b', null, i + 1), i === S.bone && V.boneNames?.[i])));
    }
    // which part is at this place of the picture
    V.at = (cx, cy) => {
        const r = canvas.getBoundingClientRect();
        const px = Math.floor(((cx - r.left) / r.width) * canvas.width);
        const py = Math.floor((1 - (cy - r.top) / r.height) * canvas.height);
        const hit = cut().find(([, x, w]) => px >= x && px < x + w);
        if (!hit || gl.isContextLost()) return '';
        const [p, x, w] = hit;
        const list = [...p.parts.values()];
        if (S.mode === 'sheet') {
            const b = fit(p, w);
            const u = (((px - x) / w) * 2 - 1) / b[0] / 2 + 0.5;
            const v = 0.5 - ((py / canvas.height) * 2 - 1) / b[1] / 2;
            const side = (a, c) => (c[0] - a[0]) * (v - a[1]) - (c[1] - a[1]) * (u - a[0]);
            for (const q of list) for (let i = q.from; i < q.from + q.count; i += 3) {
                const [a, c, d] = [0, 1, 2].map((k) => p.uvOf(p.index[i + k]));
                const s = [side(a, c), side(c, d), side(d, a)];
                if (s.some(Boolean) && (s.every((k) => k >= 0) || s.every((k) => k <= 0))) return q.name;
            }
            return '';
        }
        const target = gl.createFramebuffer();
        const [color, depth] = [gl.createRenderbuffer(), gl.createRenderbuffer()];
        gl.bindFramebuffer(gl.FRAMEBUFFER, target);
        for (const [b, format, slot] of [[color, gl.RGBA8, gl.COLOR_ATTACHMENT0], [depth, gl.DEPTH_COMPONENT16, gl.DEPTH_ATTACHMENT]]) {
            gl.bindRenderbuffer(gl.RENDERBUFFER, b);
            gl.renderbufferStorage(gl.RENDERBUFFER, format, 1, 1);
            gl.framebufferRenderbuffer(gl.FRAMEBUFFER, slot, gl.RENDERBUFFER, b);
        }
        gl.viewport(x - px, -py, w, canvas.height);
        gl.enable(gl.DEPTH_TEST);
        gl.disable(gl.BLEND);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.bindVertexArray(p.vao);
        const frame = p.K.frame(p.json, viewOf(p, w));
        for (const q of S.solo && p.parts.has(S.part) ? [p.parts.get(S.part)] : list) p.flat.use({ ...frame, uTint: [(q.i + 1) / 255, 0, 0, 1], uLit: 0 }), run(p, 'fill', [q]);
        const out = new Uint8Array(4);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
        gl.deleteFramebuffer(target);
        gl.deleteRenderbuffer(color);
        gl.deleteRenderbuffer(depth);
        return list.find((q) => q.i + 1 === out[0])?.name || '';
    };
    V.shot = () => (draw(), new Promise((ok) => canvas.toBlob(ok, 'image/webp', 0.9)));
    V.stop = () => ((playing = 0), V.onplay?.(false));
    // the slider from one end to the other and back, once
    V.play = (name, from, to) => {
        const mine = (playing = performance.now());
        V.onplay?.(true);
        const go = (now) => {
            if (playing !== mine || closed) return;
            const u = Math.min(1, (now - mine) / 5000);
            V.set({ values: { ...S.values, [name]: from + (to - from) * (1 - Math.abs(2 * u - 1)) } });
            u < 1 ? requestAnimationFrame(go) : V.stop();
        };
        requestAnimationFrame(go);
    };

    // ---- fingers, mouse, keys ----
    const held = new Map();
    let moved = 0;
    const zoom = (k) => V.set({ zoom: Math.max(0.5, Math.min(15, S.zoom * k)) });
    const spread = () => { const [a, b] = [...held.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
    canvas.onpointerdown = (e) => {
        if (e.button) return;
        canvas.setPointerCapture(e.pointerId);
        if (!held.size) moved = 0;
        held.set(e.pointerId, [e.clientX, e.clientY]);
        note.hidden = true;
    };
    canvas.onpointermove = (e) => {
        const old = held.get(e.pointerId);
        if (!old) return;
        const before = held.size === 2 && spread();
        held.set(e.pointerId, [e.clientX, e.clientY]);
        const [dx, dy] = [e.clientX - old[0], e.clientY - old[1]];
        moved += Math.hypot(dx, dy);
        if (S.mode === 'sheet' || moved < 4) return;
        if (before) zoom(spread() / before);
        else if (held.size === 1) V.set({ yaw: S.yaw - dx * 0.5, pitch: Math.max(-90, Math.min(90, S.pitch + dy * 0.5)) });
    };
    canvas.onpointerup = canvas.onpointercancel = (e) => {
        if (!held.delete(e.pointerId)) return;
        if (e.type === 'pointerup' && moved < 6 && !held.size) V.onpick?.(V.at(e.clientX, e.clientY));
        else if (held.size) moved = 99; // the finger left behind after a pinch is not a tap
    };
    canvas.addEventListener('wheel', (e) => { if (S.mode !== 'sheet') e.preventDefault(), zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.04 : 0.0015))); }, { passive: false });
    canvas.onkeydown = (e) => {
        const by = { ArrowLeft: [8, 0], ArrowRight: [-8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[e.key];
        if (by) V.set({ yaw: S.yaw + by[0], pitch: Math.max(-90, Math.min(90, S.pitch + by[1])) });
        else if (e.key === '+' || e.key === '=') zoom(1.15);
        else if (e.key === '-') zoom(1 / 1.15);
        else return;
        e.preventDefault();
    };
    const resize = new ResizeObserver(() => {
        const k = Math.min(2, devicePixelRatio || 1);
        const [w, ht] = [Math.round(canvas.clientWidth * k), Math.round(canvas.clientHeight * k)];
        if (w && ht && (w !== canvas.width || ht !== canvas.height)) (canvas.width = w), (canvas.height = ht), S.zoom ? draw() : panes.length && V.face(S.yaw, S.pitch);
    });
    resize.observe(canvas);
    const watch = new IntersectionObserver(([e]) => { if ((seen = e.isIntersecting)) dirty(); else V.stop(); });
    watch.observe(canvas);
    V.close = () => {
        closed = true;
        playing = 0;
        resize.disconnect();
        watch.disconnect();
        gl?.getExtension('WEBGL_lose_context')?.loseContext();
    };
    const fail = (err) => { note.hidden = false; note.textContent = `画不出来：${err.message}`; console.error(err); };
    canvas.addEventListener('webglcontextlost', () => closed || fail(new Error('显卡把画面收回了，刷新页面再看')));
    V.ready = gl
        ? Promise.all(versions.map((v) => load(gl, v))).then((got) => {
              if (closed) return;
              panes = got;
              V.panes = got;
              if (got.length > 1) box.querySelector('.whose').append(...versions.map((v) => h('span', null, v.name)));
              S.zoom || !canvas.width ? dirty() : V.face(S.yaw, S.pitch);
          }).catch((err) => closed || fail(err))
        : Promise.resolve(fail(new Error('浏览器没开硬件加速（WebGL2）')));
    return V;
}
