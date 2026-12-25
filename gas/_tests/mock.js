// Minimal Google Apps Script mocks for testing digitech_gas in node
const vm = require("vm"), fs = require("fs"), crypto = require("crypto");

function chain(obj) {
  return new Proxy(obj, { get(t, k) { if (k in t) return t[k]; if (typeof k === "symbol") return undefined; return function () { return this; }; } });
}
function makeSheet(name) {
  const sh = { name, data: [] };
  const width = () => sh.data.reduce((a, r) => Math.max(a, lastNonEmpty(r)), 0);
  function lastNonEmpty(r) { for (let i = r.length - 1; i >= 0; i--) if (r[i] !== "" && r[i] !== undefined && r[i] !== null) return i + 1; return 0; }
  sh.getLastRow = () => { for (let i = sh.data.length - 1; i >= 0; i--) if (lastNonEmpty(sh.data[i])) return i + 1; return 0; };
  sh.getLastColumn = () => width();
  sh.getName = () => sh.name; sh.setName = (n) => { sh.name = n; return api; };
  sh.appendRow = (row) => { const r = sh.getLastRow(); sh.data[r] = row.slice(); return api; };
  sh.deleteRow = (r) => { sh.data.splice(r - 1, 1); return api; };
  sh.clear = () => { sh.data = []; return api; };
  sh.getRange = (r, c, nr, nc) => {
    nr = nr || 1; nc = nc || 1;
    if (r < 1 || c < 1 || nr < 1 || nc < 1) throw new Error("bad range " + [r, c, nr, nc]);
    const rng = {
      getValues: () => { const out = []; for (let i = 0; i < nr; i++) { const row = sh.data[r - 1 + i] || []; const o = []; for (let j = 0; j < nc; j++) { const v = row[c - 1 + j]; o.push(v === undefined || v === null ? "" : v); } out.push(o); } return out; },
      setValues: (vals) => { if (vals.length !== nr || vals[0].length !== nc) throw new Error("setValues dims " + vals.length + "x" + vals[0].length + " vs " + nr + "x" + nc); for (let i = 0; i < nr; i++) { sh.data[r - 1 + i] = sh.data[r - 1 + i] || []; for (let j = 0; j < nc; j++) sh.data[r - 1 + i][c - 1 + j] = vals[i][j]; } for (let i = 0; i < sh.data.length; i++) if (!sh.data[i]) sh.data[i] = []; return rng; },
      setValue: (v) => rng.setValues([[v]]),
      clearContent: () => { for (let i = 0; i < nr; i++) { const row = sh.data[r - 1 + i]; if (row) for (let j = 0; j < nc; j++) row[c - 1 + j] = ""; } return rng; },
    };
    return chain(rng);
  };
  const api = chain(sh);
  return api;
}
function makeSS(name) {
  const ss = { id: "SS_" + Math.random().toString(36).slice(2, 8), sheets: [] };
  ss.getId = () => ss.id; ss.getUrl = () => "https://docs.google.com/spreadsheets/d/" + ss.id;
  ss.getSheetByName = (n) => ss.sheets.find(s => s.getName() === n) || null;
  ss.insertSheet = (n) => { const s = makeSheet(n); ss.sheets.push(s); return s; };
  ss.getSheets = () => ss.sheets;
  ss.toast = () => {};
  ss.sheets.push(makeSheet("Sheet1"));
  return chain(ss);
}

function createEnv() {
  const calls = []; let mid = 1000; const cache = {}; const props = {}; const triggers = [];
  const SS = makeSS("db"); const created = [];
  const uiAnswers = [];
  const env = {
    calls, props, cache, SS, triggers, uiAnswers, created,
    console: { log: () => {}, error: (...a) => { env.errors.push(a.join(" ")); } }, errors: [],
    SpreadsheetApp: {
      getActiveSpreadsheet: () => SS, getActive: () => SS, openById: () => SS, flush: () => {},
      create: (n) => { const s = makeSS(n); created.push(s); return s; },
      getUi: () => ({
        ButtonSet: { OK_CANCEL: 1, YES_NO: 2 }, Button: { OK: "OK", YES: "YES" },
        prompt: () => { const a = uiAnswers.shift(); return { getSelectedButton: () => "OK", getResponseText: () => a }; },
        alert: (...a) => { env.alerts.push(a.join(" | ")); return "YES"; },
        createMenu: () => chain({ addToUi: () => {} }),
      }),
    },
    alerts: [],
    UrlFetchApp: {
      fetch: (url, opt) => {
        opt = opt || {};
        if (url.indexOf("api.telegram.org") !== -1) {
          const method = url.split("/").pop();
          let payload = opt.payload;
          if (typeof payload === "string") payload = JSON.parse(payload);
          calls.push({ method, payload });
          let result = { message_id: ++mid };
          if (method === "getWebhookInfo") result = { url: "x", pending_update_count: 0 };
          if (method === "deleteMessage" || method.indexOf("setMy") === 0 || method === "setWebhook" || method === "answerCallbackQuery") result = true;
          const body = JSON.stringify({ ok: true, result });
          return { getContentText: () => body, getResponseCode: () => 200 };
        }
        if (url.indexOf("/export?format=xlsx") !== -1) {
          return { getResponseCode: () => 200, getBlob: () => env.Utilities.newBlob("XLSX", "application/vnd", "x") };
        }
        return { getResponseCode: () => 200, getContentText: () => "OK" };
      },
    },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] === undefined ? null : cache[k], put: (k, v) => { if (String(v).length > 100000) throw new Error("cache too big"); cache[k] = String(v); }, remove: k => { delete cache[k]; } }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] === undefined ? null : props[k], setProperty: (k, v) => { props[k] = String(v); }, deleteProperty: k => { delete props[k]; } }) },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, tryLock: () => true, releaseLock: () => {} }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(), sleep: () => {},
      newBlob: (data, type, name) => { const b = { data, type, name, setName(n) { b.name = n; return b; }, getName: () => b.name }; return b; },
      formatDate: (d, tz, fmt) => {
        const p = {}; new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(d).forEach(x => p[x.type] = x.value);
        return fmt.replace(/yyyy|yy|MM|dd|HH|H|mm|ss/g, t => ({ yyyy: p.year, yy: p.year.slice(2), MM: p.month, dd: p.day, HH: p.hour, H: String(Number(p.hour)), mm: p.minute, ss: p.second })[t]);
      },
    },
    Session: { getScriptTimeZone: () => "Asia/Tehran" },
    HtmlService: { createHtmlOutput: (t) => ({ t }) },
    ScriptApp: {
      getService: () => ({ getUrl: () => "https://script.google.com/macros/s/X/exec" }),
      getProjectTriggers: () => triggers.slice(),
      deleteTrigger: (t) => { const i = triggers.indexOf(t); if (i >= 0) triggers.splice(i, 1); },
      newTrigger: (fn) => { const t = { fn, getHandlerFunction: () => fn }; const c = { timeBased: () => c, after: () => c, everyMinutes: () => c, everyHours: () => c, create: () => { triggers.push(t); return t; } }; return c; },
      getOAuthToken: () => "tok",
    },
    DriveApp: { getFileById: () => ({ setTrashed: () => {} }) },
  };
  env.Date = Date; env.Math = Math; env.JSON = JSON;
  return env;
}

function load(files) {
  const env = createEnv();
  const ctx = vm.createContext(env);
  const src = files.map(f => fs.readFileSync(f, "utf8")).join("\n");
  vm.runInContext(src, ctx, { filename: "gas.js" });
  return { env, ctx };
}
module.exports = { load };
