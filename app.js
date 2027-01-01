const $ = id => document.getElementById(id);
const ROSTER_KEY = "fts-spore-roster-v4";
const ALTS_KEY = "fts-spore-alt-links-v1";
const titles = {overview:"Guild Overview",rankings:"Guild Rankings",roster:"Manage Roster"};
let roster = [];
let altLinks = {};
let historyData = {players:{}};
let playersByName = {};
let guildRanks = {};
let sortKey = "guildRank";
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

function parseTimestamp(value) {
  if (value === null || value === undefined || value === "") return NaN;
  if (typeof value === "number" || /^\d+(\.\d+)?$/.test(String(value))) {
    const n = Number(value);
    return n < 1e12 ? n * 1000 : n;
  }
  let raw = String(value).trim();
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})-(\d{2})$/);
  if (match) raw = `${match[1]}T${match[2]}:${match[3]}:${match[4]}Z`;
  else if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw)) raw = raw.replace(" ","T") + "Z";
  return Date.parse(raw);
}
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
function saveRoster() { localStorage.setItem(ROSTER_KEY, JSON.stringify(roster)); renderAll(); }
function saveAlts() { localStorage.setItem(ALTS_KEY, JSON.stringify(altLinks)); renderAll(); }
function getRecord(name) { return playersByName[String(name).toLowerCase()] || null; }
function getCurrent(name) { return getRecord(name)?.current || {}; }
function getChange(name, period=currentPeriod) { return getRecord(name)?.changes?.[period] || {}; }
function getExperience(name) {
  const value = getChange(name).experience;
  return value === null || value === undefined || value === "" ? null : (Number.isFinite(Number(value)) ? Number(value) : null);
}

// Activity comes from the Stats.win last_active timestamp. The fallback only
// checks EXP gains and level changes. Rank movement is deliberately ignored.
function lastActivityDate(record) {
  if (!record) return null;
  const authoritative = parseTimestamp(record.lastActive);
  if (Number.isFinite(authoritative)) return authoritative;
  const points = Array.isArray(record.chartPoints) ? record.chartPoints : [];
  let last = null;
  for (let i=0; i<points.length; i++) {
    const point = points[i];
    const previous = points[i-1];
    const exp = Number(point[2] || 0);
    const levelChanged = previous && Number(point[1]) !== Number(previous[1]);
    if ((exp > 0 || levelChanged) && Number.isFinite(Number(point[0]))) last = Number(point[0]) * 1000;
  }
  return last;
}
function statusFor(name) {
  const last = lastActivityDate(getRecord(name));
  if (!last) return {key:"unknown",label:"No recent data",age:null};
  const age = Math.max(0,(Date.now()-last)/86400000);
  if (age <= 7) return {key:"active",label:"Active",age};
  if (age < 30) return {key:"semi",label:"Semi Active",age};
  return {key:"inactive",label:"Inactive",age};
}
function statusHTML(status) { return `<span class="status-pill status-${status.key}">${status.label}</span>`; }
function jobFor(name) {
  const record = getRecord(name);
  const candidates = [record?.jobName,record?.job_name,record?.jobLabel,record?.current?.jobName,record?.job];
  const found = candidates.find(value => typeof value === "string" && value.trim());
  return found || "—";
}
function numericOrNull(value) {
  const n = Number(value);
  return value === null || value === undefined || value === "" || !Number.isFinite(n) ? null : n;
}
function buildGuildRanks() {
  const ordered = roster.map(name => {
    const record = getRecord(name);
    const globalRank = numericOrNull(record?.globalRank) ?? numericOrNull(record?.current?.rank);
    return {name,globalRank};
  }).filter(row => row.globalRank !== null && row.globalRank > 0)
    .sort((a,b) => a.globalRank-b.globalRank || a.name.localeCompare(b.name));
  guildRanks = {};
  ordered.forEach((row,index) => { guildRanks[row.name.toLowerCase()] = index+1; });
}
function playerRow(name) {
  const record = getRecord(name) || {};
  const current = record.current || {};
  const status = statusFor(name);
  const globalRank = numericOrNull(record.globalRank) ?? numericOrNull(current.rank);
  return {
    name,
    guildRank:guildRanks[name.toLowerCase()] ?? null,
    globalRank,
    job:jobFor(name),
    level:numericOrNull(current.level),
    experience:getExperience(name),
    fame:numericOrNull(current.fame),
    quests:numericOrNull(current.quests),
    cards:numericOrNull(current.cards),
    status:status.key,
    statusLabel:status.label
  };
}
function sortValue(row,key) {
  if (key === "status") return ({active:0,semi:1,inactive:2,unknown:3})[row.status];
  if (key === "name" || key === "job") return String(row[key] || "").toLowerCase();
  return Number.isFinite(row[key]) ? row[key] : Infinity;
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
    $("ranking-body").innerHTML = `<tr><td colspan="10" class="empty-state">No matching Spore characters.</td></tr>`;
    return;
  }
  $("ranking-body").innerHTML = rows.map(row => {
    const main = altLinks[row.name] || Object.entries(altLinks).find(([alt]) => alt.toLowerCase() === row.name.toLowerCase())?.[1];
    const alt = main ? `<span class="alt-label">ALT OF ${esc(main.toUpperCase())}</span>` : "";
    const exp = row.experience === null ? "—" : shortNum(row.experience);
    return `<tr>
      <td>${num(row.guildRank)}</td><td>${num(row.globalRank)}</td>
      <td><span class="character-name">${esc(row.name)}</span>${alt}</td>
      <td>${esc(row.job)}</td><td>${num(row.level)}</td><td>${exp}</td>
      <td>${num(row.fame)}</td><td>${num(row.quests)}</td><td>${num(row.cards)}</td>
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
  const options = [`<option value="">Main account / no alt link</option>`, ...roster.map(name => `<option value="${esc(name)}">${esc(name)}</option>`)];
  $("roster-list").innerHTML = roster.map((name,index) => {
    const linked = altLinks[name] || "";
    const status = statusFor(name);
    const optionMarkup = options.map(option => {
      const value = option.match(/value="([^"]*)"/)?.[1] ?? "";
      return option.replace(`value="${value}"`, `value="${value}"${value.toLowerCase() === linked.toLowerCase() ? " selected" : ""}`);
    }).join("");
    return `<div class="roster-row">
      <div><div class="roster-name">${esc(name)}</div><div class="roster-meta">#${index+1} · ${status.label}${linked ? ` · Alt of ${esc(linked)}` : " · Main / unlinked"}</div></div>
      <label><span class="sidebar-tool-label">ALT ACCOUNT OF</span><select data-alt="${esc(name)}">${optionMarkup}</select></label>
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
    saveRoster(); saveAlts();
  }));
}
function periodStart(period, anchor) {
  const duration = {"12h":12*3600000,"24h":24*3600000,"7d":7*86400000,"30d":30*86400000}[period];
  return duration ? anchor-duration : -Infinity;
}
function renderOverview() {
  const rows = roster.map(playerRow);
  const changes = name => getChange(name);
  const anchor = parseTimestamp(historyData.lastUpdated) || Date.now();
  const start = periodStart(currentPeriod,anchor);
  const newPlayers = roster.filter(name => {
    const firstSeen = parseTimestamp(getRecord(name)?.firstSeen);
    return Number.isFinite(firstSeen) && firstSeen > start && firstSeen <= anchor;
  }).length;
  const total = key => roster.reduce((sum,name) => {
    const value = Number(changes(name)[key]);
    return sum + (Number.isFinite(value) && value > 0 ? value : 0);
  },0);
  const exp = rows.reduce((sum,row) => sum + Math.max(0,row.experience || 0),0);
  $("stat-new").textContent = num(newPlayers);
  $("stat-levels").textContent = num(total("level"));
  $("stat-exp").textContent = shortNum(exp);
  $("stat-fame").textContent = num(total("fame"));
  $("stat-quests").textContent = num(total("quests"));
  $("stat-cards").textContent = num(total("cards"));
  $("chart-period").textContent = $("period").selectedOptions[0].text.toUpperCase();
  const gainers = rows.filter(row => row.experience > 0).sort((a,b) => b.experience-a.experience || a.name.localeCompare(b.name)).slice(0,10);
  $("top-gainers").innerHTML = gainers.length ? gainers.map((row,index) => {
    const alt = altLinks[row.name] ? `<span class="alt-label">ALT OF ${esc(altLinks[row.name].toUpperCase())}</span>` : "";
    return `<div class="gainer-row"><div class="gainer-rank">${String(index+1).padStart(2,"0")}</div><div class="gainer-main"><div class="gainer-name">${esc(row.name)}${alt}</div><div class="gainer-meta">${esc(row.job)} · Level ${num(row.level)}</div></div><div class="gainer-value">+${shortNum(row.experience)}</div></div>`;
  }).join("") : `<div class="empty-state">No EXP gains recorded for this period.</div>`;
}
function renderAll() {
  buildGuildRanks();
  renderRankings(); renderRoster(); renderOverview();
}
function setView(view) {
  document.querySelectorAll(".nav-link").forEach(link => link.classList.toggle("active",link.dataset.view===view));
  document.querySelectorAll(".view").forEach(section => section.classList.toggle("active",section.id===`${view}-view`));
  $("page-title").textContent = titles[view] || titles.overview;
  history.replaceState(null,"",`#${view}`);
}
function tick() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Singapore",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).formatToParts(now);
  const p = Object.fromEntries(parts.map(x=>[x.type,x.value]));
  const current = Number(p.hour)*3600+Number(p.minute)*60+Number(p.second);
  let target = [8*3600,20*3600].find(t=>t>current);
  if (target===undefined) target=8*3600+86400;
  const diff = target-current;
  const hours = Math.floor(diff/3600);
  const minutes = Math.floor((diff%3600)/60);
  $("countdown").textContent = `${String(hours).padStart(2,"0")}h ${String(minutes).padStart(2,"0")}m`;
  $("next-label").textContent = target>=86400 ? "Tomorrow · 08:00 SGT" : target===28800 ? "Today · 08:00 SGT" : "Today · 20:00 SGT";
}
async function init() {
  let rosterFile = {members:[]};
  try { rosterFile = await fetchJSON("./roster.json"); } catch (error) { console.warn("roster.json unavailable",error); }
  const savedRoster = loadLocalRoster();
  roster = savedRoster || normalizeRoster(rosterFile);
  try {
    const saved = JSON.parse(localStorage.getItem(ALTS_KEY)||"null");
    altLinks = saved && typeof saved === "object" ? saved : await fetchJSON("./alt-links.json");
  } catch { altLinks = {}; }
  try {
    historyData = await fetchJSON("./data/spore-history.json");
    playersByName = lowerMap(historyData.players || {});
  } catch (error) {
    console.error("History data unavailable",error);
    $("updated-label").textContent = "HISTORY DATA UNAVAILABLE";
  }
  if (historyData.lastUpdated) $("updated-label").textContent = `UPDATED ${new Date(historyData.lastUpdated).toLocaleString()}`;
  else $("updated-label").textContent = "WAITING FOR HISTORY";
  renderAll();
}

document.querySelectorAll(".nav-link").forEach(link => link.addEventListener("click",event => { event.preventDefault(); setView(link.dataset.view); }));
document.querySelectorAll(".sort-button").forEach(button => button.addEventListener("click",() => {
  const key = button.dataset.sort;
  if (sortKey === key) sortDirection *= -1;
  else { sortKey = key; sortDirection = key === "name" || key === "job" || key === "status" ? 1 : 1; }
  renderRankings();
}));
$("member-search").addEventListener("input",renderRankings);
$("job-filter").addEventListener("change",renderRankings);
$("status-filter").addEventListener("change",renderRankings);
$("period").addEventListener("change",() => { currentPeriod = $("period").value; renderAll(); });
$("add-form").addEventListener("submit",event => {
  event.preventDefault();
  const input = $("new-member"), name = input.value.trim();
  if (!name) return;
  if (roster.some(existing => existing.toLowerCase() === name.toLowerCase())) {
    input.setCustomValidity("That character is already in the roster."); input.reportValidity(); input.setCustomValidity(""); return;
  }
  roster.push(name); roster.sort((a,b) => a.localeCompare(b)); input.value = ""; saveRoster();
});
$("export-roster").addEventListener("click",() => downloadJSON("roster.json",{guild:"Spore",count:roster.length,members:roster}));
$("export-alts").addEventListener("click",() => downloadJSON("alt-links.json",altLinks));
setInterval(tick,1000); tick(); init();
