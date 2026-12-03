# Our Diary

A diary-style calendar for Pamela (iPhone) and David (Android). It installs from a link
onto the home screen, saves entries and shares them between both phones, shows the
shared Google calendar, and turns photos of the paper diary into entries using Claude.

## How it runs now

Phone-only: `config.js` has no backend address, so everything is saved on the phone
(browser storage of the home-screen app). Settings has Save a backup / Restore.
Diary-photo reading works if a Claude key is pasted into Settings; the phone then calls
the Claude API directly and the key never leaves that phone.

The `supabase/` folder is an optional backend (sharing with David, Google Calendar,
photo reading without a key on the phone). It is not deployed.

## Pieces

- The app itself sits at the top of this repository (index.html, app.js, …). Plain files, no build step, published with GitHub Pages (Preact + htm are vendored in `vendor`).
  `config.js` holds the backend address.
- `supabase/migrations/`: database tables. Row level security is on with no policies,
  so nothing is readable through the public API.
- `supabase/functions/diary/`: the one backend function. Every call carries the family code;
  only a SHA-256 hash of it is stored.

## Setting up a household

```sql
insert into households (name, code_hash)
values ('Pamela and David', encode(sha256('rose-maple-tide-42'::bytea), 'hex'));
```

The app normalises a typed code to lower case with dashes, so "Rose Maple Tide 42" works too.

## Secrets (edge function)

- `ANTHROPIC_API_KEY`: switches on diary-photo reading. Photos are sent to Claude and not stored.

## Calendar

In the app: Settings > Add a calendar, then paste the Google calendar's
"Secret address in iCal format". The calendar is read-only in the app.
