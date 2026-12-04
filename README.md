# FUNDETER Website

This project is a Create React App site for `www.fundeter.org`.

## Available Scripts

In the project directory, you can run:

### `npm start`

Runs the app in development mode at `http://localhost:3000`.

### `npm test`

Launches the test runner in interactive watch mode. Use `npm test -- --watchAll=false` for a single run.

The suite covers routing (including the 404 page and the `/gestion-uci` redirect), the UCI opportunities
page with mocked JSON, the project details dialog, the contact form with a mocked FormSubmit response
(no real e-mail is sent) and a check that every referenced file in `public/` exists with the exact
letter case, because Vercel builds on a case-sensitive file system.

`package.json` maps `react-router-dom` and `react-router/dom` for Jest: React Router 7 relies on the
`exports` field, which Jest 27 (bundled with `react-scripts` 5) does not read.

### `npm run build`

Builds the app for production in the `build` folder.

### `npm run eject`

Copies the build configuration into the repository. This action is not reversible.

## UCI-F Agent

This repository includes an automation agent in `automation/uci-agent` that:

- scans national and international opportunity sources,
- applies FUNDETER automatic filters,
- scores opportunities with the eligibility matrix,
- generates supporting files for detected opportunities,
- notifies `info@fundeter.org` by email when configured,
- updates `public/uci-opportunity.json`,
- updates `public/uci-opportunity-history.json`,
- persists deduplication in `automation/uci-agent/state/processed-opportunities.json`.

### Run Once

```bash
npm run uci-agent:once
```

### Run Continuously

```bash
npm run uci-agent:watch
```

### Environment File

1. Copy `.env.uci-agent.example` to `.env.uci-agent`.
2. Set the mail transport:
   - `UCI_MAIL_TRANSPORT=console`
   - `UCI_MAIL_TRANSPORT=smtp`
   - `UCI_MAIL_TRANSPORT=resend`
3. Optionally limit sources with `UCI_SOURCE_IDS=usaid,minciencias`.
4. Optionally register scheduled execution on Windows:

```powershell
powershell -ExecutionPolicy Bypass -File automation/uci-agent/register-scheduled-task.ps1 -IntervalHours 6
```

## GitHub Actions

### UCI Agent Automation

`.github/workflows/uci-agent.yml`:

- runs every 6 hours and also supports manual execution,
- installs dependencies and runs `npm run uci-agent:once`,
- updates the public UCI snapshot and history files,
- uploads generated packages as workflow artifacts,
- commits updated state back to `main`.

Recommended repository variables:

- `UCI_MAIL_TRANSPORT`
- `UCI_NOTIFY_EMAIL`
- `UCI_SOURCE_IDS`
- `UCI_MAX_DAYS_AHEAD`
- `UCI_MIN_AMOUNT_USD`
- `UCI_MAX_AMOUNT_USD`

Optional email secrets:

- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`
- `RESEND_API_KEY`, `RESEND_FROM`

### Continuous Integration

`.github/workflows/ci.yml` runs on every push and on manual dispatch: `npm ci`, a TypeScript check,
the test suite and a production build (`CI=true`, so build warnings fail the job). It does not deploy.

### Vercel Production Deployment

`www.fundeter.org` is currently served by Vercel.

Production deployments are created by the Vercel Git integration (`vercel[bot]`) when commits reach
`main`, including the automatic commits produced by the UCI agent. Pushes to other branches may produce
preview deployments, depending on the Vercel project settings.

`.github/workflows/deploy-vercel.yml` is a separate, optional path. It runs on pushes to `main` made by
people and on manual dispatch, and only deploys when the three secrets below are configured; otherwise
its preflight succeeds and the deploy job is skipped. Commits pushed by the UCI workflow with the default
`GITHUB_TOKEN` do not trigger other workflows, so this workflow does not run for them.

Before running it manually, check that the Vercel Git integration has not already deployed the same
commit, to avoid duplicate production deployments.

Secrets required by `deploy-vercel.yml`:

- `VERCEL_TOKEN`
- `VERCEL_ORG_ID`
- `VERCEL_PROJECT_ID`

How to obtain them:

1. Link the project locally with `npx vercel link`, or open the Vercel dashboard.
2. Read `orgId` and `projectId` from `.vercel/project.json` after linking, or copy them from the Vercel project settings.
3. Add the values as GitHub Actions secrets in this repository.

With those secrets configured, the workflow deploys the latest frontend bundle and the current
`public/uci-opportunity*.json` files to production.
