import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import initSqlJs, { type BindParams, type Database, type SqlJsStatic } from "sql.js";
import bcrypt from "bcryptjs";

let db: Database;
let SQL: SqlJsStatic;

const dataDirectory = path.join(process.cwd(), "data");
const databasePath = path.join(dataDirectory, "ekimina.db");

export type SqlValue = string | number | null | Uint8Array;

export function all<T>(sql: string, params: SqlValue[] = []): T[] {
  const statement = db.prepare(sql);
  statement.bind(params as BindParams);
  const rows: T[] = [];
  while (statement.step()) {
    rows.push(statement.getAsObject() as T);
  }
  statement.free();
  return rows;
}

export function get<T>(sql: string, params: SqlValue[] = []): T | undefined {
  return all<T>(sql, params)[0];
}

export function run(sql: string, params: SqlValue[] = []): number {
  db.run(sql, params as BindParams);
  const result = db.exec("SELECT last_insert_rowid() AS id");
  return Number(result[0]?.values[0]?.[0] ?? 0);
}

export function saveDatabase(): void {
  mkdirSync(dataDirectory, { recursive: true });
  writeFileSync(databasePath, Buffer.from(db.export()));
}

export async function initializeDatabase(): Promise<void> {
  SQL = await initSqlJs({
    locateFile: (file) => path.join(process.cwd(), "node_modules/sql.js/dist", file)
  });

  mkdirSync(dataDirectory, { recursive: true });
  try {
    db = new SQL.Database(readFileSync(databasePath));
  } catch {
    db = new SQL.Database();
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      email TEXT UNIQUE,
      phone TEXT,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin','committee','member')),
      committee_role TEXT,
      is_treasurer INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS savings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER NOT NULL,
      amount REAL NOT NULL CHECK(amount > 0),
      frequency TEXT NOT NULL CHECK(frequency IN ('daily','weekly','monthly')),
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','collected')),
      collected_by INTEGER,
      collected_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(member_id) REFERENCES users(id),
      FOREIGN KEY(collected_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS loan_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER NOT NULL,
      amount REAL NOT NULL CHECK(amount > 0),
      purpose TEXT NOT NULL,
      interest_rate REAL NOT NULL,
      total_repayable REAL NOT NULL,
      paid_amount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK(status IN ('pending','approved','rejected','repaid')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      decided_at TEXT,
      FOREIGN KEY(member_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS loan_approvals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      loan_id INTEGER NOT NULL,
      committee_user_id INTEGER NOT NULL,
      decision TEXT NOT NULL CHECK(decision IN ('approved','rejected')),
      comment TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(loan_id, committee_user_id),
      FOREIGN KEY(loan_id) REFERENCES loan_requests(id),
      FOREIGN KEY(committee_user_id) REFERENCES users(id)
    );
  `);

  seedDemoData();
  saveDatabase();
}

function seedDemoData(): void {
  const password = bcrypt.hashSync("member123", 10);
  const demoUsers = [
    ["Admin", "admin@ekimina.rw", "0780000001", "admin", null, 0],
    ["President", "president@ekimina.rw", "0780000002", "committee", "president", 0],
    ["Vice President", "vice@ekimina.rw", "0780000003", "committee", "vice_president", 1],
    ["Supervisor One", "supervisor1@ekimina.rw", "0780000004", "committee", "supervisor_1", 0],
    ["Supervisor Two", "supervisor2@ekimina.rw", "0780000005", "committee", "supervisor_2", 0],
    ["Ekimina Member", "member@ekimina.rw", "0780000006", "member", null, 0]
  ] as const;

  for (const [name, email, phone, role, committeeRole, isTreasurer] of demoUsers) {
    if (!get("SELECT id FROM users WHERE email = ?", [email])) {
      run(
        `INSERT INTO users(full_name,email,phone,password_hash,role,committee_role,is_treasurer)
         VALUES(?,?,?,?,?,?,?)`,
        [name, email, phone, role === "admin" ? bcrypt.hashSync("admin123", 10) : password, role, committeeRole, isTreasurer]
      );
    }
  }

  if (!get("SELECT key FROM settings WHERE key = 'loan_interest_rate'")) {
    run("INSERT INTO settings(key,value) VALUES('loan_interest_rate','10')");
  }
}
