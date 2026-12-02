import { PrismaClient } from "@prisma/client";

declare global {
  // Allow global `var` declarations
  // eslint-disable-next-line no-var
  var prisma: PrismaClient | undefined;
}

export const db =
  globalThis.prisma && 'recommendation' in globalThis.prisma
    ? globalThis.prisma
    : new PrismaClient();

if (process.env.NODE_ENV !== "production") globalThis.prisma = db;
