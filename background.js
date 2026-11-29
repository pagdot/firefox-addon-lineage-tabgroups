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
    // Refresh both tabs right before deciding: several onCreated handlers
    // run concurrently when several links are opened at once, and acting on
    // data fetched before the others ran could split a group in two.
    newTab=await browser.tabs.get(newTab.id);
    src=await browser.tabs.get(src.id);
    if(newTab.windowId!==src.windowId) return false;
    // A pinned new tab never joins a group.
    if(newTab.pinned) return false;

    // When a link is opened from a tab that is already in a group, Firefox
    // itself places the new tab in that group, directly after the source —
    // exactly where we would put it. In that case we leave it alone: any
    // move would only yank the tab around visibly for no benefit.
    // Placement is needed only when the tab is NOT in the source's group
    // yet: it was opened from a pinned tab (whose group must not be used),
    // it has to be dragged into an existing group, or no group exists yet
    // (we create one below).
    const nativeGroup=newTab.groupId;
    const placeTab=nativeGroup===-1 || src.pinned || nativeGroup!==src.groupId;

    // Siblings = the other unpinned tabs opened directly from the source.
    const all=await browser.tabs.query({windowId:newTab.windowId});
    const sibs=all.filter(t => t.id !== newTab.id && !t.pinned && t.openerTabId === src.id);

    if(!src.pinned){
      // Source ungrouped → create a new group holding both tabs, named
      // after the initial tab (the source); source already grouped →
      // join its group. When several tabs are opened from the source at
      // once, the handlers race: a sibling may already be grouped (join
      // that group, bringing the source with it), or the source may be
      // grouped only by the time we act (join it as well).
      const groupedSib=src.groupId===-1 ? sibs.find(t=>t.groupId!==-1) : null;
      if(src.groupId!==-1){
        await browser.tabs.group({groupId:src.groupId, tabIds:[newTab.id]});
      }else if(groupedSib){
        await browser.tabs.group({groupId:groupedSib.groupId, tabIds:[src.id,newTab.id]});
      }else{
        // Re-check right before creating: a concurrent handler may have
        // grouped the source while we were deciding, and creating a second
        // group would drag it out of the first one.
        const freshSrc=await browser.tabs.get(src.id);
        if(freshSrc.groupId===-1){
          if(!await createGroup([freshSrc.id,newTab.id], freshSrc.title)) return false;
        }else{
          await browser.tabs.group({groupId:freshSrc.groupId, tabIds:[newTab.id]});
        }
      }
      // Convergence: a concurrent handler may have re-grouped the source
      // after the call above — in that case join whatever group the source
      // is in now, so a burst of opens always ends up in a single group.
      const freshSrc2=await browser.tabs.get(src.id);
      const freshTab2=await browser.tabs.get(newTab.id);
      if(freshSrc2.groupId!==-1 && freshTab2.groupId!==freshSrc2.groupId)
        await browser.tabs.group({groupId:freshSrc2.groupId, tabIds:[newTab.id]});
    }else{
      // Pinned source: it can never be dragged into a group → put the
      // new tab with the other (unpinned) tabs opened from the same
      // source. No such tab yet → the new tab stays out of groups.
      if(!sibs.length) return false;
      const grouped=sibs.find(t=>t.groupId!==-1);
      if(grouped){
        if(newTab.groupId===grouped.groupId) return false;  // already together
        await browser.tabs.group({groupId:grouped.groupId, tabIds:[newTab.id]});
      }else{
        // Siblings not grouped yet → one group holding all of them plus
        // the new tab, named after the pinned source.
        if(!await createGroup([...sibs.map(t=>t.id), newTab.id], src.title)) return false;
      }
    }

    // Placement is SKIPPED entirely when the tab is already in the
    // source's group (its native spot, directly after the source).
    // Otherwise it keeps siblings in the order in which they were opened
    // (issue #1), also when a burst of tabs is grouped concurrently:
    // the new tab lands directly after the sibling opened immediately
    // before it — the sibling with the highest id below the new tab's
    // (Firefox ids grow with creation) — or after the source when this
    // is the first child. The oldest child of a *pinned* source (whose
    // group holds only children of that source) goes to the front of
    // the group instead.
    // The tab is moved only when the target position is strictly inside
    // the group span — an index at or past the group's last member would
    // drag it out of the group (the burst-open regression). When the
    // target is not in the group yet, the new tab already sits at the
    // end of the group and ungrouped siblings join later, each landing
    // after it.
    const pred=sibs.filter(t=>t.id<newTab.id).sort((a,b)=>b.id-a.id)[0];
    const freshNewTab=await browser.tabs.get(newTab.id);   // refresh new tab
    if(placeTab && (pred || !src.pinned)){
      const anchor=pred||src;
      const freshAnchor=await browser.tabs.get(anchor.id); // refresh anchor
      if(freshAnchor.groupId===freshNewTab.groupId
         && freshNewTab.index!==freshAnchor.index+1){
        const members=await browser.tabs.query({groupId:freshNewTab.groupId});
        if(members.some(t=>t.index===freshAnchor.index+1)){
          await browser.tabs.move(newTab.id,{index:freshAnchor.index+1});
        }else if(freshNewTab.index<freshAnchor.index){
          // The anchor is the group's last member: "right after it" is the
          // group's end. Take the anchor's own window index instead —
          // that stays inside the group span, and once the new tab is
          // removed the anchor shifts left, so the new tab ends up right
          // after it (the group's end).
          await browser.tabs.move(newTab.id,{index:freshAnchor.index});
        }
      }
    }else if(placeTab && freshNewTab.groupId!==-1){
      const members=await browser.tabs.query({groupId:freshNewTab.groupId});
      const first=members.reduce((m,t)=>t.index<m.index?t:m);
      if(freshNewTab.index!==first.index)
        await browser.tabs.move(newTab.id,{index:first.index});
    }
    return true;
  }catch(e){ console.warn('Grouping error',e.message); }
  return false;
}

/* === Install/update log ===================================== */
browser.runtime.onInstalled.addListener(({reason})=>
  console.log('LineageTabGroups updated:', reason)
);
