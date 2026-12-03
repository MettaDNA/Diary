// Pamela's Diary backend: one edge function, several actions.
// Auth: every request carries the household's family code in `x-family-code`.
// We store only its SHA-256 hash, so the code itself never sits in the database.

import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import Anthropic from "npm:@anthropic-ai/sdk@1.16.0";
import ICAL from "npm:ical.js@2.2.1";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-family-code, authorization, apikey",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const PHOTO_LIMIT_PER_DAY = 200; // photos and handwritten notes together

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

async function sha256(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function normaliseCode(code: string) {
  return code.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

async function household(req: Request) {
  const raw = req.headers.get("x-family-code") || "";
  const code = normaliseCode(raw);
  if (code.length < 8) return null;
  const { data } = await db.from("households").select("*").eq("code_hash", await sha256(code)).maybeSingle();
  return data;
}

function publicCalendars(cals: any[]) {
  return (cals || []).map((c) => ({ id: c.id, name: c.name, color: c.color, on: c.on !== false }));
}

// ---------- calendar feeds (Google "secret address in iCal format", iCloud public links, etc.)

function webcalToHttps(url: string) {
  return url.trim().replace(/^webcal:\/\//i, "https://");
}

function isAllowedFeed(url: string) {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase();
    // Keep this to well-known calendar hosts so the function can't be used to fetch arbitrary URLs.
    return h === "calendar.google.com" || h.endsWith(".icloud.com") || h === "outlook.office365.com" ||
      h === "outlook.live.com";
  } catch {
    return false;
  }
}

function partsIn(date: Date, tz: string) {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(date)) p[x.type] = x.value;
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

function addDaysStr(d: string, n: number) {
  const t = new Date(d + "T00:00:00Z");
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

function parseFeed(text: string, cal: any, from: string, to: string, tz: string) {
  const out: any[] = [];
  const comp = new ICAL.Component(ICAL.parse(text));
  for (const vtz of comp.getAllSubcomponents("vtimezone")) {
    try { ICAL.TimezoneService.register(vtz); } catch { /* already registered */ }
  }
  const masters = new Map<string, any>();
  const exceptions: any[] = [];
  for (const v of comp.getAllSubcomponents("vevent")) {
    const e = new ICAL.Event(v);
    if (e.isRecurrenceException()) exceptions.push(e);
    else masters.set(e.uid, e);
  }
  for (const ex of exceptions) {
    const m = masters.get(ex.uid);
    if (m) m.relateException(ex);
    else masters.set(ex.uid + "|" + ex.recurrenceId?.toString(), ex);
  }
  // pad the window by a day either side so time zone shifts don't drop events
  const startT = ICAL.Time.fromDateString(addDaysStr(from, -1));
  const endT = ICAL.Time.fromDateString(addDaysStr(to, 1));

  const push = (item: any, s: any, e: any, occKey: string) => {
    const status = (item.component.getFirstPropertyValue("status") || "").toString().toUpperCase();
    if (status === "CANCELLED") return;
    const title = (item.summary || "(No title)").toString().trim();
    const base = {
      ext: `${cal.id}:${item.uid}:${occKey}`,
      uid: item.uid,
      title,
      cal: cal.id,
      repeat: item.isRecurring && item.isRecurring() ? "Repeats" : "",
      location: (item.location || "").toString(),
    };
    if (s.isDate) {
      const first = s.toString().slice(0, 10);
      let last = e ? addDaysStr(e.toString().slice(0, 10), -1) : first;
      if (last < first) last = first;
      let d = first, n = 0;
      while (d <= last && n < 62) {
        if (d >= from && d <= to) out.push({ ...base, ext: base.ext + ":" + d, date: d, time: "", allDay: true });
        d = addDaysStr(d, 1);
        n++;
      }
    } else {
      const p = partsIn(s.toJSDate(), tz);
      if (p.date < from || p.date > to) return;
      let endTime = "";
      if (e) {
        const pe = partsIn(e.toJSDate(), tz);
        if (pe.date === p.date) endTime = pe.time;
      }
      out.push({ ...base, date: p.date, time: p.time, end: endTime, allDay: false });
    }
  };

  for (const ev of masters.values()) {
    try {
      if (ev.isRecurring()) {
        const it = ev.iterator();
        let next, guard = 0;
        while ((next = it.next()) && guard < 20000) {
          guard++;
          if (next.compare(endT) > 0) break;
          const det = ev.getOccurrenceDetails(next);
          if (det.endDate && det.endDate.compare(startT) < 0) continue;
          if (!det.endDate && det.startDate.compare(startT) < 0) continue;
          push(det.item, det.startDate, det.endDate, next.toString());
        }
      } else {
        if (ev.endDate && ev.endDate.compare(startT) < 0) continue;
        if (ev.startDate.compare(endT) > 0) continue;
        push(ev, ev.startDate, ev.endDate, ev.startDate.toString());
      }
    } catch (_err) {
      // skip a malformed event rather than failing the whole calendar
    }
  }
  return out;
}

async function fetchFeed(url: string) {
  const res = await fetch(url, { headers: { "User-Agent": "DiaryApp/1.0" } });
  if (!res.ok) throw new Error(`Calendar link answered ${res.status}`);
  const text = await res.text();
  if (!text.includes("BEGIN:VCALENDAR")) throw new Error("That link isn't a calendar feed");
  return text;
}

// ---------- diary photo reading with Claude

const PHOTO_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["entries", "note"],
  properties: {
    note: { type: "string", description: "One short sentence for Pamela about the page, or empty." },
    entries: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["date", "time", "all_day", "title", "tag", "unsure"],
        properties: {
          date: { type: "string", description: "YYYY-MM-DD, or empty if the date can't be worked out" },
          time: { type: "string", description: "24h HH:MM, or empty if no time is written" },
          all_day: { type: "boolean" },
          title: { type: "string" },
          tag: { type: "string", description: "One of the given tag names, or empty" },
          unsure: { type: "string", description: "Empty if confident; otherwise a short plain note on what is unclear" },
        },
      },
    },
  },
};

async function readPhoto(h: any, body: any) {
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key && !Deno.env.get("GOOGLE_VISION_KEY")) return json({ error: "photo_not_set_up", message: "Photo reading isn't switched on yet." }, 400);

  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count } = await db.from("photo_reads").select("id", { count: "exact", head: true })
    .eq("household_id", h.id).gte("created_at", since);
  if ((count || 0) >= PHOTO_LIMIT_PER_DAY) {
    return json({ error: "limit", message: "That's a lot of photos today. Try again tomorrow." }, 429);
  }
  const image = String(body.image || "");
  const mediaType = ["image/jpeg", "image/png", "image/webp"].includes(body.mediaType) ? body.mediaType : "image/jpeg";
  if (!image || image.length > 7_000_000) return json({ error: "bad_image", message: "That photo didn't come through. Try again." }, 400);

  const today = String(body.today || "").slice(0, 10);
  const weekday = String(body.weekday || "");
  const pageHint = String(body.pageDate || "").slice(0, 10);
  const tagNames: string[] = (h.tags || []).map((t: any) => t.name);

  const { data: log } = await db.from("photo_reads").insert({ household_id: h.id }).select("id").single();

  if (!key) {
    try {
      const text = await googleText(image);
      if (log) await db.from("photo_reads").update({ ok: true }).eq("id", log.id);
      const entries = pageToEntries(text, pageHint || today);
      return json({ entries, note: entries.length ? "Read by Google. Please check the words and days." : "" });
    } catch (err) {
      return json({ error: "read_failed", message: (err as Error).message }, 502);
    }
  }

  const client = new Anthropic({ apiKey: key });
  const prompt = [
    "This is a photo of a page from Pamela's handwritten paper diary.",
    `Today is ${weekday} ${today}.` + (pageHint ? ` She was looking at ${pageHint} in her app when she took it, which is a hint, not a rule.` : ""),
    "Read every entry you can see and return it as structured data.",
    "Rules:",
    "- Work out each entry's date from the page (headings like 'Fri 4th' or 'Monday'), choosing the nearest such date to today, usually upcoming. If a page shows several days, give each entry its own date.",
    "- Only put a time if one is written. Write times as 24-hour HH:MM. 'Lunch' without a time has no time.",
    "- Birthdays, holidays and whole-day things are all_day true with no time.",
    "- Keep titles short and in her words, tidied up (expand obvious abbreviations like 'w/' to 'with').",
    `- Her tags are: ${tagNames.length ? tagNames.join(", ") : "(none)"}. Suggest one only if it clearly fits; otherwise leave tag empty.`,
    "- Never guess silently. If a word, date or time is hard to read, give your best reading and say what's unclear in 'unsure'.",
    "- Skip crossed-out items and doodles.",
  ].join("\n");

  try {
    // deno-lint-ignore no-explicit-any
    const params: any = {
      model: "claude-opus-5-5",
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: { type: "json_schema", schema: PHOTO_SCHEMA } },
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: mediaType, data: image } },
          { type: "text", text: prompt },
        ],
      }],
    };
    const msg = await client.beta.messages.create(params);
    if (msg.stop_reason === "refusal") {
      return json({ error: "refused", message: "Claude couldn't read that photo. Try another one." }, 422);
    }
    const text = msg.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
    const parsed = JSON.parse(text);
    if (log) await db.from("photo_reads").update({ ok: true }).eq("id", log.id);
    return json({ entries: parsed.entries || [], note: parsed.note || "" });
  } catch (err) {
    console.error("photo read failed", err);
    const status = err instanceof Anthropic.APIError ? err.status : 0;
    const message = status === 401
      ? "Photo reading isn't set up correctly (the Claude key was refused)."
      : status === 400 && String(err).includes("credit")
      ? "The Claude account is out of credit."
      : "Something went wrong reading the photo. Please try again.";
    return json({ error: "read_failed", message }, 502);
  }
}


// ---------- Google Cloud Vision (free for the first 1,000 reads a month), used when there is no Claude key

async function googleText(image: string) {
  const key = Deno.env.get("GOOGLE_VISION_KEY");
  if (!key) throw new Error("no_google");
  const res = await fetch("https://vision.googleapis.com/v1/images:annotate?key=" + encodeURIComponent(key), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ requests: [{
      image: { content: image },
      features: [{ type: "DOCUMENT_TEXT_DETECTION" }],
      imageContext: { languageHints: ["en-t-i0-handwrit"] },
    }] }),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || data.responses?.[0]?.error) {
    console.error("vision failed", res.status, JSON.stringify(data).slice(0, 400));
    const msg = String(data.error?.message || data.responses?.[0]?.error?.message || "");
    if (/billing/i.test(msg)) throw new Error("Google needs billing switched on for this project.");
    if (res.status === 400 || res.status === 403) throw new Error("Google didn't accept the key. Check the Google setup.");
    throw new Error("Google couldn't read it just now. Please try again.");
  }
  return String(data.responses?.[0]?.fullTextAnnotation?.text || "");
}

const pad2 = (n: number) => String(n).padStart(2, "0");
// Pull a written time out of a line: "3pm", "10.30am", "at 2", "14:00"
function takeTime(line: string) {
  let time = "";
  let rest = line;
  const m = line.match(/\b(?:at\s+)?(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)\b/i) ||
    line.match(/\b(\d{1,2})[:.](\d{2})\b/) || line.match(/\bat\s+(\d{1,2})\b/i);
  if (m) {
    let h = Number(m[1]);
    const min = m[2] ? Number(m[2]) : 0;
    const ap = (m[3] || "").toLowerCase().replace(/\./g, "");
    if (ap === "pm" && h < 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
    if (!ap && h >= 1 && h <= 6) h += 12; // "at 2" is most likely the afternoon
    if (h < 24 && min < 60) {
      time = pad2(h) + ":" + pad2(min);
      rest = (line.slice(0, m.index) + " " + line.slice((m.index || 0) + m[0].length)).replace(/\s+/g, " ").replace(/^[\s,–—-]+|[\s,–—-]+$/g, "").trim();
    }
  }
  return { time, rest };
}

const WD = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
function dateFromHeading(line: string, pageDate: string) {
  const t = line.trim().toLowerCase().replace(/[.,]/g, "");
  const m = t.match(/^(sun|mon|tue|wed|thu|fri|sat)[a-z]*(?:\s+(\d{1,2})(?:st|nd|rd|th)?)?(?:\s+[a-z]+)?$/) || t.match(/^()(\d{1,2})(?:st|nd|rd|th)(?:\s+[a-z]+)?$/);
  if (!m) return "";
  const base = new Date(pageDate + "T12:00:00Z");
  if (m[2]) {
    const dom = Number(m[2]);
    let best = "", bestDiff = 1e9;
    for (const off of [-1, 0, 1]) {
      const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + off, dom, 12));
      if (d.getUTCDate() !== dom) continue;
      const diff = Math.abs(d.getTime() - base.getTime());
      if (diff < bestDiff) { bestDiff = diff; best = d.toISOString().slice(0, 10); }
    }
    return best;
  }
  const want = WD.indexOf(m[1]);
  const monday = new Date(base); monday.setUTCDate(base.getUTCDate() - ((base.getUTCDay() + 6) % 7));
  const d = new Date(monday); d.setUTCDate(monday.getUTCDate() + ((want + 6) % 7));
  return d.toISOString().slice(0, 10);
}

function pageToEntries(text: string, pageDate: string) {
  const entries: any[] = [];
  let date = "";
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line.length < 2) continue;
    const head = dateFromHeading(line, pageDate);
    if (head) { date = head; continue; }
    const { time, rest } = takeTime(line);
    if (!rest || rest.length < 2) continue;
    entries.push({ date: date || pageDate, time, all_day: false, title: rest, tag: "", unsure: date ? "" : "No date found, so it uses the day you were looking at." });
  }
  return entries.slice(0, 40);
}

// ---------- handwritten notes (written with a finger in the app)

const INK_SCHEMA = {
  type: "object", additionalProperties: false, required: ["text", "time", "all_day", "unsure"],
  properties: { text: { type: "string" }, time: { type: "string" }, all_day: { type: "boolean" }, unsure: { type: "string" } },
};
const INK_PROMPT = [
  "This is a short diary entry Pamela wrote with her finger on her phone.",
  "Read the handwriting. Put the words in text, tidied up but in her words, without any time in it.",
  "If she wrote a time (like '3pm', '10.30', 'at 2'), put it in time as 24-hour HH:MM; afternoon is likely for 1 to 6 without am/pm. Otherwise leave time empty.",
  "Set all_day true only for birthdays, holidays or whole-day things.",
  "If any word is hard to read, give your best reading and say what's unclear in unsure; otherwise leave unsure empty.",
].join("\n");

async function readInk(h: any, body: any) {
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key && !Deno.env.get("GOOGLE_VISION_KEY")) return json({ error: "photo_not_set_up", message: "Handwriting reading isn't switched on yet." }, 400);
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count } = await db.from("photo_reads").select("id", { count: "exact", head: true })
    .eq("household_id", h.id).gte("created_at", since);
  if ((count || 0) >= PHOTO_LIMIT_PER_DAY) return json({ error: "limit", message: "That's a lot for today. Try again tomorrow." }, 429);
  const image = String(body.image || "");
  if (!image || image.length > 3_000_000) return json({ error: "bad_image", message: "That note didn't come through." }, 400);
  const { data: log } = await db.from("photo_reads").insert({ household_id: h.id }).select("id").single();
  if (!key) {
    try {
      const text = (await googleText(image)).replace(/\s+/g, " ").trim();
      if (log) await db.from("photo_reads").update({ ok: true }).eq("id", log.id);
      const { time, rest } = takeTime(text);
      return json({ text: rest || text, time, all_day: false, unsure: "" });
    } catch (err) {
      return json({ error: "read_failed", message: (err as Error).message }, 502);
    }
  }
  try {
    const client = new Anthropic({ apiKey: key });
    // deno-lint-ignore no-explicit-any
    const params: any = {
      model: "claude-opus-5-5", max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      output_config: { effort: "low", format: { type: "json_schema", schema: INK_SCHEMA } },
      messages: [{ role: "user", content: [
        { type: "image", source: { type: "base64", media_type: "image/jpeg", data: image } },
        { type: "text", text: INK_PROMPT },
      ] }],
    };
    const msg = await client.beta.messages.create(params);
    if (msg.stop_reason === "refusal") return json({ error: "refused", message: "Claude couldn't read that note." }, 422);
    const text = msg.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
    const r = JSON.parse(text);
    if (log) await db.from("photo_reads").update({ ok: true }).eq("id", log.id);
    return json(r);
  } catch (err) {
    console.error("ink read failed", err);
    return json({ error: "read_failed", message: "Couldn't read the note just now." }, 502);
  }
}

// ---------- main handler

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);

  let body: any = {};
  try { body = await req.json(); } catch { return json({ error: "bad_json" }, 400); }

  const h = await household(req);
  if (!h) {
    await new Promise((r) => setTimeout(r, 600)); // slow down guessing
    return json({ error: "bad_code", message: "That family code doesn't match." }, 401);
  }

  const action = body.action;

  if (action === "hello") {
    return json({
      name: h.name, tags: h.tags, tagsUpdatedAt: h.tags_updated_at,
      settings: h.settings, settingsUpdatedAt: h.settings_updated_at,
      calendars: publicCalendars(h.calendars),
      photo: !!(Deno.env.get("ANTHROPIC_API_KEY") || Deno.env.get("GOOGLE_VISION_KEY")),
    });
  }

  if (action === "sync") {
    // 1. apply the client's changes (last edit wins, by the edit's own timestamp)
    const incoming: any[] = Array.isArray(body.entries) ? body.entries.slice(0, 2000) : [];
    if (incoming.length) {
      const ids = incoming.map((e) => e.id).filter((x) => typeof x === "string");
      const { data: existing } = await db.from("entries").select("id, updated_at").eq("household_id", h.id).in("id", ids);
      const known = new Map((existing || []).map((r: any) => [r.id, r.updated_at]));
      const rows = incoming
        .filter((e) => typeof e.id === "string" && /^[0-9a-f-]{36}$/i.test(e.id) && e.updatedAt)
        .filter((e) => !known.has(e.id) || new Date(e.updatedAt) > new Date(known.get(e.id)))
        .map((e) => ({
          id: e.id, household_id: h.id, data: e, updated_at: e.updatedAt, deleted: !!e.deleted,
          server_updated_at: new Date().toISOString(),
        }));
      if (rows.length) {
        const { error } = await db.from("entries").upsert(rows);
        if (error) return json({ error: "save_failed", message: error.message }, 500);
      }
    }
    const patch: any = {};
    if (Array.isArray(body.tags) && body.tagsUpdatedAt && new Date(body.tagsUpdatedAt) > new Date(h.tags_updated_at)) {
      patch.tags = body.tags.slice(0, 50);
      patch.tags_updated_at = body.tagsUpdatedAt;
    }
    if (body.settings && body.settingsUpdatedAt && new Date(body.settingsUpdatedAt) > new Date(h.settings_updated_at)) {
      patch.settings = body.settings;
      patch.settings_updated_at = body.settingsUpdatedAt;
    }
    if (Object.keys(patch).length) await db.from("households").update(patch).eq("id", h.id);
    const fresh = Object.keys(patch).length
      ? (await db.from("households").select("*").eq("id", h.id).single()).data
      : h;

    // 2. send back everything changed since the client's cursor
    let q = db.from("entries").select("data, server_updated_at").eq("household_id", h.id)
      .order("server_updated_at", { ascending: true }).limit(5000);
    if (body.since) q = q.gt("server_updated_at", body.since);
    const { data: changed, error } = await q;
    if (error) return json({ error: "load_failed", message: error.message }, 500);
    const cursor = changed && changed.length ? changed[changed.length - 1].server_updated_at : body.since || null;
    return json({
      entries: (changed || []).map((r: any) => r.data),
      cursor,
      tags: fresh.tags, tagsUpdatedAt: fresh.tags_updated_at,
      settings: fresh.settings, settingsUpdatedAt: fresh.settings_updated_at,
      calendars: publicCalendars(fresh.calendars),
      photo: !!(Deno.env.get("ANTHROPIC_API_KEY") || Deno.env.get("GOOGLE_VISION_KEY")),
    });
  }

  if (action === "calendar") {
    const tz = typeof body.tz === "string" && body.tz.length < 64 ? body.tz : "UTC";
    const from = String(body.from || "").slice(0, 10);
    const to = String(body.to || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return json({ error: "range" }, 400);
    const cals = (h.calendars || []).filter((c: any) => c.on !== false);
    const results = await Promise.all(cals.map(async (c: any) => {
      try {
        return { id: c.id, ok: true, events: parseFeed(await fetchFeed(c.url), c, from, to, tz) };
      } catch (err) {
        return { id: c.id, ok: false, error: String((err as Error).message || err), events: [] };
      }
    }));
    return json({
      events: results.flatMap((r) => r.events),
      status: results.map((r) => ({ id: r.id, ok: r.ok, error: r.ok ? undefined : r.error, count: r.events.length })),
      fetchedAt: new Date().toISOString(),
    });
  }

  if (action === "addCalendar") {
    const url = webcalToHttps(String(body.url || ""));
    if (!isAllowedFeed(url)) {
      return json({ error: "bad_link", message: "That doesn't look like a Google or iCloud calendar link." }, 400);
    }
    try {
      const text = await fetchFeed(url);
      const comp = new ICAL.Component(ICAL.parse(text));
      const feedName = (comp.getFirstPropertyValue("x-wr-calname") || "").toString();
      const cal = {
        id: crypto.randomUUID().slice(0, 8),
        url,
        name: String(body.name || feedName || "Calendar").slice(0, 40),
        color: /^#[0-9a-f]{6}$/i.test(body.color || "") ? body.color : "#2F5FD0",
        on: true,
      };
      const calendars = [...(h.calendars || []), cal];
      await db.from("households").update({ calendars }).eq("id", h.id);
      return json({ calendars: publicCalendars(calendars), added: cal.name });
    } catch (err) {
      return json({ error: "bad_link", message: "Couldn't read that calendar link: " + (err as Error).message }, 400);
    }
  }

  if (action === "updateCalendar") {
    const calendars = (h.calendars || [])
      .map((c: any) => c.id === body.id ? { ...c, on: body.on ?? c.on, name: body.name ? String(body.name).slice(0, 40) : c.name } : c)
      .filter((c: any) => !(c.id === body.id && body.remove));
    await db.from("households").update({ calendars }).eq("id", h.id);
    return json({ calendars: publicCalendars(calendars) });
  }

  if (action === "readPhoto") return await readPhoto(h, body);
  if (action === "readInk") return await readInk(h, body);

  return json({ error: "unknown_action" }, 400);
});
