// branches.mjs — which branches and workspaces of a repository still say what is needed (use.mjs). All of them do, but for
// two kinds: the snapshots a tool takes by itself, and a branch whose work on the workbench's data is all taken over into the
// main branch and that nobody has touched for a week. Whatever cannot be told for certain still counts. Only read, never
// written.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { WEEK } from './editions.mjs';
import { samePlace } from './lib.mjs';

export const git = (dir, args, input = '') => {
    try {
        return execFileSync('git', ['-C', dir, '--literal-pathspecs', ...args], { input, windowsHide: true, maxBuffer: 2 ** 30, env: { ...process.env, LC_ALL: 'C', GIT_OPTIONAL_LOCKS: '0' }, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (err) {
        throw Object.assign(new Error(err.code === 'ENOENT' ? '这台电脑上找不到 git，看不了别的分支还要哪些' : `${dir}：${String(err.stderr || err.message).trim().split('\n')[0]}`), { status: err.status });
    }
};
const lines = (out) => String(out).split('\n').filter(Boolean);
// asked once for each: what it comes to stays the same meanwhile
export const once = (ask, had = new Map()) => (...of) => { const key = of.join(' '); if (!had.has(key)) had.set(key, ask(...of)); return had.get(key); };
const can = (dir, args) => { try { return git(dir, args), true; } catch { return false; } };
// names as they are, and none of what somebody may have set for their own reading
const PLAIN = ['core.quotePath=false', 'color.ui=false', 'log.follow=false', 'log.showRoot=true', 'log.showSignature=false', 'log.diffMerges=separate'].flatMap((x) => ['-c', x]);
// refs/<a tool>/checkpoints/…: taken every few minutes, by no person, and never taken away again
const SNAPSHOT = /^refs\/(?!(?:heads|remotes|tags)\/)[^/]+\/checkpoints\//;
// a branch by one of these names is there to stay, whether anybody touches it or not
const LASTING = /^(?:trunk|stable|next|alpha|beta|canary|preview|demo|qa|uat|sit|test|testing|integration|live|lts|gh-pages|pre-?release|v?\d+(?:\.(?:\d+|x))*|(?:main|master|dev|develop|development|stage|staging|prod|production|releases?|support|hotfix|env|deploy)(?:[/._-].*)?)$/i;

// a workspace whose folder is still there may have been emptied: then it is somewhere else, like one whose folder is gone
export const opens = (dir) => fs.existsSync(path.join(dir, '.git'));
// when somebody last did something there, as far as git and the files know
const moved = (dir, ref) => /@\{(\d+)\}/.exec(String(git(dir, ['log', '-g', '-1', '--format=%gd', '--date=unix', ref, '--'])))?.[1] * 1000 || 0;
const written = (file) => fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs || 0;
const newest = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).reduce((t, e) => Math.max(t, e.isDirectory() ? newest(path.join(dir, e.name)) : written(path.join(dir, e.name))), 0) : 0);
// Files in a workspace that no branch has: changed or new, anywhere in it; and in the data folder those left out of git too,
// or told to git not to look at. What the workbench makes anew by itself (auto/) is nobody's.
const ownFiles = (dir, at) => {
    const auto = `${at ? `${at}/` : ''}auto/`;
    const some = (...more) => String(git(dir, ['status', '--porcelain', '-z', ...more])).split('\0').some((e) => e && !e.slice(3).startsWith(auto));
    return some('--untracked-files=normal') || some('--untracked-files=all', '--ignored', '--', at || '.') || lines(git(dir, ['ls-files', '-v', '--', at || '.'])).some((l) => !l.startsWith('H '));
};

// `opened`: the data folders this project's workbench may be opened in; `also`: others where somebody is at work right now.
// They always count, with the branches they are on; so do the main branch, the one the main checkout is on, and those that
// are there to stay. The rest is measured by the main branch; by the one the workbench is opened on, when the main branch
// has none of its data; and when nobody can say which one that is, all of them count (`unsure`).
// Returns the workspaces and branches that count (`without`: where the data folder is not in its place), those that do not
// (`left`), those that only do because of something of their own although nobody goes there any more (`kept`), which main
// branches can say what became of something (`trunks`: not this computer's own when it only has to catch up with another),
// and when the last commit of all was made (`made`).
export function standing(repo, at, { opened, also = [] }, now) {
    const places = String(git(repo, ['worktree', 'list', '--porcelain'])).split('\n\n').filter((t) => /^worktree /.test(t.trimStart())).map((t) => ({ dir: /^worktree (.+)$/m.exec(t)[1], head: /^HEAD ([0-9a-f]+)$/m.exec(t)?.[1], ref: /^branch (.+)$/m.exec(t)?.[1], bare: /^bare$/m.test(t), held: /^locked/m.test(t) }));
    const trees = places.filter((t) => !t.bare);
    const all = lines(git(repo, ['for-each-ref', '--format=%(refname) %(objectname) %(committerdate:unix) %(symref)'])).map((l) => { const [ref, id, made, to] = l.split(' '); return { ref, id, made: made * 1000, to }; });
    const refs = all.filter((r) => !SNAPSHOT.test(r.ref));
    const remotes = [...lines(git(repo, ['remote'])).map((r) => `refs/remotes/${r}/`), ...refs.filter((r) => r.to && /^refs\/remotes\/.+\/HEAD$/.test(r.ref)).map((r) => r.ref.slice(0, -4))].sort((a, b) => b.length - a.length); // one may have a slash in its name
    const nameOf = (ref) => ref.slice((ref.startsWith('refs/heads/') ? 'refs/heads/' : remotes.find((r) => ref.startsWith(r)) || /^refs\/remotes\/[^/]+\//.exec(ref)?.[0] || ref).length); // '' for what is no branch
    const treesAt = (roots) => trees.filter((t) => roots.some((r) => samePlace(path.join(t.dir, at), r)));
    const home = treesAt(opened);
    const busy = new Set([places[0], ...home, ...treesAt(also)].map((t) => t?.ref)); // the main checkout is the first one there
    const main = new Set(['main', 'master', ...refs.filter((r) => r.to && nameOf(r.ref) === 'HEAD').map((r) => nameOf(r.to))]);
    const isMain = (r) => main.has(nameOf(r.ref));
    const inIt = (ids, file) => (ids.length ? String(git(repo, ['cat-file', '--batch-check=%(objectname)'], ids.map((id) => `${id}:${file}\n`).join(''))).split('\n').slice(0, ids.length).map((l) => (/^[0-9a-f]+$/.test(l) ? l : '')) : []);
    const withData = (ids) => { const has = inIt(ids, `${at ? `${at}/` : ''}workbench.json`); return ids.filter((_, i) => has[i]); };
    const mains = [...new Set(refs.filter(isMain).map((r) => r.id))];
    const [first] = [withData(mains), mains.length && home.length === 1 ? withData(home.map((t) => t.head).filter(Boolean)) : []].filter((list) => list.length);
    const trunks = first || [];
    const same = new Set(inIt(trunks, at));

    const [left, kept] = [[], []];
    const quiet = refs.filter((r) => nameOf(r.ref) && !r.to && !isMain(r) && !LASTING.test(nameOf(r.ref)) && !busy.has(r.ref) && now - r.made >= WEEK);
    const old = trunks.length ? quiet : [];
    const merged = new Set(old.length ? trunks.flatMap((t) => lines(git(repo, ['for-each-ref', `--merged=${t}`, '--format=%(refname)', 'refs/heads', 'refs/remotes']))) : []);
    for (const [i, folder] of inIt(old.map((r) => r.id), at).entries()) {
        const r = old[i];
        const its = trees.filter((t) => t.ref === r.ref); // more than one, when somebody insisted
        const away = its.find((t) => !opens(t.dir));
        if (!folder || (same.has(folder) && !its.length) || its.some((t) => t.held)) continue;
        try {
            if (r.ref.startsWith('refs/heads/') && !can(repo, ['reflog', 'exists', r.ref])) continue; // nobody wrote down when it was last touched
            if (now - Math.max(moved(repo, r.ref), written(path.join(repo, r.ref)), ...its.flatMap((t) => [opens(t.dir) ? moved(t.dir, 'HEAD') : 0, newest(path.join(t.dir, at))])) < WEEK) continue;
            // each change it made there is in one of those: taken over as it was, or put on top of it (the same change again)
            const taken = same.has(folder) || merged.has(r.ref) || trunks.some((t) => +String(git(repo, ['rev-list', '--count', '--cherry-pick', '--right-only', `${t}...${r.id}`, '--', at || '.'])) === 0);
            const why = !taken ? '有没并进去的改动' : away ? `它的工作区 ${away.dir} 在这台电脑上打不开` : its.some((t) => ownFiles(t.dir, at)) ? '工作区里有没提交的文件' : '';
            (why ? kept : left).push({ ...r, folder, name: nameOf(r.ref), why });
        } catch {} // cannot be told: it counts
    }
    const gone = new Set(left.map((r) => r.ref));
    const counts = refs.filter((r) => !gone.has(r.ref));
    const stay = trees.filter((t) => !gone.has(t.ref));
    const shots = all.filter((r) => SNAPSHOT.test(r.ref));
    const ids = [...new Set([...counts.map((r) => r.id), ...stay.map((t) => t.head)])].filter((id) => id && !/^0+$/.test(id));
    const placed = new Set(withData(ids));
    const behind = (t) => !refs.some((r) => r.id === t && isMain(r) && r.ref.startsWith('refs/remotes/')) && trunks.some((other) => other !== t && can(repo, ['merge-base', '--is-ancestor', t, other]));
    return { trees: stay, refs: counts, ids, without: ids.filter((id) => !placed.has(id)), left, kept, trunks: trunks.filter((t) => !behind(t)), unsure: !trunks.length && quiet.length > 0, shots: { n: shots.length, at: [...new Set(shots.map((r) => SNAPSHOT.exec(r.ref)[0]))] }, made: all.reduce((t, r) => Math.max(t, r.made), 0) };
}

// ---- what the main branch made of something ----
// Files of the data folder on the main line, for each of its ends: file → what it was, newest first. `id`: the commit that
// made it so; `hash` is '' where the file was taken away.
export const pasts = (repo, at, trunks, files) =>
    trunks.map((t) => {
        const was = new Map();
        let id;
        for (const l of lines(git(repo, [...PLAIN, 'log', '--first-parent', '-m', '--raw', '--no-abbrev', '--no-renames', '--format=%H', t, '--', at || '.']))) {
            if (/^[0-9a-f]{40,}$/.test(l)) id = l;
            const [, hash, file] = /^:\d+ \d+ \w+ (\w+) \w\t(.+)$/.exec(l) || [];
            if (files.has(file)) was.set(file, [...(was.get(file) || []), { id, hash: hash.replace(/^0+$/, '') }]);
        }
        return { t, was };
    });
// the commits of the main line that came after that branch left it
export const sinceLeft = (repo, t, id) => new Set(lines(git(repo, ['rev-list', '--first-parent', t, `^${id}`, '--'])));
// whether anything that came in with that commit says that it takes something back
const BACK = /revert|roll(?:s|ed|ing)?[ -]?back|back(?:s|ed|ing)?[ -]?out|撤|回退|回滚|还原/i;
export const takesBack = (repo, id) => BACK.test(String(git(repo, ['log', '--format=%B', id, `^${id}^1`, '--'])));
// only the newest part of the history is here (a shallow clone): what was before that nobody can tell
export const isCut = (repo) => fs.existsSync(path.join(repo, 'shallow'));

// ---- what is in the files ----
// The files of the data folder at the end of each of those branches. Many have the same `folder`: it is read once.
export const filesAt = (repo, at, refs) => {
    const list = once((folder) => lines(git(repo, [...PLAIN, 'ls-tree', '-r', '--full-tree', folder])).map((l) => /^\d+ blob (\w+)\t(.+)$/.exec(l)).filter(Boolean));
    return refs.flatMap((r) => list(r.folder).map(([, hash, file]) => ({ r, hash, file: at ? `${at}/${file}` : file })));
};
// where else some of those have a data folder that takes from this library (it was moved there, or away from there), and which
export function movedTo(repo, ids, library) {
    const all = new Map();
    for (let i = 0; i < ids.length; i += 400) { // more would be too long for one command on Windows
        let out = '';
        try {
            out = git(repo, ['--no-literal-pathspecs', ...PLAIN, 'grep', '-liF', '--no-color', '--no-recurse-submodules', '-e', path.basename(library), ...ids.slice(i, i + 400), '--', ':(glob)**/workbench.json']);
        } catch (err) {
            if (err.status !== 1) throw err; // 1: there is none
        }
        for (const l of lines(out)) {
            const [id, dir] = [l.slice(0, l.indexOf(':')), path.posix.dirname(l.slice(l.indexOf(':') + 1))];
            all.set(dir, [...(all.get(dir) || []), id]);
        }
    }
    return all;
}
// what was put aside (git stash), and what a rebase or a merge that stopped half-way put aside until it is over: each with
// what it was made on, where files that were not added yet are
export function stashes(repo, refs, trees) {
    const put = [...(refs.some((r) => r.ref === 'refs/stash') ? lines(git(repo, [...PLAIN, 'log', '-g', '--format=%H', 'refs/stash', '--'])) : []), ...trees.flatMap((t) => aside(t.dir))].filter((id) => /^[0-9a-f]{40,}$/.test(id));
    return put.length ? String(git(repo, [...PLAIN, 'log', '--no-walk', '--format=%H %P', '--stdin'], put.join('\n') + '\n')).split(/\s+/).filter((id) => /^[0-9a-f]{40,}$/.test(id)) : [];
}
function aside(dir) {
    try {
        const link = path.join(dir, '.git');
        const own = fs.statSync(link).isFile() ? path.resolve(dir, /^gitdir: (.+)$/m.exec(fs.readFileSync(link, 'utf8'))[1]) : link;
        return ['rebase-merge/autostash', 'rebase-apply/autostash', 'MERGE_AUTOSTASH'].map((f) => path.join(own, f)).filter((f) => fs.existsSync(f)).map((f) => fs.readFileSync(f, 'utf8').trim());
    } catch {
        return [];
    }
}
// Every file of that folder as it is at those places, each content once. `seen`: contents that were taken before.
export function eachFile(repo, at, ids, take, seen = new Set()) {
    if (!ids.length) return;
    const files = String(git(repo, ['rev-list', '--objects', '--no-walk', '--stdin'], [...ids, '--', at || '.'].join('\n') + '\n')).split('\n').filter((l) => l.includes(' ')).map((l) => [l.slice(0, l.indexOf(' ')), l.slice(l.indexOf(' ') + 1)]);
    readAll(repo, new Map(files.filter(([hash]) => !seen.has(hash))), (text, file, hash) => (seen.add(hash), take(text, file, hash)));
}
// `files`: the number of a content → where it is. `take` has its text, that path and its number.
export function readAll(repo, files, take) {
    const sizes = files.size ? String(git(repo, ['cat-file', '--batch-check'], [...files.keys()].join('\n') + '\n')).split('\n').map((l) => l.split(' ')) : [];
    const bad = sizes.find(([, kind]) => kind === 'missing');
    if (bad) throw new Error(`${repo}：读不出 ${files.get(bad[0])}`);
    const some = []; // so many at a time: a few megabytes each
    for (const [hash, kind, size] of sizes) if (kind === 'blob') (some.at(-1)?.n < 2 ** 25 ? some.at(-1) : (some.push({ n: 0, list: [] }), some.at(-1))).list.push(hash), (some.at(-1).n += +size);
    for (const { list } of some) {
        const out = git(repo, ['cat-file', '--batch'], list.join('\n') + '\n');
        for (let i = 0; i < out.length; ) {
            const end = out.indexOf(10, i);
            const [hash, , size] = out.toString('latin1', i, end).split(' ');
            take(out.toString('latin1', end + 1, end + 1 + +size), files.get(hash), hash);
            i = end + 2 + +size;
        }
    }
}
// which of the branches have that file with that in it
const having = (repo, refs, hash, file) => {
    const at = String(git(repo, ['cat-file', '--batch-check=%(objectname)'], refs.map((r) => `${r.ref}:${file}`).join('\n') + '\n')).split('\n');
    return refs.filter((_, i) => at[i] === hash);
};
// the same in words, for somebody who has to put it right
export const branchesWith = (...of) => {
    const some = having(...of).map((r) => r.ref.replace(/^refs\/(heads|remotes|tags)\//, ''));
    return some.length ? `分支 ${some.slice(0, 3).join('、')}${some.length > 3 ? ` 等 ${some.length} 条` : ''}` : '一份先存起来的改动（git stash）';
};
