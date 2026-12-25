# DailyTrack

A personal productivity tracker built with HTML, CSS, JavaScript, Vite and Supabase.

## Features in this starter
- Email/password signup and login
- Cloud-backed task creation, editing, deletion and completion
- Daily task completion percentage
- Start/stop task time tracking with persisted time logs
- Overview, task list, calendar and analytics views
- Dark/light appearance toggle
- Responsive desktop and mobile layout
- PostgreSQL Row Level Security policies

## Requirements
- Node.js 20 or newer (Node.js 18.18+ should also work with compatible Vite versions)
- A Supabase project

## 1. Install dependencies

```bash
npm install
```

## 2. Create Supabase project

Create a project at https://supabase.com/dashboard.

In **Project Settings → API**, copy:
- Project URL
- Publishable key (or legacy anon key)

Never put the `service_role` key in browser code.

## 3. Configure environment

Copy `.env.example` to `.env` in the project root:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_PUBLISHABLE_OR_ANON_KEY
```

Restart Vite after changing environment variables.

## 4. Create database tables and security policies

Open **Supabase Dashboard → SQL Editor**, paste the contents of `supabase/schema.sql`, and run it.

This creates the tasks, time_logs, goals and user_settings tables, indexes, triggers and Row Level Security policies.

## 5. Configure authentication

In Supabase Dashboard → Authentication → URL Configuration:
- Set Site URL to `http://localhost:5173` for local development.
- Add `http://localhost:5173/**` to Redirect URLs if needed.
- For production, add your deployed domain.

For a quick local test, you may disable email confirmation in Authentication → Providers → Email. For a public production app, keep email confirmation enabled and configure SMTP.

## 6. Start the application

```bash
npm run dev
```

Open the local URL printed by Vite, normally http://localhost:5173.

## 7. Production build

```bash
npm run build
npm run preview
```

Deploy the `dist` directory to Vercel. Add the same two VITE_ environment variables in Vercel Project Settings.

## Security checklist before public launch
- Keep Row Level Security enabled on every user-owned table.
- Never expose a Supabase service-role/secret key in frontend code.
- Configure production Site URL and redirect URLs.
- Use HTTPS.
- Configure Cloudflare WAF/rate limiting in front of the production domain where appropriate.
- Configure backups and test restore procedures.
- Add server-side validation for any privileged or high-impact operations.
- Review Supabase Auth rate limits and email delivery configuration.

## Current scope and next development milestones

This is a functional first release, not the final feature set. Recommended next steps:
1. Add weekly/monthly/yearly report filters and CSV/PDF exports.
2. Add goal creation and achievement/streak logic.
3. Add timezone-aware day boundaries to analytics.
4. Add calendar month navigation and task drag/drop.
5. Add automated tests, error monitoring and accessibility checks.
6. Add a server-side API only for operations that require trusted secrets or privileged logic.

## Productivity metric

Current completion percentage:
`completed tasks / all tasks scheduled for the selected day * 100`

Time tracking is reported separately as elapsed time from saved time-log sessions. A running session is calculated from its start timestamp and is persisted in the database, so refreshing the page does not reset it.
