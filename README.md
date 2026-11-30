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

Locally, `.env` holds two URLs: `DATABASE_URL` is **production** and
`DEV_DATABASE_URL` is the dev database (a copy of production).

1. **Make the migration against dev.** Edit `prisma/schema.prisma`, then:

   ```bash
   npm run db:migrate-dev -- --name describe_the_change
   ```

   This runs `prisma migrate dev` with `DATABASE_URL` pointed at
   `DEV_DATABASE_URL`. It writes
   `prisma/migrations/<timestamp>_describe_the_change/migration.sql` and applies
   it to dev.
2. **Review and commit the SQL** together with the schema change.
3. **Back up production first** before any migration that drops or changes
   columns or tables: create a Neon branch, or note the time so you can use
   point-in-time restore.
4. **Deploy to production by hand:**

   ```bash
   npm run db:status-prod
   npm run db:migrate-prod
   ```

   These run `prisma migrate status` and `prisma migrate deploy` against
   `DATABASE_URL` (production). `migrate deploy` applies only committed
   migrations that haven't run yet, and never resets anything. It isn't part of
   `build` or `postinstall`: until after the wedding, production migrations are
   run by hand.

### Guard rails

`prisma db push`, `prisma migrate dev` and `prisma migrate reset` refuse to run
unless `DATABASE_URL` equals `DEV_DATABASE_URL`. The check is in
`prisma.config.ts`, so it also covers `npx prisma ...` typed directly. Because
`DATABASE_URL` in `.env` is production, one slip would otherwise run them there:
`migrate dev` and `migrate reset` can drop and recreate the whole database, and
`db push` changes it without leaving a migration behind. Always use
`npm run db:migrate-dev`, and never use `db push` again.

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

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
