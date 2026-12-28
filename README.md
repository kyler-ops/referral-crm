# Referral CRM for home care

A CRM that runs on your own computer and answers three questions my billing system and marketing CRM couldn't:

1. **Which referral partners bring in work that lasts?** By person, organization and channel.
2. **Which clients stayed and which dropped off?** And who looks at risk right now.
3. **Which open referrals need a call this week?** Follow-up dates are read out of the notes you already write.

I co-own a home care business and do the business development. I built this to decide where to spend my week. It's free to use and change.

![Overview page with made-up data](docs/images/overview.jpg)

*Every name and number in these screenshots is made up.*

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
| **Pipeline** | Open, scheduled, converted and lost referrals, with the reason |
| **Clients / Retention** | Weekly hours per client, start-month cohorts, length of service |
| **Google Reviews** | When to ask each family, and where each ask stands |
| **Data Quality** | Name matches to confirm, unmapped sources, numbers that don't add up |

<details>
<summary>More screenshots</summary>

![Rankings](docs/images/rankings.jpg)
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

You'll probably also want to change:
- **Territory zones and prospect types:** [`src/lib/domain/prospects.ts`](src/lib/domain/prospects.ts)
- **The words that mean a referral is lost:** [`src/lib/domain/notes.ts`](src/lib/domain/notes.ts)
- **What counts as active, at risk or churned:** the Settings page

## How I use it

**Start of the week**
1. Export the files and import them, reading the preview first.
2. Clear **Data Quality**. An unmapped source makes a good partner look like they send nothing.
3. Open **This Week** and call the follow-ups that are due.

**Planning visits**
1. Check **Rankings**. Partners who send referrals get seen often, and ones who never have get a different approach or fewer visits.
2. Pull a few new sources from **Prospecting** to fill in the route.

**After each visit**
- Log what happened and the next step the same day.

**When someone needs the numbers**
- `npm run snapshot` makes one offline HTML file with every page in it. It contains client details, so treat it like a client file.

I plan the driving separately. [How I decide who to visit and in what order](docs/route-planner-blueprint.md) is written up as a design doc.

## Best practices

- **Rank partners by dollars per referral, not referral count.** It combines conversion, size of case and how long clients stay.
- **Watch how much depends on one source.** That's why the scorecard counts referrals from outside your top partner.
- **Start each note with a date, newest first.** `10/6 - talked to daughter, reach out 10/14` becomes a follow-up on 10/14.
- **Spell a source the same way every time.** `Agency - Person` works well.
- **Confirm name matches yourself.** The app only links a referral to a client on its own when the match is strong. The rest wait for you.
- **Ask every family for a review, not only the happy ones.** Google doesn't allow picking. The app suggests timing and never guesses at sentiment.
- **Check the "data as of" date** before you quote a number.

## Keeping client data private

- **It's local by default.** The app listens only on your own machine and never sends your data anywhere. Next.js, the framework underneath, collects anonymous usage stats. Turn that off with `npx next telemetry disable`.
- **Data stays out of the code folder.** It goes in `ReferralCRMData` in your user folder. Set `CRM_DATA_DIR` to move it, but not into OneDrive, Dropbox or iCloud.
- **Before you push a fork, run `npm run pii-scan`.** It checks the project for client names, phone numbers and emails from your own database. It won't catch everything, so read your diff too.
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

## Contributing

Issues and pull requests are welcome, especially importers for other scheduling systems. **Never put real client data in an issue, a screenshot or a test.** Use `npm run demo` to reproduce a problem.

## License

[MIT](LICENSE). Use it, change it, sell what you build with it. It comes with no warranty.
