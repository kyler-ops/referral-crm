# Referral CRM and route planner for home care

A CRM and a route planner in one app. The CRM tracks which partners send referrals and what happens to them, and the planner uses that to decide who you visit next. It runs on your own computer and answers four questions my billing system and marketing CRM couldn't:

1. **Which referral partners bring in work that lasts?** By person, organization and channel.
2. **Which clients stayed and which dropped off?** And who looks at risk right now.
3. **Which open referrals need a call this week?** Follow-up dates are read out of the notes you already write.
4. **Who should I visit, and in what order?** The schedule follows results, not habit.

I use this in my job, on the business development side of home care recruiting. It's free to use and change.

**[Click through the demo](https://kyler-ops.github.io/referral-crm/)** (read-only, made-up data, nothing to install)

![Overview page with made-up data](docs/images/overview.jpg)

*Every name and number in these screenshots is made up.*

## How the two work together

1. You import referrals into the CRM, and each one is tied to the partner who sent it.
2. You link your route stops to those partners and log your visits.
3. The planner compares the two. Partners who send referrals come up more often, and visits that lead nowhere come up less.
4. When you plan a day, it picks the stops that are due and puts them in driving order.

## Try it

You need [Node.js](https://nodejs.org) 22.9 or newer.

```bash
git clone https://github.com/kyler-ops/referral-crm.git
cd referral-crm
npm install
npm run demo
```

Open http://localhost:3000. The demo builds a fake agency in `.demo-data/` and never touches your real data folder.

## What's in it

| Page | What it tells you |
|---|---|
| **This Week** | Scorecard, follow-ups due, new sources to work, clients to watch |
| **Rankings** | Partners by revenue, conversion, dollars per referral and 90-day trend |
| **Referral Sources** | Every source with its referrals, placements and billing |
| **Prospecting** | New partners to visit, with stages, touches and next steps |
| **Routes** | Who's due for a visit, and a timed driving order for the day |
| **Pipeline** | Open, scheduled, converted and lost referrals, with the reason |
| **Clients / Retention** | Weekly hours per client, start-month cohorts, length of service |
| **Google Reviews** | When to ask each family, and where each ask stands |
| **Data Quality** | Name matches to confirm, unmapped sources, numbers that don't add up |

<details>
<summary>More screenshots</summary>

![Rankings](docs/images/rankings.jpg)
![Routes](docs/images/routes.jpg)
![Retention](docs/images/retention.jpg)
![This Week](docs/images/this-week.jpg)

</details>

## Use it with your own data

**1. Set it up**

```bash
cp .env.example .env.local   # then add your agency name
npm run dev
```

**2. Bring three files**

| File | Format | Columns |
|---|---|---|
| **Client metrics** | .xlsx with a header row | `Id`, `Last Name`, `First Name`, `Total Billing` are required. Also reads `Billed Hours`, `Billing/ Hr`, `Caregiver Fees`, `Client Gross Margin`, `Payer Type` |
| **Shift details** | .xlsx with a header row | `Shift Status`, `Scheduled Start`, `Client Name` are required. Also reads `Actual Start`, `Scheduled End`, `Actual End`, `Caregiver Name` |
| **Referral tracker** | .xlsx, .csv, .tsv or .txt, no header needed | In this order: notes, source, date, name, phone, contact, address, city, flag, hourly |

The first two match the exports from OvertureXL, the system I use. For another system, rename your columns to match or edit [`src/lib/import/parse.ts`](src/lib/import/parse.ts). This project isn't affiliated with or endorsed by OvertureXL.

**3. Import**

Use the **Import** page. It previews every change before saving. Or put the files in `ReferralCRMData/raw` in your user folder and run `npm run import:raw -- --preview`, then again without `--preview`.

**4. Add your partners**

The partners in [`src/lib/domain/sources.ts`](src/lib/domain/sources.ts) are invented examples. Replace them with yours. Anything the app doesn't recognize shows up on **Data Quality**, where you map it once and it stays mapped.

**5. Add your stops**

The **Routes** page starts empty. Add the places you already visit, link each one to its referral source, and set a starting point. See [How routes learn](#how-routes-learn).

You'll probably also want to change:
- **Territory zones and prospect types:** [`src/lib/domain/prospects.ts`](src/lib/domain/prospects.ts)
- **The words that mean a referral is lost:** [`src/lib/domain/notes.ts`](src/lib/domain/notes.ts)
- **What counts as active, at risk or churned:** the Settings page

## How routes learn

You bring the stops. The app works out how often to see them from what happens next:

- **New stops start at every two weeks**, so each one gets a fair shot.
- **A referral moves a stop up.** It goes to the front of the list when the app suggests a day.
- **Four visits with nothing back slows it to monthly.** Ten visits without a single referral takes it off the route, with a nudge to call or email instead.
- **Your real visit times replace the default** once you've timed two visits to a stop.

These are plain rules in [`src/lib/domain/routes.ts`](src/lib/domain/routes.ts), not AI, so you can see why a stop is due and change the numbers. The schedule gets useful once you've logged a few weeks of visits.

When you ask for a day, it picks due stops that sit close together and puts them in driving order. It works around appointments, sees offices first, and holds health facilities until 11:15, after morning meetings. Drive times are estimates from distance, not live traffic.

The page is a simpler version of the setup I use, which is [written up here](docs/route-planner-blueprint.md).

## How I use it

**Start of the week**
1. Export the files and import them, reading the preview first.
2. Clear **Data Quality**. An unmapped source makes a good partner look like they send nothing.
3. Open **This Week** and call the follow-ups that are due.

**Planning visits**
1. Start with who's due. Partners who send referrals get seen often, and ones who never have get a different approach or fewer visits.
2. Put fixed appointments in first and build the day around them.
3. Fill the gaps with a few new sources from **Prospecting** that are close by.

**After each visit**
- Log what happened and the next step the same day.

**When someone needs the numbers**
- `npm run snapshot` makes one offline, read-only HTML file with the overview, sources, routes, clients, retention and pipeline. It contains client details, so treat it like a client file.

## Best practices

- **Rank partners by dollars per referral, not referral count.** It combines conversion, size of case and how long clients stay.
- **Log the visits that go nowhere too.** That's how the schedule learns where to stop spending time.
- **Watch how much depends on one source.** That's why the scorecard counts referrals from outside your top partner.
- **Start each note with a date, newest first.** `10/6 - talked to daughter, reach out 10/14` becomes a follow-up on 10/14.
- **Spell a source the same way every time.** `Agency - Person` works well.
- **Confirm name matches yourself.** The app only links a referral to a client on its own when the match is strong. The rest wait for you.
- **Ask every family for a review, not only the happy ones.** Google doesn't allow picking. The app suggests timing and never guesses at sentiment.
- **Check the "data as of" date** before you quote a number.

## Keeping client data private

- **It's local by default.** The app listens only on your own machine and never sends client data anywhere. Two buttons on the Routes page do use the internet when you press them: **Find on map** sends that business address to the US Census geocoder, and **Open in Google Maps** sends the day's stops to Google. Next.js, the framework underneath, collects anonymous usage stats. Turn that off with `npx next telemetry disable`.
- **Data stays out of the code folder.** It goes in `ReferralCRMData` in your user folder. Set `CRM_DATA_DIR` to move it, but not into OneDrive, Dropbox or iCloud.
- **Before you push a fork, run `npm run pii-scan`.** It checks the project for client names, phone numbers and emails from your own database. It won't catch everything, so read your diff too.
- **Keep client homes out of Routes.** It's for business addresses.
- **Back up the data folder yourself**, and encrypt the backup.
- **`npm run share` has no sign-in.** Anyone on your network can open the app while it runs.
- **This isn't a compliance product.** If HIPAA or state privacy rules apply to you, meeting them is up to you.

<details>
<summary>Hosting it with sign-in (optional)</summary>

The app can run on Postgres with invite-only sign-in. That puts client data on someone else's servers, so decide whether you're allowed to do that first. I run mine locally.

1. Create a Postgres database and apply [`db/postgres-schema.sql`](db/postgres-schema.sql).
2. Set `DATABASE_URL`, `AUTH_REQUIRED=1` and `APP_URL` on your host.
3. Create your first invite: `npm run create-invite -- "Your name"`

</details>

## Commands

| Command | What it does |
|---|---|
| `npm run demo` | Start with made-up data |
| `npm run dev` | Start with your data |
| `npm run import:raw` | Import the newest files from the data folder |
| `npm run snapshot` | Write the offline HTML file |
| `npm run brief` | Weekly summary, with a version that leaves out client names |
| `npm run prospects:import` | Load a researched list of new partners |
| `npm run pii-scan` | Look for client data in the project folder |
| `npm test` | Run the tests, all on made-up data |

## How it's built

Next.js, TypeScript and SQLite, with Tailwind and Recharts. Built with [Claude Code](https://claude.com/claude-code).

| Folder | What's there |
|---|---|
| `src/lib/import/` | Reading the files, previewing and saving |
| `src/lib/domain/` | The rules: dates, notes, name matching, sources, statuses |
| `src/lib/model/` | The numbers every page shares |
| `src/app/` | Pages |
| `scripts/` | The commands above |

An import never overwrites what you've set by hand, such as matches, sources, statuses and notes.

## Limits

- It's built for a computer screen. It opens on a phone, but the layout is cramped.
- It reads exported files. It doesn't connect to your scheduling system.
- The address lookup covers US addresses only. You can paste coordinates for anywhere else.

## Contributing

Issues and pull requests are welcome, especially importers for other scheduling systems. **Never put real client data in an issue, a screenshot or a test.** Use `npm run demo` to reproduce a problem.

## License

[MIT](LICENSE). Use it, change it, sell what you build with it. It comes with no warranty.
