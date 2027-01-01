const fs = require("fs");

const RANKINGS_URL = "https://fantasia.ms/rankings";
const STATS_URL = "https://fantasiastats.win/api/player/";
const ACTION_ID = "406c342766703ed52506458681f002cc544df0e354";
const LIMIT = 100;
const RANKINGS_DELAY_MS = 1000;
const REQUEST_INTERVAL_MS = 250;
const CONCURRENCY = 4;
const MAX_RETRIES = 3;
const CHART_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const SNAPSHOT_BOUNDARY_GRACE_MS = 5 * 60 * 1000;
const PERIODS = {
  "12h":12*60*60*1000,
  "24h":24*60*60*1000,
  "7d":7*24*60*60*1000,
  "30d":30*24*60*60*1000,
  "all":null
};
const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));
let nextRequestTime = 0;

async function paceRequest() {
  const now = Date.now();
  const wait = Math.max(0,nextRequestTime-now);
  nextRequestTime = Math.max(now,nextRequestTime)+REQUEST_INTERVAL_MS;
  if (wait > 0) await sleep(wait);
}
function parseTimestamp(value) {
  if (!value) return NaN;
  const raw = String(value);
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})-(\d{2})$/);
  if (match) return Date.parse(`${match[1]}T${match[2]}:${match[3]}:${match[4]}Z`);
  return Date.parse(raw);
}
function numericValue(value) {
  if (value === null || value === undefined || value === "") return null;
  const result = Number(value);
  return Number.isFinite(result) ? result : null;
}
function difference(current,previous) {
  return current === null || previous === null ? null : current-previous;
}
function findClosestPoint(points,target,tolerance) {
  let closest = null, smallest = Infinity;
  for (const point of points) {
    const delta = Math.abs(point.time-target);
    if (delta < smallest) { smallest = delta; closest = point; }
  }
  return closest && smallest <= tolerance ? closest : null;
}
function extractValues(point) {
  return {
    rank:numericValue(point.rank), level:numericValue(point.level),
    fame:numericValue(point.fame), quests:numericValue(point.quests), cards:numericValue(point.cards)
  };
}
function calculatePlayerHistory(data) {
  const points = (data.data_points || []).map(point => ({...point,time:parseTimestamp(point.timestamp)}))
    .filter(point => Number.isFinite(point.time)).sort((a,b) => a.time-b.time);
  if (!points.length) return null;
  const latest = points[points.length-1];
  const current = {
    rank:numericValue(data.rank) ?? numericValue(latest.rank),
    level:numericValue(data.level) ?? numericValue(latest.level),
    fame:numericValue(data.fame) ?? numericValue(latest.fame),
    quests:numericValue(data.quests) ?? numericValue(latest.quests),
    cards:numericValue(data.cards) ?? numericValue(latest.cards)
  };

  let levelStartIndex = points.length-1;
  while (levelStartIndex > 0 && Number(points[levelStartIndex-1].level) === Number(latest.level)) levelStartIndex--;
  let currentLevelExpEstimate = 0;
  if (Number(latest.level) === Number(current.level)) {
    for (let i=levelStartIndex;i<points.length;i++) {
      const gained = numericValue(points[i].exp_gained);
      if (gained !== null && gained > 0) currentLevelExpEstimate += gained;
    }
    current.exp = Math.floor(currentLevelExpEstimate);
    current.expIsEstimate = true;
  } else {
    current.exp = null;
    current.expIsEstimate = false;
  }
  current.totalExpGained = numericValue(data.total_exp_gained);

  const changes = {};
  for (const [period,duration] of Object.entries(PERIODS)) {
    let previous;
    if (duration === null) previous = points[0];
    else {
      const target = latest.time-duration;
      const tolerance = duration <= 86400000 ? 18*3600000 : 24*3600000;
      previous = findClosestPoint(points,target,tolerance);
    }
    if (!previous && duration !== null && points[0].time > latest.time-duration) previous = points[0];

    // Snapshots run every 12 hours, but their timestamps drift. The five
    // minute grace avoids counting the previous snapshot in the shorter window.
    const cutoff = duration === null ? -Infinity : latest.time-duration+SNAPSHOT_BOUNDARY_GRACE_MS;
    const recordedExperience = points.reduce((sum,point) => {
      if (point.time <= cutoff || point.time > latest.time) return sum;
      const gained = numericValue(point.exp_gained);
      return sum+(gained !== null && gained > 0 ? gained : 0);
    },0);
    const experience = duration === null ? (numericValue(data.total_exp_gained) ?? recordedExperience) : recordedExperience;
    if (!previous) {
      changes[period] = {rank:null,level:null,fame:null,quests:null,cards:null,experience:Math.floor(experience)};
      continue;
    }
    const old = extractValues(previous);
    changes[period] = {
      rank:difference(current.rank,old.rank),
      level:difference(current.level,old.level),
      fame:difference(current.fame,old.fame),
      quests:difference(current.quests,old.quests),
      cards:difference(current.cards,old.cards),
      experience:Math.floor(experience)
    };
  }

  const chartCutoff = latest.time-CHART_WINDOW_MS;
  const chartPoints = points.filter(point => point.time >= chartCutoff).map(point => [
    Math.floor(point.time/1000),numericValue(point.level),numericValue(point.exp_gained),numericValue(point.rank)
  ]);
  return {
    current,changes,
    totalExpGained:numericValue(data.total_exp_gained),
    avgExpPerDay:numericValue(data.avg_exp_per_day),
    levelsGained:numericValue(data.levels_gained),
    daysTracked:numericValue(data.days_tracked),
    firstSeen:data.first_seen || points[0].timestamp,
    lastActive:data.last_active || null,
    lastHistoryPoint:latest.timestamp,
    historyPoints:points.length,
    chartPoints
  };
}

async function getRankingPage(page) {
  const payload = [{page,search:"",job:"all",limit:LIMIT,sortBy:"level"}];
  const response = await fetch(RANKINGS_URL,{
    method:"POST",
    headers:{"Next-Action":ACTION_ID,"Accept":"text/x-component","Content-Type":"text/plain;charset=UTF-8"},
    body:JSON.stringify(payload),
    signal:AbortSignal.timeout(30000)
  });
  if (!response.ok) throw new Error(`Rankings page ${page}: HTTP ${response.status}`);
  const body = await response.text();
  const dataLine = body.split("\n").find(line => line.startsWith("1:"));
  if (!dataLine) throw new Error(`Could not find rankings data on page ${page}`);
  return JSON.parse(dataLine.slice(2));
}
async function collectRankings() {
  console.log("Fetching official global rankings...");
  const first = await getRankingPage(1);
  const rankings = [...(first.rankings || [])];
  const totalPages = Number(first.totalPages || 1);
  for (let page=2;page<=totalPages;page++) {
    await sleep(RANKINGS_DELAY_MS);
    const result = await getRankingPage(page);
    rankings.push(...(result.rankings || []));
    if (page%20===0 || page===totalPages) console.log(`Official ranking pages: ${page}/${totalPages}`);
  }
  return rankings;
}
const JOB_NAMES = {
  0:"Beginner",100:"Warrior",110:"Fighter",111:"Crusader",112:"Hero",
  120:"Page",121:"White Knight",122:"Paladin",130:"Spearman",131:"Dragon Knight",132:"Dark Knight",
  200:"Magician",210:"Fire Poison Wizard",211:"Fire Poison Mage",212:"Fire Poison Arch Mage",
  220:"Ice Lightning Wizard",221:"Ice Lightning Mage",222:"Ice Lightning Arch Mage",230:"Cleric",231:"Priest",232:"Bishop",
  300:"Archer",310:"Hunter",311:"Ranger",312:"Bowmaster",320:"Crossbowman",321:"Sniper",322:"Marksman",
  400:"Thief",410:"Assassin",411:"Hermit",412:"Night Lord",420:"Bandit",421:"Chief Bandit",422:"Shadower",
  500:"Pirate",510:"Brawler",511:"Marauder",512:"Buccaneer",520:"Gunslinger",521:"Outlaw",522:"Corsair"
};
function getJobName(player) {
  if (!player || typeof player !== "object") return null;
  const values = [
    player.job_name,player.jobName,player.jobLabel,player.job_name_en,player.job_name_english,
    player.jobTitle,player.job_title,player.className,player.class_name,
    player.current?.job_name,player.current?.jobName,player.current?.jobLabel,
    player.job,player.job_id,player.jobId,player.current?.job_id,player.current?.jobId
  ];
  for (const value of values) {
    if (value && typeof value === "object") {
      const nested = value.name ?? value.label ?? value.title ?? value.jobName ?? value.job_name ?? value.id ?? value.jobId ?? value.job_id ?? value.code;
      if (nested !== undefined && nested !== null) {
        const resolved = typeof nested === "string" && !/^\d+$/.test(nested.trim()) ? nested.trim() : (JOB_NAMES[numericValue(nested)] || null);
        if (resolved) return resolved;
      }
    } else if (typeof value === "string" && value.trim() && !/^\d+$/.test(value.trim())) {
      return value.trim();
    } else {
      const id = numericValue(value);
      if (id !== null && JOB_NAMES[id]) return JOB_NAMES[id];
    }
  }
  return null;
}
function enrichWithOfficialRankings(players,rankings) {
  const byName = new Map();
  for (const player of rankings) {
    const name = String(player.name || "").trim().toLowerCase();
    if (name) byName.set(name,player);
  }
  let matched = 0, jobs = 0;
  for (const [name,record] of Object.entries(players)) {
    const official = byName.get(name.toLowerCase());
    if (!official) continue;
    const globalRank = numericValue(official.rank ?? official.globalRank ?? official.global_rank);
    const jobName = getJobName(official);
    if (globalRank !== null) { record.globalRank = globalRank; matched++; }
    if (jobName) { record.jobName = jobName; jobs++; }
    const jobId = numericValue(official.job_id ?? official.jobId ?? official.current?.job_id ?? official.current?.jobId ?? (typeof official.job === "number" || (typeof official.job === "string" && /^\d+$/.test(official.job)) ? official.job : null));
    if (jobId !== null) record.jobId = jobId;
    record.rankingSource = "fantasia.ms/rankings";
  }
  console.log(`Official rankings matched ${matched}/${Object.keys(players).length} tracked characters; job names available for ${jobs}.`);
}
async function fetchPlayerHistory(name) {
  for (let attempt=1;attempt<=MAX_RETRIES;attempt++) {
    await paceRequest();
    try {
      const response = await fetch(STATS_URL+encodeURIComponent(name),{signal:AbortSignal.timeout(20000)});
      if (response.status===404) return {status:"missing"};
      if (response.status===429 || response.status>=500) {
        const retryAfter = Number(response.headers.get("retry-after") || 0);
        if (attempt<MAX_RETRIES) { await sleep(retryAfter>0 ? retryAfter*1000 : attempt*5000); continue; }
        return {status:"failed",error:`HTTP ${response.status}`};
      }
      if (!response.ok) return {status:"failed",error:`HTTP ${response.status}`};
      const history = calculatePlayerHistory(await response.json());
      return history ? {status:"success",history} : {status:"empty"};
    } catch (error) {
      if (attempt===MAX_RETRIES) return {status:"failed",error:error.message};
      await sleep(attempt*3000);
    }
  }
  return {status:"failed",error:"Maximum retries reached"};
}
async function collectPlayerHistories(names) {
  const players = {};
  let nextIndex=0,successful=0,missing=0,empty=0,failed=0;
  console.log(`Starting Stats.win collection for ${names.length} Spore characters...`);
  async function worker() {
    while (true) {
      const index=nextIndex++;
      if (index>=names.length) return;
      const name=names[index];
      const result=await fetchPlayerHistory(name);
      if (result.status==="success") { players[name]=result.history; successful++; }
      else if (result.status==="missing") missing++;
      else if (result.status==="empty") empty++;
      else { failed++; console.log(`${name}: ${result.error}`); }
      const completed=index+1;
      if (completed%100===0 || completed===names.length) console.log(`History progress: ${completed}/${names.length} | Success: ${successful} | Missing: ${missing} | Empty: ${empty} | Failed: ${failed}`);
    }
  }
  await Promise.all(Array.from({length:CONCURRENCY},()=>worker()));
  return {players,successful,missing,empty,failed};
}

async function main() {
  const rosterFile=JSON.parse(fs.readFileSync("roster.json","utf8"));
  const names=rosterFile.members;
  if (!Array.isArray(names) || !names.length) throw new Error("roster.json has no members");
  console.log(`Fetching FantasiaStats history for ${names.length} tracked characters...`);

  let officialRankings=null;
  try { officialRankings=await collectRankings(); }
  catch (error) { console.warn("Official rankings unavailable; retaining Stats.win rank fallback:",error.message); }

  const result=await collectPlayerHistories(names);
  if (officialRankings) enrichWithOfficialRankings(result.players,officialRankings);

  const output={
    lastUpdated:new Date().toISOString(),
    source:"fantasiastats.win",
    guild:"Spore",
    totalCharacters:names.length,
    successful:result.successful,
    missing:result.missing,
    empty:result.empty,
    failed:result.failed,
    periods:Object.keys(PERIODS),
    rankingSource:officialRankings ? "fantasia.ms/rankings" : null,
    officialRankingCharacters:officialRankings ? officialRankings.length : 0,
    players:result.players
  };
  fs.mkdirSync("data",{recursive:true});
  fs.writeFileSync("data/spore-history.json",JSON.stringify(output));
  console.log(`Saved data/spore-history.json: ${result.successful} histories, ${result.missing} missing, ${result.empty} empty, ${result.failed} failed.`);
}

main().catch(error=>{console.error(error);process.exitCode=1;});
