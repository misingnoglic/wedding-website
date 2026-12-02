This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Database migrations

Schema changes go through Prisma Migrate. Every change is a reviewed SQL file in
`prisma/migrations/`. The first migration, `0_init`, is a baseline of the schema
as it stood when we switched. It is marked as already applied in production and
was never run there.

### Which database

`.env` holds three URLs:

- `DEV_DATABASE_URL`: the dev database (a copy of production).
- `PROD_DATABASE_URL`: production.
- `DATABASE_URL`: the database the app is using right now. Set it to the dev
  or the production value to switch what `npm run dev` talks to. On Vercel it is
  production.

`prisma.config.ts` picks the database for each Prisma CLI command, and every run
prints which one (host and database name, never the password), for example
`Prisma target: DEV_DATABASE_URL → ep-….neon.tech/neondb`:

- `migrate dev`, `migrate reset` and `db push` **always** use
  `DEV_DATABASE_URL` and refuse to run if it isn't set or if
  `PRISMA_TARGET=prod`. They can drop and recreate a whole database (or, for
  `db push`, change it without leaving a migration behind), so they can never
  reach production, whatever `DATABASE_URL` says. This also covers
  `npx prisma ...` typed directly.
- `PRISMA_TARGET=prod` uses `PROD_DATABASE_URL`. It's the only way the CLI
  selects production explicitly.
- Everything else (`migrate status`, `migrate deploy`, `studio`, `generate`)
  uses `DATABASE_URL`.

### Making and shipping a change

1. **Make the migration against dev.** Edit `prisma/schema.prisma`, then:

   ```bash
   npm run db:migrate-dev -- --name describe_the_change
   ```

   This writes `prisma/migrations/<timestamp>_describe_the_change/migration.sql`
   and applies it to dev.
2. **Review and commit the SQL** together with the schema change.
3. **Back up production first** before any migration that drops or changes
   columns or tables: create a Neon branch, or note the time so you can use
   point-in-time restore.
4. **Deploy to production (automatic on Vercel):**

   Merging to `main` triggers a Vercel production build (`VERCEL_ENV=production`),
   which runs `prisma migrate deploy` before `next build`. This guarantees
   pending migrations apply before the new deployment receives traffic, and if a
   migration fails the build aborts while the previous deployment stays live.
   Preview builds (`VERCEL_ENV=preview`) and local `npm run build` skip
   `migrate deploy`.

   **Backward-compatibility (expand-and-contract) rule:** While `next build`
   runs after `prisma migrate deploy`, the previous production deployment is
   still serving traffic against the updated schema. Every migration must
   therefore be backward-compatible with the currently live code:

   - **Safe in one PR:** additive changes (new tables, new nullable or defaulted
     columns, new indexes).
   - **Requires two PRs:** destructive or breaking changes (dropping or renaming
     a column/table still referenced by live code, or tightening a constraint).
     Deploy code that stops using the old column/table first, then drop or
     rename it in a follow-up PR.

   You can still inspect or apply migrations manually before merging if you want
   extra control:

   ```bash
   npm run db:status-prod
   npm run db:migrate-prod
   ```

   These run `prisma migrate status` and `prisma migrate deploy` with
   `PRISMA_TARGET=prod`. `migrate deploy` applies only committed migrations that
   haven't run yet, and never resets anything.

Never use `db push` again.

### Undoing a migration

Prisma migrations only run forward. To undo one, write a new migration that
reverses it. For a risky change, prepare the down script before deploying:

```bash
npx prisma migrate diff \
  --from-schema-datamodel prisma/schema.prisma \
  --to-schema-datamodel <copy-of-the-old-schema.prisma> \
  --script > down.sql
```

A down script can't bring back data that a dropped column or table held. That's
what the backup in step 3 is for.

## Refreshing flights

Flights are looked up when guests enter them, and refreshed only on demand. In
the admin Travel tab, "Refresh from airline data" re-checks one flight and
records an "Airline Change" audit event if the airline's times or status
changed. To re-check every flight with guests on it:

```bash
npx tsx --env-file=.env scripts/backfill-flights.ts --apply --lookup --all
```

The script prints what it found but doesn't record audit events.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
