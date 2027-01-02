const $ = id => document.getElementById(id);
const ROSTER_KEY = "fts-spore-roster-v4";
const ALTS_KEY = "fts-spore-alt-links-v1";
const titles = {overview:"Guild Overview",rankings:"Guild Rankings",roster:"Manage Roster"};
let roster = [];
let altLinks = {};
let historyData = {players:{},removedNames:[]};
let removedNames = new Set();
let playersByName = {};
let guildRanks = {};
let sortKey = "guildRank";
let sortDirection = 1;
let currentPeriod = "12h";
let mainsWithAltsOnly = false;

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
function latestHistorySnapshotSeconds() {
  // Use one shared snapshot boundary for every character. Using each player's
  // own latest point makes old, inactive histories look like current 12h gains.
  let latest = 0;
  for (const record of Object.values(historyData.players || {})) {
    const points = Array.isArray(record.chartPoints) ? record.chartPoints : [];
    const timestamp = Number(points[points.length - 1]?.[0]) || 0;
    if (timestamp > latest) latest = timestamp;
  }
  return latest;
}
function getExperience(name) {
  const record = getRecord(name);
  if (!record) return null;
  // EXP points represent gains for the snapshot interval ending at that point.
  // Anchor all periods to the same latest snapshot, matching FantasiaStats'
  // shared history window and preventing stale characters from reusing old gains.
  const points = Array.isArray(record.chartPoints) ? record.chartPoints : [];
  if (currentPeriod === "all") {
    const total = numericOrNull(record.totalExpGained);
    if (total !== null) return total;
  } else {
    const duration = {"12h":12*3600000,"24h":24*3600000,"7d":7*86400000,"30d":30*86400000}[currentPeriod];
    const latestSeconds = latestHistorySnapshotSeconds();
    if (duration && latestSeconds > 0) {
      const latestMs = latestSeconds * 1000;
      const cutoff = latestMs - duration + 5 * 60 * 1000;
      return points.reduce((sum,point) => {
        const timestamp = Number(point[0]) * 1000;
        const gained = Number(point[2]);
        return timestamp > cutoff && timestamp <= latestMs && Number.isFinite(gained) && gained > 0 ? sum + gained : sum;
      },0);
    }
  }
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
  if (removedNames.has(String(name).toLowerCase())) return {key:"removed",label:"Removed",age:null};
  const last = lastActivityDate(getRecord(name));
  if (!last) return {key:"unknown",label:"No recent data",age:null};
  const age = Math.max(0,(Date.now()-last)/86400000);
  if (age <= 7) return {key:"active",label:"Active",age};
  if (age < 30) return {key:"semi",label:"Semi Active",age};
  return {key:"inactive",label:"Inactive",age};
}
function statusHTML(status) { return `<span class="status-pill status-${status.key}">${status.label}</span>`; }
const JOB_NAMES = {
  0:"Beginner",100:"Warrior",110:"Fighter",111:"Crusader",112:"Hero",
  120:"Page",121:"White Knight",122:"Paladin",130:"Spearman",131:"Dragon Knight",132:"Dark Knight",
  200:"Magician",210:"Wizard (F/P)",211:"Mage (F/P)",212:"Arch Mage (F/P)",
  220:"Wizard (I/L)",221:"Mage (I/L)",222:"Arch Mage (I/L)",230:"Cleric",231:"Priest",232:"Bishop",
  300:"Archer",310:"Hunter",311:"Ranger",312:"Bowmaster",320:"Crossbowman",321:"Sniper",322:"Marksman",
  400:"Thief",410:"Assassin",411:"Hermit",412:"Night Lord",420:"Bandit",421:"Chief Bandit",422:"Shadower",
  500:"Pirate",510:"Brawler",511:"Marauder",512:"Buccaneer",520:"Gunslinger",521:"Outlaw",522:"Corsair"
};
function normalizeJob(value) {
  if (typeof value === "string" && value.trim()) {
    const text = value.trim();
    if (/^\d+$/.test(text)) return JOB_NAMES[Number(text)] || "—";
    const normalized = text.toLowerCase().replace(/\s+/g," ");
    const aliases = {"fire poison wizard":"Wizard (F/P)","fire poison mage":"Mage (F/P)","fire poison arch mage":"Arch Mage (F/P)","ice lightning wizard":"Wizard (I/L)","ice lightning mage":"Mage (I/L)","ice lightning arch mage":"Arch Mage (I/L)"};
    return aliases[normalized] || text;
  }
  if (typeof value === "number" && Number.isFinite(value)) return JOB_NAMES[value] || "—";
  if (value && typeof value === "object") {
    for (const key of ["name","label","title","jobName","job_name","displayName"]) {
      const result = normalizeJob(value[key]);
      if (result !== "—") return result;
    }
    for (const key of ["id","jobId","job_id","code","value"]) {
      const result = normalizeJob(value[key]);
      if (result !== "—") return result;
    }
  }
  return "—";
}
function jobFor(name) {
  const record = getRecord(name);
  const current = record?.current || {};
  const candidates = [
    record?.jobName,record?.job_name,record?.jobLabel,record?.job_name_en,record?.job_name_english,
    record?.jobTitle,record?.job_title,record?.className,record?.class_name,record?.jobClass,record?.job_class,
    record?.jobCode,record?.job_code,record?.job,record?.jobId,record?.job_id,
    current.jobName,current.job_name,current.jobLabel,current.job_name_en,current.job_name_english,
    current.jobTitle,current.job_title,current.className,current.class_name,current.jobClass,current.job_class,
    current.jobCode,current.job_code,current.job,current.jobId,current.job_id
  ];
  for (const candidate of candidates) {
    const job = normalizeJob(candidate);
    if (job !== "—") return job;
  }
  return "—";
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
  if (key === "status") return ({active:0,semi:1,inactive:2,removed:3,unknown:4})[row.status];
  if (key === "name" || key === "job") return String(row[key] || "").toLowerCase();
  return Number.isFinite(row[key]) ? row[key] : Infinity;
}
function jobCategory(jobName) {
  const job = String(jobName || "").toLowerCase();
  if (job === "—" || !job) return "unknown";
  if (/beginner|noblesse|legend/.test(job)) return "beginner";
  if (/fighter|crusader|hero|page|white knight|paladin|spearman|dragon knight|dark knight|warrior/.test(job)) return "warrior";
  if (/wizard|mage|magician|cleric|priest|bishop|arch mage/.test(job)) return "magician";
  if (/hunter|ranger|bowmaster|crossbowman|sniper|marksman|archer/.test(job)) return "archer";
  if (/assassin|hermit|night lord|bandit|chief bandit|shadower|thief/.test(job)) return "thief";
  if (/brawler|marauder|buccaneer|gunslinger|outlaw|corsair|pirate/.test(job)) return "pirate";
  return "unknown";
}
function sortedRows() {
  const search = $("member-search").value.trim().toLowerCase();
  const jobFilter = $("job-filter").value.toLowerCase();
  const statusFilter = $("status-filter").value;
  const filtered = roster.map(playerRow).filter(row => {
    const matchesSearch = row.name.toLowerCase().includes(search);
    const matchesJob = jobFilter === "all" || jobCategory(row.job) === jobFilter;
    const matchesStatus = statusFilter === "all" || row.status === statusFilter;
    const isMainWithAlts = !getMainFor(row.name) && getAltsFor(row.name).length > 0;
    const matchesAltFilter = !mainsWithAltsOnly || isMainWithAlts;
    return matchesSearch && matchesJob && matchesStatus && matchesAltFilter;
  });

  // Recalculate the guild position within the filtered subset. The position
  // follows the normal guild ranking order even when another column is sorted.
  const guildOrder = [...filtered].sort((a,b) => {
    const ar = Number.isFinite(a.guildRank) ? a.guildRank : Infinity;
    const br = Number.isFinite(b.guildRank) ? b.guildRank : Infinity;
    return ar - br || a.name.localeCompare(b.name);
  });
  const filteredGuildRanks = new Map(guildOrder.map((row,index) => [row.name.toLowerCase(), index + 1]));
  filtered.forEach(row => { row.guildRank = filteredGuildRanks.get(row.name.toLowerCase()); });

  return filtered.sort((a,b) => {
    const av = sortValue(a,sortKey), bv = sortValue(b,sortKey);
    let result = typeof av === "string" ? av.localeCompare(bv) : av-bv;
    if (!Number.isFinite(result)) result = 0;
    return result * sortDirection;
  });
}
function renderRankings() {
  const rows = sortedRows();
  $("ranking-count").textContent = `${roster.length} CHARACTERS`;
  $("table-count").textContent = `${rows.length} characters shown`;
  const periodLabel = {"12h":"12H","24h":"24H","7d":"7D","30d":"30D","all":"ALL TIME"}[currentPeriod] || currentPeriod.toUpperCase();
  const expHeader = document.querySelector('[data-sort="experience"]');
  if (expHeader) expHeader.firstChild.textContent = `EXP GAIN (${periodLabel}) `;
  if (!rows.length) {
    $("ranking-body").innerHTML = `<tr><td colspan="11" class="empty-state">No matching Spore characters.</td></tr>`;
    return;
  }
  $("ranking-body").innerHTML = rows.map(row => {
    const main = getMainFor(row.name);
    const linkedAlts = getAltsFor(row.name);
    const alt = main
      ? `<span class="alt-label">ALT: ${esc(main.toUpperCase())}</span>`
      : linkedAlts.length ? `<span class="alt-label">ALT: ${linkedAlts.map(name => esc(name.toUpperCase())).join(", ")}</span>` : "";
    const exp = row.experience === null ? "—" : shortNum(row.experience);
    return `<tr>
      <td>${num(row.guildRank)}</td><td>${num(row.globalRank)}</td>
      <td><span class="character-name">${esc(row.name)}</span>${alt}</td>
      <td>${esc(row.job)}</td><td>${num(row.level)}</td><td>${exp}</td>
      <td>${num(row.fame)}</td><td>${num(row.quests)}</td><td>${num(row.cards)}</td>
      <td>${statusHTML({key:row.status,label:row.statusLabel})}</td>
      <td><a class="profile-link" href="https://fantasiastats.win/player/${encodeURIComponent(row.name)}" target="_blank" rel="noopener noreferrer" aria-label="Open ${esc(row.name)} on FantasiaStats">OPEN ↗</a></td>
    </tr>`;
  }).join("");
  document.querySelectorAll(".sort-button").forEach(button => {
    const active = button.dataset.sort === sortKey;
    button.setAttribute("aria-sort", active ? (sortDirection === 1 ? "ascending" : "descending") : "none");
    button.querySelector("span").textContent = active ? (sortDirection === 1 ? "↑" : "↓") : "";
  });
}
function canonicalRosterName(value) {
  const wanted = String(value || "").trim().toLowerCase();
  return roster.find(name => name.toLowerCase() === wanted) || null;
}
function getMainFor(name) {
  const entry = Object.entries(altLinks).find(([alt]) => alt.toLowerCase() === String(name).toLowerCase());
  return entry ? entry[1] : "";
}
function getAltsFor(name) {
  return Object.entries(altLinks)
    .filter(([,main]) => String(main).toLowerCase() === String(name).toLowerCase())
    .map(([alt]) => canonicalRosterName(alt) || alt)
    .sort((a,b) => a.localeCompare(b));
}
// Alts may be outside the Spore guild. Store every relationship once as alt -> main.
function saveMainAlts(mainName, inputValue) {
  const main = canonicalRosterName(mainName);
  if (!main) return {ok:false,message:"Main character must be in the Spore roster."};
  if (getMainFor(main)) return {ok:false,message:`${main} is already linked as an alt. Link its alts to its main instead.`};
  const names = String(inputValue || "").split(/[\n,;]+/).map(value => value.trim()).filter(Boolean);
  const unique = new Map();
  for (const name of names) {
    const key = name.toLowerCase();
    if (key === main.toLowerCase()) return {ok:false,message:"A character cannot be its own alt."};
    if (unique.has(key)) continue;
    const existingMain = getMainFor(name);
    if (existingMain && existingMain.toLowerCase() !== main.toLowerCase()) {
      return {ok:false,message:`${name} is already linked to ${existingMain}. Remove that link first.`};
    }
    unique.set(key, name);
  }
  // Replace only this main's outgoing alt list; unrelated relationships remain untouched.
  for (const [alt, linkedMain] of Object.entries(altLinks)) {
    if (String(linkedMain).toLowerCase() === main.toLowerCase()) delete altLinks[alt];
  }
  for (const name of unique.values()) {
    const rosterName = canonicalRosterName(name);
    altLinks[rosterName || name] = main;
  }
  saveAlts();
  return {ok:true};
}
function renderRoster() {
  $("roster-count").textContent = `${roster.length} CHARACTERS`;
  if (!roster.length) {
    $("roster-list").innerHTML = `<div class="empty-state">Your roster is empty. Add a character above to get started.</div>`;
    return;
  }
  const query = ($("roster-search")?.value || "").trim().toLowerCase();
  const visibleRoster = roster.map((name,index) => ({name,index})).filter(({name}) => {
    if (!query) return true;
    const linked = getMainFor(name);
    const alts = getAltsFor(name);
    return [name, jobFor(name), linked, ...alts].some(value => String(value || "").toLowerCase().includes(query));
  });
  if (!visibleRoster.length) {
    $("roster-list").innerHTML = `<div class="empty-state">No guild characters match “${esc(query)}”.</div>`;
    return;
  }
  $("roster-list").innerHTML = visibleRoster.map(({name,index}) => {
    const linked = getMainFor(name);
    const linkedAlts = getAltsFor(name);
    const status = statusFor(name);
    const level = numericOrNull(getRecord(name)?.current?.level);
    const relationship = linked
      ? `ALT: ${esc(linked)}`
      : linkedAlts.length
        ? `MAIN ACCOUNT · ${linkedAlts.length} ALT${linkedAlts.length === 1 ? "" : "S"}: ${linkedAlts.map(esc).join(", ")}`
        : "MAIN ACCOUNT / UNLINKED";
    const altEditor = linked
      ? `<div class="alt-linked-note">Linked to main: <strong>${esc(linked)}</strong></div>`
      : `<form class="alt-link-form" data-main-form="${esc(name)}">
          <label><span class="sidebar-tool-label">ALT ACCOUNT NAMES</span><input type="text" name="alts" value="${esc(linkedAlts.join(", "))}" placeholder="Enter alt character names" autocomplete="off" maxlength="500" aria-label="Alt account names for ${esc(name)}"></label>
          <button class="save-alt-button" type="submit">Save</button>
          <button class="unlink-alt-button" type="button" data-clear-main="${esc(name)}" title="Remove all alt links">Clear</button>
        </form>`;
    return `<div class="roster-row">
      <div class="roster-member-info"><div class="roster-name">${esc(name)}</div><div class="roster-meta">#${index+1} · ${esc(jobFor(name))} · LEVEL ${level === null ? "—" : num(level)} · ${status.label} · ${relationship}</div></div>
      ${altEditor}
      <button class="remove-button" data-remove="${esc(name)}" type="button">Remove</button>
    </div>`;
  }).join("");
  $("roster-list").querySelectorAll("[data-main-form]").forEach(form => form.addEventListener("submit",event => {
    event.preventDefault();
    const input = form.elements.alts;
    const result = saveMainAlts(form.dataset.mainForm,input.value);
    if (!result.ok) {
      input.setCustomValidity(result.message);
      input.reportValidity();
      input.setCustomValidity("");
    }
  }));
  $("roster-list").querySelectorAll("[data-clear-main]").forEach(button => button.addEventListener("click",() => {
    const main = button.dataset.clearMain;
    for (const [alt,linkedMain] of Object.entries(altLinks)) {
      if (String(linkedMain).toLowerCase() === main.toLowerCase()) delete altLinks[alt];
    }
    saveAlts();
  }));
  $("roster-list").querySelectorAll("[data-remove]").forEach(button => button.addEventListener("click",() => {
    const name = button.dataset.remove;
    const row = button.closest(".roster-row");
    if (row.querySelector(".remove-confirm")) return;
    const confirm = document.createElement("div");
    confirm.className = "remove-confirm";
    confirm.innerHTML = `<span>Remove <strong>${esc(name)}</strong> from the guild roster?</span><button class="confirm-remove-button" type="button">Confirm</button><button class="cancel-remove-button" type="button">Cancel</button>`;
    button.replaceWith(confirm);
    confirm.querySelector(".cancel-remove-button").addEventListener("click",renderRoster);
    confirm.querySelector(".confirm-remove-button").addEventListener("click",() => {
      roster = roster.filter(n => n.toLowerCase() !== name.toLowerCase());
      for (const [alt,main] of Object.entries(altLinks)) {
        if (alt.toLowerCase() === name.toLowerCase() || String(main).toLowerCase() === name.toLowerCase()) delete altLinks[alt];
      }
      saveRoster(); saveAlts();
    });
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
  const total = key => roster.reduce((sum,name) => {
    const value = Number(changes(name)[key]);
    return sum + (Number.isFinite(value) && value > 0 ? value : 0);
  },0);
  const exp = rows.reduce((sum,row) => sum + Math.max(0,row.experience || 0),0);
  $("stat-members").textContent = num(roster.length);
  $("stat-levels").textContent = num(total("level"));
  $("stat-exp").textContent = shortNum(exp);
  $("stat-fame").textContent = num(total("fame"));
  $("stat-quests").textContent = num(total("quests"));
  $("stat-cards").textContent = num(total("cards"));
  $("chart-period").textContent = $("period").selectedOptions[0].text.toUpperCase();
  const tiers = [
    {key:"first",title:"1ST JOB",min:0,max:29},
    {key:"second",title:"2ND JOB",min:30,max:69},
    {key:"third",title:"3RD JOB",min:70,max:119},
    {key:"fourth",title:"4TH JOB",min:120,max:Infinity}
  ];
  const tierCards = tiers.map(tier => {
    const gainers = rows.filter(row => row.experience > 0 && row.level !== null && row.level >= tier.min && row.level <= tier.max)
      .sort((a,b) => b.experience-a.experience || a.name.localeCompare(b.name)).slice(0,10);
    const list = gainers.length ? gainers.map((row,index) => {
      const main = getMainFor(row.name);
      const linkedAlts = getAltsFor(row.name);
      const alt = main
        ? `<span class="alt-label">ALT: ${esc(main.toUpperCase())}</span>`
        : linkedAlts.length ? `<span class="alt-label">ALT: ${linkedAlts.map(name => esc(name.toUpperCase())).join(", ")}</span>` : "";
      return `<div class="gainer-row"><div class="gainer-rank">${String(index+1).padStart(2,"0")}</div><div class="gainer-main"><div class="gainer-name">${esc(row.name)}${alt}</div><div class="gainer-meta">${esc(row.job)} · Level ${num(row.level)}</div></div><div class="gainer-value">+${shortNum(row.experience)}</div></div>`;
    }).join("") : `<div class="empty-state">No EXP gains in this job tier.</div>`;
    return `<section class="job-gainer-card"><div class="job-gainer-heading"><h3>${tier.title}</h3><span>TOP 10</span></div><div class="job-gainer-list">${list}</div></section>`;
  }).join("");
  $("top-gainers").innerHTML = tierCards;
}
function renderAll() {
  buildGuildRanks();
  renderRankings(); renderRoster(); renderOverview();
}
function setView(view) {
  document.querySelectorAll(".nav-link").forEach(link => link.classList.toggle("active",link.dataset.view===view));
  document.querySelectorAll(".view").forEach(section => section.classList.toggle("active",section.id===`${view}-view`));
  $("page-title").textContent = titles[view] || titles.overview;
  // Keep navigation state in the page UI without exposing hash routes in the URL.
  history.replaceState(null,"",window.location.pathname + window.location.search);
}
function updateLocalTimezone() {
  const offset = -new Date().getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "−";
  const hours = Math.floor(Math.abs(offset) / 60);
  const minutes = Math.abs(offset) % 60;
  const utc = `GMT${sign}${hours}${minutes ? `:${String(minutes).padStart(2,"0")}` : ""}`;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Local time";
  const localClock = new Date().toLocaleTimeString([], {hour:"2-digit",minute:"2-digit",second:"2-digit"});
}
function tick() {
  const now = new Date();
  const current = now.getUTCHours()*3600 + now.getUTCMinutes()*60 + now.getUTCSeconds();
  const targets = [0,12*3600];
  let target = targets.find(value => value > current);
  if (target === undefined) target = 86400;
  const diff = target-current;
  const hours = Math.floor(diff/3600);
  const minutes = Math.floor((diff%3600)/60);
  const serverTime = [now.getUTCHours(),now.getUTCMinutes(),now.getUTCSeconds()].map(value=>String(value).padStart(2,"0")).join(":");
  $("countdown").textContent = `${String(hours).padStart(2,"0")}h ${String(minutes).padStart(2,"0")}m`;
  $("next-label").textContent = `SERVER TIME: ${serverTime} GMT+0`;
  updateLocalTimezone();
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
    removedNames = new Set((historyData.removedNames || []).map(name => String(name).toLowerCase()));
  } catch (error) {
    console.error("History data unavailable",error);
  }
  // Read the default period from the actual control before the first render,
  // then sync both selectors. This avoids the first paint using a stale
  // in-memory period while the controls show a different value.
  currentPeriod = $("period").value || "12h";
  $("period-top").value = currentPeriod;


  // Render only after roster, alt links and history have all finished loading.
  // A filter change calls this same function, so the initial view now follows
  // the exact same rendering path as subsequent period changes.
  renderAll();
}

document.querySelectorAll(".nav-link").forEach(link => link.addEventListener("click",event => { event.preventDefault(); setView(link.dataset.view); }));
const brandLink = document.querySelector(".brand");
if (brandLink) brandLink.addEventListener("click",event => { event.preventDefault(); setView("overview"); });
// Clean up legacy hash URLs such as #overview when the app loads.
if (window.location.hash) history.replaceState(null,"",window.location.pathname + window.location.search);
document.querySelectorAll(".sort-button").forEach(button => button.addEventListener("click",() => {
  const key = button.dataset.sort;
  if (sortKey === key) sortDirection *= -1;
  else { sortKey = key; sortDirection = key === "name" || key === "job" || key === "status" ? 1 : 1; }
  renderRankings();
}));
$("member-search").addEventListener("input",renderRankings);
$("roster-search").addEventListener("input",renderRoster);
$("job-filter").addEventListener("change",renderRankings);
$("status-filter").addEventListener("change",renderRankings);
$("alts-only-filter").addEventListener("click",() => {
  mainsWithAltsOnly = !mainsWithAltsOnly;
  const button = $("alts-only-filter");
  button.setAttribute("aria-pressed",String(mainsWithAltsOnly));
  button.classList.toggle("active",mainsWithAltsOnly);
  renderRankings();
});
$("period").addEventListener("change",() => { currentPeriod = $("period").value; $("period-top").value = currentPeriod; renderAll(); });
$("period-top").addEventListener("change",() => { currentPeriod = $("period-top").value; $("period").value = currentPeriod; renderAll(); });
$("add-form").addEventListener("submit",event => {
  event.preventDefault();
  const input = $("new-member"), name = input.value.trim();
  if (!name) return;
  if (roster.some(existing => existing.toLowerCase() === name.toLowerCase())) {
    input.setCustomValidity("That character is already in the roster."); input.reportValidity(); input.setCustomValidity(""); return;
  }
  roster.push(name); roster.sort((a,b) => a.localeCompare(b)); input.value = ""; saveRoster();
});
setInterval(tick,1000); tick(); updateLocalTimezone();
init().catch(error => {
  console.error("FTS SPORE failed to initialize", error);
});
