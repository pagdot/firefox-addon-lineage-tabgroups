/* === Main onCreated handler ================================ */
browser.tabs.onCreated.addListener(async newTab=>{
  if(newTab.pinned) return;   // pinned tabs stay out of groups

  let source=null;
  if(newTab.openerTabId && newTab.openerTabId!==newTab.id){
    try{ source=await browser.tabs.get(newTab.openerTabId); }
    catch(e){ source=null; }   // opener closed in the meantime
  }
  if(!source) return;   // still nothing → abort

  // 3) group immediately
  groupTab(newTab, source);
});

/* === Manual action: group existing tabs with opener ========= */
// Triggered by the “Group now” button in the options panel (options.js).
// It is an explicit user action, always available.
// After it runs, every tab with a live opener in the same window shares a
// group with that opener (a new group is created when the opener is
// ungrouped, same rule as the automatic path). A tab opened from a *pinned*
// opener is instead grouped with the other unpinned tabs that share that
// opener (v1.12.0, also handled by groupTab).
browser.runtime.onMessage.addListener(msg => {
  if (msg && msg.type === 'groupWithOpeners') return groupWithOpeners(msg.windowId);
});

async function groupWithOpeners(windowId) {
  let tabs;
  try { tabs = await browser.tabs.query({ windowId }); }
  catch (e) { return { grouped: 0 }; }

  const byId = new Map(tabs.map(t => [t.id, t]));
  const hasOpener = t => t.openerTabId && t.openerTabId !== t.id && byId.has(t.openerTabId);

  // Depth = distance to the topmost opener (cycle-safe).
  // Processing shallowest-first means an opener is placed with its own
  // opener before its children join it, so opener chains collapse into
  // one group instead of orphaning tabs.
  const depth = new Map();
  const depthOf = (id, seen) => {
    if (depth.has(id)) return depth.get(id);
    if (seen.has(id)) return 0;   // cycle guard
    seen.add(id);
    const t = byId.get(id);
    const d = hasOpener(t) ? depthOf(t.openerTabId, seen) + 1 : 0;
    depth.set(id, d);
    return d;
  };
  tabs.forEach(t => depthOf(t.id, new Set()));

  const pending = tabs.filter(t => !t.pinned && hasOpener(t))  // pinned tabs stay out of groups;
                      .sort((a, b) => depth.get(a.id) - depth.get(b.id));

  let grouped = 0;
  for (const t of pending) {
    let src, fresh;
    try {
      src   = await browser.tabs.get(t.openerTabId);
      fresh = await browser.tabs.get(t.id);
    } catch (e) { continue; }     // closed in the meantime
    if (fresh.groupId !== -1 && fresh.groupId === src.groupId) continue; // already together
    if (await groupTab(fresh, src)) grouped++;   // same rule + placement as the auto path
  }
  return { grouped };
}


/* === Group creation ========================================= */
// Creates a new native tab group holding the given tabs. The color is
// left to Firefox (it assigns one itself); a title cannot be passed to
// tabs.group, so it is applied afterwards via tabGroups.update (v1.13.0).
// `title` is trimmed; an empty one leaves the group unnamed.
// Returns true on success.
async function createGroup(tabIds, title){
  try{
    await browser.tabs.group({tabIds});
  }catch(e){ return false; }
  const t=(title||'').trim();
  if(t && browser.tabGroups && browser.tabGroups.update){
    try{   // best effort — grouping must never fail over a rename
      const gid=(await browser.tabs.get(tabIds[0])).groupId;
      await browser.tabGroups.update(gid, {title:t});
    }catch(e){ /* leave the group unnamed */ }
  }
  return true;
}

/* === Group helper =========================================== */
// Returns true when the tab was actually placed into a group.
async function groupTab(newTab, src){
  try{
    if(!src || newTab.windowId!==src.windowId) return false;
    // A pinned new tab never joins a group.
    if(newTab.pinned) return false;

    let anchor = src;
    if(!src.pinned){
      // Source ungrouped → create a new group holding both tabs, named
      // after the initial tab (the source); source already grouped →
      // join its group.
      if(src.groupId===-1){
        if(!await createGroup([src.id,newTab.id], src.title)) return false;
        src=await browser.tabs.get(src.id);   // fresh index
      }else{
        await browser.tabs.group({groupId:src.groupId, tabIds:[newTab.id]});
      }
    }else{
      // Pinned source: it can never be dragged into a group → put the
      // new tab with the other (unpinned) tabs opened from the same
      // source. No such tab yet → the new tab stays out of groups.
      const all=await browser.tabs.query({windowId:newTab.windowId});
      const sibs=all.filter(t => t.id !== newTab.id && !t.pinned && t.openerTabId === src.id)
                    .sort((a,b)=>a.index-b.index);
      if(!sibs.length) return false;
      const grouped=sibs.find(t=>t.groupId!==-1);
      if(grouped){
        if(newTab.groupId===grouped.groupId) return false;  // already together
        await browser.tabs.group({groupId:grouped.groupId, tabIds:[newTab.id]});
        const members = (await browser.tabs.query({groupId: grouped.groupId})).filter(t => t.id != newTab.id)
        anchor=members[members.length-1];   // last sibling in window order
      }else{
        // Siblings not grouped yet → one group holding all of them plus
        // the new tab, named after the pinned source.
        if(!await createGroup([...sibs.map(t=>t.id), newTab.id], src.title)) return false;
        anchor=sibs[sibs.length-1];   // last sibling in window order
      }
    }

    anchor=await browser.tabs.get(anchor.id); //refresh anchor
    const freshNewTab=await browser.tabs.get(newTab.id); //refresh new tab
    const anchorIdx=anchor.index > freshNewTab.index ? anchor.index : (anchor.index + 1);

    // Placement is fixed: the new tab lands directly after its anchor
    // (the source tab, or the last sibling when the source is pinned).
    await browser.tabs.move(newTab.id,{index:anchorIdx});
    return true;
  }catch(e){ console.warn('Grouping error',e.message); }
  return false;
}

/* === Install/update log ===================================== */
browser.runtime.onInstalled.addListener(({reason})=>
  console.log('LineageTabGroups updated:', reason)
);
