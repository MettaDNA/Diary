import { html, render, useState, useEffect, useRef, useMemo } from './vendor/preact-htm.js';
import { CoupleSketch, QUOTES } from './art.js';
import { API_URL } from './config.js';

// ---------------------------------------------------------------- dates
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const REPEATS = ['Never', 'Every day', 'Every week', 'Every month', 'Every year'];
const SWATCHES = [['#2F6B8A', 'Blue'], ['#B3261E', 'Red'], ['#3F7A3A', 'Green'], ['#7A4FA0', 'Purple'], ['#9A6212', 'Amber'], ['#C2477E', 'Pink']];
const GREY = '#8C8893';

const pad = (n) => String(n).padStart(2, '0');
const ds = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const pd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return ds(d); };
const todayStr = () => ds(new Date());
const diffDays = (a, b) => Math.round((pd(b) - pd(a)) / 86400000);
const daysIn = (y, m) => new Date(y, m + 1, 0).getDate();
const longDate = (s) => { const d = pd(s); return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`; };
const shortDate = (s) => { const d = pd(s); return `${WEEKDAYS[d.getDay()].slice(0, 3)} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`; };
const fmtTime = (t) => { const h = Number(t.slice(0, 2)); return { t: (h % 12 === 0 ? 12 : h % 12) + ':' + t.slice(3, 5), ap: h >= 12 ? 'pm' : 'am' }; };
const timeText = (e) => e.allDay ? 'All day' : e.time ? (fmtTime(e.time).t + ' ' + fmtTime(e.time).ap) : 'To-do';
const timeShort = (e) => e.allDay ? 'All day' : e.time ? (fmtTime(e.time).t + fmtTime(e.time).ap) : 'To-do';
const sortKey = (e) => e.allDay ? '0' : e.time || '99';
const byTime = (a, b) => sortKey(a) < sortKey(b) ? -1 : sortKey(a) > sortKey(b) ? 1 : 0;
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
const now = () => new Date().toISOString();
const normTitle = (t) => t.toLowerCase().replace(/[^a-z0-9]/g, '');

function parseDraft(text) {
  let m = text.match(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/i);
  let h, min;
  if (m) { h = Number(m[1]) % 12; if (m[3].toLowerCase() === 'pm') h += 12; min = m[2] || '00'; }
  else { m = text.match(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/); if (m) { h = Number(m[1]); min = m[2]; } }
  if (!m || h > 23) return { time: '', title: text.trim() };
  const title = text.replace(m[0], '').replace(/\s+(at|@)\s*$/i, '').replace(/^\s*(at|@)\s+/i, '').replace(/\s{2,}/g, ' ').trim();
  return { time: pad(h) + ':' + min, title: title || 'Untitled' };
}

function occursOn(e, d) {
  if (!e.repeat) return e.date === d;
  if (d < e.date) return false;
  if (e.until && d > e.until) return false;
  const a = pd(e.date), b = pd(d);
  switch (e.repeat) {
    case 'Every day': return true;
    case 'Every week': return diffDays(e.date, d) % 7 === 0;
    case 'Every month': return a.getDate() === b.getDate();
    case 'Every year': return a.getDate() === b.getDate() && a.getMonth() === b.getMonth();
    default: return e.date === d;
  }
}

// ---------------------------------------------------------------- storage
const KEY = 'pamela-diary-v1';
const DEFAULT_TAGS = [
  { key: 'bills', name: 'Bills', color: '#2F6B8A' },
  { key: 'high', name: 'High priority', color: '#B3261E' },
  { key: 'family', name: 'Family', color: '#3F7A3A' },
  { key: 'health', name: 'Health', color: '#7A4FA0' }
];
const DEFAULT_SETTINGS = { hand: false, monStart: true, autoMerge: false };

function loadStore() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && s.entries) return { calendars: [], events: [], ...s, dirty: s.dirty || [] };
  } catch (_) { /* storage unavailable */ }
  return {
    code: API_URL ? '' : 'local-only', entries: {}, tags: DEFAULT_TAGS, tagsUpdatedAt: '1970-01-01T00:00:00Z', tagsDirty: false,
    settings: DEFAULT_SETTINGS, settingsUpdatedAt: '1970-01-01T00:00:00Z', settingsDirty: false,
    cursor: null, dirty: [], calendars: [], events: [], eventsAt: null, photo: false, lastSync: null
  };
}
// Moving from "this phone only" to a shared diary: keep everything on the phone and upload it.
function joinStore(p, code, hello) {
  const fromLocal = p.code === 'local-only';
  const base = fromLocal ? p : { ...loadStoreFresh(), claudeKey: p.claudeKey };
  const ids = Object.keys(base.entries || {});
  return {
    ...base, code, cursor: null,
    dirty: fromLocal ? ids : [],
    entries: fromLocal ? base.entries : {},
    tagsDirty: fromLocal && base.tagsUpdatedAt > '1970-01-01T00:00:00Z',
    settingsDirty: fromLocal && base.settingsUpdatedAt > '1970-01-01T00:00:00Z',
    tags: !fromLocal && hello && hello.tags && hello.tags.length ? hello.tags : base.tags,
    calendars: (hello && hello.calendars) || [], events: [], eventsAt: null, photo: !!(hello && hello.photo)
  };
}
function loadStoreFresh() {
  return {
    code: '', entries: {}, tags: DEFAULT_TAGS, tagsUpdatedAt: '1970-01-01T00:00:00Z', tagsDirty: false,
    settings: DEFAULT_SETTINGS, settingsUpdatedAt: '1970-01-01T00:00:00Z', settingsDirty: false,
    cursor: null, dirty: [], calendars: [], events: [], eventsAt: null, photo: false, lastSync: null
  };
}
function saveStore(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (_) { /* full or blocked */ } }

async function api(code, action, body = {}) {
  if (!API_URL) throw Object.assign(new Error('offline-mode'), { code: 'no_server' });
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-family-code': code },
    body: JSON.stringify({ action, ...body })
  });
  let data = {};
  try { data = await res.json(); } catch (_) { /* empty */ }
  if (!res.ok) throw Object.assign(new Error(data.message || 'Request failed'), { code: data.error || res.status });
  return data;
}

// ---------------------------------------------------------------- photo reading
// Phone-only version: the phone calls Claude directly with a key that is stored only on this phone.
const PHOTO_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['entries', 'note'],
  properties: {
    note: { type: 'string' },
    entries: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['date', 'time', 'all_day', 'title', 'tag', 'unsure'],
      properties: { date: { type: 'string' }, time: { type: 'string' }, all_day: { type: 'boolean' }, title: { type: 'string' }, tag: { type: 'string' }, unsure: { type: 'string' } } } }
  }
};
function photoPrompt({ today, weekday, pageDate, tagNames }) {
  return [
    "This is a photo of a page from Pamela's handwritten paper diary.",
    `Today is ${weekday} ${today}.` + (pageDate ? ` She was looking at ${pageDate} in her app when she took it, which is a hint, not a rule.` : ''),
    'Read every entry you can see and return it as structured data.',
    'Rules:',
    "- Work out each entry's date from the page (headings like 'Fri 4th' or 'Monday'), choosing the nearest such date to today, usually upcoming. If a page shows several days, give each entry its own date. Dates are YYYY-MM-DD; leave empty if there is no way to tell.",
    "- Only put a time if one is written. Write times as 24-hour HH:MM. 'Lunch' without a time has no time.",
    '- Birthdays, holidays and whole-day things are all_day true with no time.',
    "- Keep titles short and in her words, tidied up (expand obvious abbreviations like 'w/' to 'with').",
    `- Her tags are: ${tagNames.length ? tagNames.join(', ') : '(none)'}. Suggest one only if it clearly fits; otherwise leave tag empty.`,
    "- Never guess silently. If a word, date or time is hard to read, give your best reading and say in plain words what's unclear in 'unsure'. Otherwise leave 'unsure' empty.",
    '- Skip crossed-out items and doodles. Put one short friendly sentence about the page in note, or leave it empty.'
  ].join('\n');
}
async function readPhotoDirect(key, b64, info) {
  return claudeImageDirect(key, b64, 'image/jpeg', photoPrompt(info), PHOTO_SCHEMA);
}
async function claudeImageDirect(key, b64, mediaType, prompt, schema) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01',
      'anthropic-beta': 'server-side-fallback-2026-07-01',
      'anthropic-dangerous-direct-browser-access': 'true'
    },
    body: JSON.stringify({
      model: 'claude-opus-5-5', max_tokens: 16000, fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: mediaType, data: b64 } },
        { type: 'text', text: prompt }
      ] }]
    })
  });
  let data = {};
  try { data = await res.json(); } catch (_) { /* empty */ }
  if (!res.ok) {
    const m = (data.error && data.error.message) || '';
    if (res.status === 401) throw new Error("The Claude key wasn't accepted. Check it in Settings.");
    if (/credit/i.test(m)) throw new Error('The Claude account is out of credit.');
    if (res.status === 429 || res.status === 529) throw new Error('Claude is busy right now. Try again in a minute.');
    throw new Error('Something went wrong reading the photo. Please try again.');
  }
  if (data.stop_reason === 'refusal') throw new Error("Claude couldn't read that photo. Try another one.");
  const text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  return JSON.parse(text);
}

// ---------------------------------------------------------------- handwriting
const INK_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['text', 'time', 'all_day', 'unsure'],
  properties: { text: { type: 'string' }, time: { type: 'string' }, all_day: { type: 'boolean' }, unsure: { type: 'string' } }
};
const INK_PROMPT = [
  'This is a short diary entry Pamela wrote with her finger on her phone.',
  'Read the handwriting. Put the words in text, tidied up but in her words, without any time in it.',
  "If she wrote a time (like '3pm', '10.30', 'at 2'), put it in time as 24-hour HH:MM; afternoon is likely for 1 to 6 without am/pm. Otherwise leave time empty.",
  'Set all_day true only for birthdays, holidays or whole-day things.',
  "If any word is hard to read, give your best reading and say what's unclear in unsure; otherwise leave unsure empty."
].join('\n');
const INK = '#22345A';
function pngToJpegB64(dataUrl) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => {
      const w = document.createElement('canvas'); w.width = im.naturalWidth || 1; w.height = im.naturalHeight || 1;
      const g = w.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w.width, w.height); g.drawImage(im, 0, 0);
      resolve(w.toDataURL('image/jpeg', 0.9).split(',')[1]);
    };
    im.onerror = reject; im.src = dataUrl;
  });
}

function InkPad({ padRef, onChange }) {
  const cv = useRef(null);
  useEffect(() => {
    const c = cv.current; const dpr = window.devicePixelRatio || 1;
    const r = c.getBoundingClientRect();
    c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
    const g = c.getContext('2d'); g.scale(dpr, dpr);
    g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = INK;
    const strokes = []; let cur = null;
    const pos = (e) => { const b = c.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top, w: e.pressure && e.pointerType === 'pen' ? 1.6 + e.pressure * 2.4 : 2.8 }; };
    const redraw = () => {
      g.clearRect(0, 0, r.width, r.height);
      for (const st of strokes) {
        if (st.length === 1) { g.fillStyle = INK; g.beginPath(); g.arc(st[0].x, st[0].y, st[0].w / 2, 0, 7); g.fill(); continue; }
        for (let i = 1; i < st.length; i++) {
          const a0 = st[i - 1], a1 = st[i];
          g.lineWidth = a1.w; g.beginPath(); g.moveTo(a0.x, a0.y);
          const mx = (a0.x + a1.x) / 2, my = (a0.y + a1.y) / 2;
          g.quadraticCurveTo(a0.x, a0.y, mx, my); g.lineTo(a1.x, a1.y); g.stroke();
        }
      }
    };
    const down = (e) => { e.preventDefault(); c.setPointerCapture(e.pointerId); cur = [pos(e)]; strokes.push(cur); redraw(); };
    const move = (e) => { if (!cur) return; e.preventDefault(); const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e]; for (const x of evs) cur.push(pos(x)); redraw(); };
    const up = () => { if (cur) { cur = null; onChange && onChange(strokes.length); } };
    c.addEventListener('pointerdown', down); c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    padRef.current = {
      undo: () => { strokes.pop(); redraw(); onChange && onChange(strokes.length); },
      clear: () => { strokes.length = 0; redraw(); onChange && onChange(0); },
      count: () => strokes.length,
      // crop to the writing and return a small PNG
      exportPng: () => {
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        for (const st of strokes) for (const p of st) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
        if (x1 < x0) return null;
        const padPx = 8; x0 = Math.max(0, x0 - padPx); y0 = Math.max(0, y0 - padPx); x1 = Math.min(r.width, x1 + padPx); y1 = Math.min(r.height, y1 + padPx);
        const scale = Math.min(2, 120 / Math.max(1, y1 - y0), 900 / Math.max(1, x1 - x0));
        const o = document.createElement('canvas'); o.width = Math.max(1, Math.round((x1 - x0) * scale)); o.height = Math.max(1, Math.round((y1 - y0) * scale));
        const og = o.getContext('2d'); og.drawImage(c, x0 * dpr, y0 * dpr, (x1 - x0) * dpr, (y1 - y0) * dpr, 0, 0, o.width, o.height);
        const png = o.toDataURL('image/png');
        // a white-backed JPEG copy for Claude to read
        const w = document.createElement('canvas'); w.width = o.width; w.height = o.height; const wg = w.getContext('2d'); wg.fillStyle = '#fff'; wg.fillRect(0, 0, w.width, w.height); wg.drawImage(o, 0, 0);
        return { png, jpegB64: w.toDataURL('image/jpeg', 0.9).split(',')[1] };
      }
    };
    return () => { c.removeEventListener('pointerdown', down); c.removeEventListener('pointermove', move); c.removeEventListener('pointerup', up); c.removeEventListener('pointercancel', up); };
  }, []);
  return html`<canvas ref=${cv} class="inkpad" aria-label="Write here with your finger"></canvas>`;
}

// ---------------------------------------------------------------- icons
const Ic = {
  check: (c = '#4F6B3F', s = 12) => html`<svg width=${s} height=${s} viewBox="0 0 24 24" fill="none" stroke=${c} stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>`,
  search: html`<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#1F1E24" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>`,
  sliders: html`<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#1F1E24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>`,
  left: (c = '#1F1E24', s = 22) => html`<svg width=${s} height=${s} viewBox="0 0 24 24" fill="none" stroke=${c} stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>`,
  right: (c = '#1F1E24', s = 22) => html`<svg width=${s} height=${s} viewBox="0 0 24 24" fill="none" stroke=${c} stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>`,
  x: (c = '#1F1E24', s = 18) => html`<svg width=${s} height=${s} viewBox="0 0 24 24" fill="none" stroke=${c} stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>`,
  plus: (c = '#FFFFFF', s = 18) => html`<svg width=${s} height=${s} viewBox="0 0 24 24" fill="none" stroke=${c} stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`,
  camera: html`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1F1E24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>`,
  copy: html`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8A5A12" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>`,
  trash: html`<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#A32F1E" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg>`
};

function Switch({ on, label, onToggle }) {
  return html`<button role="switch" aria-checked=${on ? 'true' : 'false'} aria-label=${label} class=${'switch' + (on ? ' on' : '')} onClick=${onToggle}><span></span></button>`;
}
// Icons come from Microsoft's free Fluent Emoji set (MIT), stored in lib/icons as "fe:<name>".
const FAV_ICONS = ['red-heart', 'star', 'birthday-cake', 'party-popper', 'wrapped-gift', 'people-hugging', 'telephone-receiver', 'hot-beverage', 'fork-and-knife-with-plate', 'shopping-cart', 'house', 'pound-banknote', 'tooth', 'stethoscope', 'pill', 'hospital', 'woman-running', 'person-in-lotus-position', 'tulip', 'dog', 'automobile', 'airplane', 'beach-with-umbrella', 'books', 'scissors', 'christmas-tree', 'church', 'alarm-clock', 'envelope', 'sparkles'];
const ICON_WORDS = {
  doctor: 'stethoscope hospital health', dentist: 'tooth', bill: 'banknote money receipt', bills: 'banknote money receipt', money: 'banknote money coin', pay: 'banknote money',
  birthday: 'cake gift balloon party', party: 'party balloon confetti', phone: 'telephone mobile', call: 'telephone mobile', coffee: 'beverage teacup', tea: 'teacup beverage',
  lunch: 'fork plate sandwich', dinner: 'fork plate', meal: 'fork plate', restaurant: 'fork plate', shop: 'cart bag', shopping: 'cart bag', holiday: 'beach airplane luggage',
  hair: 'barber scissors haircut', gym: 'running weight', exercise: 'running weight', walk: 'walking hiking', yoga: 'lotus', garden: 'plant tulip seedling flower', medicine: 'pill syringe',
  car: 'automobile', love: 'heart', christmas: 'christmas santa', family: 'family people woman man baby', mum: 'woman', dad: 'man', church: 'church', reminder: 'bell alarm pushpin',
  appointment: 'calendar alarm', work: 'briefcase laptop', school: 'school books', church_: '', vet: 'dog cat paw', pet: 'dog cat paw', clean: 'broom sponge', wash: 'basket soap'
};
function firstEmoji(t) {
  try { for (const g of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(t)) if (/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(g.segment)) return g.segment; } catch (_) { /* older browser */ }
  const m = t.match(/\p{Extended_Pictographic}️?/u); return m ? m[0] : '';
}
const iconUrl = (ic) => './lib/icons/' + ic.slice(3) + '.svg';
let iconIndex = null;
async function loadIconIndex() {
  if (!iconIndex) iconIndex = fetch('./lib/icons.json').then((r) => r.json()).catch(() => { iconIndex = null; return { cats: [] }; });
  return iconIndex;
}
function Icon({ ic, size = 20 }) {
  if (!ic) return '';
  if (ic.startsWith('fe:')) return html`<img class="eicon" src=${iconUrl(ic)} width=${size} height=${size} alt="" loading="lazy" />`;
  return html`<span class="eicon" style=${`font-size:${size - 2}px`} aria-hidden="true">${ic}</span>`;
}
function IconLibrary({ value, onPick, onClose }) {
  const [idx, setIdx] = useState(null);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('Favourites');
  useEffect(() => { loadIconIndex().then(setIdx); }, []);
  const cats = idx ? [['Favourites', FAV_ICONS], ...idx.cats] : [['Favourites', FAV_ICONS]];
  let list;
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length) {
    const all = [...new Set(cats.flatMap((c) => c[1]))];
    const terms = words.flatMap((w) => [w, ...((ICON_WORDS[w] || '').split(' ').filter(Boolean))]);
    list = all.filter((n) => terms.some((t) => n.includes(t))).slice(0, 240);
  } else list = (cats.find((c) => c[0] === cat) || cats[0])[1];
  return html`<div class="iconlib" role="dialog" aria-label="Choose an icon">
    <div class="sheetHead"><h2>Choose an icon</h2><button class="closebtn" aria-label="Close" onClick=${onClose}>${Ic.x()}</button></div>
    <input class="field" type="search" placeholder="Search, e.g. cake, doctor, dog" value=${q} onInput=${(e) => setQ(e.target.value)} autocomplete="off" />
    ${!words.length && html`<div class="chiprow noscroll">${cats.map((c) => html`<${Chip} on=${cat === c[0]} label=${c[0]} onClick=${() => setCat(c[0])} />`)}</div>`}
    <div class="libgrid noscroll">
      ${list.map((n) => { const ic = 'fe:' + n; return html`<button class=${'icon' + (value === ic ? ' on' : '')} aria-label=${n.replace(/-/g, ' ')} onClick=${() => { onPick(ic); onClose(); }}><img src=${iconUrl(ic)} width="28" height="28" alt="" loading="lazy" /></button>`; })}
      ${words.length > 0 && list.length === 0 && html`<div class="hint" style="grid-column:1/-1">Nothing found for “${q}”. Try another word.</div>`}
      ${!idx && cat !== 'Favourites' && html`<div class="hint" style="grid-column:1/-1">Loading icons…</div>`}
    </div>
    <label class="kv" style="border-top:1px solid #E5DFD3;padding-top:6px"><span>Or use any iPhone emoji</span>
      <input class="icon own" aria-label="Type an emoji from the keyboard" placeholder="🙂" onInput=${(e) => { const em = firstEmoji(e.target.value); if (em) { onPick(em); onClose(); } else e.target.value = ''; }} /></label>
    <div style="font-size:11px;color:#8C8893;text-align:center">Icons: Fluent Emoji by Microsoft (free to use). Tap the 🙂 key on the iPhone keyboard for its own emoji.</div>
  </div>`;
}
function IconPicker({ value, onPick, quick = 11 }) {
  const [open, setOpen] = useState(false);
  const row = FAV_ICONS.slice(0, quick).map((n) => 'fe:' + n);
  if (value && !row.includes(value)) row.unshift(value);
  return html`<div class="icons" role="group" aria-label="Icon">
    <button class=${'icon' + (!value ? ' on' : '')} aria-pressed=${!value ? 'true' : 'false'} aria-label="No icon" onClick=${() => onPick('')}><span style="font-size:13px;font-weight:600;color:#5B5862">None</span></button>
    ${row.map((ic) => html`<button class=${'icon' + (value === ic ? ' on' : '')} aria-pressed=${value === ic ? 'true' : 'false'} aria-label=${ic.slice(3).replace(/-/g, ' ')} onClick=${() => onPick(value === ic ? '' : ic)}><${Icon} ic=${ic} size=${26} /></button>`)}
    <button class="icon more" onClick=${() => setOpen(true)}>More…</button>
    ${open && html`<${IconLibrary} value=${value} onPick=${onPick} onClose=${() => setOpen(false)} />`}
  </div>`;
}
const withIcon = (it, tbk, extra = '') => html`<span class="tline"><${Icon} ic=${it.icon || ((tbk || {})[it.tag] || {}).icon} size=${16} /><span class="ell">${it.title}${extra}</span></span>`;

function Chip({ on, color = '#1F1E24', dot, icon, label, onClick }) {
  return html`<button class=${'chip' + (on ? ' on' : '')} aria-pressed=${on ? 'true' : 'false'} onClick=${onClick}
    style=${on ? `background:${color};border-color:${color}` : ''}>
    ${icon ? html`<${Icon} ic=${icon} size=${18} />` : dot && html`<span class="dot" style=${`background:${on ? '#fff' : dot}`}></span>`}<span>${label}</span></button>`;
}

// ---------------------------------------------------------------- welcome (family code)
function Welcome({ onDone, initialError, keeping }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(initialError || '');
  const go = async () => {
    const c = code.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
    if (!c) return;
    setBusy(true); setErr('');
    try { const hello = await api(c, 'hello'); onDone(c, hello); }
    catch (e) { setErr(e.code === 'bad_code' ? "That code doesn't match. Check the spelling and try again." : "Couldn't reach the diary. Check you're online and try again."); }
    setBusy(false);
  };
  return html`<div class="welcome">
    <h1>Our Diary</h1>
    <div class="hint" style="font-size:15px">Type the family code David sent you. You only need to do this once on this phone.</div>
    ${keeping && html`<div class="hint" style="font-size:15px">Everything you've already written on this phone will be kept and shared.</div>`}
    <label class="label" for="fc">Family code</label>
    <input id="fc" class="field" value=${code} onInput=${(e) => setCode(e.target.value)} placeholder="e.g. rose-maple-tide-42" autocapitalize="none" autocomplete="off" autocorrect="off" spellcheck="false" onKeyDown=${(e) => e.key === 'Enter' && go()} />
    ${err && html`<div class="err">${err}</div>`}
    <button class="bigbtn" disabled=${busy || !code.trim()} onClick=${go}>${busy ? 'Opening…' : 'Open our diary'}</button>
  </div>`;
}

// ---------------------------------------------------------------- main app
function App() {
  const [st, setSt] = useState(loadStore);
  const stRef = useRef(st); stRef.current = st;
  const [today, setToday] = useState(todayStr());
  const [view, setView] = useState('day');
  const [cur, setCur] = useState(todayStr());
  const [turn, setTurn] = useState(null);
  const [anim, setAnim] = useState(0);
  const [sheet, setSheet] = useState('');
  const [detail, setDetail] = useState(null);
  const [toast, setToast] = useState(null);
  const [filters, setFilters] = useState([]);
  const [tagRange, setTagRange] = useState('upcoming');
  const [backTo, setBackTo] = useState(null);
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [syncState, setSyncState] = useState('idle');
  const [online, setOnline] = useState(navigator.onLine);
  const [codeError, setCodeError] = useState('');
  const toastT = useRef(0), syncT = useRef(0), turnT = useRef(0), syncing = useRef(false), pointer = useRef(null);

  const s = st;
  const hand = s.settings.hand;
  const update = (fn) => setSt((prev) => { const next = fn(prev); saveStore(next); return next; });

  const showToast = (msg, label, action) => {
    clearTimeout(toastT.current);
    setToast({ msg, label, action });
    toastT.current = setTimeout(() => setToast(null), 4000);
  };

  // ------------------------------------------------ family code from link
  useEffect(() => {
    const m = location.hash.match(/code=([a-z0-9-]+)/i);
    if (m) {
      const c = m[1].toLowerCase();
      update((p) => (p.code === c ? p : p.code === 'local-only' ? joinStore(p, c, null) : { ...p, code: c, cursor: null }));
      history.replaceState(null, '', location.pathname + location.search);
    }
  }, []);

  // ------------------------------------------------ sync
  const sync = async (withCalendar) => {
    const cur0 = stRef.current;
    if (!cur0.code || cur0.code === 'local-only' || !API_URL || syncing.current) return;
    syncing.current = true; setSyncState('syncing');
    try {
      const sent = cur0.dirty.map((id) => cur0.entries[id]).filter(Boolean);
      const res = await api(cur0.code, 'sync', {
        since: cur0.cursor, entries: sent,
        ...(cur0.tagsDirty ? { tags: cur0.tags, tagsUpdatedAt: cur0.tagsUpdatedAt } : {}),
        ...(cur0.settingsDirty ? { settings: cur0.settings, settingsUpdatedAt: cur0.settingsUpdatedAt } : {})
      });
      update((p) => {
        const entries = { ...p.entries };
        const sentAt = new Map(sent.map((e) => [e.id, e.updatedAt]));
        const dirty = p.dirty.filter((id) => !sentAt.has(id) || (p.entries[id] && p.entries[id].updatedAt !== sentAt.get(id)));
        for (const e of res.entries || []) {
          const mine = entries[e.id];
          if (!mine || !dirty.includes(e.id) || e.updatedAt >= mine.updatedAt) entries[e.id] = e;
        }
        const tagsNewer = res.tagsUpdatedAt && (!p.tagsDirty || res.tagsUpdatedAt >= p.tagsUpdatedAt);
        const setNewer = res.settingsUpdatedAt && (!p.settingsDirty || res.settingsUpdatedAt >= p.settingsUpdatedAt);
        const tags = tagsNewer && Array.isArray(res.tags) && res.tags.length ? res.tags : p.tags;
        return {
          ...p, entries, dirty, cursor: res.cursor || p.cursor,
          tags, tagsUpdatedAt: tagsNewer ? res.tagsUpdatedAt : p.tagsUpdatedAt,
          tagsDirty: p.tagsDirty && !tagsNewer && p.tagsUpdatedAt !== cur0.tagsUpdatedAt,
          settings: setNewer ? { ...DEFAULT_SETTINGS, ...res.settings } : p.settings,
          settingsUpdatedAt: setNewer ? res.settingsUpdatedAt : p.settingsUpdatedAt,
          settingsDirty: p.settingsDirty && !setNewer && p.settingsUpdatedAt !== cur0.settingsUpdatedAt,
          calendars: res.calendars || p.calendars, photo: !!res.photo, lastSync: now()
        };
      });
      setSyncState('ok');
      const fresh = stRef.current;
      const stale = !fresh.eventsAt || Date.now() - new Date(fresh.eventsAt) > 10 * 60 * 1000;
      if ((withCalendar || stale) && (res.calendars || []).some((c) => c.on)) await loadCalendar();
      else if (!(res.calendars || []).some((c) => c.on) && fresh.events.length) update((p) => ({ ...p, events: [] }));
    } catch (e) {
      if (e.code === 'bad_code') { setCodeError("This phone's family code no longer works. Please type it again."); update((p) => ({ ...p, code: '' })); }
      setSyncState(e.code === 'no_server' ? 'local' : 'error');
    } finally { syncing.current = false; }
  };
  const loadCalendar = async () => {
    const c = stRef.current;
    try {
      const t = todayStr();
      const res = await api(c.code, 'calendar', { from: addDays(t, -120), to: addDays(t, 420), tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
      update((p) => ({ ...p, events: res.events || [], eventsAt: res.fetchedAt, calStatus: res.status }));
    } catch (_) { /* keep cached events */ }
  };
  const scheduleSync = () => { clearTimeout(syncT.current); syncT.current = setTimeout(() => sync(false), 700); };

  useEffect(() => { if (s.code) sync(true); }, [s.code]);
  useEffect(() => {
    const vis = () => { if (document.visibilityState === 'visible') { setToday(todayStr()); sync(false); } };
    const on = () => { setOnline(true); sync(false); };
    const off = () => setOnline(false);
    document.addEventListener('visibilitychange', vis);
    addEventListener('online', on); addEventListener('offline', off);
    const iv = setInterval(() => { if (document.visibilityState === 'visible') sync(false); }, 60000);
    return () => { document.removeEventListener('visibilitychange', vis); removeEventListener('online', on); removeEventListener('offline', off); clearInterval(iv); };
  }, []);

  // ------------------------------------------------ mutations
  const putEntry = (e) => {
    const ent = { ...e, updatedAt: now() };
    update((p) => ({ ...p, entries: { ...p.entries, [ent.id]: ent }, dirty: p.dirty.includes(ent.id) ? p.dirty : [...p.dirty, ent.id] }));
    scheduleSync();
    return ent;
  };
  const putEntries = (list) => {
    const t = now();
    update((p) => {
      const entries = { ...p.entries }; const dirty = [...p.dirty];
      for (const e of list) { entries[e.id] = { ...e, updatedAt: t }; if (!dirty.includes(e.id)) dirty.push(e.id); }
      return { ...p, entries, dirty };
    });
    scheduleSync();
  };
  const setTags = (tags) => { update((p) => ({ ...p, tags, tagsUpdatedAt: now(), tagsDirty: true })); scheduleSync(); };
  const setSetting = (k, v) => { update((p) => ({ ...p, settings: { ...p.settings, [k]: v }, settingsUpdatedAt: now(), settingsDirty: true })); scheduleSync(); };

  // ------------------------------------------------ derived data
  const tagByKey = useMemo(() => { const m = {}; s.tags.forEach((t) => { m[t.key] = t; }); return m; }, [s.tags]);
  const calById = useMemo(() => { const m = {}; (s.calendars || []).forEach((c) => { m[c.id] = c; }); return m; }, [s.calendars]);
  const live = useMemo(() => Object.values(s.entries).filter((e) => !e.deleted), [s.entries]);
  const diary = useMemo(() => live.filter((e) => e.kind !== 'overlay'), [live]);
  const overlays = useMemo(() => { const m = {}; live.filter((e) => e.kind === 'overlay').forEach((o) => { m[o.key] = o; }); return m; }, [live]);

  // calendar events by date (with overlays applied)
  const eventsByDate = useMemo(() => {
    const m = {};
    for (const ev of s.events || []) {
      const cal = calById[ev.cal];
      if (cal && cal.on === false) continue;
      const hide = overlays['hide:' + ev.ext];
      if (hide && hide.hidden) continue;
      const ov = overlays['ev:' + ev.cal + ':' + ev.uid];
      const doneOv = overlays['done:' + ev.ext];
      const item = {
        key: 'c:' + ev.ext, kind: 'cal', ev, date: ev.date, time: ev.time, end: ev.end, allDay: ev.allDay, title: ev.title,
        tag: ov ? ov.tag || '' : '', icon: ov ? ov.icon || '' : '', done: !!(doneOv && doneOv.done), repeat: ev.repeat, src: cal ? cal.name : 'Calendar', calColor: cal ? cal.color : '#2F5FD0'
      };
      (m[ev.date] = m[ev.date] || []).push(item);
    }
    return m;
  }, [s.events, overlays, calById]);

  const dayCache = useMemo(() => new Map(), [diary, eventsByDate]);
  const itemsOn = (d) => {
    if (dayCache.has(d)) return dayCache.get(d);
    const out = [];
    for (const e of diary) {
      if (occursOn(e, d)) out.push({ key: 'd:' + e.id + ':' + d, kind: 'diary', entry: e, date: d, time: e.time || '', allDay: !!e.allDay, title: e.title, icon: e.icon || '', ink: e.ink || '', isPhoto: !!e.isPhoto, tag: e.tag || '', done: (e.doneOn || []).includes(d), repeat: e.repeat || '', src: e.via === 'diary photo' ? 'Our diary, from a photo' : 'Our diary' });
    }
    for (const it of eventsByDate[d] || []) out.push(it);
    out.sort(byTime);
    dayCache.set(d, out);
    return out;
  };
  const dupGroupsOn = (d) => {
    const map = {};
    for (const it of itemsOn(d)) {
      if (!it.time && !it.allDay) continue;
      const k = (it.allDay ? 'all' : it.time) + '|' + normTitle(it.title);
      (map[k] = map[k] || []).push(it);
    }
    return Object.values(map).filter((g) => g.length > 1);
  };
  const colorOf = (it) => { const t = tagByKey[it.tag]; return t ? t.color : (it.kind === 'cal' ? it.calColor : GREY); };

  // merge a group of duplicates: keep a calendar copy if there is one, carry the tag over
  const mergeGroup = (g, batch) => {
    const keep = g.find((x) => x.kind === 'cal') || g[0];
    const tag = g.map((x) => x.tag).find(Boolean) || '';
    for (const x of g) {
      if (x === keep) continue;
      if (x.kind === 'diary') {
        if (x.entry.repeat) continue; // never delete a repeating diary entry by merging
        batch.push({ ...x.entry, deleted: true });
      } else {
        batch.push({ id: uuid(), kind: 'overlay', key: 'hide:' + x.ev.ext, hidden: true });
      }
    }
    if (tag && keep.kind === 'cal' && !keep.tag) {
      const k = 'ev:' + keep.ev.cal + ':' + keep.ev.uid;
      const o = overlays[k];
      batch.push(o ? { ...o, tag } : { id: uuid(), kind: 'overlay', key: k, tag });
    }
  };
  const allDupGroups = () => { const out = []; for (let i = -7; i <= 60; i++) out.push(...dupGroupsOn(addDays(today, i))); return out; };

  // auto-merge
  useEffect(() => {
    if (!s.settings.autoMerge) return;
    const groups = allDupGroups();
    if (!groups.length) return;
    const batch = []; groups.forEach((g) => mergeGroup(g, batch));
    if (batch.length) putEntries(batch);
  }, [s.settings.autoMerge, s.events, diary.length]);

  // ------------------------------------------------ navigation
  const curD = pd(cur), Y = curD.getFullYear(), M = curD.getMonth();
  const step = (dir) => {
    if (view === 'day') return addDays(cur, dir);
    if (view === 'week') return addDays(cur, 7 * dir);
    if (view === 'month') { const n = new Date(Y, M + dir, 1); return ds(new Date(n.getFullYear(), n.getMonth(), Math.min(curD.getDate(), daysIn(n.getFullYear(), n.getMonth())))); }
    return ds(new Date(Y + dir, M, Math.min(curD.getDate(), daysIn(Y + dir, M))));
  };
  const go = (target, dir) => {
    if (view === 'day' && target !== cur) {
      setTurn({ dir, from: cur, to: target, n: Date.now() });
      clearTimeout(turnT.current); turnT.current = setTimeout(() => setTurn(null), 850);
    } else setAnim((a) => a + 1);
    setCur(target); setExpanded(false);
  };
  const openDay = (d, from) => {
    if (view !== 'day') { setView('day'); setAnim((a) => a + 1); setCur(d); }
    else go(d, d >= cur ? 1 : -1);
    setSheet(''); setBackTo(from || null); setExpanded(false);
  };
  const pickView = (v) => { setView(v); setBackTo(null); setAnim((a) => a + 1); };
  const onPointerDown = (e) => { pointer.current = { x: e.clientX, y: e.clientY }; };
  const onPointerUp = (e) => {
    const p = pointer.current; pointer.current = null;
    if (!p || view === 'tags' || sheet) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(step(dx < 0 ? 1 : -1), dx < 0 ? 1 : -1);
  };

  // ------------------------------------------------ actions
  const toggleDone = (it) => {
    if (it.kind === 'diary') {
      const e = it.entry; const list = e.doneOn || [];
      putEntry({ ...e, doneOn: list.includes(it.date) ? list.filter((x) => x !== it.date) : [...list, it.date] });
    } else {
      const k = 'done:' + it.ev.ext; const o = overlays[k];
      putEntry(o ? { ...o, done: !o.done } : { id: uuid(), kind: 'overlay', key: k, done: true });
    }
  };
  const setItemTag = (it, tag) => {
    if (it.kind === 'diary') putEntry({ ...it.entry, tag });
    else {
      const k = 'ev:' + it.ev.cal + ':' + it.ev.uid; const o = overlays[k];
      putEntry(o ? { ...o, tag } : { id: uuid(), kind: 'overlay', key: k, tag });
    }
  };
  const setItemIcon = (it, icon) => {
    if (it.kind === 'diary') putEntry({ ...it.entry, icon });
    else {
      const k = 'ev:' + it.ev.cal + ':' + it.ev.uid; const o = overlays[k];
      putEntry(o ? { ...o, icon } : { id: uuid(), kind: 'overlay', key: k, tag: '', icon });
    }
  };
  const deleteItem = (it) => {
    const before = it.entry;
    putEntry({ ...before, deleted: true });
    setSheet(''); setDetail(null);
    showToast(`Deleted “${before.title}”.`, 'Undo', () => putEntry({ ...before, deleted: false }));
  };

  if (!s.code || (API_URL && s.code === 'local-only')) {
    const keeping = s.code === 'local-only' && Object.keys(s.entries).length > 0;
    return html`<div class="app"><${Welcome} keeping=${keeping} initialError=${codeError} onDone=${(code, hello) => { setCodeError(''); update((p) => joinStore(p, code, hello)); setTimeout(() => sync(true), 50); }} /></div>`;
  }

  // ------------------------------------------------ header
  const dayItems = itemsOn(cur);
  const headTitle = view === 'year' ? 'Year' : view === 'tags' ? 'By tag' : `${MONTHS[M]} ${Y}`;
  const pending = s.dirty.length;
  let syncLine, syncWarn = false;
  if (!API_URL || s.code === 'local-only') { syncLine = 'Saved on this phone'; }
  else if (!online) { syncLine = pending ? `Offline. ${pending} change${pending > 1 ? 's' : ''} will sync later` : 'Offline. Everything is saved'; syncWarn = !!pending; }
  else if (syncState === 'error') { syncLine = "Couldn't sync just now. Your changes are safe"; syncWarn = true; }
  else if (syncState === 'syncing' && pending) syncLine = 'Saving…';
  else syncLine = (s.calendars || []).some((c) => c.on) ? 'Saved and in sync with your calendar' : 'Saved and shared with David';

  const navLabel = (() => {
    if (view === 'day') return longDate(cur);
    if (view === 'week') { const w = weekStart(cur); const e = addDays(w, 6); return `${pd(w).getDate()} ${MONTHS[pd(w).getMonth()].slice(0, 3)} – ${pd(e).getDate()} ${MONTHS[pd(e).getMonth()].slice(0, 3)}`; }
    if (view === 'month') return `${MONTHS[M]} ${Y}`;
    return String(Y);
  })();
  function weekStart(d) { const dow = pd(d).getDay(); return addDays(d, -(s.settings.monStart ? (dow + 6) % 7 : dow)); }
  const unit = view === 'day' ? 'day' : view;

  // ------------------------------------------------ views
  const iconEl = (it) => html`<${Icon} ic=${it.icon || (tagByKey[it.tag] || {}).icon} size=${20} />`;
  const itemTitle = (it, done) => html`<span class="tline">${iconEl(it)}${it.ink ? html`<img class=${'inkimg' + (done ? ' done' : '')} src=${it.ink} alt=${it.title} />` : html`<span class=${'ttl' + (done ? ' done' : '') + (hand ? ' hand' : '')}>${it.title}</span>`}</span>`;

  const DayPage = () => {
    const allDay = dayItems.filter((e) => e.allDay);
    const timed = dayItems.filter((e) => e.time && !e.allDay);
    const notes = dayItems.filter((e) => !e.time && !e.allDay);
    let room = 9;
    const A = expanded ? allDay : allDay.slice(0, 2); room -= A.length;
    const T = expanded ? timed : timed.slice(0, Math.min(6, room)); room -= T.length;
    const N = expanded ? notes : notes.slice(0, Math.max(0, Math.min(4, room - 1)));
    const hidden = dayItems.length - A.length - T.length - N.length;
    const tint = (it) => colorOf(it) + '1C';
    return html`<div class=${'page' + (hand ? ' hand' : '') + (expanded ? ' scroll' : '')}>
      ${A.map((it) => html`<button key=${it.key} class="row allday" onClick=${() => { setDetail(it); setSheet('detail'); }}>
        <div class="tcol ad">All day</div>
        <div class="pill ad" style=${`background:${tint(it)}`}><span class="dot" style=${`background:${colorOf(it)}`}></span>${itemTitle(it)}</div>
      </button>`)}
      ${T.map((it) => {
        const f = fmtTime(it.time); const t = tagByKey[it.tag];
        return html`<button key=${it.key} class="row timed" onClick=${() => { setDetail(it); setSheet('detail'); }}>
          <div class="tcol">${f.t}<small>${f.ap}</small></div>
          <div class="pill" style=${`background:${tint(it)}`}>
            ${itemTitle(it, it.done)}
            <div class="meta">
              ${t && html`<span style=${`display:inline-flex;align-items:center;gap:4px;color:${t.color};font-weight:600`}><span class="dot s7" style=${`background:${t.color}`}></span>${t.name}</span><span aria-hidden="true">·</span>`}
              <span>${it.src}</span>${it.repeat && html`<span aria-hidden="true">·</span><span>${it.repeat}</span>`}
            </div>
          </div>
        </button>`;
      })}
      ${N.length > 0 && html`<div class="notesHead">To-dos and notes</div>`}
      ${N.map((it) => { const t = tagByKey[it.tag]; return html`<div key=${it.key} class="note">
        <button class="tick" aria-label=${(it.done ? 'Mark not done: ' : 'Mark done: ') + it.title} aria-pressed=${it.done ? 'true' : 'false'} onClick=${() => toggleDone(it)}>
          <span class=${'box' + (it.done ? ' on' : '')}>${it.done && Ic.check('#fff', 13)}</span></button>
        <button class="row" style="flex:1;min-width:0;height:44px;padding-left:2px;gap:8px" onClick=${() => { setDetail(it); setSheet('detail'); }}>
          ${iconEl(it)}${it.isPhoto ? html`<img class="picthumb" src=${it.ink} alt="" />` : ''}
          ${it.ink && !it.isPhoto ? html`<img class=${'inkimg' + (it.done ? ' done' : '')} src=${it.ink} alt=${it.title} />` : html`<span class=${'ttl' + (it.done ? ' done' : '') + (hand ? ' hand' : '')} style="font-weight:500">${it.title}</span>`}
          ${t && html`<span style=${`flex-shrink:0;display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:600;color:${t.color}`}><span class="dot s7" style=${`background:${t.color}`}></span>${t.name}</span>`}
        </button></div>`; })}
      ${hidden > 0 && html`<button class="more" onClick=${() => setExpanded(true)}>+ ${hidden} more on this day</button>`}
      ${dayItems.length === 0 && html`<div class="empty"><b>A fresh page</b><span>Tap New entry to add something.</span></div>`}
    </div>`;
  };

  const TurnOverlay = () => {
    if (!turn || view !== 'day') return null;
    const d = turn.dir > 0 ? turn.from : turn.to;
    const list = itemsOn(d).slice(0, 9);
    return html`<div key=${turn.n} aria-hidden="true" class=${'turn ' + (turn.dir > 0 ? 'fwd' : 'back')}>
      <div class="th">${longDate(d)}</div>
      ${list.map((it) => html`<div style="height:46px;display:flex;align-items:center;gap:10px">
        <div style="width:44px;flex-shrink:0;text-align:right;font-size:12px;font-weight:600;color:#45434B">${it.allDay ? 'All day' : it.time ? timeShort(it) : ''}</div>
        <div style=${`flex:1;min-width:0;height:40px;border-radius:10px;background:${colorOf(it)}1C;padding:0 12px;display:flex;align-items:center`}>${itemTitle(it, it.done)}</div>
      </div>`)}
      <div class="shade"></div>
    </div>`;
  };

  const DayView = () => {
    const groups = dupGroupsOn(cur);
    const hasBack = backTo && (backTo !== 'tags' || filters.length > 0);
    return html`
      ${hasBack && html`<div class="banner back">
        <button onClick=${() => { if (backTo === 'search') { setSheet('search'); setBackTo(null); } else { pickView('tags'); } }} style="flex:1;min-width:0;min-height:40px;border:none;background:transparent;padding:0 8px;display:flex;align-items:center;gap:6px;font-size:14px;font-weight:600;color:#1F45A3;text-align:left">
          ${Ic.left('#1F45A3', 16)}<span class="ell">${backTo === 'search' ? `Back to search for “${query.trim()}”` : `Back to ${filters.map((k) => (tagByKey[k] || {}).name || k).join(', ')} results`}</span></button>
        <button onClick=${() => { if (backTo === 'search') setQuery(''); else setFilters([]); setBackTo(null); }} style="height:36px;padding:0 10px;border:1px solid #C9D6F2;border-radius:9px;background:#fff;display:flex;align-items:center;gap:5px;font-size:13px;font-weight:600;color:#1F45A3;flex-shrink:0">
          ${Ic.x('#1F45A3', 12)}${backTo === 'search' ? 'Clear search' : 'Clear tags'}</button>
      </div>`}
      ${groups.length > 0 && html`<div class="banner dup">${Ic.copy}
        <div class="txt">${(() => { const srcs = [...new Set(groups[0].map((x) => x.src))]; return srcs.length > 1 ? `“${groups[0][0].title}” is in both ${srcs.join(' and ')}.` : `“${groups[0][0].title}” is in ${srcs[0]} twice.`; })()}</div>
        <button class="btn-amber" onClick=${() => { const b = []; mergeGroup(groups[0], b); putEntries(b); showToast('Merged. It now shows once.'); }}>Merge</button></div>`}
      <div class="pagewrap">${DayPage()}${TurnOverlay()}</div>`;
  };

  const WeekView = () => {
    const w0 = weekStart(cur);
    return html`<div class="week fade" key=${'w' + anim}>
      ${[0, 1, 2, 3, 4, 5, 6].map((i) => {
        const d = addDays(w0, i), dd = pd(d), items = itemsOn(d);
        return html`<button key=${d} class=${'wrow' + (d === cur ? ' sel' : '')} onClick=${() => openDay(d)}>
          <div style="width:40px;flex-shrink:0;display:flex;flex-direction:column;align-items:center;gap:2px">
            <span class="dow">${WEEKDAYS[dd.getDay()].slice(0, 3)}</span><span class=${'dnum' + (d === today ? ' today' : '')}>${dd.getDate()}</span></div>
          <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:3px">
            ${items.slice(0, 2).map((it) => html`<div class="witem"><span class="dot s7" style=${`background:${colorOf(it)}`}></span><span class="wt">${timeShort(it)}</span>${withIcon(it, tagByKey)}</div>`)}
            ${items.length > 2 && html`<span style="font-size:12px;color:#6A6670;padding-left:14px">+ ${items.length - 2} more</span>`}
            ${items.length === 0 && html`<span style="font-size:13px;color:#8C8893">Nothing planned</span>`}
          </div></button>`;
      })}</div>`;
  };

  const MonthView = () => {
    const first = ds(new Date(Y, M, 1)), fdow = pd(first).getDay();
    const lead = s.settings.monStart ? (fdow + 6) % 7 : fdow, n = daysIn(Y, M);
    const total = Math.ceil((lead + n) / 7) * 7;
    const cells = [];
    for (let i = 0; i < total; i++) cells.push(addDays(first, i - lead));
    const sel = itemsOn(cur);
    return html`<div class="month fade" key=${'m' + anim}>
      <div class="loveCard"><${CoupleSketch} month=${M} />
        <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:4px"><div class="loveHead">A love note for ${MONTHS[M]}</div><div class="quote">${QUOTES[M]}</div></div></div>
      <div class="mgrid">${(s.settings.monStart ? 'MTWTFSS' : 'SMTWTFS').split('').map((l, i) => html`<div key=${i} class="mhead">${l}</div>`)}</div>
      <div class="mgrid">${cells.map((d) => {
        const dd = pd(d), items = itemsOn(d), cols = [...new Set(items.map(colorOf))].slice(0, 3);
        return html`<button key=${d} class=${'mcell' + (d === cur ? ' sel' : '')} aria-label=${longDate(d) + (items.length ? `, ${items.length} entries` : '')} onClick=${() => setCur(d)}>
          <span class=${'mnum' + (d === today ? ' today' : dd.getMonth() !== M ? ' out' : '')}>${dd.getDate()}</span>
          <span class="mdots">${cols.map((c) => html`<span style=${`background:${c}`}></span>`)}</span></button>`;
      })}</div>
      <div class="card selcard">
        <div style="display:flex;align-items:center;justify-content:space-between"><div style="font-size:15px;font-weight:600">${longDate(cur)}</div>
          <button class="sbtn" onClick=${() => openDay(cur)}>Open day</button></div>
        ${sel.slice(0, 3).map((it) => html`<div style="display:flex;align-items:center;gap:8px;font-size:14px;min-width:0"><span class="dot" style=${`background:${colorOf(it)}`}></span><span style="color:#5B5862;width:62px;flex-shrink:0;font-size:13px">${timeText(it)}</span>${withIcon(it, tagByKey)}</div>`)}
        ${sel.length > 3 && html`<div style="font-size:12px;color:#6A6670;padding-left:16px">+ ${sel.length - 3} more</div>`}
        ${sel.length === 0 && html`<div style="font-size:13px;color:#8C8893">Nothing planned.</div>`}
      </div></div>`;
  };

  const YearView = () => html`<div class="year fade noscroll" key=${'y' + anim}>${MONTHS.map((name, mm) => {
    const f = ds(new Date(Y, mm, 1)), fd = pd(f).getDay(), ld = s.settings.monStart ? (fd + 6) % 7 : fd, nd = daysIn(Y, mm);
    const cells = [];
    for (let b = 0; b < ld; b++) cells.push(html`<span></span>`);
    for (let q = 1; q <= nd; q++) {
      const d = addDays(f, q - 1), has = itemsOn(d).some((it) => it.time || it.allDay);
      cells.push(html`<span class=${d === today ? 'today' : has ? 'has' : ''}>${q}</span>`);
    }
    return html`<button key=${mm} class="ymon" aria-label=${name + ' ' + Y} onClick=${() => { setView('month'); setAnim((a) => a + 1); setCur(today.startsWith(`${Y}-${pad(mm + 1)}`) ? today : f); }}>
      <span style=${`font-size:13px;font-weight:700;padding-left:2px;color:${mm === M ? '#B33A24' : '#1F1E24'}`}>${name.slice(0, 3)}</span>
      <span class="ygrid">${cells}</span></button>`;
  })}</div>`;

  const scanItems = (from, to) => { const out = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(...itemsOn(d)); return out; };

  const TagsView = () => {
    const filtered = filters.length > 0;
    let body;
    if (filtered) {
      const range = tagRange === 'past' ? [addDays(today, -365), addDays(today, -1)] : tagRange === 'all' ? [addDays(today, -365), addDays(today, 400)] : [today, addDays(today, 400)];
      let hits = scanItems(range[0], range[1]).filter((it) => filters.includes(it.tag));
      if (tagRange === 'past') hits = hits.reverse();
      const days = [...new Set(hits.map((h) => h.date))];
      const names = filters.map((k) => (tagByKey[k] || {}).name || k).join(' or ');
      body = html`
        <div class="segs" style="grid-template-columns:repeat(3,minmax(0,1fr));margin:0 16px 8px">
          ${[['upcoming', 'Upcoming'], ['past', 'Past'], ['all', 'All dates']].map(([k, l]) => html`<button class=${'seg' + (tagRange === k ? ' on' : '')} aria-pressed=${tagRange === k ? 'true' : 'false'} onClick=${() => setTagRange(k)}>${l}</button>`)}
        </div>
        <div class="scroller fade noscroll" key=${'tf' + anim}>
          <div style="display:flex;align-items:center;gap:8px"><div style="flex:1;font-size:12px;color:#6A6670">${hits.length ? `${hits.length} ${hits.length === 1 ? 'entry' : 'entries'} tagged ${names}${days.length > 40 ? ', showing the first 40 days' : ''}` : ''}</div>
            <button class="sbtn" style="height:32px;font-size:12px;display:flex;align-items:center;gap:5px" onClick=${() => setFilters([])}>${Ic.x('#1F1E24', 11)}Clear tags</button></div>
          ${days.slice(0, 40).map((d) => html`<div class="card" style="border-radius:14px;padding:8px 14px 4px">
            <button onClick=${() => openDay(d, 'tags')} style=${`width:100%;border:none;background:transparent;padding:4px 0;display:flex;align-items:center;justify-content:space-between;font-size:13px;font-weight:700;text-align:left;color:${d === today ? '#B33A24' : '#1F1E24'}`}>
              <span>${d === today ? 'Today, ' : ''}${longDate(d)}${pd(d).getFullYear() !== pd(today).getFullYear() ? ' ' + pd(d).getFullYear() : ''}</span><span style="font-size:12px;font-weight:600;color:#2F5FD0">Open day</span></button>
            ${hits.filter((h) => h.date === d).map((it) => html`<button class="listbtn" onClick=${() => { setDetail(it); setSheet('detail'); }}>
              <span class="dot" style=${`background:${colorOf(it)}`}></span><span style="width:58px;flex-shrink:0;font-size:12px;color:#5B5862">${timeText(it)}</span>
              <span class="ell" style="flex:1;min-width:0;font-size:14px">${withIcon(it, tagByKey)}</span><span style=${`font-size:11px;font-weight:600;color:${colorOf(it)};flex-shrink:0`}>${(tagByKey[it.tag] || {}).name}</span></button>`)}
          </div>`)}
          ${hits.length === 0 && html`<div style="padding:24px 0;text-align:center;font-size:14px;color:#6A6670">Nothing with that tag in this range.</div>`}
        </div>`;
    } else {
      const up = scanItems(today, addDays(today, 400)).filter((it) => it.tag && !it.done);
      body = html`<div class="scroller fade noscroll" key=${'to' + anim}>${s.tags.map((t) => {
        const mine = up.filter((it) => it.tag === t.key);
        return html`<div class="card" style="padding:12px 14px 8px">
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px"><span class="dot" style=${`width:10px;height:10px;border-radius:5px;background:${t.color}`}></span>
            <span style="font-size:15px;font-weight:600;flex:1">${t.name}</span><span style="font-size:12px;color:#6A6670">${mine.length} coming up</span></div>
          ${mine.slice(0, 3).map((it) => html`<button class="listbtn" onClick=${() => openDay(it.date)}>
            <span style="width:78px;flex-shrink:0;font-size:12px;color:#5B5862">${shortDate(it.date)}</span>
            <span class="ell" style="flex:1;min-width:0;font-size:14px">${withIcon(it, tagByKey, it.time ? ', ' + timeText(it) : '')}</span>${Ic.right('#8C8893', 16)}</button>`)}
          ${mine.length === 0 && html`<div style="font-size:13px;color:#8C8893;padding:6px 0 8px">Nothing coming up.</div>`}
        </div>`;
      })}</div>`;
    }
    return html`
      <div style="display:flex;align-items:center;gap:8px;padding:4px 16px 0;flex-shrink:0">
        <div style="flex:1;font-size:13px;color:#45434B">Pick one or more tags to see them across all days.</div>
        <button class="sbtn" style="height:36px;display:flex;align-items:center;gap:6px" onClick=${() => setSheet('tags')}>${Ic.plus('#1F1E24', 14)}Manage tags</button></div>
      <div class="chiprow noscroll" role="group" aria-label="Filter by tag">
        <${Chip} on=${!filters.length} label="All tags" onClick=${() => setFilters([])} />
        ${s.tags.map((t) => { const on = filters.includes(t.key); return html`<${Chip} on=${on} color=${t.color} dot=${t.color} icon=${t.icon} label=${t.name} onClick=${() => setFilters(on ? filters.filter((k) => k !== t.key) : [...filters, t.key])} />`; })}
      </div>${body}`;
  };

  const isLocal = !API_URL || s.code === 'local-only';
  function close() { setSheet(''); setDetail(null); }
  const inkBusy = useRef(new Set());
  const recognizeInk = async (entry, jpegB64) => {
    if (inkBusy.current.has(entry.id)) return;
    const st0 = stRef.current; const local = !API_URL || st0.code === 'local-only';
    if (local ? !st0.claudeKey : !st0.photo) return;
    inkBusy.current.add(entry.id);
    try {
      let b64 = jpegB64;
      if (!b64) b64 = await pngToJpegB64(entry.ink);
      const r = local ? await claudeImageDirect(st0.claudeKey, b64, 'image/jpeg', INK_PROMPT, INK_SCHEMA) : await api(st0.code, 'readInk', { image: b64 });
      const latest = stRef.current.entries[entry.id] || entry;
      if (latest.deleted) return;
      const time = /^\d{2}:\d{2}$/.test(r.time || '') ? r.time : '';
      putEntry({ ...latest, title: (r.text || '').trim() || 'Handwritten note', inkPending: false, inkUnsure: r.unsure || '', time: latest.timeSetByHand ? latest.time : (latest.allDay ? '' : time || latest.time || ''), allDay: latest.allDay || !!r.all_day });
    } catch (_) { /* try again next time the app opens */ } finally { inkBusy.current.delete(entry.id); }
  };
  useEffect(() => { for (const e of diary) if (e.ink && e.inkPending) recognizeInk(e); }, [s.claudeKey, s.photo, diary.length]);
  const pendingCount = s.dirty.length;
  const photoOn = isLocal ? !!s.claudeKey : s.photo;
  const A = { setItemIcon, recognizeInk, photoOn, isLocal, s, hand, cur, today, itemsOn, putEntry, putEntries, setItemTag, deleteItem, close, openDay, setSheet, setFilters, filters, showToast, setTags, tagByKey, diary, query, setQuery, setView, setTagRange, setBackTo, setAnim, allDupGroups, mergeGroup, setSetting, sync, update, colorOf, pendingCount };
  return html`<div class="app">
    <div class="head">
      <div style="flex:1;min-width:0"><h1>${headTitle}</h1>
        <div class=${'sync' + (syncWarn ? ' warn' : '')}>${!syncWarn && Ic.check()}<span>${syncLine}</span></div></div>
      <button class="iconbtn" aria-label="Search" onClick=${() => { setSheet('search'); setBackTo(null); }}>${Ic.search}</button>
      <button class="iconbtn" aria-label="Settings and calendars" onClick=${() => setSheet('settings')}>${Ic.sliders}</button>
    </div>
    <div class="segs" role="group" aria-label="View">
      ${[['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['year', 'Year'], ['tags', 'Tags']].map(([k, l]) => html`<button class=${'seg' + (view === k ? ' on' : '')} aria-pressed=${view === k ? 'true' : 'false'} onClick=${() => pickView(k)}>${l}</button>`)}
    </div>
    ${view !== 'tags' && html`<div class="nav">
      <button class="iconbtn" aria-label=${'Previous ' + unit} onClick=${() => go(step(-1), -1)}>${Ic.left()}</button>
      <div class="mid"><div class="lbl">${navLabel}</div>${cur !== today && html`<button class="todaybtn" onClick=${() => go(today, cur > today ? -1 : 1)}>Today</button>`}</div>
      <button class="iconbtn" aria-label=${'Next ' + unit} onClick=${() => go(step(1), 1)}>${Ic.right()}</button>
    </div>`}
    <div class="body" onPointerDown=${onPointerDown} onPointerUp=${onPointerUp}>
      ${view === 'day' && html`${DayView()}`}
      ${view === 'week' && html`${WeekView()}`}
      ${view === 'month' && html`${MonthView()}`}
      ${view === 'year' && html`${YearView()}`}
      ${view === 'tags' && html`${TagsView()}`}
    </div>
    <div class="bottom">
      <button class="bigbtn" style="flex:1.2" onClick=${() => setSheet('write')}>${Ic.plus()}New entry</button>
      <button class="bigbtn light" style="flex:1" onClick=${() => setSheet('photo')}>${Ic.camera}Diary photo</button>
    </div>
    ${toast && html`<div class="toast" role="status"><span style="flex:1">${toast.msg}</span>${toast.action && html`<button onClick=${() => { toast.action(); setToast(null); }}>${toast.label}</button>`}</div>`}
    ${sheet === 'detail' && detail && html`<${DetailSheet} a=${A} it=${detail} />`}
    ${sheet === 'write' && html`<${WriteSheet} a=${A} />`}
    ${sheet === 'tags' && html`<${TagSheet} a=${A} />`}
    ${sheet === 'search' && html`<${SearchSheet} a=${A} />`}
    ${sheet === 'settings' && html`<${SettingsSheet} a=${A} />`}
    ${sheet === 'addcal' && html`<${AddCalendarSheet} a=${A} />`}
    ${sheet === 'photo' && html`<${PhotoSheet} a=${A} />`}
  </div>`;


}

// ================================================================ sheets (closures over App state)

function DetailSheet({ a, it: itIn }) {
  const { setItemIcon, recognizeInk, photoOn, isLocal, s, hand, cur, today, itemsOn, putEntry, putEntries, setItemTag, deleteItem, close, openDay, setSheet, setFilters, filters, showToast, setTags, tagByKey, diary, query, setQuery, setView, setTagRange, setBackTo, setAnim, allDupGroups, mergeGroup, setSetting, sync, update, colorOf, pendingCount } = a;
  // re-read the live version so tag changes show immediately
  const fresh = itemsOn(itIn.date).find((x) => x.key === itIn.key) || itIn;
  const it = fresh;
  const isDiary = it.kind === 'diary';
  const e = it.entry;
  const [title, setTitle] = useState(it.title);
  const saveTitle = () => { if (isDiary && title.trim() && title.trim() !== e.title) putEntry({ ...e, title: title.trim(), ...(e.ink ? { inkPending: false } : {}) }); };
  return html`<div class="scrim" onClick=${(ev) => ev.target === ev.currentTarget && (saveTitle(), close())}>
    <div class="bsheet sheet" role="dialog" aria-label="Entry details">
      <div style="display:flex;align-items:flex-start;gap:8px">
        <div style="flex:1;min-width:0">
          ${isDiary
            ? e.ink ? html`<div><img class=${'inkbig' + (e.isPhoto ? ' photo' : '')} src=${e.ink} alt=${e.isPhoto ? 'Diary page photo' : 'Handwritten note'} />
                ${e.inkPending && photoOn && html`<div class="hint" style="margin-top:4px">Reading your handwriting…</div>`}
                ${e.inkUnsure && html`<div class="hint" style="margin-top:4px">Not sure about: ${e.inkUnsure}</div>`}
                <label class="label" for="inkwords" style="margin-top:6px">Words for searching</label>
                <input id="inkwords" class="field" value=${/^(Handwritten note|Diary page)$/.test(title) ? '' : title} placeholder="e.g. Dentist" onInput=${(ev) => setTitle(ev.target.value || (e.isPhoto ? 'Diary page' : 'Handwritten note'))} onBlur=${() => { const t = title.trim(); if (t && t !== e.title) putEntry({ ...e, title: t, inkPending: false }); }} /></div>`
            : html`<input aria-label="Title" class=${'field' + (hand ? ' hand' : '')} style="font-weight:700;font-size:20px;border-color:transparent;padding:4px 0" value=${title} onInput=${(ev) => setTitle(ev.target.value)} onBlur=${saveTitle} />`
            : html`<div style=${hand ? 'font-family:var(--hand);font-size:32px;font-weight:700;line-height:1.05' : 'font-size:22px;font-weight:700;line-height:1.2'}>${it.title}</div>`}
          <div style="font-size:14px;color:#5B5862;margin-top:4px">${longDate(it.date)}, ${it.allDay ? 'all day' : it.time ? timeText(it) + (it.end ? ' to ' + timeText({ time: it.end }) : '') : 'to-do'}</div>
        </div>
        <button class="closebtn" aria-label="Close" onClick=${() => { saveTitle(); close(); }}>${Ic.x()}</button>
      </div>
      <div class="label" style="margin-top:6px">Icon</div>
      <${IconPicker} value=${it.icon || ''} onPick=${(ic) => setItemIcon(it, ic)} />
      <div class="label" style="margin-top:6px">Tag</div>
      <div class="chips">${s.tags.map((t) => { const on = it.tag === t.key; return html`<${Chip} on=${on} color=${t.color} dot=${t.color} icon=${t.icon} label=${t.name} onClick=${() => setItemTag(it, on ? '' : t.key)} />`; })}</div>
      <div style="display:flex;flex-direction:column;border-top:1px solid #EFEBE3;margin-top:6px">
        ${isDiary ? html`
          <div class="kv"><span>Day</span><input type="date" value=${e.date} onChange=${(ev) => ev.target.value && (putEntry({ ...e, date: ev.target.value }), setSheet(''), openDay(ev.target.value))} /></div>
          <div class="kv"><span>Time</span><span style="display:flex;gap:8px;align-items:center">
            <input type="time" value=${e.time || ''} onChange=${(ev) => putEntry({ ...e, time: ev.target.value, allDay: false })} />
            ${e.time && html`<button class="linkbtn" style="height:32px;font-size:13px" onClick=${() => putEntry({ ...e, time: '' })}>No time</button>`}</span></div>
          <div class="kv" style="flex-wrap:wrap;padding:8px 0"><span>Repeats</span><span class="chips" style="justify-content:flex-end">${REPEATS.map((r) => html`<${Chip} on=${(e.repeat || 'Never') === r} label=${r} onClick=${() => putEntry({ ...e, repeat: r === 'Never' ? '' : r })} />`)}</span></div>
          <div class="kv"><span>Saved in</span><span style="font-weight:500">${it.src}</span></div>
        ` : html`
          <div class="kv"><span>Calendar</span><span style="font-weight:500">${it.src}</span></div>
          ${it.repeat && html`<div class="kv"><span>Repeats</span><span style="font-weight:500">Yes</span></div>`}
          ${it.ev.location && html`<div class="kv"><span>Where</span><span style="font-weight:500;text-align:right">${it.ev.location}</span></div>`}
          <div class="hint" style="padding-top:10px">This comes from ${it.src}. To change its time or delete it, use that calendar's own app. The tag you pick here stays in the diary.</div>
        `}
      </div>
      <div style="display:flex;gap:10px;margin-top:12px">
        ${isDiary && html`<button onClick=${() => deleteItem(it)} style="flex:1;height:50px;border:1px solid #E3C4BD;border-radius:14px;background:#fff;color:#A32F1E;font-size:15px;font-weight:600">${e.repeat ? 'Delete all repeats' : 'Delete'}</button>`}
        <button class="bigbtn" style="flex:1.4;height:50px" onClick=${() => { saveTitle(); close(); }}>Done</button>
      </div>
    </div></div>`;
}

function WriteSheet({ a }) {
  const { setItemIcon, recognizeInk, photoOn, isLocal, s, hand, cur, today, itemsOn, putEntry, putEntries, setItemTag, deleteItem, close, openDay, setSheet, setFilters, filters, showToast, setTags, tagByKey, diary, query, setQuery, setView, setTagRange, setBackTo, setAnim, allDupGroups, mergeGroup, setSetting, sync, update, colorOf, pendingCount } = a;
  const [draft, setDraft] = useState('');
  const [tag, setTag] = useState('');
  const [repeat, setRepeat] = useState('Never');
  const [allDay, setAllDay] = useState(false);
  const [day, setDay] = useState(cur);
  const [mode, setMode] = useState(s.settings.writeMode || 'type');
  const [strokes, setStrokes] = useState(0);
  const [handTime, setHandTime] = useState('');
  const [label, setLabel] = useState('');
  const [icon, setIcon] = useState('');
  const pad = useRef(null);
  const p = parseDraft(draft);
  const canSave = mode === 'hand' ? strokes > 0 : !!draft.trim();
  const readerOn = isLocal ? !!s.claudeKey : !!s.photo;
  const hint = !draft.trim() ? '' : allDay ? 'Shows across the top of the day as an all-day entry' : p.time ? `Goes on the timeline at ${fmtTime(p.time).t} ${fmtTime(p.time).ap}` : 'No time, so it goes under To-dos and notes';
  const pickMode = (m) => { setMode(m); if (m !== s.settings.writeMode) setSetting('writeMode', m); };
  const save = () => {
    if (!canSave) return;
    if (mode === 'hand') {
      const out = pad.current && pad.current.exportPng(); if (!out) return;
      const words = label.trim();
      const entry = putEntry({ id: uuid(), kind: 'entry', date: day, time: allDay ? '' : handTime, timeSetByHand: !!handTime, allDay, title: words || 'Handwritten note', icon, ink: out.png, inkPending: !words, tag, repeat: repeat === 'Never' ? '' : repeat, doneOn: [], createdAt: now() });
      if (!words) recognizeInk(entry, out.jpegB64);
      close(); setFilters([]);
      if (day !== cur) openDay(day);
      showToast(!words && readerOn ? 'Saved in your handwriting. Reading it now…' : 'Saved in your handwriting.');
      return;
    }
    const entry = { id: uuid(), kind: 'entry', date: day, time: allDay ? '' : p.time, allDay, title: allDay ? draft.trim() : p.title, icon, tag, repeat: repeat === 'Never' ? '' : repeat, doneOn: [], createdAt: now() };
    putEntry(entry);
    close(); setFilters([]);
    if (day !== cur) openDay(day);
    showToast(API_URL && s.code !== 'local-only' ? 'Saved. David will see it too.' : 'Saved on this phone.');
  };
  return html`<div class="scrim" onClick=${(ev) => ev.target === ev.currentTarget && close()}>
    <div class="bsheet sheet" role="dialog" aria-label="New entry">
      <div class="sheetHead"><h2>New entry · ${shortDate(day)}</h2><button class="closebtn" aria-label="Close" onClick=${close}>${Ic.x()}</button></div>
      <div class="segs" style="grid-template-columns:repeat(2,minmax(0,1fr));margin:0">
        <button class=${'seg' + (mode === 'type' ? ' on' : '')} aria-pressed=${mode === 'type' ? 'true' : 'false'} onClick=${() => pickMode('type')}>Type</button>
        <button class=${'seg' + (mode === 'hand' ? ' on' : '')} aria-pressed=${mode === 'hand' ? 'true' : 'false'} onClick=${() => pickMode('hand')}>Write by hand</button>
      </div>
      ${mode === 'hand' ? html`
      <div class="hint">Write with your finger, just like in your diary. It is kept in your handwriting.</div>
      <${InkPad} padRef=${pad} onChange=${setStrokes} />
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:-4px">
        <button class="sbtn" disabled=${!strokes} onClick=${() => pad.current && pad.current.undo()}>Undo</button>
        <button class="sbtn" disabled=${!strokes} onClick=${() => pad.current && pad.current.clear()}>Clear</button>
      </div>
      <label class="label" for="inklabel" style="margin-top:2px">A few words for searching (optional)</label>
      <input id="inklabel" class="field" value=${label} onInput=${(e) => setLabel(e.target.value)} placeholder=${readerOn ? 'Leave empty and it gets read for you' : 'e.g. Dentist'} autocomplete="off" />
      <div class="hint" style="font-size:13px;margin-top:-4px">Tip: tap the microphone on the keyboard and just say it.</div>
      <div class="kv" style="border-top:1px solid #EFEBE3"><span>Time (optional)</span><span style="display:flex;gap:6px;align-items:center"><input type="time" value=${handTime} onChange=${(e) => setHandTime(e.target.value)} />${handTime && html`<button class="linkbtn" style="height:32px;font-size:13px" onClick=${() => setHandTime('')}>Clear</button>`}</span></div>
      ` : html`
      <label for="draft" class="hint">Write it like you would in your diary. Add a time such as “3pm” to put it on the timeline.</label>
      <input id="draft" class=${'field' + (hand ? ' hand' : '')} value=${draft} onInput=${(e) => setDraft(e.target.value)} placeholder="Dentist 3pm" autocomplete="off" onKeyDown=${(e) => e.key === 'Enter' && save()} ref=${(el) => el && !el.dataset.f && (el.dataset.f = 1, setTimeout(() => el.focus(), 300))} />
      <div style="font-size:13px;color:#4F6B3F;min-height:18px">${hint}</div>`}
      <div class="kv" style=${mode === 'hand' ? '' : 'border-top:1px solid #EFEBE3'}><span>Day</span><input type="date" value=${day} onChange=${(e) => e.target.value && setDay(e.target.value)} /></div>
      <div class="kv"><span>All day (birthdays, holidays)</span><${Switch} on=${allDay} label="All day" onToggle=${() => setAllDay(!allDay)} /></div>
      <div class="label" style="margin-top:4px">Icon</div>
      <${IconPicker} value=${icon} onPick=${setIcon} />
      <div class="label" style="margin-top:4px">Tag</div>
      <div class="chips">${s.tags.map((t) => html`<${Chip} on=${tag === t.key} color=${t.color} dot=${t.color} icon=${t.icon} label=${t.name} onClick=${() => setTag(tag === t.key ? '' : t.key)} />`)}</div>
      <div class="label" style="margin-top:4px">Repeat</div>
      <div class="chips">${REPEATS.map((r) => html`<${Chip} on=${repeat === r} label=${r} onClick=${() => setRepeat(r)} />`)}</div>
      <button class="bigbtn" style="margin-top:6px" disabled=${!canSave} onClick=${save}>Save</button>
    </div></div>`;
}

function TagSheet({ a }) {
  const { setItemIcon, recognizeInk, photoOn, isLocal, s, hand, cur, today, itemsOn, putEntry, putEntries, setItemTag, deleteItem, close, openDay, setSheet, setFilters, filters, showToast, setTags, tagByKey, diary, query, setQuery, setView, setTagRange, setBackTo, setAnim, allDupGroups, mergeGroup, setSetting, sync, update, colorOf, pendingCount } = a;
  const [name, setName] = useState('');
  const [color, setColor] = useState('#3F7A3A');
  const [icon, setIcon] = useState('');
  const [iconFor, setIconFor] = useState(null);
  const countFor = (k) => diary.filter((e) => e.tag === k).length;
  const del = (t) => {
    const before = s.tags;
    setTags(s.tags.filter((x) => x.key !== t.key));
    setFilters(filters.filter((k) => k !== t.key));
    showToast(`Deleted the “${t.name}” tag.`, 'Undo', () => setTags(before));
  };
  const create = () => {
    const n = name.trim(); if (!n) return;
    setTags([...s.tags, { key: 't' + uuid().slice(0, 8), name: n, color, icon }]);
    setName(''); setIcon(''); showToast(`New tag “${n}” is ready to use.`);
  };
  return html`<div class="scrim" onClick=${(ev) => ev.target === ev.currentTarget && close()}>
    <div class="bsheet sheet" role="dialog" aria-label="Manage tags">
      <div class="sheetHead"><h2>Manage tags</h2><button class="closebtn" aria-label="Close" onClick=${close}>${Ic.x()}</button></div>
      <div class="noscroll" style="display:flex;flex-direction:column;border:1px solid #EFEBE3;border-radius:14px;overflow-y:auto;max-height:240px">
        ${s.tags.map((t) => html`<div style="min-height:52px;display:flex;align-items:center;gap:10px;padding:0 4px 0 14px;border-bottom:1px solid #F0ECE4">
          <button class="icon small" aria-label=${(t.icon ? 'Change icon for ' : 'Add an icon to ') + t.name} onClick=${() => setIconFor(t.key)} style=${`border-color:${t.color}`}>${t.icon ? html`<${Icon} ic=${t.icon} size=${22} />` : html`<span class="dot" style=${`width:12px;height:12px;border-radius:6px;background:${t.color}`}></span>`}</button>
          <span style="flex:1;min-width:0;display:flex;flex-direction:column"><span style="font-size:15px;font-weight:600">${t.name}</span><span style="font-size:12px;color:#5B5862">${countFor(t.key)} ${countFor(t.key) === 1 ? 'entry' : 'entries'}</span></span>
          <button class="iconbtn" aria-label=${'Delete tag ' + t.name} onClick=${() => del(t)}>${Ic.trash}</button></div>`)}
        ${s.tags.length === 0 && html`<div style="padding:16px 14px;font-size:14px;color:#6A6670">No tags yet. Make one below.</div>`}
      </div>
      <div style="font-size:12px;color:#6A6670">Tap the circle to give a tag an icon. Entries with that tag show it. Deleting a tag keeps the entries. They just lose that tag.</div>
      ${iconFor && html`<${IconLibrary} value=${(tagByKey[iconFor] || {}).icon || ''} onPick=${(ic) => setTags(s.tags.map((x) => x.key === iconFor ? { ...x, icon: ic } : x))} onClose=${() => setIconFor(null)} />`}
      <div style="font-size:16px;font-weight:700;margin-top:4px">New tag</div>
      <label for="tagname" class="hint">Name</label>
      <input id="tagname" class="field" value=${name} onInput=${(e) => setName(e.target.value)} placeholder="Garden" autocomplete="off" />
      <div class="hint">Icon (optional)</div>
      <${IconPicker} value=${icon} onPick=${setIcon} quick=${7} />
      <div class="hint">Colour</div>
      <div style="display:flex;gap:12px;flex-wrap:wrap">${SWATCHES.map(([c, l]) => html`<button aria-label=${l} aria-pressed=${color === c ? 'true' : 'false'} onClick=${() => setColor(c)} style=${`width:44px;height:44px;border-radius:22px;background:${c};border:3px solid ${color === c ? '#1F1E24' : '#fff'};box-shadow:0 0 0 1px #CFC9BE`}></button>`)}</div>
      <button class="bigbtn" disabled=${!name.trim()} onClick=${create}>Create tag</button>
    </div></div>`;
}

function SearchSheet({ a }) {
  const { setItemIcon, recognizeInk, photoOn, isLocal, s, hand, cur, today, itemsOn, putEntry, putEntries, setItemTag, deleteItem, close, openDay, setSheet, setFilters, filters, showToast, setTags, tagByKey, diary, query, setQuery, setView, setTagRange, setBackTo, setAnim, allDupGroups, mergeGroup, setSetting, sync, update, colorOf, pendingCount } = a;
  const q = query.trim().toLowerCase();
  const results = [];
  if (q) {
    const seen = new Set();
    const from = addDays(today, -120), to = addDays(today, 400);
    for (let d = from; d <= to; d = addDays(d, 1)) {
      for (const it of itemsOn(d)) {
        const t = tagByKey[it.tag];
        if (!(it.title.toLowerCase().includes(q) || (t && t.name.toLowerCase().includes(q)))) continue;
        const sk = it.kind === 'diary' ? it.entry.id : 'c' + it.ev.cal + it.ev.uid;
        if (it.repeat && seen.has(sk)) continue; // a repeating entry shows once, at its nearest date
        seen.add(sk); results.push(it);
      }
    }
    results.sort((a, b) => Math.abs(diffDays(today, a.date)) - Math.abs(diffDays(today, b.date)));
  }
  const shown = results.slice(0, 20).sort((a, b) => a.date < b.date ? -1 : 1);
  const tagMatches = s.tags.filter((t) => !q || t.name.toLowerCase().includes(q));
  return html`<div class="full sheet" role="dialog" aria-label="Search">
    <div style="display:flex;align-items:center;gap:8px">
      <div style="flex:1;height:46px;border-radius:12px;background:#fff;border:1px solid #DCD6CB;display:flex;align-items:center;gap:8px;padding:0 12px">
        ${Ic.search}<input aria-label="Search entries" value=${query} onInput=${(e) => setQuery(e.target.value)} placeholder="Search entries and tags" autocomplete="off" style="flex:1;border:none;background:transparent;font-size:16px;min-width:0;outline-offset:6px" ref=${(el) => el && !el.dataset.f && (el.dataset.f = 1, el.focus())} /></div>
      <button class="linkbtn" onClick=${close}>Cancel</button></div>
    ${tagMatches.length > 0 && html`<div class="label">${q ? 'Matching tags' : 'Tags'}</div>
      <div class="chips">${tagMatches.map((t) => html`<button class="chip" style="height:36px;font-weight:600" onClick=${() => { setView('tags'); setFilters([t.key]); setTagRange('upcoming'); setSheet(''); setBackTo(null); setAnim((a) => a + 1); }}>
        <span class="dot" style=${`background:${t.color}`}></span><span>${t.name}</span></button>`)}</div>`}
    <div style="font-size:12px;color:#6A6670">${!q ? 'Try “bill”, a name, or a tag like “Family”.' : results.length ? `${results.length} ${results.length === 1 ? 'match' : 'matches'}${results.length > 20 ? ', showing the 20 nearest to today' : ''}` : 'No matches.'}</div>
    <div class="noscroll card" style="display:flex;flex-direction:column;overflow-y:auto;min-height:0">
      ${shown.map((it) => { const t = tagByKey[it.tag]; return html`<button onClick=${() => openDay(it.date, 'search')} style="min-height:52px;border:none;border-bottom:1px solid #F0ECE4;background:transparent;padding:6px 14px;display:flex;align-items:center;gap:10px;text-align:left">
        <span class="dot" style=${`background:${colorOf(it)}`}></span>
        <span style="flex:1;min-width:0;display:flex;flex-direction:column;gap:2px"><span class="ell" style="font-size:15px;font-weight:500">${withIcon(it, tagByKey)}</span>
          <span style="font-size:12px;color:#5B5862">${shortDate(it.date)} · ${timeText(it)}${t ? html` · <span style=${`color:${t.color};font-weight:600`}>${t.name}</span>` : ''}</span></span></button>`; })}
    </div></div>`;
}

function SettingsSheet({ a }) {
  const { setItemIcon, recognizeInk, photoOn, isLocal, s, hand, cur, today, itemsOn, putEntry, putEntries, setItemTag, deleteItem, close, openDay, setSheet, setFilters, filters, showToast, setTags, tagByKey, diary, query, setQuery, setView, setTagRange, setBackTo, setAnim, allDupGroups, mergeGroup, setSetting, sync, update, colorOf, pendingCount } = a;
  const [showCode, setShowCode] = useState(false);
  const [keyDraft, setKeyDraft] = useState('');
  const restoreRef = useRef(null);
  const backup = async () => {
    const data = { app: 'our-diary', version: 1, savedAt: now(), entries: Object.values(s.entries), tags: s.tags, settings: s.settings };
    const name = `our-diary-backup-${todayStr()}.json`;
    const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
    try {
      const file = new File([blob], name, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: 'Our Diary backup' });
      else { const u = URL.createObjectURL(blob); const a2 = document.createElement('a'); a2.href = u; a2.download = name; a2.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); }
      update((p) => ({ ...p, lastBackup: now() }));
    } catch (_) { /* cancelled */ }
  };
  const restore = async (ev) => {
    const f = ev.target.files && ev.target.files[0]; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (data.app !== 'our-diary' || !Array.isArray(data.entries)) throw new Error('not a backup');
      let added = 0;
      update((p) => {
        const entries = { ...p.entries };
        for (const e of data.entries) { if (!e || !e.id) continue; const mine = entries[e.id]; if (!mine || (e.updatedAt || '') > (mine.updatedAt || '')) { entries[e.id] = e; added++; } }
        const keys = new Set(p.tags.map((t) => t.key));
        const tags = [...p.tags, ...(data.tags || []).filter((t) => t && !keys.has(t.key))];
        return { ...p, entries, tags };
      });
      showToast(added ? `Restored ${added} ${added === 1 ? 'entry' : 'entries'}.` : 'Everything in that backup is already here.');
    } catch (_) { showToast("That file isn't a diary backup."); }
    ev.target.value = '';
  };
  const groups = allDupGroups();
  const local = !API_URL || s.code === 'local-only';
  const calToggle = async (c, patch) => {
    try { const r = await api(s.code, 'updateCalendar', { id: c.id, ...patch }); update((p) => ({ ...p, calendars: r.calendars })); sync(true); }
    catch (e) { showToast(e.message || "Couldn't change that. Try again when online."); }
  };
  const shareLink = location.origin + location.pathname + '#code=' + s.code;
  return html`<div class="full sheet" role="dialog" aria-label="Settings" style="padding-left:0;padding-right:0">
    <div class="sheetHead" style="padding:0 8px 0 20px"><h2 style="font-size:24px">Settings</h2><button class="linkbtn" onClick=${close}>Done</button></div>
    <div class="noscroll" style="flex:1;min-height:0;overflow-y:auto;padding:0 16px 24px;display:flex;flex-direction:column;gap:8px">
      ${!local && html`<div class="label" style="padding:8px 4px 0">Calendars</div>`}
      ${!local && html`<div class="group">
        ${(s.calendars || []).map((c) => { const st2 = (s.calStatus || []).find((x) => x.id === c.id); return html`<div class="grow">
          <span style=${`width:32px;height:32px;border-radius:8px;background:${c.color};color:#fff;font-size:14px;font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0`}>${(c.name || 'C')[0].toUpperCase()}</span>
          <span class="t"><b>${c.name}</b><small>${c.on === false ? 'Hidden' : st2 && !st2.ok ? "Couldn't load: " + st2.error : st2 ? `Showing ${st2.count} events` : 'Connected'}</small></span>
          <${Switch} on=${c.on !== false} label=${'Show ' + c.name} onToggle=${() => calToggle(c, { on: c.on === false })} /></div>`; })}
        ${local ? html`<div class="grow"><span class="t"><b>Not in this version</b><small>This phone-only version can't show your Google calendar.</small></span></div>` : html`
        <button class="grow" style="width:100%;border:none;background:transparent;text-align:left;color:#2F5FD0;font-size:15px;font-weight:500" onClick=${() => setSheet('addcal')}>${Ic.plus('#2F5FD0', 16)} Add a calendar</button>
        <button class="grow" style="width:100%;border:none;background:transparent;text-align:left;justify-content:space-between;color:#2F5FD0;font-size:15px;font-weight:500" onClick=${() => { sync(true); showToast('Checking for changes…'); }}>
          <span>Sync now</span><span style="font-size:12px;color:#5B5862;font-weight:400">${s.lastSync ? 'Last synced ' + new Date(s.lastSync).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''}</span></button>`}
      </div>`}
      ${!local && html`<div style="font-size:12px;color:#6A6670;padding:0 4px;line-height:1.4">Your shared Google calendar shows here alongside the diary. Diary entries are saved and shared with David in this app.</div>`}

      <div class="label" style=${`padding:${local ? 8 : 12}px 4px 0`}>Duplicates</div>
      <div class="group">
        <div class="grow"><span class="t"><b>Merge duplicates automatically</b><small>Same title and time in two places</small></span><${Switch} on=${s.settings.autoMerge} label="Merge duplicates automatically" onToggle=${() => setSetting('autoMerge', !s.settings.autoMerge)} /></div>
        <div class="grow"><span class="t" style="font-size:14px">${groups.length ? `${groups.length} possible duplicate${groups.length > 1 ? 's' : ''} found` : 'No duplicates found'}</span>
          ${groups.length > 0 && html`<button class="btn-amber" onClick=${() => { const b = []; groups.forEach((g) => mergeGroup(g, b)); putEntries(b); showToast(`Merged ${groups.length}.`); }}>Merge all</button>`}</div>
      </div>

      <div class="label" style="padding:12px 4px 0">Tags</div>
      <button class="group grow" style="width:100%;border:none;justify-content:space-between;text-align:left" onClick=${() => setSheet('tags')}><span style="font-size:15px;font-weight:500">Manage tags</span><span style="font-size:12px;color:#5B5862">${s.tags.length} tags</span></button>

      <div class="label" style="padding:12px 4px 0">Look and feel</div>
      <div class="group">
        <div class="grow"><span class="t"><b>Handwriting style</b><small>Entries in a handwritten font on lined paper</small></span><${Switch} on=${hand} label="Handwriting style" onToggle=${() => setSetting('hand', !hand)} /></div>
        <div class="grow"><span class="t"><b>Week starts on Monday</b><small>Used in week, month and year views</small></span><${Switch} on=${s.settings.monStart} label="Week starts on Monday" onToggle=${() => setSetting('monStart', !s.settings.monStart)} /></div>
      </div>

      <div class="label" style="padding:12px 4px 0">Diary photos</div>
      ${isLocal ? html`<div class="group">
        ${s.claudeKey ? html`<div class="grow"><span class="t"><b>Ready</b><small>Claude reads your handwriting. The key is kept only on this phone, and photos are not kept.</small></span>
            <button class="linkbtn" onClick=${() => { update((p) => ({ ...p, claudeKey: '' })); showToast('Claude key removed from this phone.'); }}>Remove key</button></div>`
          : html`<div class="grow" style="flex-direction:column;align-items:stretch;gap:8px;padding:12px 14px">
            <span class="t"><b>Switch on photo reading</b><small>Paste a Claude key (it starts with sk-ant-). It stays on this phone only. Each photo costs a few cents.</small></span>
            <div style="display:flex;gap:8px"><input class="field" style="font-size:14px;padding:9px 12px" type="password" placeholder="sk-ant-…" value=${keyDraft} onInput=${(e) => setKeyDraft(e.target.value)} autocomplete="off" autocapitalize="none" spellcheck="false" aria-label="Claude key" />
              <button class="btn-amber" style="background:#1F1E24" disabled=${!keyDraft.trim().startsWith('sk-ant-')} onClick=${() => { update((p) => ({ ...p, claudeKey: keyDraft.trim() })); setKeyDraft(''); showToast('Photo reading is switched on.'); }}>Save</button></div></div>`}
      </div>
      <div class="label" style="padding:12px 4px 0">Backup</div>
      <div class="group">
        <button class="grow" style="width:100%;border:none;background:transparent;text-align:left" onClick=${backup}><span class="t"><b style="color:#2F5FD0">Save a backup</b><small>Everything in the diary lives on this phone. Save a copy to Files now and then.${s.lastBackup ? ' Last backup ' + shortDate(s.lastBackup.slice(0, 10)) + '.' : ''}</small></span></button>
        <button class="grow" style="width:100%;border:none;background:transparent;text-align:left" onClick=${() => restoreRef.current && restoreRef.current.click()}><span class="t"><b style="color:#2F5FD0">Restore from a backup</b><small>Adds back anything from a backup file. Nothing is lost.</small></span></button>
        <input type="file" accept="application/json,.json" ref=${restoreRef} style="display:none" onChange=${restore} />
      </div>`
      : html`<div class="group"><div class="grow"><span class="t"><b>${s.photo ? 'Ready' : 'Not switched on yet'}</b><small>${s.photo ? 'Your handwriting is read for you. Photos are not kept.' : 'David needs to add the Google (or Claude) key to switch this on.'}</small></span></div></div>`}

      ${!local && html`<div class="label" style="padding:12px 4px 0">Sharing</div>
      <div class="group">
        <div class="grow"><span class="t"><b>Family code</b><small>${showCode ? s.code : '••••••••••'}</small></span><button class="linkbtn" onClick=${() => setShowCode(!showCode)}>${showCode ? 'Hide' : 'Show'}</button></div>
        <div class="grow"><span class="t"><b>Link for another phone</b><small>Opens this diary with the code filled in</small></span>
          <button class="linkbtn" onClick=${async () => { try { if (navigator.share) await navigator.share({ title: 'Our Diary', url: shareLink }); else { await navigator.clipboard.writeText(shareLink); showToast('Link copied.'); } } catch (_) { /* cancelled */ } }}>Share</button></div>
      </div>`}
      <div style="font-size:12px;color:#8C8893;padding:16px 4px 0;text-align:center">${pendingCount && !local ? `${pendingCount} change${pendingCount > 1 ? 's' : ''} waiting to sync` : 'Everything is saved'} · version 1</div>
    </div></div>`;
}

function AddCalendarSheet({ a }) {
  const { setItemIcon, recognizeInk, photoOn, isLocal, s, hand, cur, today, itemsOn, putEntry, putEntries, setItemTag, deleteItem, close, openDay, setSheet, setFilters, filters, showToast, setTags, tagByKey, diary, query, setQuery, setView, setTagRange, setBackTo, setAnim, allDupGroups, mergeGroup, setSetting, sync, update, colorOf, pendingCount } = a;
  const [kind, setKind] = useState('google');
  const [url, setUrl] = useState('');
  const [name, setName] = useState('Shared calendar');
  const pick = (k) => { setKind(k); setErr(''); setName(k === 'google' ? 'Shared calendar' : "Pamela's iPhone calendar"); };
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const add = async () => {
    setBusy(true); setErr('');
    try {
      const r = await api(s.code, 'addCalendar', { url, name, color: kind === 'google' ? '#2F5FD0' : '#C2410C' });
      update((p) => ({ ...p, calendars: r.calendars, eventsAt: null }));
      setSheet('settings'); showToast(`Added “${r.added}”. Loading events…`); sync(true);
    } catch (e) { setErr(e.message || 'That link did not work.'); }
    setBusy(false);
  };
  return html`<div class="scrim" onClick=${(ev) => ev.target === ev.currentTarget && setSheet('settings')}>
    <div class="bsheet sheet" role="dialog" aria-label="Add a calendar">
      <div class="sheetHead"><h2>Add a calendar</h2><button class="closebtn" aria-label="Close" onClick=${() => setSheet('settings')}>${Ic.x()}</button></div>
      <div class="chips" role="group" aria-label="Which calendar">
        <${Chip} on=${kind === 'google'} label="Google calendar" onClick=${() => pick('google')} />
        <${Chip} on=${kind === 'apple'} label="iPhone calendar" onClick=${() => pick('apple')} />
      </div>
      ${kind === 'google'
        ? html`<div class="hint">On a computer, open Google Calendar. Go to Settings, click your shared calendar on the left, scroll to <b>Integrate calendar</b>, and copy the <b>Secret address in iCal format</b>. Paste it here.</div>`
        : html`<div class="hint">On the iPhone, open the <b>Calendar</b> app and tap <b>Calendars</b> at the bottom. Tap the <b>(i)</b> next to the calendar, switch on <b>Public Calendar</b>, then tap <b>Share Link…</b> and <b>Copy</b>. Come back here and paste it.</div>`}
      <label class="label" for="calurl">Calendar link</label>
      <input id="calurl" class="field" style="font-size:14px" value=${url} onInput=${(e) => setUrl(e.target.value)} placeholder=${kind === 'google' ? 'https://calendar.google.com/calendar/ical/…/basic.ics' : 'webcal://p…-caldav.icloud.com/published/2/…'} autocapitalize="none" autocomplete="off" spellcheck="false" />
      <label class="label" for="calname">Name</label>
      <input id="calname" class="field" value=${name} onInput=${(e) => setName(e.target.value)} />
      ${err && html`<div class="err">${err}</div>`}
      <div class="hint" style="font-size:12px">Keep this link private: anyone with it can see the calendar. The diary only reads it; to change those events, use the calendar's own app.</div>
      <button class="bigbtn" disabled=${busy || !url.trim()} onClick=${add}>${busy ? 'Checking the link…' : 'Add calendar'}</button>
    </div></div>`;
}

function PhotoSheet({ a }) {
  const { setItemIcon, recognizeInk, photoOn, isLocal, s, hand, cur, today, itemsOn, putEntry, putEntries, setItemTag, deleteItem, close, openDay, setSheet, setFilters, filters, showToast, setTags, tagByKey, diary, query, setQuery, setView, setTagRange, setBackTo, setAnim, allDupGroups, mergeGroup, setSetting, sync, update, colorOf, pendingCount } = a;
  const [step2, setStep] = useState('pick');
  const [img, setImg] = useState(null);
  const [found, setFound] = useState([]);
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [editing, setEditing] = useState(null);
  const fileRef = useRef(null);
  const [keepDay, setKeepDay] = useState(cur);
  const [picLabel, setPicLabel] = useState('');
  const [rawFile, setRawFile] = useState(null);
  const keepPhoto = async () => {
    try {
      const small = await shrink(rawFile, 1000, 0.7);
      putEntry({ id: uuid(), kind: 'entry', date: keepDay, time: '', allDay: false, title: picLabel.trim() || 'Diary page', ink: small.url, isPhoto: true, inkPending: false, tag: '', repeat: '', doneOn: [], via: 'diary photo', createdAt: now() });
      close(); setFilters([]); openDay(keepDay); showToast('Diary page kept.');
    } catch (_) { setErr("Couldn't keep that photo. Try another one."); }
  };
  const pick = () => fileRef.current && fileRef.current.click();
  const onFile = async (ev) => {
    const f = ev.target.files && ev.target.files[0]; if (!f) return;
    setErr('');
    try { setRawFile(f); setImg(await shrink(f)); setStep('shot'); } catch (_) { setErr("Couldn't open that photo. Try another one."); }
  };
  const read = async () => {
    setStep('reading'); setErr('');
    try {
      const info = { today, weekday: WEEKDAYS[pd(today).getDay()], pageDate: cur, tagNames: s.tags.map((t) => t.name) };
      const r = isLocal ? await readPhotoDirect(s.claudeKey, img.b64, info) : await api(s.code, 'readPhoto', { image: img.b64, mediaType: 'image/jpeg', ...info });
      const list = (r.entries || []).map((e, i) => {
        const tag = (s.tags.find((t) => t.name.toLowerCase() === String(e.tag || '').toLowerCase()) || {}).key || '';
        const date = /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? e.date : cur;
        const unsure = e.unsure || (!e.date ? 'No date found, so it uses the day you were looking at.' : '');
        return { k: i, date, time: /^\d{2}:\d{2}$/.test(e.time) ? e.time : '', allDay: !!e.all_day, title: e.title, tag, unsure, keep: true };
      });
      setFound(list); setNote(r.note || ''); setStep('review');
    } catch (e) { setErr(e.message || 'Something went wrong.'); setStep('shot'); }
  };
  const keepN = found.filter((f) => f.keep).length;
  const save = () => {
    const adds = found.filter((f) => f.keep).map((f) => ({ id: uuid(), kind: 'entry', date: f.date, time: f.allDay ? '' : f.time, allDay: f.allDay, title: f.title, tag: f.tag, repeat: '', doneOn: [], via: 'diary photo', createdAt: now() }));
    if (adds.length) putEntries(adds);
    close(); setFilters([]);
    if (adds.length) { const first = adds.map((a) => a.date).sort()[0]; openDay(first); showToast(`${adds.length} ${adds.length === 1 ? 'entry' : 'entries'} added from your diary photo.`); }
  };
  const upd = (k, patch) => setFound(found.map((x) => x.k === k ? { ...x, ...patch } : x));
  return html`<div class="full sheet" role="dialog" aria-label="Add from a diary photo">
    <div class="sheetHead"><h2 style="font-size:22px">${step2 === 'review' ? `Found ${found.length} ${found.length === 1 ? 'entry' : 'entries'}` : 'Diary photo'}</h2>
      <button class="closebtn" style="background:#E9E5DC" aria-label="Close" onClick=${close}>${Ic.x()}</button></div>
    <input type="file" accept="image/*" ref=${fileRef} onChange=${onFile} style="display:none" />
    ${step2 === 'pick' && html`
      <div class="hint" style="font-size:15px">${photoOn
        ? 'Take a photo of a page in your paper diary, or pick one you already took. The app reads your handwriting and suggests entries. Nothing is saved until you say so.'
        : 'Take a photo of a page in your paper diary, or pick one you already took. It is kept on the day you choose, so the page is always with you.'}</div>
      <div style="flex:1"></div>
      ${err && html`<div class="err">${err}</div>`}
      <button class="bigbtn" onClick=${pick}>Take or choose a photo</button>`}
    ${step2 === 'shot' && html`
      <div class="photoPrev"><img src=${img.url} alt="Your diary page" /></div>
      ${err && html`<div class="err">${err}</div>`}
      ${photoOn ? html`<div style="display:flex;gap:10px"><button class="bigbtn light" style="flex:1" onClick=${pick}>Different photo</button>
        <button class="bigbtn" style="flex:1.4" onClick=${read}>Read my diary page</button></div>` : html`
        <div class="kv"><span>Keep it on</span><input type="date" value=${keepDay} onChange=${(e) => e.target.value && setKeepDay(e.target.value)} /></div>
        <label class="label" for="piclabel">A few words for searching (optional)</label>
        <input id="piclabel" class="field" value=${picLabel} onInput=${(e) => setPicLabel(e.target.value)} placeholder="e.g. Week of the 7th" autocomplete="off" />
        <div style="display:flex;gap:10px"><button class="bigbtn light" style="flex:1" onClick=${pick}>Different photo</button>
        <button class="bigbtn" style="flex:1.4" onClick=${keepPhoto}>Keep this page</button></div>`}`}
    ${step2 === 'reading' && html`<div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px">
        <div class="pulse" style="font-size:20px;font-weight:600;color:#45434B">Reading your handwriting…</div><div style="font-size:14px;color:#6A6670">This takes a few seconds.</div></div>`}
    ${step2 === 'review' && html`
      <div class="hint">${note ? note + ' ' : ''}Tick the ones to keep. Tap Change to fix anything.</div>
      <div class="noscroll" style="display:flex;flex-direction:column;gap:10px;flex:1;min-height:0;overflow-y:auto">
        ${found.length === 0 && html`<div class="hint">No entries found on that page. Try a clearer, closer photo.</div>`}
        ${found.map((f) => { const t = tagByKey[f.tag]; return html`<div>
          <div class=${'found' + (f.keep ? ' keep' : '')}>
            <button aria-pressed=${f.keep ? 'true' : 'false'} aria-label=${(f.keep ? 'Skip ' : 'Keep ') + f.title} onClick=${() => upd(f.k, { keep: !f.keep })} style="border:none;background:transparent;padding:0;width:32px;height:44px;display:flex;align-items:center"><span class=${'box dark' + (f.keep ? ' on' : '')}>${f.keep && Ic.check('#fff', 13)}</span></button>
            <span style="flex:1;min-width:0;display:flex;flex-direction:column;gap:3px">
              <span style="font-size:15px;font-weight:600">${f.title}</span>
              <span style="font-size:12px;color:#45434B">${longDate(f.date)}, ${f.allDay ? 'all day' : f.time ? timeText(f) : 'to-do'}${t ? html` · <span style=${`color:${t.color};font-weight:600`}>${t.name}</span>` : ''}</span>
              ${f.unsure && html`<span style="font-size:12px;color:#8A4B0F;font-weight:600">${f.unsure}</span>`}
            </span>
            <button class="linkbtn" style="font-size:13px;height:36px;padding:0 4px" onClick=${() => setEditing(editing === f.k ? null : f.k)}>${editing === f.k ? 'Close' : 'Change'}</button>
          </div>
          ${editing === f.k && html`<div class="card" style="padding:8px 12px;margin-top:6px;display:flex;flex-direction:column;gap:6px">
            <input class="field" style="font-size:15px;padding:8px 10px" value=${f.title} onInput=${(e) => upd(f.k, { title: e.target.value })} aria-label="Title" />
            <div class="kv"><span>Day</span><input type="date" value=${f.date} onChange=${(e) => e.target.value && upd(f.k, { date: e.target.value })} /></div>
            <div class="kv"><span>Time</span><input type="time" value=${f.time} onChange=${(e) => upd(f.k, { time: e.target.value, allDay: false })} /></div>
            <div class="chips" style="padding:4px 0">${s.tags.map((tg) => html`<${Chip} on=${f.tag === tg.key} color=${tg.color} dot=${tg.color} label=${tg.name} onClick=${() => upd(f.k, { tag: f.tag === tg.key ? '' : tg.key })} />`)}</div>
          </div>`}
        </div>`; })}
      </div>
      <button class="bigbtn" onClick=${save}>${keepN ? `Add ${keepN} ${keepN === 1 ? 'entry' : 'entries'}` : 'Add nothing and close'}</button>`}
  </div>`;
}
// shrink a photo to at most 1800px on the long side, as JPEG
async function shrink(file, max = 1800, q = 0.85) {
  const url = URL.createObjectURL(file);
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const dataUrl = c.toDataURL('image/jpeg', q);
  return { url: dataUrl, b64: dataUrl.split(',')[1] };
}

render(html`<${App} />`, document.getElementById('root'));

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
