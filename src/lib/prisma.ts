import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { PrismaLibSQL } from "@prisma/adapter-libsql";

function resolveLibSqlConfig(): { url: string; authToken?: string } {
  const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();
  if (tursoUrl) {
    const authToken = process.env.TURSO_AUTH_TOKEN?.trim() || undefined;
    return { url: tursoUrl, ...(authToken ? { authToken } : {}) };
  }

  const envDb = process.env.DATABASE_URL?.trim();
  if (envDb && (envDb.startsWith("libsql://") || envDb.startsWith("https://") || envDb.startsWith("http://"))) {
    const authToken = process.env.TURSO_AUTH_TOKEN?.trim() || undefined;
    return { url: envDb, ...(authToken ? { authToken } : {}) };
  }

  let filePath: string;
  if (envDb && envDb.startsWith("file:")) {
    const rawPath = envDb.slice("file:".length);
    filePath = path.isAbsolute(rawPath) ? rawPath : path.resolve(process.cwd(), rawPath);
  } else {
    filePath = path.resolve(process.cwd(), "data", "xuong_dich_vu.db");
  }

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  return { url: `file:${filePath}` };
}

function createPrismaClient(): PrismaClient {
  const adapter = new PrismaLibSQL(resolveLibSqlConfig());
  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
