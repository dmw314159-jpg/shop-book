/* Shop Book: a phone app from the Book app kit (kit 2026.12.10).
   No build step: plain JavaScript that runs straight in Safari. Everything is saved on the phone (IndexedDB).
   If Devin connects a Google Sheet, records also go to the Sheet and pictures to a Drive folder, whenever the
   phone has signal, so a new phone can be restored with its pictures.
   PRIVACY: this file is published on a public website. It must never hold anyone's real data, a Google Sheet
   link, or anything personal; those reach the phone by being typed or pasted in on the phone.

   Parts that come from the kit (shared by every Book app, keep them working the same way):
     storage · pictures · backup file · CSV · Google Sheet + Drive pictures · sheets/ask/toast
   Shop Book's own parts: the record types (vehicles and their service, parts, specs and mods; guns and their
   targets), the Garage and Range screens, and the switch at the top that replaced the kit's tab bar. */
(async () => {
"use strict";
const APP = { id: "shopbook", name: "Shop Book" };
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
const pad = n => String(n).padStart(2, "0");
const localDay = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
// "2026-12-10" parsed as a local date (new Date("2026-12-10") would be UTC midnight, the day before in Minnesota)
const dayDate = s => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s || ""); return m ? new Date(+m[1], m[2] - 1, +m[3]) : null; };
const fmtDay = s => { const d = typeof s === "number" ? new Date(s) : dayDate(s); return d ? d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : ""; };
const fmtWhen = ms => new Date(ms).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const num = (v, lo, hi) => typeof v === "number" && isFinite(v) && v >= lo && v <= hi ? v : null;
const str = (v, max) => typeof v === "string" ? v.slice(0, max) : "";

/* ---------- record types ----------
   Each kind of record the app saves is one entry here: its storage name ("store"), its Google Sheet tab, its
   spreadsheet columns, and a clean() that checks a record coming in from a backup or the Sheet. Backup, CSV and
   the Sheet all read this list, so a new kind of record is one new entry (plus a DB_VERSION bump, below).
   Saved data outlives every app version: never rename a store, a tab or a field. Add new ones instead.
   Shop Book keeps each kind in its own store, linked by id (a service record has vehicleId, a target has gunId),
   so each Sheet tab reads like a plain list and an edit only resends the one record that changed. */
const KIND = { truck: "Truck", quad: "Quad", other: "Other" };
const GUN = { rifle: { label: "Rifle", src: "img/gun-rifle.png" }, pistol: { label: "Pistol", src: "img/gun-pistol.png" }, shotgun: { label: "Shotgun", src: "img/gun-shotgun.png" } };
const oneOf = (v, list, d) => list.includes(v) ? v : d;
const n0 = (v, hi) => num(v, 0, hi) ?? 0;
const day0 = d => /^\d{4}-\d\d-\d\d$/.test(d) ? d : localDay(Date.now());
const idOf = v => typeof v === "string" ? v.slice(0, 64) : "";
// the parts every record shares; null if the record has no id
const base = r => r && typeof r.id === "string" && r.id ? { id: r.id.slice(0, 64), createdAt: num(r.createdAt, 0, 1e14) || Date.now(), updatedAt: num(r.updatedAt, 0, 1e14) || 0, v: 1 } : null;
const vehicleOf = id => data.vehicles.find(v => v.id === id);
const gunOf = id => data.guns.find(g => g.id === id);
const unitWord = v => v && v.unit === "hr" ? "Engine hours" : "Miles";
const moa = (g, yd) => g && yd ? g / (1.047 * yd / 100) : 0;
const TYPES = [
  { store: "vehicles", tab: "Vehicles", one: "vehicle", many: "vehicles",
    head: ["Name", "Kind", "Tracks", "Reading", "Pictures"],
    row: r => [r.name, KIND[r.kind] || "Other", unitWord(r), r.reading, (r.photos || []).length],
    clean: r => { const b = base(r); return b && { ...b, name: str(r.name, 120) || "Vehicle", kind: oneOf(r.kind, Object.keys(KIND), "other"), unit: oneOf(r.unit, ["mi", "hr"], "mi"), reading: n0(r.reading, 1e7), photos: cleanPhotos(r.photos) }; } },
  { store: "services", tab: "Service", one: "service record", many: "service records",
    head: ["Date", "Vehicle", "What was done", "At", "Unit", "Cost", "Repeat every", "Next due at", "Notes", "Pictures"],
    row: r => { const v = vehicleOf(r.vehicleId); return [r.date, v ? v.name : "", r.task, r.at, unitWord(v), r.cost || "", r.every || "", r.every ? r.at + r.every : "", r.notes, (r.photos || []).length]; },
    clean: r => { const b = base(r); return b && { ...b, vehicleId: idOf(r.vehicleId), date: day0(r.date), task: str(r.task, 200) || "Service", at: n0(r.at, 1e7), cost: n0(r.cost, 1e6), every: n0(r.every, 1e6), notes: str(r.notes, 5000), photos: cleanPhotos(r.photos) }; } },
  { store: "parts", tab: "Parts", one: "part", many: "parts",
    head: ["Vehicle", "Part", "Part number", "Brand", "Price", "Bought at", "Notes"],
    row: r => [(vehicleOf(r.vehicleId) || {}).name || "", r.name, r.pn, r.brand, r.price || "", r.from, r.notes],
    clean: r => { const b = base(r); return b && { ...b, vehicleId: idOf(r.vehicleId), name: str(r.name, 200) || "Part", pn: str(r.pn, 100), brand: str(r.brand, 100), price: n0(r.price, 1e6), from: str(r.from, 100), notes: str(r.notes, 2000) }; } },
  { store: "specs", tab: "Specs", one: "spec", many: "specs",
    head: ["Vehicle", "What", "Value"],
    row: r => [(vehicleOf(r.vehicleId) || {}).name || "", r.k, r.val],
    clean: r => { const b = base(r); return b && { ...b, vehicleId: idOf(r.vehicleId), k: str(r.k, 200) || "Spec", val: str(r.val, 500) }; } },
  { store: "mods", tab: "Mods", one: "mod", many: "mods",
    head: ["Date", "Vehicle", "Mod", "Cost", "Notes", "Pictures"],
    row: r => [r.date, (vehicleOf(r.vehicleId) || {}).name || "", r.title, r.cost || "", r.notes, (r.photos || []).length],
    clean: r => { const b = base(r); return b && { ...b, vehicleId: idOf(r.vehicleId), date: day0(r.date), title: str(r.title, 200) || "Mod", cost: n0(r.cost, 1e7), notes: str(r.notes, 5000), photos: cleanPhotos(r.photos) }; } },
  { store: "guns", tab: "Guns", one: "gun", many: "guns",
    head: ["Name", "Type", "Notes"],
    row: r => [r.name, (GUN[r.kind] || GUN.rifle).label, r.notes],
    clean: r => { const b = base(r); return b && { ...b, name: str(r.name, 120) || "Gun", kind: oneOf(r.kind, Object.keys(GUN), "rifle"), notes: str(r.notes, 5000) }; } },
  { store: "targets", tab: "Targets", one: "target", many: "targets",
    head: ["Date", "Gun", "Distance (yd)", "Group (in)", "MOA", "Shots", "Ammo", "Notes", "Pictures"],
    row: r => { const g = gunOf(r.gunId); return [r.date, g ? g.name : "", r.dist || "", r.group || "", g && g.kind === "rifle" && r.group && r.dist ? +moa(r.group, r.dist).toFixed(2) : "", r.shots || "", r.ammo, r.notes, (r.photos || []).length]; },
    clean: r => { const b = base(r); return b && { ...b, gunId: idOf(r.gunId), date: day0(r.date), dist: n0(r.dist, 3000), group: n0(r.group, 200), shots: Math.round(n0(r.shots, 1000)), ammo: str(r.ammo, 200), notes: str(r.notes, 5000), photos: cleanPhotos(r.photos) }; } }
];
const TYPE = Object.fromEntries(TYPES.map(t => [t.store, t]));


/* ---------- on-phone storage (IndexedDB) ----------
   Like a small workbook inside the app: one sheet per record type, plus "kv", a sheet of single settings.
   DB_VERSION goes up by one whenever a store is added; the upgrade only adds what's missing, so records saved under
   an older version are never touched. The database is named after the app, so the Book apps never share one. */
const DB_VERSION = 1;
let DB, MEM = null;
try {
  DB = await new Promise((res, rej) => {
    const r = indexedDB.open(APP.id, DB_VERSION);
    r.onupgradeneeded = () => {
      const d = r.result, add = (n, o) => { if (!d.objectStoreNames.contains(n)) d.createObjectStore(n, o); };
      TYPES.forEach(t => add(t.store, { keyPath: "id" })); add("kv");
    };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    // "blocked": an older copy of the app still has the database open. It lets go on its own (onversionchange).
    r.onblocked = () => setTimeout(() => rej(new Error("storage blocked")), 8000);
  });
  DB.onversionchange = () => { DB.close(); toast(`${APP.name} was updated. Close and reopen it.`); };
} catch (e) {
  // Private tabs and some embedded viewers refuse storage. Run from memory instead: everything works, nothing lasts.
  console.warn("no on-phone storage, running from memory:", e);
  MEM = Object.fromEntries([...TYPES.map(t => [t.store, new Map()]), ["kv", new Map()]]);
}
const clone = v => v === undefined ? undefined : typeof structuredClone === "function" ? structuredClone(v) : JSON.parse(JSON.stringify(v));
function memStore(name) {
  const m = MEM[name], key = (v, k) => name === "kv" ? k : v.id;
  return { get: k => ({ result: clone(m.get(k)) }), getAll: () => ({ result: [...m.values()].map(clone) }),
    put: (v, k) => (m.set(key(v, k), clone(v)), { result: undefined }), delete: k => (m.delete(k), { result: undefined }) };
}
function req(store, mode, fn) {
  if (MEM) { try { return Promise.resolve(fn(memStore(store)).result); } catch (e) { return Promise.reject(e); } }
  return new Promise((res, rej) => { const t = DB.transaction(store, mode), r = fn(t.objectStore(store)); t.oncomplete = () => res(r.result); t.onerror = t.onabort = () => rej(t.error || new Error("storage failed")); });
}
const dbAll = store => req(store, "readonly", s => s.getAll());
const kvGet = k => req("kv", "readonly", s => s.get(k));
const kvSet = (k, v) => req("kv", "readwrite", s => s.put(v, k)).catch(storageError);
const kvDel = k => req("kv", "readwrite", s => s.delete(k)).catch(storageError);
async function put(store, rec) { try { await req(store, "readwrite", s => s.put(rec)); askPersist(); return true; } catch (e) { storageError(e); return false; } }
async function del(store, id) { try { await req(store, "readwrite", s => s.delete(id)); return true; } catch (e) { storageError(e); return false; } }
function storageError(e) { console.error(e); toast("Couldn't save to the phone. Is storage full?"); }
// An iPhone can clear website storage after weeks unused unless the app asks to keep it.
let persistAsked = false;
async function askPersist() { if (persistAsked || !navigator.storage || !navigator.storage.persist) return; persistAsked = true; try { await navigator.storage.persist(); } catch (_) {} }

/* ---------- load saved data ---------- */
const data = {};
for (const t of TYPES) data[t.store] = (await dbAll(t.store).catch(() => [])) || [];
const kvOr = async (k, d) => { const v = await kvGet(k).catch(() => undefined); return v === undefined ? d : v; };
let syncUrl = await kvOr("syncUrl", null);
let syncMap = await kvOr("syncMap", {});           // record id -> the version last sent to the Sheet
let syncDeleted = await kvOr("syncDeleted", []);   // [{tab, id}] deleted on the phone, not yet moved in the Sheet
let picSent = await kvOr("picSent", {});           // picture id -> 1 once it's in the Drive folder
let picDeleted = await kvOr("picDeleted", []);     // picture ids to move to Drive's trash
let syncInfo = await kvOr("syncInfo", {});
let lastBackup = await kvOr("lastBackup", null);
const allRecs = () => TYPES.flatMap(t => data[t.store].map(r => ({ t, r })));

/* ---------- pictures ----------
   A picture is {id, blob, taken, added}, kept inside its record. It's shrunk to 1600 px (about 300 KB) before
   saving, which keeps the phone's storage and the Drive upload small. A restored record can hold a picture with
   no blob yet: its file is still in Drive, and fetchMissingPics() brings it back. */
function cleanPhotos(a) {
  return (Array.isArray(a) ? a : []).filter(p => p && typeof p.id === "string").slice(0, 60)
    .map(p => ({ id: p.id.slice(0, 64), taken: num(p.taken, 0, 1e14) || 0, added: num(p.added, 0, 1e14) || 0, ...(p.blob instanceof Blob ? { blob: p.blob } : {}) }));
}
const picMeta = p => ({ id: p.id, taken: p.taken, added: p.added });
const strip = r => ({ ...r, photos: (r.photos || []).map(picMeta) }); // a record without its picture files
const urls = new Map();
function picUrl(p) { if (!p.blob) return ""; if (!urls.has(p.id)) urls.set(p.id, URL.createObjectURL(p.blob)); return urls.get(p.id); }
function dropUrl(id) { const u = urls.get(id); if (u) { URL.revokeObjectURL(u); urls.delete(id); } }
// When the picture was taken: the camera's own date stamp (EXIF DateTimeOriginal) if it has one
async function exifDate(file) {
  try {
    const b = new DataView(await file.slice(0, 196608).arrayBuffer());
    if (b.getUint16(0) !== 0xFFD8) return null;
    let o = 2;
    while (o < b.byteLength - 10) {
      const m = b.getUint16(o), len = b.getUint16(o + 2);
      if (m === 0xFFE1 && b.getUint32(o + 4) === 0x45786966) {
        const t = o + 10, le = b.getUint16(t) === 0x4949, g16 = p => b.getUint16(t + p, le), g32 = p => b.getUint32(t + p, le);
        const tag = (ifd, id) => { const n = g16(ifd); for (let i = 0; i < n; i++) { const e = ifd + 2 + i * 12; if (g16(e) === id) return e; } return -1; };
        const txt = e => { const c = g32(e + 4), off = g32(e + 8); let s = ""; for (let i = 0; i < c - 1; i++) s += String.fromCharCode(b.getUint8(t + off + i)); return s; };
        const ifd0 = g32(4); let dt = null; const ex = tag(ifd0, 0x8769);
        if (ex >= 0) { const d = tag(g32(ex + 8), 0x9003); if (d >= 0) dt = txt(d); }
        if (!dt) { const d = tag(ifd0, 0x0132); if (d >= 0) dt = txt(d); }
        const x = dt && dt.match(/(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d)/);
        const ms = x ? new Date(+x[1], x[2] - 1, +x[3], +x[4], +x[5]).getTime() : NaN;
        return ms > 0 && ms < Date.now() + 864e5 ? ms : null; // a camera with its clock unset can stamp nonsense
      }
      if ((m & 0xFF00) !== 0xFF00) break;
      o += 2 + len;
    }
  } catch (_) {}
  return null;
}
async function shrinkPic(file) {
  const u = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = u; });
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(r, "image/jpeg", .82));
  } finally { URL.revokeObjectURL(u); }
}
async function readPics(files) {
  const out = [];
  for (const f of files) {
    try { const taken = (await exifDate(f)) || f.lastModified || Date.now(); const blob = await shrinkPic(f); if (blob) out.push({ id: newId(), blob, taken, added: Date.now() }); }
    catch (e) { console.warn("couldn't read a picture", e); }
  }
  return out;
}
// Opens Photos and hands back the shrunk pictures. One shared file input; the latest caller wins.
// picWork is the shrinking still under way (a full-size phone photo takes a second or two): Save waits for it,
// so a picture is never dropped by tapping Save too soon.
let pickCb = null, picWork = null;
function pickPics(cb) { pickCb = cb; const f = $("#picPick"); f.value = ""; f.click(); }
$("#picPick").addEventListener("change", e => {
  const files = [...e.target.files], cb = pickCb; pickCb = null;
  if (!files.length || !cb) return;
  toast(files.length > 1 ? `Adding ${files.length} pictures…` : "Adding the picture…");
  const job = (async () => cb(await readPics(files)))().catch(err => console.warn(err)).finally(() => { if (picWork === job) picWork = null; });
  picWork = job;
});
const picsDone = async () => { while (picWork) await picWork; };
function viewer(p, title) {
  if (!p.blob) return toast("This picture is still in Google Drive. Backup → Get missing pictures.");
  const w = document.createElement("div"); w.className = "viewer";
  w.innerHTML = `<div class="vtop"><span></span><button type="button">Close</button></div><img alt="">`;
  w.querySelector("span").textContent = title || ""; w.querySelector("img").src = picUrl(p);
  w.querySelector("button").addEventListener("click", () => w.remove());
  $("#screen").appendChild(w);
}


/* ---------- Shop Book's screens ----------
   Two sides, flipped by the switch at the top: the Garage (a pegboard of vehicle note cards; a vehicle opens on a
   clipboard with Service, Parts, Specs and Mods) and the Range (a second pegboard with the guns on hooks; a gun
   opens on a clipboard with its group chart, notes and target pictures). Every add and edit goes through one form
   builder, editRecord(), so each kind of record is a short list of fields. */
let mode = "garage";
try { if (localStorage.getItem("shopbook-mode") === "range") mode = "range"; } catch (_) {}
const nav = { v: null, vtab: "service", g: null, t: null };
const money = n => { n = Number(n || 0); const c = n % 1 ? 2 : 0; return "$" + n.toLocaleString(undefined, { minimumFractionDigits: c, maximumFractionDigits: c }); };
const numStr = n => Number(n || 0).toLocaleString();
const kids = (store, key, id) => data[store].filter(r => r[key] === id);
const firstPic = r => (r.photos || []).find(p => p.blob);
const unitShort = v => v && v.unit === "hr" ? "hr" : "mi";
const ICON = {
  truck: '<svg viewBox="0 0 64 40" aria-hidden="true"><path d="M4 26V14h26V8h14l8 9h6v9z" fill="#D3271B"/><path d="M34 11h9l5 6H34z" fill="#9FD3F0"/><rect x="4" y="25" width="56" height="4" fill="#7A1710"/><circle cx="16" cy="30" r="6" fill="#111"/><circle cx="16" cy="30" r="2.5" fill="#bbb"/><circle cx="48" cy="30" r="6" fill="#111"/><circle cx="48" cy="30" r="2.5" fill="#bbb"/></svg>',
  quad: '<svg viewBox="0 0 64 40" aria-hidden="true"><path d="M12 22l6-8h12l4-4h8l4 6h6l2 6z" fill="#EE6A12"/><path d="M28 10h8l-2 4h-6z" fill="#333"/><rect x="40" y="6" width="4" height="8" rx="2" fill="#333"/><circle cx="16" cy="28" r="8" fill="#111"/><circle cx="16" cy="28" r="3" fill="#bbb"/><circle cx="48" cy="28" r="8" fill="#111"/><circle cx="48" cy="28" r="3" fill="#bbb"/></svg>',
  other: '<svg viewBox="0 0 64 40" aria-hidden="true"><path d="M8 26l6-10h28l8 6h6v4z" fill="#8A96A3"/><path d="M18 16h20l4 5H15z" fill="#9FD3F0"/><circle cx="18" cy="28" r="6" fill="#111"/><circle cx="18" cy="28" r="2.5" fill="#bbb"/><circle cx="46" cy="28" r="6" fill="#111"/><circle cx="46" cy="28" r="2.5" fill="#bbb"/></svg>'
};
const KIND_OPTS = Object.keys(KIND).map(k => [k, KIND[k], ICON[k]]);
const GUN_OPTS = Object.keys(GUN).map(k => [k, GUN[k].label, `<img src="${GUN[k].src}" alt="">`]);

// What's due on a vehicle: only the latest record of each job counts (an old oil change isn't "overdue" once a
// newer one is logged), and only jobs with a "repeat every".
const taskKey = s => s.task.split(" (")[0].trim().toLowerCase();
function dueList(v) {
  const latest = {};
  for (const s of kids("services", "vehicleId", v.id)) { const k = taskKey(s), c = latest[k]; if (!c || s.date > c.date || (s.date === c.date && s.at > c.at)) latest[k] = s; }
  return Object.values(latest).filter(s => s.every > 0).map(s => {
    const next = s.at + s.every, left = next - v.reading;
    return { s, next, left, frac: Math.min(1, Math.max(0, (v.reading - s.at) / s.every)), late: left < 0, soon: left >= 0 && left <= s.every * .15 };
  }).sort((a, b) => a.left - b.left);
}
const dueCol = d => d.late ? "var(--bad)" : d.soon ? "var(--warn)" : "var(--ok)";
const nudgeHTML = () => backupDue() ? `<p class="chipnote">${lastBackup ? "Last backup " + esc(fmtDay(lastBackup)) + "." : "Nothing is backed up yet."} Everything lives only on this phone: tap "Saved on phone" up top to back it up.</p>` : "";
// a renamed vehicle or gun: send its records again so their Sheet rows show the new name
function resendKids(stores, key, id) { for (const st of stores) for (const r of kids(st, key, id)) delete syncMap[r.id]; kvSet("syncMap", syncMap); syncNow(); }

/* --- the garage --- */
function renderGarage() {
  const box = $("#garageScroll"), v = nav.v && vehicleOf(nav.v);
  if (nav.v && !v) nav.v = null;
  box.classList.toggle("page", !!v);
  box.innerHTML = v ? vehicleHTML(v) : garageHTML();
  const fab = $("#garageFab");
  fab.textContent = v ? "+ " + { service: "Log service", parts: "Add part", specs: "Add spec", mods: "Add mod" }[nav.vtab] : "+ Vehicle";
  fab.hidden = !v && !data.vehicles.length;
}
function garageHTML() {
  const vs = [...data.vehicles].sort((a, b) => a.createdAt - b.createdAt);
  const tape = `<div class="tape g"><b>Garage</b><small>${vs.length ? plural(vs.length, "vehicle", "vehicles") : "empty"}</small></div>`;
  if (!vs.length) return tape + `<div class="pinned pin g"><h2>Nothing on the board yet</h2><p>Hang up a truck, quad or anything with an engine. Each one gets its own service log, parts list, specs and mods.</p><button type="button" class="btn btn-main" data-a="addv">+ Add a vehicle</button></div>` + nudgeHTML();
  return tape + `<div class="notes">` + vs.map(v => {
    const d = dueList(v)[0], p = firstPic(v), cls = !d ? " none" : d.late ? " late" : d.soon ? " soon" : "";
    const what = d ? `${esc(d.s.task.split(" (")[0])} ${d.late ? `overdue by ${numStr(-d.left)} ${unitShort(v)}` : `in ${numStr(d.left)} ${unitShort(v)}`}` : "Nothing scheduled";
    return `<button type="button" class="idx pin" data-a="openv" data-id="${esc(v.id)}">${p ? `<img class="vpic" src="${picUrl(p)}" alt="">` : `<span class="ic">${ICON[v.kind] || ICON.other}</span>`}<b>${esc(v.name)}</b><span class="rd">${numStr(v.reading)} ${v.unit === "hr" ? "hours" : "miles"}</span><span class="sticky${cls}"><i>${d && d.late ? "Overdue!" : "Due next"}</i>${what}</span></button>`;
  }).join("") + `</div>` + nudgeHTML();
}
function vehicleHTML(v) {
  const T = nav.vtab, u = unitShort(v), p = firstPic(v);
  let inner = "";
  if (T === "service") {
    const due = dueList(v), list = kids("services", "vehicleId", v.id).sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at);
    inner = (due.length ? `<div class="sec"><b>Due next</b>${due.map(d => `<div class="row"><span>${esc(d.s.task.split(" (")[0])}</span><span class="r" style="color:${dueCol(d)}">${d.late ? `${numStr(-d.left)} ${u} over` : `${numStr(d.left)} ${u}`}</span><span class="gauge"><i style="width:${Math.round(d.frac * 100)}%;background:${dueCol(d)}"></i></span></div>`).join("")}</div>` : "")
      + `<div class="sec"><b>History</b>${list.length ? list.map(s => `<button type="button" class="row" data-a="edit" data-store="services" data-id="${esc(s.id)}"><b>${esc(s.task)}</b><span class="r">${s.cost ? money(s.cost) : ""}</span><span class="m">${esc(fmtDay(s.date))} · at ${numStr(s.at)} ${u}${s.every ? ` · every ${numStr(s.every)} ${u}` : ""}${s.photos.length ? " · " + plural(s.photos.length, "picture", "pictures") : ""}${s.notes ? " · " + esc(s.notes) : ""}</span></button>`).join("") : `<p class="soft">Nothing logged yet. Log a job with a "repeat every" (like an oil change every 5,000 mi) and its due date shows on the board.</p>`}</div>`;
  }
  if (T === "parts") {
    const list = kids("parts", "vehicleId", v.id).sort((a, b) => a.name.localeCompare(b.name));
    inner = `<div class="sec">${list.length ? list.map(x => `<button type="button" class="row" data-a="edit" data-store="parts" data-id="${esc(x.id)}"><b>${esc(x.name)}</b><span class="r">${x.price ? money(x.price) : ""}</span><span class="m">${esc([x.brand, x.pn && "#" + x.pn, x.from].filter(Boolean).join(" · "))}${x.notes ? (x.brand || x.pn || x.from ? " · " : "") + esc(x.notes) : ""}</span></button>`).join("") : `<p class="soft">Save part numbers here so reordering takes ten seconds.</p>`}</div>`;
  }
  if (T === "specs") {
    const list = kids("specs", "vehicleId", v.id).sort((a, b) => a.k.localeCompare(b.k));
    inner = `<div class="sec">${list.length ? list.map(x => `<button type="button" class="spec" data-a="edit" data-store="specs" data-id="${esc(x.id)}"><span>${esc(x.k)}</span><b>${esc(x.val)}</b></button>`).join("") : `<p class="soft">Torque values, fluids and capacities, typed once and found in seconds.</p>`}</div>`;
  }
  if (T === "mods") {
    const list = kids("mods", "vehicleId", v.id).sort((a, b) => b.date.localeCompare(a.date)), tot = list.reduce((a, m) => a + (m.cost || 0), 0);
    inner = `<div class="sec">${list.length ? `<div class="total"><span>Spent on mods</span><span>${money(tot)}</span></div>` + list.map(m => { const mp = firstPic(m); return `<button type="button" class="mod" data-a="edit" data-store="mods" data-id="${esc(m.id)}">${mp ? `<img src="${picUrl(mp)}" alt="">` : ""}<span class="row" style="border:0;padding:0"><b>${esc(m.title)}</b><span class="r">${m.cost ? money(m.cost) : ""}</span><span class="m">${esc(fmtDay(m.date))}${m.photos.length > 1 ? " · " + plural(m.photos.length, "picture", "pictures") : ""}${m.notes ? " · " + esc(m.notes) : ""}</span></span></button>`; }).join("") : `<p class="soft">Lift kits, bumpers, lights: what it cost and a picture of the work.</p>`}</div>`;
  }
  const tabs = [["service", "Service"], ["parts", "Parts"], ["specs", "Specs"], ["mods", "Mods"]];
  return `<button type="button" class="back" data-a="home">‹ Garage</button><div class="clipb"><div class="clip"></div><div class="paper">
    ${p ? `<img class="vphoto" src="${picUrl(p)}" alt="" data-a="vpic">` : ""}
    <div class="vhead"><div><h2>${esc(v.name)}</h2><span class="rd">${KIND[v.kind] || "Other"}</span></div><div class="reading"><b>${numStr(v.reading)}</b><button type="button" data-a="reading">Update ${v.unit === "hr" ? "hours" : "miles"}</button></div></div>
    <div class="vtabs">${tabs.map(([k, l]) => `<button type="button" data-a="vtab" data-t="${k}" aria-pressed="${k === T}">${l}</button>`).join("")}</div>${inner}
    <button type="button" class="editlink" data-a="editv">Edit or remove this vehicle</button></div></div>`;
}
$("#garageScroll").addEventListener("click", e => {
  const b = e.target.closest("[data-a]"); if (!b) return;
  const a = b.dataset.a, v = nav.v && vehicleOf(nav.v);
  if (a === "addv") return editVehicle(null);
  if (a === "openv") { nav.v = b.dataset.id; nav.vtab = "service"; renderGarage(); $("#garageScroll").scrollTop = 0; return; }
  if (a === "home") { nav.v = null; renderGarage(); $("#garageScroll").scrollTop = 0; return; }
  if (!v) return;
  if (a === "vtab") { nav.vtab = b.dataset.t; return renderGarage(); }
  if (a === "reading") return updateReading(v);
  if (a === "editv") return editVehicle(v);
  if (a === "vpic") return viewer(firstPic(v), v.name);
  if (a === "edit") { const st = b.dataset.store, rec = data[st].find(x => x.id === b.dataset.id); if (rec) ({ services: editService, parts: editPart, specs: editSpec, mods: editMod })[st](rec, v); }
});
$("#garageFab").addEventListener("click", () => {
  const v = nav.v && vehicleOf(nav.v);
  if (!v) return editVehicle(null);
  ({ service: editService, parts: editPart, specs: editSpec, mods: editMod })[nav.vtab](null, v);
});

/* --- the range --- */
const blankTarget = label => `<svg viewBox="0 0 300 300" aria-hidden="true"><rect width="300" height="300" fill="#F2EBDA"/><path d="M0 150H300M150 0V300" stroke="#C9BFA6"/>${[120, 96, 72, 48, 26].map((r, i) => `<circle cx="150" cy="150" r="${r}" fill="${i >= 3 ? "#111" : "none"}" stroke="#111" stroke-width="2"/>`).join("")}<circle cx="150" cy="150" r="9" fill="#EE6A12"/>${label ? `<rect x="50" y="236" width="200" height="44" rx="10" fill="rgba(0,0,0,.62)"/><text x="150" y="266" text-anchor="middle" fill="#fff" font-size="24" font-family="Barlow,sans-serif">${label}</text>` : ""}</svg>`;
const targetPic = t => { const p = (t.photos || [])[0]; return p && p.blob ? `<img src="${picUrl(p)}" alt="">` : blankTarget(p ? "In Google Drive" : "No picture"); };
const gunTargets = g => kids("targets", "gunId", g.id).sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);
const showMOA = (g, t) => g.kind === "rifle" && t.group > 0 && t.dist > 0;
function renderRange() {
  const box = $("#rangeScroll"), g = nav.g && gunOf(nav.g);
  if (nav.g && !g) { nav.g = null; nav.t = null; }
  const t = g && nav.t && data.targets.find(x => x.id === nav.t);
  if (nav.t && !t) nav.t = null;
  box.classList.toggle("page", !!g);
  box.innerHTML = t ? targetHTML(t, g) : g ? gunHTML(g) : wallHTML();
  const fab = $("#rangeFab");
  fab.textContent = g ? "+ Target" : "+ Gun";
  fab.hidden = (!g && !data.guns.length) || !!t;
  if (g && !t) drawChart(g);
}
function wallHTML() {
  const gs = [...data.guns].sort((a, b) => a.createdAt - b.createdAt);
  const tape = `<div class="tape r"><b>Range</b><small>${gs.length ? plural(gs.length, "gun", "guns") + " on the wall" : "empty wall"}</small></div>`;
  if (!gs.length) return tape + `<div class="pinned pin r"><h2>Nothing on the wall yet</h2><p>Hang up a rifle, pistol or shotgun. Each one gets its own notes and a stack of target pictures, so you can watch your groups tighten.</p><button type="button" class="btn btn-main" data-a="addg">+ Hang a gun</button></div>` + nudgeHTML();
  return tape + `<div class="wall">` + gs.map(g => {
    const ts = gunTargets(g), gr = ts.filter(x => x.group > 0), last = gr[gr.length - 1];
    return `<button type="button" class="hang k-${esc(g.kind)}" data-a="openg" data-id="${esc(g.id)}"><span class="pegs" aria-hidden="true"><i></i><i></i></span><img src="${(GUN[g.kind] || GUN.rifle).src}" alt=""><span class="gtag"><b>${esc(g.name)}</b><small>${ts.length ? `${plural(ts.length, "target", "targets")}${last ? ` · last ${last.group.toFixed(2)} in` : ""}` : "No targets yet"}</small></span></button>`;
  }).join("") + `</div>` + nudgeHTML();
}
function gunHTML(g) {
  const ts = gunTargets(g), gr = ts.filter(x => x.group > 0), first = gr[0], last = gr[gr.length - 1];
  const pct = first && last && gr.length > 1 ? Math.round((1 - last.group / first.group) * 100) : 0;
  return `<button type="button" class="back" data-a="rhome">‹ Range</button><div class="clipb"><div class="clip"></div><div class="paper">
    <div class="ghead"><img src="${(GUN[g.kind] || GUN.rifle).src}" alt=""><div><h2>${esc(g.name)}</h2><span class="rd">${(GUN[g.kind] || GUN.rifle).label} · ${plural(ts.length, "target", "targets")}</span></div></div>
    <div class="sec"><div class="trend"><b>${last ? `Latest group ${last.group.toFixed(2)} in` : "No group sizes yet"}</b>${pct > 0 ? `<span>${pct}% tighter</span>` : ""}</div><div class="soft" style="margin:0 0 4px">${last ? `${showMOA(g, last) ? moa(last.group, last.dist).toFixed(2) + " MOA · " : ""}${last.dist ? last.dist + " yd · " : ""}${plural(gr.length, "group", "groups")} since ${esc(fmtDay(first.date))}` : "Add a group size to a target to see the trend."}</div><div class="fig"><svg id="chart" role="img" aria-label="Group size over time"></svg></div></div>
    <div class="sec"><div class="trend"><b>Notes</b><button type="button" class="editlink" data-a="editg" style="min-height:32px">Edit</button></div><p class="gnote">${esc(g.notes) || '<span style="color:var(--mute)">Zero, ammo it likes, optic settings, anything worth remembering.</span>'}</p></div>
    <div class="sec"><b>Targets</b>${ts.length ? `<div class="tgrid">${[...ts].reverse().map(t => `<button type="button" class="snap" data-a="opent" data-id="${esc(t.id)}"><span class="tg">${targetPic(t)}</span><b>${esc(fmtDay(t.date).replace(/, \d{4}$/, ""))}</b><small>${t.group ? t.group.toFixed(2) + " in" : "No group size"}${t.dist ? " · " + t.dist + " yd" : ""}</small></button>`).join("")}</div>` : `<p class="soft">Snap a picture of your target after each string. Tap + Target.</p>`}</div>
    <button type="button" class="editlink" data-a="editg">Edit or take this gun off the wall</button></div></div>`;
}
function targetHTML(t, g) {
  const more = (t.photos || []).slice(1);
  return `<button type="button" class="back" data-a="ghome">‹ ${esc(g.name)}</button><div class="clipb"><div class="clip"></div><div class="paper">
    <h2>${esc(fmtDay(t.date))}</h2><p class="soft" style="margin:2px 0 12px">${esc(g.name)}</p>
    <button type="button" class="big" data-a="tpic" data-i="0" aria-label="Open the picture">${targetPic(t)}</button>
    ${more.length ? `<div class="thumbs" style="margin-bottom:12px">${more.map((p, i) => p.blob ? `<span class="thumb"><img src="${picUrl(p)}" alt="" data-a="tpic" data-i="${i + 1}"></span>` : `<span class="indrive">In Drive</span>`).join("")}</div>` : ""}
    <div class="facts"><div><small>Distance</small><b>${t.dist ? t.dist + " yd" : "–"}</b></div><div><small>Group</small><b>${t.group ? t.group.toFixed(2) + " in" : "–"}</b></div><div><small>${showMOA(g, t) ? "MOA" : "Shots"}</small><b>${showMOA(g, t) ? moa(t.group, t.dist).toFixed(2) : (t.shots || "–")}</b></div></div>
    <div class="sec"><div class="spec"><span>Ammo</span><b>${esc(t.ammo) || "–"}</b></div><div class="spec"><span>Shots</span><b>${t.shots || "–"}</b></div><p class="gnote" style="margin-top:10px">${esc(t.notes) || '<span style="color:var(--mute)">No notes.</span>'}</p></div>
    <button type="button" class="editlink" data-a="editt">Edit or delete this target</button></div></div>`;
}
let chartRO = null;
function drawChart(g) {
  if (chartRO) { chartRO.disconnect(); chartRO = null; }
  const s = $("#chart"); if (!s) return;
  const draw = () => {
    const W = s.clientWidth, H = s.clientHeight; if (!W) return;
    const pts = gunTargets(g).filter(x => x.group > 0);
    if (pts.length < 2) { s.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle">Two group sizes make a trend line</text>`; return; }
    const L = 34, R = 14, T = 12, B = 26, tm = p => dayDate(p.date).getTime(), t0 = tm(pts[0]), t1 = tm(pts[pts.length - 1]), mx = Math.ceil(Math.max(...pts.map(p => p.group)) * 2) / 2;
    const X = (p, i) => L + (W - L - R) * (t1 > t0 ? (tm(p) - t0) / (t1 - t0) : i / (pts.length - 1)), Y = v => T + (H - T - B) * (1 - v / mx);
    let grid = ""; const step = mx > 4 ? 2 : mx > 2 ? 1 : .5;
    for (let v = 0; v <= mx + 1e-9; v += step) grid += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`;
    const xy = pts.map((p, i) => [X(p, i), Y(p.group)]), line = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(""), lx = xy[xy.length - 1][0];
    s.innerHTML = `${grid}<text x="${L}" y="${H - 6}">${esc(fmtDay(pts[0].date).replace(/, \d{4}$/, ""))}</text><text x="${W - R}" y="${H - 6}" text-anchor="end">${esc(fmtDay(pts[pts.length - 1].date).replace(/, \d{4}$/, ""))}</text>
      <path d="${line} L${lx} ${Y(0)} L${xy[0][0]} ${Y(0)}Z" fill="var(--orange)" opacity=".12"/><path d="${line}" fill="none" stroke="var(--orange)" stroke-width="3" stroke-linejoin="round"/>
      ${xy.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${i === xy.length - 1 ? 6 : 4}" fill="${i === xy.length - 1 ? "var(--orange)" : "#FBF8EF"}" stroke="var(--orange)" stroke-width="2.5"/>`).join("")}<text x="${L + 8}" y="${T + 14}">in</text>`;
  };
  draw(); if (window.ResizeObserver) { chartRO = new ResizeObserver(draw); chartRO.observe(s); }
}
$("#rangeScroll").addEventListener("click", e => {
  const b = e.target.closest("[data-a]"); if (!b) return;
  const a = b.dataset.a, g = nav.g && gunOf(nav.g), t = nav.t && data.targets.find(x => x.id === nav.t);
  if (a === "addg") return editGun(null);
  if (a === "openg") { nav.g = b.dataset.id; nav.t = null; renderRange(); $("#rangeScroll").scrollTop = 0; return; }
  if (a === "rhome") { nav.g = null; nav.t = null; renderRange(); $("#rangeScroll").scrollTop = 0; return; }
  if (a === "ghome") { nav.t = null; renderRange(); return; }
  if (!g) return;
  if (a === "opent") { nav.t = b.dataset.id; renderRange(); $("#rangeScroll").scrollTop = 0; return; }
  if (a === "editg") return editGun(g);
  if (a === "editt" && t) return editTarget(t, g);
  if (a === "tpic" && t) { const p = t.photos[+b.dataset.i]; if (p) viewer(p, `${g.name} · ${fmtDay(t.date)}`); else toast("No picture on this target. Edit it to add one."); }
});
$("#rangeFab").addEventListener("click", () => { const g = nav.g && gunOf(nav.g); g ? editTarget(null, g) : editGun(null); });

/* --- one form builder for every record ---
   cfg.fields: { k, label, type: text|area|date|num|select|kinds|note, opts, ph, req (message if empty), half }
   cfg.photos: a label to show a pictures row (the kit's picture handling). Every record is saved through its
   type's clean(), the same check a backup or the Sheet goes through. */
function editRecord(store, rec, cfg) {
  const isNew = !rec, w = rec ? clone(rec) : { id: newId(), createdAt: Date.now(), updatedAt: 0, v: 1, photos: [], ...cfg.defaults };
  const F = cfg.fields, canDel = !isNew && !cfg.noDelete;
  const fieldHTML = f => {
    if (f.type === "note") return `<p class="hint">${esc(f.text)}</p>`;
    if (f.type === "kinds") return `<div class="pick${f.cls ? " " + f.cls : ""}" data-kinds="${f.k}">${f.opts.map(([v, l, h]) => `<button type="button" data-kv="${esc(v)}" aria-pressed="${v === w[f.k]}">${h}${esc(l)}</button>`).join("")}</div>`;
    const id = "f_" + f.k, ph = f.ph ? ` placeholder="${esc(f.ph)}"` : "", val = w[f.k];
    let input;
    if (f.type === "area") input = `<textarea id="${id}" maxlength="5000"${ph}>${esc(val)}</textarea>`;
    else if (f.type === "select") input = `<select id="${id}">${f.opts.map(([v, l]) => `<option value="${esc(v)}"${v === val ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
    else if (f.type === "num") input = `<input id="${id}" inputmode="decimal" autocomplete="off"${ph} value="${val ? esc(val) : ""}">`;
    else input = `<input id="${id}" type="${f.type === "date" ? "date" : "text"}" maxlength="200" autocomplete="off"${ph} value="${esc(val)}">`;
    return `<label class="f">${esc(f.label)}${input}</label>`;
  };
  let body = "";
  for (let i = 0; i < F.length; i++) { if (F[i].half && F[i + 1] && F[i + 1].half) { body += `<div class="two">${fieldHTML(F[i])}${fieldHTML(F[i + 1])}</div>`; i++; } else body += fieldHTML(F[i]); }
  const pics = cfg.photos ? `<div class="f"><span class="lbl">${esc(cfg.photos)}</span><div class="thumbs" id="fThumbs"></div></div>` : "";
  const sh = sheet(`<div class="sheet-head"><div class="grab"></div><h3>${esc(cfg.title)}</h3>${cfg.sub ? `<div class="sub">${esc(cfg.sub)}</div>` : ""}</div>
    <div class="sheet-body">${cfg.photosFirst ? pics + body : body + pics}<p class="err" id="fErr" hidden></p></div>
    <div class="sheet-foot${canDel ? " three" : ""}"><button type="button" class="btn btn-ghost" data-a="close">Cancel</button>${canDel ? `<button type="button" class="btn btn-ghost" data-a="del">Delete</button>` : ""}<button type="button" class="btn btn-main" data-a="save">${esc(cfg.saveLabel || "Save")}</button></div>`);
  const removed = [];
  const thumbs = () => {
    const el = sh.querySelector("#fThumbs"); if (!el) return;
    el.innerHTML = w.photos.map((p, i) => `<span class="thumb">${p.blob ? `<img src="${picUrl(p)}" alt="" data-v="${i}">` : `<span class="indrive">In Drive</span>`}<button type="button" data-x="${i}" aria-label="Remove picture">×</button></span>`).join("")
      + `<button type="button" class="addpic" data-a="pic" aria-label="Add pictures">+</button>`;
  };
  thumbs();
  const err = m => { const e = sh.querySelector("#fErr"); e.textContent = m; e.hidden = false; return false; };
  sh.addEventListener("click", async e => {
    const kv = e.target.closest("[data-kv]"), x = e.target.closest("[data-x]"), pv = e.target.closest("[data-v]"), a = e.target.closest("[data-a]")?.dataset.a;
    if (kv) { const box = kv.closest("[data-kinds]"), k = box.dataset.kinds; w[k] = kv.dataset.kv; box.querySelectorAll("[data-kv]").forEach(o => o.setAttribute("aria-pressed", o === kv)); if (cfg.onKind) cfg.onKind(w[k], sh, isNew); return; }
    if (x) { removed.push(...w.photos.splice(+x.dataset.x, 1)); return thumbs(); }
    if (pv) return viewer(w.photos[+pv.dataset.v], cfg.title);
    if (a === "pic") return pickPics(ps => { w.photos.push(...ps); thumbs(); });
    if (a === "close") return closeSheet();
    if (a === "del") {
      if (!(await ask(cfg.delAsk || `Delete this ${TYPE[store].one}? This can't be undone on the phone${syncUrl ? " (the Google Sheet keeps a copy in its Deleted tab)" : ""}.`, "Delete", true))) return;
      if (cfg.beforeDelete) await cfg.beforeDelete(rec);
      if (await removeRecord(store, rec)) { closeSheet(); if (cfg.afterDelete) cfg.afterDelete(); render(); toast("Deleted"); }
      return;
    }
    if (a === "save") {
      if (picWork) { toast("Finishing the picture…"); await picsDone(); }
      for (const f of F) {
        if (f.type === "kinds" || f.type === "note") continue;
        let v = sh.querySelector("#f_" + f.k).value.trim();
        if (f.type === "num") { v = v === "" ? 0 : parseFloat(v.replace(/[$,\s]/g, "")); if (!isFinite(v) || v < 0) return err(`${f.label}: enter a number.`); }
        if (f.type === "date" && !v) v = localDay(Date.now());
        if (f.req && !v) return err(f.req);
        w[f.k] = v;
      }
      w.updatedAt = Date.now();
      const out = TYPE[store].clean(w);
      if (!(await saveRecord(store, out))) return;
      removed.forEach(p => forgetPic(p.id));
      if (cfg.after) await cfg.after(out, rec);
      closeSheet(); render(); toast(cfg.saved || "Saved");
    }
  });
}
const anySheet = () => syncUrl ? " The Google Sheet keeps a copy in its Deleted tab." : "";
function editVehicle(v) {
  const n = v ? ["services", "parts", "specs", "mods"].reduce((a, st) => a + kids(st, "vehicleId", v.id).length, 0) : 0;
  editRecord("vehicles", v, { title: v ? "Edit vehicle" : "Add a vehicle", defaults: { name: "", kind: "truck", unit: "mi", reading: 0 },
    fields: [{ k: "kind", type: "kinds", opts: KIND_OPTS }, { k: "name", label: "Name", ph: "2016 Ram 2500", req: "Give it a name." },
      { k: "unit", label: "Track by", type: "select", opts: [["mi", "Miles"], ["hr", "Engine hours"]], half: true }, { k: "reading", label: "Right now", type: "num", ph: "118420", half: true }],
    photos: "Picture of it", saved: v ? "Saved" : "On the board",
    onKind: (k, sh, isNew) => { if (isNew) sh.querySelector("#f_unit").value = k === "quad" ? "hr" : "mi"; },
    delAsk: v && `Remove ${v.name}${n ? ` and everything logged on it (${plural(n, "record", "records")})` : ""}? This can't be undone on the phone.${anySheet()}`,
    beforeDelete: async r => { for (const st of ["services", "parts", "specs", "mods"]) for (const c of kids(st, "vehicleId", r.id)) await removeRecord(st, c); },
    afterDelete: () => { nav.v = null; },
    after: (w, old) => { if (!old) { nav.v = w.id; nav.vtab = "service"; } else if (old.name !== w.name) resendKids(["services", "parts", "specs", "mods"], "vehicleId", w.id); } });
}
function updateReading(v) {
  editRecord("vehicles", v, { title: `Update ${v.unit === "hr" ? "hours" : "miles"}`, sub: v.name, noDelete: true, saved: "Updated",
    fields: [{ k: "reading", label: v.unit === "hr" ? "Engine hours right now" : "Miles right now", type: "num", ph: String(v.reading || "") }] });
}
function editService(s, v) {
  const u = unitShort(v);
  editRecord("services", s, { title: s ? "Edit service" : "Log service", sub: v.name, defaults: { vehicleId: v.id, task: "", date: localDay(Date.now()), at: v.reading, cost: 0, every: 0, notes: "" },
    fields: [{ k: "task", label: "What was done", ph: "Oil and filter", req: "Say what was done." }, { k: "date", label: "Date", type: "date", half: true }, { k: "at", label: `At (${u})`, type: "num", half: true },
      { k: "cost", label: "Cost ($)", type: "num", ph: "0", half: true }, { k: "every", label: `Repeat every (${u})`, type: "num", ph: u === "hr" ? "50" : "5000", half: true },
      { type: "note", text: "Repeat every puts a due-next note on the board. Leave it empty for one-off jobs." }, { k: "notes", label: "Notes", type: "area", ph: "Brand, amount, anything worth remembering" }],
    photos: "Pictures", saved: s ? "Saved" : "Logged",
    after: async w => { const cur = vehicleOf(v.id); if (cur && w.at > cur.reading) await saveRecord("vehicles", { ...cur, reading: w.at, updatedAt: Date.now() }); } });
}
function editPart(p, v) {
  editRecord("parts", p, { title: p ? "Edit part" : "Add part", sub: v.name, defaults: { vehicleId: v.id, name: "", pn: "", brand: "", price: 0, from: "", notes: "" },
    fields: [{ k: "name", label: "Part", ph: "Oil filter", req: "Name the part." }, { k: "pn", label: "Part number", half: true }, { k: "brand", label: "Brand", half: true },
      { k: "price", label: "Price ($)", type: "num", half: true }, { k: "from", label: "Bought at", ph: "NAPA", half: true }, { k: "notes", label: "Notes", type: "area" }] });
}
function editSpec(x, v) {
  editRecord("specs", x, { title: x ? "Edit spec" : "Add spec", sub: v.name, defaults: { vehicleId: v.id, k: "", val: "" },
    fields: [{ k: "k", label: "What", ph: "Lug nut torque", req: "Say what the spec is for." }, { k: "val", label: "Value", ph: "140 ft-lb", req: "Fill in the value." }] });
}
function editMod(m, v) {
  editRecord("mods", m, { title: m ? "Edit mod" : "Add mod", sub: v.name, defaults: { vehicleId: v.id, date: localDay(Date.now()), title: "", cost: 0, notes: "" },
    photosFirst: true, photos: "Pictures of the work",
    fields: [{ k: "title", label: "Mod", ph: "Leveling kit", req: "Name the mod." }, { k: "date", label: "Date", type: "date", half: true }, { k: "cost", label: "Cost ($)", type: "num", half: true }, { k: "notes", label: "Notes", type: "area" }] });
}
function editGun(g) {
  const n = g ? kids("targets", "gunId", g.id).length : 0;
  editRecord("guns", g, { title: g ? "Edit gun" : "Hang a gun", defaults: { name: "", kind: "rifle", notes: "" },
    fields: [{ k: "kind", type: "kinds", cls: "guns", opts: GUN_OPTS }, { k: "name", label: "Name", ph: "AR-15 (16 in)", req: "Give it a name." },
      { k: "notes", label: "Notes", type: "area", ph: "Zero, ammo it likes, optic settings" }, { type: "note", text: "Leave serial numbers out of the app: everything here is copied to the backup." }],
    saved: g ? "Saved" : "On the wall",
    delAsk: g && `Take ${g.name} off the wall${n ? ` and delete its ${plural(n, "target", "targets")}` : ""}? This can't be undone on the phone.${anySheet()}`,
    beforeDelete: async r => { for (const c of kids("targets", "gunId", r.id)) await removeRecord("targets", c); },
    afterDelete: () => { nav.g = null; nav.t = null; },
    after: (w, old) => { if (!old) { nav.g = w.id; nav.t = null; } else if (old.name !== w.name) resendKids(["targets"], "gunId", w.id); } });
}
function editTarget(t, g) {
  const last = gunTargets(g).pop() || {};
  editRecord("targets", t, { title: t ? "Edit target" : "Add a target", sub: g.name,
    defaults: { gunId: g.id, date: localDay(Date.now()), dist: last.dist || (g.kind === "pistol" ? 7 : g.kind === "shotgun" ? 50 : 100), group: 0, shots: last.shots || 5, ammo: last.ammo || "", notes: "" },
    photosFirst: true, photos: "Picture of the target", saved: t ? "Saved" : "Target saved",
    fields: [{ k: "dist", label: "Distance (yd)", type: "num", half: true }, { k: "group", label: "Group size (in)", type: "num", ph: "1.25", half: true },
      { k: "ammo", label: "Ammo", half: true }, { k: "shots", label: "Shots", type: "num", half: true }, { k: "date", label: "Date", type: "date" },
      { k: "notes", label: "Notes", type: "area", ph: "Wind, rest, what you changed, how it felt" }],
    afterDelete: () => { nav.t = null; } });
}
// draws whichever side is showing (and keeps the other side's next open current)
function render() { renderGarage(); renderRange(); setSub(); }
function setSub() {
  const el = $("#subLine"), onBackup = !$("#viewBackup").hidden;
  el.textContent = onBackup ? "Backup" : mode === "garage" ? (data.vehicles.length ? plural(data.vehicles.length, "vehicle", "vehicles") : "Garage") : (data.guns.length ? plural(data.guns.length, "gun", "guns") + " on the wall" : "Range");
}
function renderNudge() { render(); }

/* ---------- saving and deleting records (kit: every record type goes through these) ---------- */
async function saveRecord(store, rec) {
  if (!(await put(store, rec))) return false;
  data[store] = data[store].filter(x => x.id !== rec.id); data[store].push(rec);
  renderSaved(); syncNow();
  return true;
}
async function removeRecord(store, rec) {
  if (!(await del(store, rec.id))) return false;
  data[store] = data[store].filter(x => x.id !== rec.id);
  if (syncUrl && syncMap[rec.id]) { syncDeleted.push({ tab: TYPE[store].tab, id: rec.id }); kvSet("syncDeleted", syncDeleted); }
  delete syncMap[rec.id]; kvSet("syncMap", syncMap);
  (rec.photos || []).forEach(p => forgetPic(p.id));
  renderSaved(); syncNow();
  return true;
}
// a picture taken off a record: drop its file from Drive too (to Drive's trash, which keeps it 30 days)
function forgetPic(id) {
  dropUrl(id);
  if (picSent[id]) { delete picSent[id]; kvSet("picSent", picSent); if (!picDeleted.includes(id)) { picDeleted.push(id); kvSet("picDeleted", picDeleted); } }
}

/* ---------- backup file, restore and CSV ----------
   A backup file holds every record, without the picture files (those would make it huge; with the Sheet on,
   they're in Drive). Restoring adds and updates, never deletes: where the same record is in both, the more
   recently edited one wins, and pictures already on the phone are kept. */
async function shareFile(file, title) {
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return true; } catch (e) { if (e.name === "AbortError") return false; console.warn(e); }
  }
  try { const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = file.name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500); return true; }
  catch (e) { console.error(e); toast("This browser won't save files"); return false; }
}
// built straight from memory: an iPhone only opens the share sheet if nothing slow is awaited first
async function backupJSON() {
  if (!allRecs().length) return toast("Nothing to back up yet");
  const o = { format: APP.id + "-backup", v: 1, exportedAt: new Date().toISOString(), app: document.documentElement.dataset.version || "",
    records: Object.fromEntries(TYPES.map(t => [t.store, data[t.store].map(strip)])) };
  const file = new File([JSON.stringify(o)], `${APP.id}-backup-${localDay(Date.now())}.json`, { type: "application/json" });
  if (!(await shareFile(file, APP.name + " backup"))) return;
  lastBackup = Date.now(); kvSet("lastBackup", lastBackup); renderBackup(); renderNudge(); toast("Backup made");
}
const csvCell = v => { v = v == null ? "" : String(v); return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
async function exportCSV() {
  if (!allRecs().length) return toast("Nothing to export yet");
  const blocks = TYPES.filter(t => data[t.store].length).map(t => [t.tab.toUpperCase(), t.head.map(csvCell).join(","), ...data[t.store].map(r => t.row(r).map(csvCell).join(","))].join("\r\n"));
  const file = new File(["﻿" + blocks.join("\r\n\r\n") + "\r\n"], `${APP.id}-${localDay(Date.now())}.csv`, { type: "text/csv" });
  await shareFile(file, APP.name + " spreadsheet");
}
$("#backupFile").addEventListener("change", async e => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  try { await restoreRecords(JSON.parse(await f.text()), null); }
  catch (err) { console.error(err); toast(String(err.message || "").startsWith("!") ? err.message.slice(1) : "That file couldn't be read"); }
});
async function restoreRecords(o, from) {
  if (!o || o.format !== APP.id + "-backup") throw new Error(`!That file isn't a ${APP.name} backup`);
  if (o.v !== 1) throw new Error(`!This backup needs a newer ${APP.name}. Open the app twice to update it, then try again.`);
  if (!o.records || typeof o.records !== "object") throw new Error("!The backup file is damaged");
  const incoming = TYPES.map(t => ({ t, recs: (Array.isArray(o.records[t.store]) ? o.records[t.store] : []).map(t.clean).filter(Boolean) }));
  const total = incoming.reduce((n, x) => n + x.recs.length, 0);
  if (!total) throw new Error(`!${from ? "The Google Sheet" : "That backup"} has nothing to restore`);
  const what = incoming.filter(x => x.recs.length).map(x => plural(x.recs.length, x.t.one, x.t.many)).join(", ");
  if (!(await ask(`Restore from ${from || "this backup"}? It holds ${what}.\n\nNothing on this phone is deleted. Where a record is in both, the more recently edited one is kept.`, "Restore"))) return;
  let added = 0, updated = 0;
  for (const { t, recs } of incoming) for (const r of recs) {
    const cur = data[t.store].find(x => x.id === r.id);
    if (cur && (cur.updatedAt || 0) >= r.updatedAt) continue;
    if (cur && r.photos) r.photos = r.photos.map(p => { const had = (cur.photos || []).find(q => q.id === p.id); return had && had.blob ? had : p; }); // a record kind can have no pictures
    if (!(await put(t.store, r))) return;
    data[t.store] = data[t.store].filter(x => x.id !== r.id); data[t.store].push(r); cur ? updated++ : added++;
    if (from) { syncMap[r.id] = String(r.updatedAt || 0); (r.photos || []).forEach(p => { picSent[p.id] = 1; }); } // it came from the Sheet, so the Sheet has it
  }
  if (from) { kvSet("syncMap", syncMap); kvSet("picSent", picSent); }
  renderAll(); showMode(mode);
  toast(`Restored · ${added} added${updated ? `, ${updated} updated` : ""}`);
  if (syncUrl && missingPics().length) fetchMissingPics();
  syncNow();
}

/* ---------- Google Sheet + Drive pictures ----------
   Once connected, every new, edited or deleted record goes to the Google Sheet whenever the phone has signal, with
   nothing to do on the phone. The Sheet's script (sheet\shop-book-sheet.gs) writes one row per record, with the
   whole record in a hidden Data column, and saves each picture as a file in a Drive folder. A new phone restores
   the rows from the Sheet and the pictures from Drive.
   How it knows what to send: syncMap remembers each record's version last sent; picSent remembers pictures already
   in Drive. Requests are plain text: that skips the browser's pre-check, which Apps Script can't answer. */
const SYNC_RE = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}\/exec$/;
const syncPending = () => allRecs().filter(({ r }) => syncMap[r.id] !== String(r.updatedAt || 0));
const picPending = () => allRecs().flatMap(({ t, r }) => (r.photos || []).filter(p => p.blob && !picSent[p.id]).map(p => ({ t, r, p })));
const missingPics = () => allRecs().flatMap(({ t, r }) => (r.photos || []).filter(p => !p.blob).map(p => ({ t, r, p })));
const syncWaiting = () => syncPending().length + syncDeleted.length + picPending().length + picDeleted.length;
const blobB64 = b => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(",")[1] || ""); fr.onerror = () => rej(fr.error); fr.readAsDataURL(b); });
async function post(body) {
  const r = await fetch(syncUrl, { method: "POST", body: JSON.stringify(body), cache: "no-store" });
  const j = await r.json().catch(() => null);
  if (!j || !j.ok) throw new Error((j && j.error) || "the Sheet didn't answer");
  return j;
}
let syncBusy = false, syncAgain = false;
async function syncNow(manual) {
  if (!syncUrl) return false;
  if (syncBusy) { syncAgain = true; return false; }
  if (navigator.onLine === false) { if (manual) toast("No signal right now. It'll sync when there is."); return false; }
  const todo = syncPending(), dels = [...syncDeleted], pdels = [...picDeleted];
  if (!todo.length && !dels.length && !pdels.length && !picPending().length && !manual) return true;
  syncBusy = true; renderSaved();
  try {
    // 1. records, 40 per request so each stays small
    for (let i = 0; i < Math.max(todo.length, 1); i += 40) {
      const batch = todo.slice(i, i + 40), first = i === 0;
      const body = { format: APP.id + "-sync", v: 1, app: document.documentElement.dataset.version || "",
        tabs: TYPES.map(t => ({ name: t.tab, head: t.head, rows: batch.filter(x => x.t === t).map(({ r }) => ({ id: r.id, row: t.row(r), data: strip(r) })), deleted: first ? dels.filter(d => d.tab === t.tab).map(d => d.id) : [] })),
        picsDeleted: first ? pdels : [] };
      const j = await post(body);
      batch.forEach(({ r }) => { syncMap[r.id] = String(r.updatedAt || 0); });
      if (first) { syncDeleted = syncDeleted.filter(d => !dels.some(x => x.id === d.id)); picDeleted = picDeleted.filter(id => !pdels.includes(id)); kvSet("syncDeleted", syncDeleted); kvSet("picDeleted", picDeleted); }
      // the Sheet started a fresh tab (the app's columns changed): send that tab's records again
      if (Array.isArray(j.resend) && j.resend.length) { allRecs().forEach(({ t, r }) => { if (j.resend.includes(t.tab)) delete syncMap[r.id]; }); syncAgain = true; }
      kvSet("syncMap", syncMap);
      if (syncAgain) break;
    }
    // 2. pictures, one per request (each is about 300 KB), up to 12 per run so a slow signal isn't tied up
    const pics = picPending();
    for (const { t, r, p } of pics.slice(0, 12)) {
      await post({ format: APP.id + "-sync", v: 1, pic: { id: p.id, owner: r.id, tab: t.tab, mime: p.blob.type || "image/jpeg", taken: p.taken || 0, b64: await blobB64(p.blob) } });
      picSent[p.id] = 1; kvSet("picSent", picSent); renderSaved();
    }
    if (pics.length > 12) syncAgain = true;
    syncInfo = { okAt: Date.now() }; kvSet("syncInfo", syncInfo);
    if (manual) toast("Google Sheet is up to date");
    return true;
  } catch (e) {
    console.warn("Google Sheet sync:", e);
    syncInfo = { ...syncInfo, failAt: Date.now(), error: String(e.message || e).slice(0, 120) }; kvSet("syncInfo", syncInfo);
    if (manual) toast("Couldn't reach the Google Sheet. It'll try again later.");
    return false;
  } finally {
    syncBusy = false; renderSaved(); renderBackup();
    if (syncAgain) { syncAgain = false; setTimeout(() => syncNow(), 400); }
  }
}
window.addEventListener("online", () => syncNow());
document.addEventListener("visibilitychange", () => { if (!document.hidden) syncNow(); });
async function connectSync(url) {
  if (!SYNC_RE.test(url)) return false;
  if (url !== syncUrl) { syncMap = {}; picSent = {}; syncDeleted = []; picDeleted = []; ["syncMap", "picSent"].forEach(k => kvSet(k, {})); ["syncDeleted", "picDeleted"].forEach(k => kvSet(k, [])); } // a different Sheet gets everything
  syncUrl = url; await kvSet("syncUrl", url); syncInfo = {}; kvSet("syncInfo", syncInfo);
  toast("Connected to the Google Sheet"); renderAll(); syncNow();
  return true;
}
async function restoreFromSheet() {
  if (!syncUrl) return;
  if (navigator.onLine === false) return toast("Restoring needs signal");
  let j;
  try { const r = await fetch(syncUrl + "?action=all", { cache: "no-store" }); j = await r.json(); if (!j || !j.ok) throw new Error(j && j.error); }
  catch (e) { console.error(e); return toast("Couldn't reach the Google Sheet"); }
  const tabs = j.tabs && typeof j.tabs === "object" ? j.tabs : {};
  try { await restoreRecords({ format: APP.id + "-backup", v: 1, records: Object.fromEntries(TYPES.map(t => [t.store, Array.isArray(tabs[t.tab]) ? tabs[t.tab] : []])) }, "the Google Sheet"); }
  catch (err) { console.error(err); toast(String(err.message || "").startsWith("!") ? err.message.slice(1) : "The Google Sheet's data couldn't be read"); }
}
// pictures whose record came back from the Sheet but whose file is still only in Drive
let fetchingPics = false;
async function fetchMissingPics() {
  if (!syncUrl || fetchingPics) return;
  const list = missingPics(); if (!list.length) return toast("Every picture is on this phone");
  fetchingPics = true; let got = 0, gone = 0;
  try {
    for (const { t, r, p } of list) {
      toast(`Getting pictures from Drive · ${got + gone + 1} of ${list.length}`);
      const res = await fetch(`${syncUrl}?action=pic&id=${encodeURIComponent(p.id)}`, { cache: "no-store" });
      const j = await res.json().catch(() => null);
      if (!j || !j.ok || !j.b64) { gone++; continue; }
      const bin = atob(j.b64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const cur = data[t.store].find(x => x.id === r.id); if (!cur) continue;
      const q = cur.photos.find(x => x.id === p.id); if (!q) continue;
      q.blob = new Blob([u8], { type: j.mime || "image/jpeg" }); picSent[p.id] = 1;
      if (!(await put(t.store, cur))) break; got++;
    }
  } catch (e) { console.warn("picture download:", e); toast("Lost the signal. Try Get missing pictures again later."); }
  finally { fetchingPics = false; kvSet("picSent", picSent); renderAll(); }
  if (got || gone) toast(`${plural(got, "picture", "pictures")} back from Drive${gone ? ` · ${gone} not found` : ""}`);
}


/* ---------- the saved pill and the Backup page ---------- */
function syncStatus() {
  if (!syncUrl) return "";
  if (syncBusy) return "Sending to the Google Sheet…";
  const n = syncWaiting();
  if (!n) return syncInfo.okAt ? `Google Sheet up to date · ${fmtWhen(syncInfo.okAt)}` : "Google Sheet connected";
  return `${plural(n, "change", "changes")} waiting for signal`;
}
const backupDue = () => !syncUrl && allRecs().length > 0 && (!lastBackup || Date.now() - lastBackup > 14 * 864e5);
function renderSaved() {
  const pill = $("#savedPill"), n = syncUrl ? syncWaiting() : 0;
  pill.classList.toggle("warn", (!!syncUrl && n > 0) || backupDue()); pill.classList.toggle("bad", !!MEM);
  $("#savedText").textContent = MEM ? "Not saving" : syncUrl ? (syncBusy ? "Syncing…" : n ? `${n} to sync` : "Backed up") : "Saved on phone";
  const s = $("#bkSync"); if (s) { s.textContent = syncStatus(); s.className = "stat " + (n ? "warn" : "ok"); }
}
function renderBackup() {
  const v = $("#viewBackup"), n = allRecs().length, miss = syncUrl ? missingPics().length : 0;
  const sheetCard = syncUrl
    ? `<div class="card bk"><h4>Google Sheet: on</h4><p>Every change is copied to the Google Sheet, and every picture to its Drive folder, whenever the phone has signal. Nothing to do.</p>
        <p class="stat ok" id="bkSync"></p>
        <div class="row"><button type="button" class="btn btn-main mini" data-a="sync">Sync now</button><button type="button" class="btn btn-ghost mini" data-a="sheetrestore">Restore from the Sheet</button>${miss ? `<button type="button" class="btn btn-ghost mini" data-a="pics">Get missing pictures (${miss})</button>` : ""}</div>
        <button type="button" class="linkbtn" data-a="disconnect">Disconnect</button></div>`
    : `<div class="card bk"><h4>Google Sheet: off</h4><p>Paste the Google Sheet link from the setup steps to copy everything (pictures too) to Google.</p>
        <input type="url" id="sheetUrl" placeholder="https://script.google.com/…/exec" autocomplete="off" autocapitalize="off" spellcheck="false">
        <p class="err" id="sheetErr" hidden></p><button type="button" class="btn btn-main mini" data-a="connect">Connect</button></div>`;
  v.innerHTML = `<button type="button" class="back" data-a="leave">‹ ${mode === "range" ? "Range" : "Garage"}</button><div class="listtop"><b>Backup</b></div>${MEM ? `<p class="nudge">This browser won't let ${esc(APP.name)} save. Everything lasts until you close it.</p>` : ""}${sheetCard}
    <div class="card bk"><h4>Backup file</h4><p>${plural(n, "record", "records")} on this phone · last backup file: ${lastBackup ? esc(fmtDay(lastBackup)) : "never"}. The file holds everything except the pictures. Pick Save to Files, or send it to yourself.</p>
      <div class="row"><button type="button" class="btn btn-main mini" data-a="json">Save a backup file</button><button type="button" class="btn btn-ghost mini" data-a="restore">Restore a backup</button></div></div>
    <div class="card bk"><h4>Spreadsheet (CSV)</h4><p>To open in Numbers or Excel. For reading only: it can't be restored from.</p><button type="button" class="btn btn-ghost mini" data-a="csv">Export CSV</button></div>
    <p class="ver">${esc(APP.name)} ${esc(document.documentElement.dataset.version || "")} · kit ${esc(document.documentElement.dataset.kit || "")}</p>`;
  renderSaved();
}
$("#viewBackup").addEventListener("click", async e => {
  const a = e.target.closest("[data-a]")?.dataset.a; if (!a) return;
  if (a === "leave") return showMode(mode);
  if (a === "json") return backupJSON();
  if (a === "csv") return exportCSV();
  if (a === "restore") return $("#backupFile").click();
  if (a === "sync") return syncNow(true);
  if (a === "sheetrestore") return restoreFromSheet();
  if (a === "pics") return fetchMissingPics();
  if (a === "disconnect") {
    if (!(await ask("Stop copying to the Google Sheet? Nothing is deleted from the phone, the Sheet or Drive.", "Disconnect", true))) return;
    syncUrl = null; kvDel("syncUrl"); renderAll(); toast("Google Sheet disconnected"); return;
  }
  if (a === "connect") {
    const url = $("#sheetUrl").value.trim(), err = $("#sheetErr");
    if (!SYNC_RE.test(url)) { err.textContent = "That isn't the link from the setup steps. It starts with https://script.google.com and ends with /exec."; err.hidden = false; return; }
    connectSync(url);
  }
});
$("#savedPill").addEventListener("click", () => showBackup());

/* ---------- sheets, ask, toast (kit) ---------- */
function sheet(html) {
  closeSheet();
  const scrim = document.createElement("div"); scrim.className = "scrim"; scrim.addEventListener("click", closeSheet);
  const sh = document.createElement("div"); sh.className = "sheet"; sh.setAttribute("role", "dialog"); sh.innerHTML = html;
  $("#screen").append(scrim, sh); return sh;
}
function closeSheet() { document.querySelectorAll("#screen .scrim, #screen .sheet").forEach(n => n.remove()); }
// Yes/no question drawn by the app. The browser's confirm() is blocked in some viewers and looks wrong on a Home Screen app.
function ask(msg, ok = "OK", danger = false) {
  return new Promise(res => {
    document.querySelectorAll("#screen .askwrap").forEach(n => n.remove());
    const w = document.createElement("div"); w.className = "askwrap";
    w.innerHTML = `<div class="askbox" role="alertdialog" aria-modal="true"><p></p><div class="askbtns"><button type="button" class="btn btn-ghost" data-v="0">Cancel</button><button type="button" class="btn ${danger ? "del" : "btn-main"}" data-v="1"></button></div></div>`;
    w.querySelector("p").textContent = msg; w.querySelector('[data-v="1"]').textContent = ok;
    w.addEventListener("click", e => { const b = e.target.closest("[data-v]"); if (!b && e.target !== w) return; e.stopPropagation(); w.remove(); res(!!b && b.dataset.v === "1"); });
    $("#screen").appendChild(w); w.querySelector('[data-v="1"]').focus();
  });
}
let toastT;
function toast(msg) { let t = $("#screen .toast"); if (t) t.remove(); t = document.createElement("div"); t.className = "toast"; t.textContent = msg; $("#screen").appendChild(t); clearTimeout(toastT); toastT = setTimeout(() => t.remove(), 2400); }

/* ---------- the Garage / Range switch and the Backup page (Shop Book's "tabs") ----------
   The kit's tab bar became a switch at the top: Garage and Range are the two sides, and Backup opens from the
   saved pill. Tapping the side you're already on goes back to its board. The side last used is remembered. */
function showMode(m) {
  mode = m; try { localStorage.setItem("shopbook-mode", m); } catch (_) {}
  $("#viewGarage").hidden = m !== "garage"; $("#viewRange").hidden = m !== "range"; $("#viewBackup").hidden = true;
  const sw = $("#sw"); sw.classList.toggle("range", m === "range"); sw.classList.remove("off");
  $("#tabGarage").setAttribute("aria-pressed", m === "garage"); $("#tabRange").setAttribute("aria-pressed", m === "range");
  $("#screen").classList.toggle("range-on", m === "range");
  closeSheet(); render();
}
function showBackup() {
  $("#viewGarage").hidden = $("#viewRange").hidden = true; $("#viewBackup").hidden = false;
  $("#sw").classList.add("off"); $("#tabGarage").setAttribute("aria-pressed", false); $("#tabRange").setAttribute("aria-pressed", false);
  closeSheet(); renderBackup(); $("#viewBackup").scrollTo({ top: 0 }); setSub();
}
const onSide = m => mode === m && $("#viewBackup").hidden;
$("#tabGarage").addEventListener("click", () => { if (onSide("garage")) { nav.v = null; render(); $("#garageScroll").scrollTop = 0; } else showMode("garage"); });
$("#tabRange").addEventListener("click", () => { if (onSide("range")) { nav.g = null; nav.t = null; render(); $("#rangeScroll").scrollTop = 0; } else showMode("range"); });
function renderAll() { render(); renderBackup(); }

/* ---------- start ---------- */
renderAll(); showMode(mode);
$("#boot").remove();
if (MEM) toast(`This browser won't let ${APP.name} save. Everything lasts until you close it.`);
syncNow();
})();
