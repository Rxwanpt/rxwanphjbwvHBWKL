import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createClient } from "@libsql/client";

function resolveLibSqlConfig() {
  const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();
  if (tursoUrl) {
    const authToken = process.env.TURSO_AUTH_TOKEN?.trim() || undefined;
    return {
      url: tursoUrl,
      ...(authToken ? { authToken } : {}),
      isRemote: true,
    };
  }

  const envDb = process.env.DATABASE_URL?.trim();
  if (envDb && (envDb.startsWith("libsql://") || envDb.startsWith("https://") || envDb.startsWith("http://"))) {
    const authToken = process.env.TURSO_AUTH_TOKEN?.trim() || undefined;
    return {
      url: envDb,
      ...(authToken ? { authToken } : {}),
      isRemote: true,
    };
  }

  let filePath;
  if (envDb && envDb.startsWith("file:")) {
    const rawPath = envDb.slice("file:".length);
    filePath = path.isAbsolute(rawPath) ? rawPath : path.resolve(process.cwd(), rawPath);
  } else {
    filePath = path.resolve(process.cwd(), "data", "xuong_dich_vu.db");
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  return { url: `file:${filePath}`, isRemote: false };
}

function splitSqlStatements(sqlText) {
  const stripped = sqlText
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");
  return stripped
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

async function main() {
  const cfg = resolveLibSqlConfig();
  console.log(`[INIT] Connecting to ${cfg.isRemote ? "Turso Cloud" : cfg.url}...`);

  const client = createClient({
    url: cfg.url,
    ...(cfg.authToken ? { authToken: cfg.authToken } : {}),
  });

  try {
    // 1. Ensure all 38 tables & 78 indexes exist (100% idempotent IF NOT EXISTS)
    const sqlPath = path.resolve(process.cwd(), "prisma", "turso-init.sql");
    const sqlText = fs.readFileSync(sqlPath, "utf8");
    const statements = splitSqlStatements(sqlText);

    if (statements.length > 0) {
      // Execute in clean batches so remote Turso round-trips are super fast
      const batchSize = 40;
      for (let i = 0; i < statements.length; i += batchSize) {
        const chunk = statements.slice(i, i + batchSize);
        await client.batch(chunk, "write");
      }
      console.log(`[INIT] Verified schema (${statements.length} DDL statements).`);
    }

    // 2. Check whether initial reference data has already been seeded
    const res = await client.execute('SELECT COUNT(*) AS cnt FROM "CompanySetting"');
    const count = Number(res.rows[0]?.cnt ?? res.rows[0]?.[0] ?? 0);

    if (count > 0) {
      console.log("[INIT] Database already initialized — skipping seed.");
      return;
    }
  } finally {
    client.close();
  }

  console.log("[INIT] Empty database detected — running initial seed from seed_data.json...");
  const tsxBin = path.join(
    process.cwd(),
    "node_modules",
    ".bin",
    process.platform === "win32" ? "tsx.cmd" : "tsx"
  );
  execFileSync(tsxBin, ["prisma/seed.ts"], { stdio: "inherit" });
  console.log("[INIT] Initial seed completed.");
}

main().catch((err) => {
  console.error("[INIT ERROR]", err);
  process.exit(1);
});
