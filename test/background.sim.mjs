/*
 * background.js behavioural tests.
 *
 * Runs the REAL background.js against a small in-memory model of Firefox's
 * window/tab-group semantics and checks the invariants that broke in
 * issue #1 and its regression (tabs dragged out of their group):
 *
 *   - a new tab always ends up in the same group as its source (or with
 *     its siblings when the source is pinned)
 *   - siblings of one source keep the order in which they were opened
 *   - the move-to-index code path can never place a tab outside the group
 *
 * Modelled Firefox semantics (see background.js history for the bugs they
 * expose):
 *   - tabs.group without a groupId creates a group; members keep window
 *     order and the group is placed at the first member's position
 *   - tabs.group into an existing group appends the tab at the group's end
 *   - tabs.move uses a WINDOW index: an index strictly inside a group's
 *     span keeps the tab in the group; an index at or past the group's
 *     last member (or before its first) drags the tab OUT of the group
 *
 * Usage: node test/background.sim.mjs
 * Exits non-zero on any failure (CI).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const BG_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'background.js');
const BG = readFileSync(BG_PATH, 'utf8');

function makeWindow(tabs){
  const win = { id: 1, tabs: tabs.map(t => ({ ...t, groupId: t.groupId ?? -1, index: 0, windowId: 1, pinned: t.pinned ?? false })) };
  const assign = () => win.tabs.forEach((t,i)=>t.index=i);
  assign();
  const byId = id => win.tabs.find(t => t.id === id);
  let kickedOut = [];
  const runtime = { _fn: null, _install: null };
  runtime.onMessage = { addListener(fn){ runtime._fn = fn; } };
  runtime.onInstalled = { addListener(fn){ runtime._install = fn; } };

  const browser = {
    tabs: {
      _onCreated: [],
      onCreated: { addListener(fn){ browser.tabs._onCreated.push(fn); } },
      async query(q){
        let ts = win.tabs.slice();
        if (q.windowId !== undefined) ts = ts.filter(t => t.windowId === q.windowId);
        if (q.groupId !== undefined) ts = ts.filter(t => t.groupId === q.groupId);
        return ts;
      },
      async get(id){ const t = byId(id); if(!t) throw new Error('No tab with id '+id); return { ...t }; },
      async group({ groupId, tabIds }){
        if (groupId === undefined){
          const ids = [...new Set(tabIds)];
          const members = ids.map(byId).filter(Boolean);
          const gid = win.tabs.some(t=>t.groupId!==-1) ? Math.max(...win.tabs.map(t=>t.groupId))+1 : 0;
          const firstIdx = members[0].index;
          const rest = win.tabs.filter(t => !ids.includes(t.id));
          const ordered = [...win.tabs].sort((a,b)=>a.index-b.index).filter(t=>ids.includes(t.id));
          win.tabs = [ ...rest.slice(0, firstIdx), ...ordered.map(t=>({ ...t, groupId: gid })), ...rest.slice(firstIdx) ];
        } else {
          for (const id of [...new Set(tabIds)].reverse()){
            const t = byId(id);
            if (!t) continue;
            const groupEnd = Math.max(...win.tabs.filter(m => m.groupId === groupId).map(m => m.index));
            win.tabs.splice(t.index, 1);
            win.tabs.splice(groupEnd, 0, { ...t, groupId });
          }
        }
        assign();
      },
      async move(id, { index }){
        const t = byId(id);
        if (!t) throw new Error('No tab with id '+id);
        if (t.groupId !== -1){
          const members = win.tabs.filter(m => m.groupId === t.groupId);
          const inSpan = index >= Math.min(...members.map(m=>m.index))
                     && index <= Math.max(...members.map(m=>m.index));
          if (!inSpan){ t.groupId = -1; kickedOut.push(t.title); }
        }
        win.tabs.splice(t.index, 1);
        win.tabs.splice(Math.min(index, win.tabs.length), 0, t);
        assign();
      },
    },
    tabGroups: { async update(){} },
    runtime,
  };
  return { browser, win, kickedOut };
}

const settle = () => new Promise(r => setTimeout(r, 50));
const label = t => `${t.title}[${t.pinned?'P':''}${t.groupId===-1?'-':'g'+t.groupId}]`;
const orderOf = (win, ids) => [...win.tabs].filter(t=>ids.includes(t.id))
  .sort((a,b)=>a.index-b.index).map(t=>t.id);

function makeEnv(initial){
  const { browser, win, kickedOut } = makeWindow(initial);
  const openTab = (openerId, pinned=false) => {
    const t = { id: 1000 + openTab.n++, title: 'T'+openTab.n, pinned,
                openerTabId: openerId, windowId: 1, groupId: -1, index: 0 };
    const idx = win.tabs.find(x => x.id === openerId).index + 1;
    win.tabs.splice(idx, 0, t);
    win.tabs.forEach((x,i)=>x.index=i);
    return { ...t };
  };
  openTab.n = 0;
  const fire = t => Promise.all(browser.tabs._onCreated.map(h => h(t)));
  vm.runInNewContext(BG, { browser, console });
  return { browser, win, kickedOut, openTab, fire };
}

let failures = 0;
const check = (name, cond, detail='') => {
  console.log(`    ${cond?'PASS':'FAIL'} ${name}${cond?'':'\n         '+detail}`);
  if (!cond) failures++;
};
const oneGroup = (win, ids) => {
  const g = new Set(win.tabs.filter(t=>ids.includes(t.id)).map(t=>t.groupId));
  return g.size === 1 && !g.has(-1);
};

/* --- 1. burst: 3 tabs opened at once from an ungrouped source ---------- */
{
  console.log('  burst: 3 tabs at once from an ungrouped source');
  const env = makeEnv([
    { id: 1, title: 'S', openerTabId: null },
    { id: 2, title: 'Other', openerTabId: null },
  ]);
  const a = env.openTab(1), b = env.openTab(1), c = env.openTab(1);
  // worst case: all three onCreated events fire before any handler settles
  env.fire(a); env.fire(b); env.fire(c);
  await settle();
  const ids = [a.id, b.id, c.id];
  check('no tab kicked out of its group', env.kickedOut.length === 0, env.kickedOut.join(', '));
  check('source + all children in one group', oneGroup(env.win, [1, ...ids]), env.win.tabs.map(label).join(' '));
  check('opening order kept', JSON.stringify(orderOf(env.win, ids)) === JSON.stringify(ids),
        JSON.stringify(orderOf(env.win, ids)));
}

/* --- 2. incremental: tabs one by one from one source -------------------- */
{
  console.log('  incremental: tabs opened one by one (settled)');
  const env = makeEnv([
    { id: 1, title: 'S', openerTabId: null },
    { id: 2, title: 'Other', openerTabId: null },
  ]);
  const ids = [];
  for (let k = 0; k < 3; k++){
    const t = env.openTab(1);
    await env.fire(t); await settle();
    ids.push(t.id);
  }
  check('no tab kicked out of its group', env.kickedOut.length === 0, env.kickedOut.join(', '));
  check('source + all children in one group', oneGroup(env.win, [1, ...ids]), env.win.tabs.map(label).join(' '));
  check('opening order kept', JSON.stringify(orderOf(env.win, ids)) === JSON.stringify(ids),
        JSON.stringify(orderOf(env.win, ids)));
}

/* --- 3. single tab from a source already inside a group ------------------ */
{
  console.log('  single tab from a source already in a group');
  const env = makeEnv([
    { id: 1, title: 'S', openerTabId: null, groupId: 7 },
    { id: 2, title: 'Other', openerTabId: null, groupId: 7 },
  ]);
  const a = env.openTab(1);
  await env.fire(a); await settle();
  const src = env.win.tabs.find(t=>t.id===1);
  check('no tab kicked out of its group', env.kickedOut.length === 0, env.kickedOut.join(', '));
  check('new tab inside the group, right after source',
        a && env.win.tabs.find(t=>t.id===a.id).groupId === src.groupId
        && env.win.tabs.find(t=>t.id===a.id).index === src.index + 1,
        env.win.tabs.map(label).join(' '));
}

/* --- 4. burst from a pinned source --------------------------------------- */
{
  console.log('  burst from a pinned source');
  const env = makeEnv([
    { id: 1, title: 'S', openerTabId: null, pinned: true },
    { id: 2, title: 'Other', openerTabId: null },
  ]);
  const a = env.openTab(1), b = env.openTab(1), c = env.openTab(1);
  env.fire(a); env.fire(b); env.fire(c);
  await settle();
  const ids = [a.id, b.id, c.id];
  check('pinned source stays out of groups', env.win.tabs.find(t=>t.id===1).groupId === -1);
  check('no tab kicked out of its group', env.kickedOut.length === 0, env.kickedOut.join(', '));
  check('all children in one group', oneGroup(env.win, ids), env.win.tabs.map(label).join(' '));
  check('opening order kept', JSON.stringify(orderOf(env.win, ids)) === JSON.stringify(ids),
        JSON.stringify(orderOf(env.win, ids)));
}

/* --- 5. source with PRE-EXISTING ungrouped children ----------------------
 * The deterministic regression: a tab the user opens from often already
 * has children that are NOT in a group (opened before the extension was
 * enabled, or a group that was later ungrouped — openerTabId survives).
 * The old code anchored the move on that sibling and dragged the new tab
 * out of the group, behind it. Single open, no concurrency. */
{
  console.log('  pre-existing ungrouped children (the "certain tabs" regression)');
  const env = makeEnv([
    { id: 1, title: 'S', openerTabId: null },
    { id: 2, title: 'A', openerTabId: 1 },
    { id: 3, title: 'B', openerTabId: 1 },
    { id: 4, title: 'Other', openerTabId: null },
  ]);
  const n = env.openTab(1);
  await env.fire(n); await settle();
  check('no tab kicked out of its group', env.kickedOut.length === 0, env.kickedOut.join(', '));
  check('new tab in a group with the source',
        env.win.tabs.find(t=>t.id===n.id).groupId !== -1
        && env.win.tabs.find(t=>t.id===n.id).groupId === env.win.tabs.find(t=>t.id===1).groupId,
        env.win.tabs.map(label).join(' '));
}

/* --- 6. source with one pre-existing ungrouped child + one grouped child - */
{
  console.log('  pre-existing children, mixed grouped/ungrouped');
  // A was opened before the extension (still ungrouped); X after (grouped)
  const env = makeEnv([
    { id: 1, title: 'S', openerTabId: null, groupId: 7 },
    { id: 3, title: 'X', openerTabId: 1, groupId: 7 },
    { id: 2, title: 'A', openerTabId: 1 },
    { id: 4, title: 'Other', openerTabId: null },
  ]);
  const n = env.openTab(1);
  await env.fire(n); await settle();
  check('no tab kicked out of its group', env.kickedOut.length === 0, env.kickedOut.join(', '));
  check('new tab in a group with the source',
        env.win.tabs.find(t=>t.id===n.id).groupId !== -1
        && env.win.tabs.find(t=>t.id===n.id).groupId === env.win.tabs.find(t=>t.id===1).groupId,
        env.win.tabs.map(label).join(' '));
}

/* --- 7. "Group now" manual action over a mixed window --------------------- */
{
  console.log('  groupWithOpeners over a window with mixed state');
  const env = makeEnv([
    { id: 1, title: 'S', openerTabId: null },
    { id: 2, title: 'A', openerTabId: 1 },
    { id: 3, title: 'B', openerTabId: 1 },
    { id: 4, title: 'C', openerTabId: 2 },  // child of A (opener chain)
    { id: 5, title: 'Other', openerTabId: null },
  ]);
  const res = await env.browser.runtime._fn({ type: 'groupWithOpeners', windowId: 1 });
  await settle();
  check('handler reports success', res && typeof res.grouped === 'number', JSON.stringify(res));
  check('no tab kicked out of its group', env.kickedOut.length === 0, env.kickedOut.join(', '));
  check('opener chain collapsed into one group',
        oneGroup(env.win, [1, 2, 3, 4]), env.win.tabs.map(label).join(' '));
  check('untouched tab left alone', env.win.tabs.find(t=>t.id===5).groupId === -1);
}

/* --- 8. incremental opens from a PINNED source ---------------------------
 * The initial group is created in window order (newest closest to the
 * pinned source), i.e. the REVERSE of opening order — the placement
 * logic must undo that. */
{
  console.log('  incremental opens from a pinned source');
  const env = makeEnv([
    { id: 1, title: 'S', openerTabId: null, pinned: true },
    { id: 2, title: 'Other', openerTabId: null },
  ]);
  const ids = [];
  for (let k = 0; k < 3; k++){
    const t = env.openTab(1);
    await env.fire(t); await settle();
    ids.push(t.id);
  }
  check('pinned source stays out', env.win.tabs.find(t=>t.id===1).groupId === -1);
  check('no tab kicked out of its group', env.kickedOut.length === 0, env.kickedOut.join(', '));
  check('all children in one group', oneGroup(env.win, ids), env.win.tabs.map(label).join(' '));
  check('opening order kept', JSON.stringify(orderOf(env.win, ids)) === JSON.stringify(ids),
        JSON.stringify(orderOf(env.win, ids)));
}

/* --- 9. source in a group that contains unrelated members ---------------- */
{
  console.log('  new tab lands right after the opener (unrelated group members present)');
  const env = makeEnv([
    { id: 1, title: 'S', openerTabId: null, groupId: 7 },
    { id: 2, title: 'X', openerTabId: null, groupId: 7 },  // unrelated member after S
  ]);
  const a = env.openTab(1);
  await env.fire(a); await settle();
  const src = env.win.tabs.find(t=>t.id===1);
  const n = env.win.tabs.find(t=>t.id===a.id);
  check('no tab kicked out of its group', env.kickedOut.length === 0, env.kickedOut.join(', '));
  check('new tab inside the group, directly after the source',
        n.groupId === src.groupId && n.index === src.index + 1,
        env.win.tabs.map(label).join(' '));
}

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed.');
process.exit(failures ? 1 : 0);
