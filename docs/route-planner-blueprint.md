# Field Routes + Cadence Tracker: Blueprint

> This describes the fuller setup the app's **Routes** page is based on. The page covers the scoring, day planning and visit log. The scripts, HubSpot sync and phone page described here are not included in this repo.

A reusable recipe for a weekly field-visit planner. It decides **who to visit and how often**, based on results rather than habit. It builds a **timed, drivable route for each day**, and publishes everything to **one phone-friendly page**. The page remembers which stops are done.

Built for a home care agency's referral marketing in late 2026. Everything below is generic. The "Swap for your project" notes say what to change.

---

## 1. The loop

```
 Outcomes (CRM)  ─┐
 Touches (HubSpot)├─► cadence.py ─► cadence.json ─► stops.py ─► geocode.py ─► solve.py ─► build_seed.py ─► seed/*.json ─► publish to page DB
 Signals (recaps) ─┘   (tier per account)          (day plans)  (lat/lon)     (order+times)  (page docs)                    (phone page)
        ▲                                                                                                                      │
        └──────────────────── field recap (what happened at each stop) ◄───────────────────────────────────────────────────────┘
```

Each week:
1. Refresh the inputs.
2. Re-score the accounts.
3. Build the days.
4. Solve the routes.
5. Publish.

After each field day, the recap becomes new signals, so next week's tiers reflect what happened.

---

## 2. Files

| File | What it holds | Swap for your project |
|---|---|---|
| `config/route-accounts.json` | One entry per account. Fields: `stop` (display name), `aliases`, `hubspot` (CRM company ids), `orgs` (outcome-source names), and flags `off`, `strategic`, `reset`, `noVisit`, `note`. Plus a `signals` list (`stop`, `day`, `kind`, `note`). | Your accounts, CRM ids and flags |
| `config/hubspot-activity.json` | Snapshot of touch counts per company: `{id, name, city, visits, last}`. From HubSpot, use the `num_contacted_notes` and `notes_last_contacted` properties. | Any activity log: CRM, spreadsheet, calendar |
| `crm.db` (SQLite) | Outcomes (referrals) mapped to orgs through `source_aliases`. Read **aggregate only**. | Your outcome table: sales, signups, bookings |
| `routes/cadence.py` | Scores each account into a tier, then writes `cadence.json` | Thresholds and tier names |
| `routes/stops.py` | Day plans: date, start time, desk tasks, stops. Helpers `P()`, `NEW()`, `CLIENT()`, `routable()`. | Your days and stops |
| `routes/geo.json` | Geocode cache (address → lon/lat) | Nothing |
| `routes/geocode.py` | US Census geocoder (free, no key). Caches results and prints misses. | Another geocoder outside the US |
| `routes/solve.py` | Orders stops and assigns arrival times (OSRM drive-time matrix plus local search) | Timing rules |
| `routes/build_seed.py` | Turns solved days into page documents. Builds Google Maps links and scrubs wording. | Field names |
| `routes/seed/day-*.json` | What gets published, one document per weekday | Nothing |

---

## 3. Cadence scoring (`cadence.py`)

The rule: **visit frequency follows results, not habit.** Each account gets exactly one tier, checked in this order.

| Tier | Rule | Cadence | Route priority |
|---|---|---|---|
| Off | Declined, or not a fit (`off` flag) | None | Never routed |
| Reset | Contact changed (`reset` date, no touch since) | Once | Must |
| Anchor | 3+ outcomes in 6 months, or 1 in the last 45 days | Weekly | Must |
| Producer | Any outcome in 6 months | Every 2 weeks | Should |
| Develop | Strategic account with under 10 touches | Every 2 weeks | Should |
| Prove | Under 4 touches | Every 2 weeks | Should |
| Dormant | 10+ touches, never an outcome, no live lead | Quarterly, phone or email only | Off routes |
| Stalled | Everything else | Monthly | If time; change the pitch |

Modifiers:
- `noVisit` keeps the tier but never routes the account. Use it for "no drop-ins" sites.
- A **live lead** (a `lead` signal in the last 30 days) keeps an account out of Dormant.
- **Signals** count only if dated after the outcome data's as-of date, so nothing is counted twice.
- Rows the outcome source flags as **re-dated or removed** are excluded.

Skeleton:

```python
for a in accounts:
    outs   = outcome_dates(a['orgs']) + [s['day'] for s in signals(a, 'referral') if s['day'] > outcomes_asof]
    r6     = [d for d in outs if days_ago(d) <= 182]
    visits = max(sum(hs[i]['visits'] for i in a['hubspot']), len(local_touches(a)))
    lead   = any(days_ago(s['day']) <= 30 for s in signals(a, 'lead'))
    tier = ('Off' if a.get('off') else 'Reset' if reset_pending(a) else
            'Anchor' if len(r6) >= 3 or (outs and days_ago(max(outs)) <= 45) else
            'Producer' if r6 else 'Develop' if a.get('strategic') and visits < 10 else
            'Prove' if visits < 4 else 'Dormant' if visits >= 10 and not outs and not lead else 'Stalled')
```

Why these thresholds: accounts that were going to refer usually did it within the first few visits, and accounts that had seen many visits with no referral rarely turned. Check that against your own history before reusing the numbers.

---

## 4. Day plans (`stops.py`)

```python
HOME = {'addr': 'Town Square, Yourtown, ST 00000'}   # a public proxy, never a home address
def P(key, **over)   # pull a known stop from the pool, override fields, apply its tier
def NEW(**kw)        # a new stop: name, addr, phone, cat ('hc' | 'office' | 'any'), pri, dwell, why, points, ask
def CLIENT(name, addr, fixed, dwell, why)  # fixed-time meeting
def routable(stops)  # drops Dormant/Off unless keep=True

DAYS = {"Tue": {"date": "...", "title": "...", "start": "08:30", "lunch_after": "12:30",
                "desk": [("Must", "task", "detail"), ...],
                "stops": [P("Account A"), NEW(...), CLIENT(...)],
                "force": ["names that must stay on the route"]}}
```

Every stop carries the field kit the rep reads in the car:
- `why`: the tier and history, for example "Anchor: 6 visits, 8 referrals"
- `points`: 1 or 2 talking points
- `ask`: the one question to ask
- `phone`, `cadence`, `last`: contact number, cadence and last visit

---

## 5. Routing (`solve.py`)

- **Drive times:** OSRM public table API (`router.project-osrm.org/table/v1/driving/...`). Add 15% for traffic and 3 minutes for parking per stop.
- **Timing rules** (adjust to yours):
  - Healthcare stops no earlier than 11:15. Their morning meetings run until then.
  - Offices before 11:15.
  - A 40-minute lunch once the clock passes `lunch_after`.
  - Fixed meetings are hard constraints.
- **Cost function:** drive minutes, plus 100 × minutes late to a fixed meeting, plus 0.4 × wait, plus 0.25 × office-late minutes, plus 2 × minutes past 5:00 pm.
- **Search:**
  1. 200 random starts, each improved by 2-opt and relocate until nothing improves.
  2. Keep the best.
  3. Insert "If time" stops wherever they cost least.
  4. Drop any non-forced stop that pushes the day past the end time.
- **Output:** `solved.json` with arrival time, drive minutes and miles per stop, and home time.

---

## 6. Page documents (`build_seed.py`)

One document per weekday, in collection `days`, doc id `Tue`/`Wed`/... The format is shown below.

```json
{"day": "Tue", "date": "2026-11-10", "title": "...", "leave": "08:30", "home": "16:45", "miles": 61,
 "desk":  [{"pri": "Must", "task": "...", "detail": "..."}],
 "stops": [{"id": "11-10-01-slug", "n": 1, "time": "9:05", "drive": 18, "name": "...", "kind": "visit|meeting|lunch",
            "pri": "Must|Should|If time", "label": "Re-visit|New|Fixed", "cadence": "Weekly", "last": "11/3",
            "addr": "...", "phone": "...", "why": "...", "points": ["..."], "ask": "...", "nav": "maps link"}],
 "legs":  [{"label": "Stops 1–4", "url": "Google Maps dir link with up to 3 waypoints"}]}
```

- **Legs** are chunks of 4 stops, because phone Google Maps drops extra waypoints.
- **Scrub step:** wording rules (we replace "patient(s)") and privacy rules (client stops show the town only, never a street address).

---

## 7. The page

One HTML page published as a private Artifact with the **db** and **user** capabilities.

| Collection | Written by | Contents |
|---|---|---|
| `days` | Me, from seed files | One document per weekday (above) |
| `boards` | Me | `cadence` (account, cadence, last, due, state), `targets` (new prospects by area), `meta` (week label) |
| `status` | The page | Per-stop done, skipped or note, keyed by stop id. Survives republishes and syncs across devices. |

Tabs:
- **Route:** day picker, desk tasks, timed stop cards with Navigate buttons and Maps legs
- **Cadence:** overdue, due this week, or OK
- **Targets:** new prospects to work in
- **Recap:** the day's outcomes, ready to paste back
- **Report**

The page subscribes live with `db.collection('days').onSnapshot(...)`.

**Publishing a week:** read each `days/*` document's version, then write with `if_version` (a batch write is fine). A version-pinned write never overwrites edits made on the phone.

---

## 8. Weekly runbook

1. Refresh the touch snapshot. We pull HubSpot companies with `num_contacted_notes > 0` into `hubspot-activity.json`.
2. Import new outcomes, then map any new sources to orgs. Unmapped sources silently drop out of the tiers.
3. Add last week's recap signals (`referral`, `lead`, `no-need`) to `route-accounts.json`.
4. Run `python -I cadence.py` and check the tier changes.
5. Write this week's `DAYS` in `stops.py`, starting from the calendar's fixed meetings.
6. Run `python -I geocode.py`, then `python solve.py Tue Wed Thu Fri`, then `python build_seed.py`.
7. Run the privacy scrub, then publish with version-pinned writes.

---

## 9. Adapting it

- **Different outcome:** swap "referrals" for your conversion event. Keep the tier logic and re-tune the thresholds on your own history.
- **No CRM:** a spreadsheet of `account, date, type` gives you both touches and outcomes.
- **Different hours:** change `HC_EARLIEST`, `OFFICE_BY`, `LUNCH_MIN`, the end-of-day penalty and the dwell times.
- **Non-driving:** replace OSRM with a walking or transit profile, or a fixed minutes-per-stop matrix.
- **Team use:** the `status` collection is already shared. Add an `owner` field per stop to split a day between reps.

## 10. Lessons learned

- Unmapped outcome sources make producers look like non-producers. Map every new source before scoring.
- Re-dated rows in the outcome data create duplicates. Exclude anything the import flags as missing from the latest file.
- Calendar changes break days. Build from fixed meetings outward, and re-solve when the calendar changes.
- Keep personal data out of the published page: town-level client stops, business contacts only, a public home proxy.
- Python's `-I` flag ignores `PYTHONIOENCODING`, so call `sys.stdout.reconfigure(encoding='utf-8')` in any script that prints Unicode.
