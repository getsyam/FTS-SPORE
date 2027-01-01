const $ = id => document.getElementById(id);
const ROSTER_KEY = "fts-spore-roster-v4";
const ALTS_KEY = "fts-spore-alt-links-v1";
const titles = {overview:"Guild Overview",activity:"Member Activity",rankings:"Guild Rankings",roster:"Manage Roster"};
let roster = [];
let altLinks = {};
let historyData = {players:{}};
let playersByName = {};
let sortKey = "rank";
let sortDirection = 1;
let currentPeriod = "12h";

const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const num = value => value === null || value === undefined || !Number.isFinite(Number(value)) ? "—" : Number(value).toLocaleString("en-US");
const shortNum = value => {
  const n = Number(value || 0);
  if (Math.abs(n) >= 1e9) return (n / 1e9).toFixed(2).replace(/\.?0+$/,"") + "B";
  if (Math.abs(n) >= 1e6) return (n / 1e6).toFixed(2).replace(/\.?0+$/,"") + "M";
  if (Math.abs(n) >= 1e3) return (n / 1e3).toFixed(1).replace(/\.?0+$/,"") + "K";
  return num(n);
};
const lowerMap = object => Object.fromEntries(Object.entries(object || {}).map(([k,v]) => [k.toLowerCase(),v]));
function downloadJSON(filename, data) {
  const blob = new Blob([JSON.stringify(data,null,2)], {type:"application/json"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}
async function fetchJSON(path) {
  const response = await fetch(path + "?v=" + Date.now(), {cache:"no-store"});
  if (!response.ok) throw new Error(`${path} returned ${response.status}`);
  return response.json();
}
function normalizeRoster(data) {
  const members = Array.isArray(data) ? data : (data.members || []);
  return [...new Map(members.map(x => {
    const name = typeof x === "string" ? x.trim() : String(x.name || "").trim();
    return [name.toLowerCase(), name];
  }).filter(([key,name]) => key && name)).values()];
}
function loadLocalRoster() {
  for (const key of [ROSTER_KEY,"fts-spore-roster-v2"]) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length) return normalizeRoster(parsed);
      }
    } catch {}
  }
  return null;
}
function saveRoster() {
  localStorage.setItem(ROSTER_KEY, JSON.stringify(roster));
  renderAll();
}
function saveAlts() {
  localStorage.setItem(ALTS_KEY, JSON.stringify(altLinks));
  renderAll();
}
function getRecord(name) {
  return playersByName[String(name).toLowerCase()] || null;
}
function getCurrent(name) {
  return getRecord(name)?.current || {};
}
function getChange(name, period=currentPeriod) {
  return getRecord(name)?.changes?.[period] || {};
}
function getExperience(name) {
  const value = getChange(name).experience;
  return Number.isFinite(Number(value)) ? Number(value) : null;
}
function lastChangeDate(record) {
  if (!record) return null;
  const raw = record.lastActive;
  if (raw) {
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return parsed;
    const unix = Number(raw);
    if (Number.isFinite(unix)) return unix < 1e12 ? unix * 1000 : unix;
  }
  const points = Array.isArray(record.chartPoints) ? record.chartPoints : [];
  let last = null;
  for (let i=0;i<points.length;i++) {
    const p = points[i];
    const prev = points[i-1];
    const exp = Number(p[2] || 0);
    const changed = exp > 0 || (prev && (p[1] !== prev[1] || p[3] !== prev[3]));
    if (changed && Number.isFinite(Number(p[0]))) last = Number(p[0]) * 1000;
  }
  return last;
}
function statusFor(name) {
  const record = getRecord(name);
  const last = lastChangeDate(record);
  if (!last) return {key:"unknown",label:"No recent data",age:null};
  const age = Math.max(0,(Date.now()-last)/86400000);
  if (age <= 7) return {key:"active",label:"Active",age};
  if (age < 30) return {key:"semi",label:"Semi Active",age};
  return {key:"inactive",label:"Inactive",age};
}
function formatAge(days) {
  if (days === null) return "No recent data";
  if (days < 1) return "Within 24 hours";
  return `${Math.floor(days)} day${Math.floor(days)===1?"":"s"} ago`;
}
function statusHTML(status) {
  return `<span class="status-pill status-${status.key}">${status.label}</span>`;
}
function jobFor(name) {
  const r = getRecord(name);
  return r?.jobName || r?.job_name || r?.job || r?.current?.jobName || "—";
}
function playerRow(name) {
  const c = getCurrent(name);
  const status = statusFor(name);
  return {
    name, rank:Number(c.rank), job:jobFor(name), level:Number(c.level),
    experience:getExperience(name), fame:Number(c.fame), quests:Number(c.quests),
    cards:Number(c.cards), status:status.key, statusLabel:status.label, statusAge:status.age
  };
}
function sortValue(row,key) {
  if (key === "status") return ({active:0,semi:1,inactive:2,unknown:3})[row.status];
  if (key === "name" || key === "job") return String(row[key] || "").toLowerCase();
  return Number.isFinite(row[key]) ? row[key] : -Infinity;
}
function sortedRows() {
  const search = $("member-search").value.trim().toLowerCase();
  const jobFilter = $("job-filter").value;
  const statusFilter = $("status-filter").value;
  return roster.map(playerRow).filter(row => {
    const matchesSearch = row.name.toLowerCase().includes(search);
    const job = String(row.job || "").toLowerCase();
    const matchesJob = jobFilter === "all" || job === jobFilter.toLowerCase() || job.includes(jobFilter.toLowerCase());
    const matchesStatus = statusFilter === "all" || row.status === statusFilter;
    return matchesSearch && matchesJob && matchesStatus;
  }).sort((a,b) => {
    const av = sortValue(a,sortKey), bv = sortValue(b,sortKey);
    let result = typeof av === "string" ? av.localeCompare(bv) : av-bv;
    if (!Number.isFinite(result)) result = 0;
    return result * sortDirection;
  });
}
function renderRankings() {
  const rows = sortedRows();
  $("ranking-count").textContent = `${roster.length} MEMBERS`;
  $("table-count").textContent = `${rows.length} characters shown`;
  if (!rows.length) {
    $("ranking-body").innerHTML = `<tr><td colspan="9" class="empty-state">No matching Spore characters.</td></tr>`;
    return;
  }
  $("ranking-body").innerHTML = rows.map(row => {
    const main = altLinks[row.name];
    const alt = main ? `<span class="alt-label">ALT OF ${esc(main.toUpperCase())}</span>` : "";
    const rank = Number.isFinite(row.rank) && row.rank > 0 ? num(row.rank) : "—";
    const exp = row.experience === null ? "—" : shortNum(row.experience);
    return `<tr>
      <td>${rank}</td>
      <td><span class="character-name">${esc(row.name)}</span>${alt}</td>
      <td>${esc(row.job)}</td>
      <td>${Number.isFinite(row.level) ? num(row.level) : "—"}</td>
      <td>${exp}</td>
      <td>${Number.isFinite(row.fame) ? num(row.fame) : "—"}</td>
      <td>${Number.isFinite(row.quests) ? num(row.quests) : "—"}</td>
      <td>${Number.isFinite(row.cards) ? num(row.cards) : "—"}</td>
      <td>${statusHTML({key:row.status,label:row.statusLabel})}</td>
    </tr>`;
  }).join("");
  document.querySelectorAll(".sort-button").forEach(button => {
    const active = button.dataset.sort === sortKey;
    button.setAttribute("aria-sort", active ? (sortDirection === 1 ? "ascending" : "descending") : "none");
    button.querySelector("span").textContent = active ? (sortDirection === 1 ? "↑" : "↓") : "";
  });
}
function renderRoster() {
  $("roster-count").textContent = `${roster.length} MEMBERS`;
  if (!roster.length) {
    $("roster-list").innerHTML = `<div class="empty-state">Your roster is empty. Add a character above to get started.</div>`;
    return;
  }
  const options = [`<option value="">Main account / no alt link</option>`, ...roster.map(n => `<option value="${esc(n)}">${esc(n)}</option>`)];
  $("roster-list").innerHTML = roster.map((name,index) => {
    const linked = altLinks[name] || "";
    const status = statusFor(name);
    return `<div class="roster-row">
      <div><div class="roster-name">${esc(name)}</div><div class="roster-meta">#${index+1} · ${status.label}${linked ? ` · Alt of ${esc(linked)}` : " · Main / unlinked"}</div></div>
      <label><span class="sidebar-tool-label">ALT ACCOUNT OF</span><select data-alt="${esc(name)}">${options.map(option => option.replace(`value="${esc(linked)}"`,`value="${esc(linked)}" selected`)).join("")}</select></label>
      <button class="remove-button" data-remove="${esc(name)}" type="button">Remove</button>
    </div>`;
  }).join("");
  $("roster-list").querySelectorAll("[data-alt]").forEach(select => select.addEventListener("change", () => {
    const name = select.dataset.alt;
    const main = select.value;
    if (!main) delete altLinks[name];
    else if (main.toLowerCase() === name.toLowerCase()) { select.value = ""; return; }
    else altLinks[name] = main;
    saveAlts();
  }));
  $("roster-list").querySelectorAll("[data-remove]").forEach(button => button.addEventListener("click", () => {
    const name = button.dataset.remove;
    roster = roster.filter(n => n.toLowerCase() !== name.toLowerCase());
    delete altLinks[name];
    for (const [alt,main] of Object.entries(altLinks)) if (main.toLowerCase() === name.toLowerCase()) delete altLinks[alt];
    saveRoster();
    saveAlts();
  }));
}
function renderOverview() {
  const rows = roster.map(playerRow);
  const exp = rows.reduce((sum,row) => sum + (row.experience || 0),0);
  const levels = rows.reduce((sum,row) => sum + Math.max(0,Number(getChange(row.name).level || 0)),0);
  const active = rows.filter(row => row.status === "active").length;
  $("stat-members").textContent = num(roster.length);
  $("stat-exp").textContent = shortNum(exp);
  $("stat-levels").textContent = num(levels);
  $("stat-active").textContent = num(active);
  $("exp-period").textContent = `${$("period").selectedOptions[0].text} EXP gained`;
  $("chart-period").textContent = $("period").selectedOptions[0].text.toUpperCase();
  const gainers = rows.filter(row => row.experience > 0).sort((a,b) => b.experience-a.experience).slice(0,10);
  $("top-gainers").innerHTML = gainers.length ? gainers.map((row,i) => `<div class="gainer-row"><div><div class="gainer-name">${i+1}. ${esc(row.name)}${altLinks[row.name] ? `<span class="alt-label">ALT OF ${esc(altLinks[row.name].toUpperCase())}</span>` : ""}</div><div class="gainer-meta">Level ${Number.isFinite(row.level)?num(row.level):"—"}</div></div><div class="gainer-value">+${shortNum(row.experience)}</div></div>`).join("") : `<div class="empty-state">No EXP gains recorded for this period.</div>`;
  $("history-updated").textContent = historyData.lastUpdated ? new Date(historyData.lastUpdated).toLocaleString() : "—";
}
function renderActivity() {
  const rows = roster.map(name => ({name,status:statusFor(name)})).filter(x => x.status.age !== null).sort((a,b) => a.status.age-b.status.age).slice(0,40);
  $("activity-list").innerHTML = rows.length ? rows.map(({name,status}) => `<div class="activity-row"><div><div class="gainer-name">${esc(name)}${altLinks[name] ? `<span class="alt-label">ALT OF ${esc(altLinks[name].toUpperCase())}</span>` : ""}</div><div class="gainer-meta">${formatAge(status.age)}</div></div>${statusHTML(status)}</div>`).join("") : `<div class="empty-state">No recent activity timestamps are available yet.</div>`;
}
function renderAll() {
  renderRankings(); renderRoster(); renderOverview(); renderActivity();
  $("stat-members").textContent = num(roster.length);
}
function setView(view) {
  document.querySelectorAll(".nav-link").forEach(link => link.classList.toggle("active",link.dataset.view===view));
  document.querySelectorAll(".view").forEach(section => section.classList.toggle("active",section.id===`${view}-view`));
  $("page-title").textContent = titles[view] || titles.overview;
  history.replaceState(null,"",`#${view}`);
}
function tick() {
  const now = new Date();
  $("clock").textContent = new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Singapore",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false}).format(now);
  const parts = new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Singapore",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).formatToParts(now);
  const p = Object.fromEntries(parts.map(x=>[x.type,x.value]));
  const current = Number(p.hour)*3600+Number(p.minute)*60+Number(p.second);
  let target = [8*3600,20*3600].find(t=>t>current);
  if (target===undefined) target=8*3600+86400;
  const diff=target-current;
  $("countdown").textContent=[Math.floor(diff/3600),Math.floor(diff%3600/60),diff%60].map(n=>String(n).padStart(2,"0")).join(":");
  $("next-label").textContent=target>=86400?"Tomorrow · 08:00 SGT":target===28800?"Today · 08:00 SGT":"Today · 20:00 SGT";
}
async function init() {
  let rosterFile = {members:[]};
  try { rosterFile = await fetchJSON("./roster.json"); } catch (e) { console.warn("roster.json unavailable",e); }
  const savedRoster = loadLocalRoster();
  roster = savedRoster || normalizeRoster(rosterFile);
  try { const saved = JSON.parse(localStorage.getItem(ALTS_KEY)||"null"); altLinks = saved && typeof saved==="object" ? saved : await fetchJSON("./alt-links.json"); } catch { altLinks = {}; }
  try {
    historyData = await fetchJSON("./data/spore-history.json");
    playersByName = lowerMap(historyData.players || {});
  } catch (e) {
    console.error("History data unavailable",e);
    $("updated-label").textContent = "HISTORY DATA UNAVAILABLE";
  }
  if (historyData.lastUpdated) $("updated-label").textContent = `UPDATED ${new Date(historyData.lastUpdated).toLocaleString()}`;
  else $("updated-label").textContent = "WAITING FOR HISTORY";
  renderAll();
}
document.querySelectorAll(".nav-link").forEach(link=>link.addEventListener("click",e=>{e.preventDefault();setView(link.dataset.view)}));
document.querySelectorAll(".sort-button").forEach(button=>button.addEventListener("click",()=>{
  const key=button.dataset.sort;
  if (sortKey===key) sortDirection*=-1;
  else {sortKey=key;sortDirection=key==="name"||key==="job"?1:(key==="status"?1:-1);}
  renderRankings();
}));
$("member-search").addEventListener("input",renderRankings);
$("job-filter").addEventListener("change",renderRankings);
$("status-filter").addEventListener("change",renderRankings);
$("period").addEventListener("change",()=>{currentPeriod=$("period").value;renderOverview();renderRankings();});
$("add-form").addEventListener("submit",e=>{
  e.preventDefault();
  const input=$("new-member"), name=input.value.trim();
  if(!name) return;
  if(roster.some(n=>n.toLowerCase()===name.toLowerCase())) { input.setCustomValidity("That character is already in the roster.");input.reportValidity();input.setCustomValidity("");return; }
  roster.push(name); roster.sort((a,b)=>a.localeCompare(b)); input.value=""; saveRoster();
});
$("export-roster").addEventListener("click",()=>downloadJSON("roster.json",{guild:"Spore",count:roster.length,members:roster}));
$("export-alts").addEventListener("click",()=>downloadJSON("alt-links.json",altLinks));
setInterval(tick,1000); tick(); init();
