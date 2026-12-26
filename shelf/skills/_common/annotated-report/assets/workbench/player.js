// player.js — plays an animated WebP or GIF frame by frame: speed, one frame at a time, drag to any moment; two clips
// can share one clock. Frames come from the browser's ImageDecoder; without it (Safari) the clip plays by itself.
import { h } from './text.js';

// how long each frame of an animated WebP lasts, in ms: read from the file, so the bar knows its length up front
function lengths(buffer) {
    const v = new DataView(buffer);
    const out = [];
    for (let at = 12; at + 8 <= v.byteLength; ) {
        const size = v.getUint32(at + 4, true);
        if (v.getUint32(at) === 0x414e4d46) out.push(v.getUint16(at + 20, true) | (v.getUint8(at + 22) << 16));
        at += 8 + size + (size & 1);
    }
    return out;
}

class Clip {
    constructor(url) {
        this.canvas = h('canvas', { width: 16, height: 9 });
        this.shown = -1;
        this.ready = this.open(url);
    }
    async open(url) {
        const data = await (await fetch(url)).arrayBuffer();
        const type = new Uint8Array(data)[0] === 0x47 ? 'image/gif' : 'image/webp';
        this.decoder = new ImageDecoder({ data, type });
        await this.decoder.tracks.ready;
        await this.decoder.completed;
        const count = this.decoder.tracks.selectedTrack.frameCount;
        this.times = lengths(data);
        if (this.times.length !== count) this.times = Array(count).fill(1000 / 30);
        this.times = this.times.map((t) => t || 1000 / 30);
        this.starts = [];
        this.length = this.times.reduce((a, t) => (this.starts.push(a), a + t), 0);
    }
    frameAt(ms) {
        let i = this.starts.findIndex((s) => s > ms + 0.01) - 1;
        return i < -1 ? this.starts.length - 1 : Math.max(0, i);
    }
    // the newest wish wins: frames asked for while one is decoding are skipped
    show(i) {
        this.want = i;
        if (this.busy || this.closed || i === this.shown) return;
        this.busy = true;
        this.decoder.decode({ frameIndex: i }).then(({ image }) => {
            if (this.canvas.width !== image.displayWidth || this.canvas.height !== image.displayHeight) Object.assign(this.canvas, { width: image.displayWidth, height: image.displayHeight });
            const c = this.canvas.getContext('2d');
            c.clearRect(0, 0, this.canvas.width, this.canvas.height);
            c.drawImage(image, 0, 0);
            image.close();
            this.shown = i;
            this.busy = false;
            if (this.want !== i) this.show(this.want);
        }).catch(() => (this.busy = false));
    }
    close() {
        this.closed = true;
        this.decoder?.close();
    }
}

const live = new Set();
export function stopAll() {
    for (const p of live) p.stop();
    live.clear();
}
// the clip standing still on screen, if any: { s, frame, canvas }
export const moment = () => [...live].map((p) => p.where()).find(Boolean) || null;
export const seekTo = (s) => live.forEach((p) => p.jump(s));
export const isPlaying = () => [...live].some((p) => p.playing);

// clips: [{ url, name, anchor }], one or two; marks: { name: second }
export function player(clips, { marks = {}, start = 0, hold } = {}) {
    const figure = (c, view) => h('figure', { class: 'stage', 'data-anchor': c.anchor }, view, clips.length > 1 && h('figcaption', null, c.name));
    if (!('ImageDecoder' in window)) return h('div', { class: 'player' }, h('div', { class: `pair n${clips.length}` }, clips.map((c) => figure(c, h('img', { src: c.url, alt: c.name })))), h('p', { class: 'dim' }, '这个浏览器只能循环播放；要慢放和逐帧，用 Chrome 或 Edge 打开。'));
    const parts = clips.map((c) => new Clip(c.url));
    const state = { playing: false, at: 0, speed: 1, stop: () => ((state.playing = false), parts.forEach((p) => p.close())) };
    state.where = () => (length && !state.playing ? { s: state.at / 1000, frame: parts.at(-1).frameAt(state.at) + 1, canvas: parts.at(-1).canvas } : null);
    state.jump = (s) => length && (pause(), seek(s * 1000));
    live.add(state);
    const bar = h('input', { type: 'range', min: 0, max: 1000, value: 0, step: 1, 'aria-label': '拖到哪一刻', oninput: () => (pause(), seek(+bar.value)) });
    const time = h('output', null, '正在读…');
    const go = h('button', { class: 'main', onclick: () => (state.playing ? pause() : play()) }, '播放');
    let length = 0;
    const seek = (ms) => {
        state.at = Math.max(0, Math.min(ms, length - 0.1));
        for (const p of parts) p.show(p.frameAt(state.at));
        bar.value = state.at;
        time.textContent = `${(state.at / 1000).toFixed(2)} / ${(length / 1000).toFixed(2)} 秒 · 第 ${parts[0].frameAt(state.at) + 1} / ${parts[0].starts.length} 帧`;
    };
    const step = (n) => {
        pause();
        const i = Math.max(0, Math.min(parts[0].starts.length - 1, parts[0].frameAt(state.at) + n));
        seek(parts[0].starts[i]);
    };
    const pause = () => ((state.playing = false), (go.textContent = '播放'));
    const play = () => {
        if (!length || state.playing) return;
        state.playing = true;
        go.textContent = '停住';
        let last = performance.now();
        const tick = (now) => {
            if (!state.playing || !go.isConnected) return (state.playing = false);
            const next = state.at + (now - last) * state.speed;
            last = now;
            seek(next >= length ? 0 : next);
            requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    };
    const speeds = [[1, '原速'], [0.5, '½'], [0.25, '¼'], [0.1, '⅒']].map(([v, name]) =>
        h('button', { 'aria-pressed': v === 1 ? 'true' : 'false', title: `${v} 倍速`, onclick: (e) => ((state.speed = v), speeds.forEach((b) => b.setAttribute('aria-pressed', b === e.currentTarget))) }, name)
    );
    Promise.all(parts.map((p) => p.ready)).then(() => {
        length = Math.max(...parts.map((p) => p.length));
        bar.max = length;
        seek(start * 1000);
        if (!hold && !matchMedia('(prefers-reduced-motion:reduce)').matches) play();
    }).catch((err) => (time.textContent = `放不出来：${err.message}`));
    return h('div', { class: 'player' },
        h('div', { class: `pair n${clips.length}` }, clips.map((c, i) => figure(c, parts[i].canvas))),
        bar,
        h('div', { class: 'row' }, go, h('button', { onclick: () => step(-1), }, '上一帧'), h('button', { onclick: () => step(1), }, '下一帧'), h('span', { class: 'seg' }, speeds), time),
        Object.keys(marks).length > 0 && h('div', { class: 'row marks' }, h('span', { class: 'dim' }, '跳到'), Object.entries(marks).map(([name, s]) => h('button', { onclick: () => (pause(), seek(s * 1000)) }, `${name} ${s} 秒`)))
    );
}
