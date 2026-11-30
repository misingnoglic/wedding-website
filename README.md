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

Pass the database URL on each command instead of editing `.env`.

1. **Make the migration against the dev database.** Edit `prisma/schema.prisma`, then:

   ```bash
   DATABASE_URL="$DEV_URL" npm run db:migrate -- --name describe_the_change
   ```

   `db:migrate` runs `prisma migrate dev`. Only ever point it at the dev
   database: it can reset the database it runs against.
2. **Review and commit the SQL.** Read the new
   `prisma/migrations/<timestamp>_<name>/migration.sql` and commit it with the
   schema change.
3. **Back up production first** whenever a migration drops or changes columns
   (or drops tables), for example with a Neon branch or `pg_dump`.
4. **Deploy to production by hand:**

   ```bash
   DATABASE_URL="$PROD_URL" npm run db:status
   DATABASE_URL="$PROD_URL" npm run db:deploy
   ```

   `db:deploy` runs `prisma migrate deploy`, which applies only the committed
   migrations that haven't run yet. It isn't part of `build` or `postinstall`.
   Until after the wedding, production migrations are run by hand.

Never use `prisma db push` again. It changes the database without leaving a
migration behind, so production and the migration history would drift apart.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
