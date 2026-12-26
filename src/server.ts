import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { all, get, initializeDatabase, run, saveDatabase } from "./db.js";
import type { AuthUser, CommitteeRole, JwtPayload, UserRole } from "./types.js";

const app = express();
const port = Number(process.env.PORT ?? 3000);
const jwtSecret = process.env.JWT_SECRET ?? "development-only-change-me";

app.use(cors());
app.use(express.json({ limit: "100kb" }));

type AuthRequest = Request & { user?: AuthUser };

type DbUser = {
  id: number;
  full_name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  committee_role: CommitteeRole | null;
  is_treasurer: number;
};

function toAuthUser(row: DbUser): AuthUser {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    committeeRole: row.committee_role,
    isTreasurer: row.is_treasurer === 1
  };
}

function findUserById(id: number): AuthUser | undefined {
  const row = get<DbUser>("SELECT * FROM users WHERE id = ?", [id]);
  return row ? toAuthUser(row) : undefined;
}

function auth(req: Request, res: Response, next: NextFunction): void {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, "");
  if (!token) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }

  try {
    const payload = jwt.verify(token, jwtSecret) as unknown as JwtPayload;
    const user = findUserById(payload.sub);
    if (!user) {
      res.status(401).json({ error: "User no longer exists" });
      return;
    }
    (req as AuthRequest).user = user;
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired session" });
  }
}

function requireRole(...roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const user = (req as AuthRequest).user;
    if (!user || !roles.includes(user.role)) {
      res.status(403).json({ error: "You do not have permission for this action" });
      return;
    }
    next();
  };
}

function currentUser(req: Request): AuthUser {
  return (req as AuthRequest).user as AuthUser;
}

function rate(): number {
  return Number(get<{ value: string }>("SELECT value FROM settings WHERE key='loan_interest_rate'")?.value ?? "10");
}

function parse<T>(schema: z.ZodType<T>, value: unknown, res: Response): T | undefined {
  const result = schema.safeParse(value);
  if (!result.success) {
    res.status(400).json({ error: result.error.issues[0]?.message ?? "Invalid input" });
    return undefined;
  }
  return result.data;
}

app.post("/api/auth/register", (req, res) => {
  const body = parse(
    z.object({
      fullName: z.string().trim().min(2),
      email: z.string().trim().email(),
      phone: z.string().trim().min(7),
      password: z.string().min(6)
    }),
    req.body,
    res
  );
  if (!body) return;

  if (get("SELECT id FROM users WHERE email = ?", [body.email])) {
    res.status(409).json({ error: "An account with this email already exists" });
    return;
  }

  const id = run(
    `INSERT INTO users(full_name,email,phone,password_hash,role)
     VALUES(?,?,?,?, 'member')`,
    [body.fullName, body.email, body.phone, bcrypt.hashSync(body.password, 10)]
  );
  saveDatabase();
  res.status(201).json({ token: jwt.sign({ sub: id, role: "member" }, jwtSecret, { expiresIn: "7d" }) });
});

app.post("/api/auth/login", (req, res) => {
  const body = parse(z.object({ email: z.string().email(), password: z.string().min(1) }), req.body, res);
  if (!body) return;

  const row = get<DbUser & { password_hash: string }>("SELECT * FROM users WHERE email = ?", [body.email]);
  if (!row || !bcrypt.compareSync(body.password, row.password_hash)) {
    res.status(401).json({ error: "Incorrect email or password" });
    return;
  }
  res.json({ token: jwt.sign({ sub: row.id, role: row.role }, jwtSecret, { expiresIn: "7d" }) });
});

app.get("/api/auth/me", auth, (req, res) => {
  res.json({ user: currentUser(req) });
});

app.get("/api/dashboard", auth, (req, res) => {
  const user = currentUser(req);
  const interestRate = rate();

  if (user.role === "member") {
    const savings = all<Record<string, unknown>>(
      "SELECT * FROM savings WHERE member_id=? ORDER BY created_at DESC",
      [user.id]
    );
    const loans = all<Record<string, unknown>>(
      "SELECT * FROM loan_requests WHERE member_id=? ORDER BY created_at DESC",
      [user.id]
    );
    res.json({ user, interestRate, savings, loans });
    return;
  }

  if (user.role === "committee") {
    const pendingLoans = all<Record<string, unknown>>(
      `SELECT l.*, u.full_name AS member_name, u.phone AS member_phone
       FROM loan_requests l JOIN users u ON u.id=l.member_id
       WHERE l.status='pending' ORDER BY l.created_at DESC`
    );
    for (const loan of pendingLoans) {
      loan.approvals = all<Record<string, unknown>>(
        `SELECT a.*, u.full_name, u.committee_role
         FROM loan_approvals a JOIN users u ON u.id=a.committee_user_id
         WHERE a.loan_id=?`,
        [Number(loan.id)]
      );
    }
    const pendingSavings = user.isTreasurer
      ? all<Record<string, unknown>>(
          `SELECT s.*, u.full_name AS member_name, u.phone AS member_phone
           FROM savings s JOIN users u ON u.id=s.member_id
           WHERE s.status='pending' ORDER BY s.created_at DESC`
        )
      : [];
    res.json({ user, interestRate, pendingLoans, pendingSavings });
    return;
  }

  const users = all<Record<string, unknown>>(
    `SELECT id,full_name,email,phone,role,committee_role,is_treasurer,created_at
     FROM users ORDER BY created_at DESC`
  );
  const overview = {
    members: get<{ count: number }>("SELECT COUNT(*) AS count FROM users WHERE role='member'")?.count ?? 0,
    committee: get<{ count: number }>("SELECT COUNT(*) AS count FROM users WHERE role='committee'")?.count ?? 0,
    collectedSavings: get<{ total: number }>("SELECT COALESCE(SUM(amount),0) AS total FROM savings WHERE status='collected'")?.total ?? 0,
    approvedLoans: get<{ total: number }>("SELECT COALESCE(SUM(amount),0) AS total FROM loan_requests WHERE status IN ('approved','repaid')")?.total ?? 0
  };
  res.json({ user, interestRate, users, overview });
});

app.post("/api/savings", auth, requireRole("member"), (req, res) => {
  const body = parse(
    z.object({
      amount: z.number().positive().max(100000000),
      frequency: z.enum(["daily", "weekly", "monthly"])
    }),
    req.body,
    res
  );
  if (!body) return;
  run(
    "INSERT INTO savings(member_id,amount,frequency,status) VALUES(?,?,?,'pending')",
    [currentUser(req).id, body.amount, body.frequency]
  );
  saveDatabase();
  res.status(201).json({ ok: true });
});

app.post("/api/savings/:id/collect", auth, requireRole("committee"), (req, res) => {
  const user = currentUser(req);
  if (!user.isTreasurer) {
    res.status(403).json({ error: "Only the designated treasurer can collect savings" });
    return;
  }
  const id = Number(req.params.id);
  const saving = get<{ id: number; status: string }>("SELECT id,status FROM savings WHERE id=?", [id]);
  if (!saving || saving.status !== "pending") {
    res.status(404).json({ error: "Pending savings entry not found" });
    return;
  }
  run(
    "UPDATE savings SET status='collected',collected_by=?,collected_at=CURRENT_TIMESTAMP WHERE id=?",
    [user.id, id]
  );
  saveDatabase();
  res.json({ ok: true });
});

app.post("/api/loans", auth, requireRole("member"), (req, res) => {
  const body = parse(
    z.object({ amount: z.number().positive().max(100000000), purpose: z.string().trim().min(3).max(300) }),
    req.body,
    res
  );
  if (!body) return;
  const interest = rate();
  const total = body.amount * (1 + interest / 100);
  run(
    `INSERT INTO loan_requests(member_id,amount,purpose,interest_rate,total_repayable,status)
     VALUES(?,?,?,?,?,'pending')`,
    [currentUser(req).id, body.amount, body.purpose, interest, total]
  );
  saveDatabase();
  res.status(201).json({ ok: true });
});

app.post("/api/loans/:id/approve", auth, requireRole("committee"), (req, res) => {
  const body = parse(z.object({ comment: z.string().trim().max(300).optional() }), req.body, res);
  if (!body) return;
  const loanId = Number(req.params.id);
  const loan = get<{ id: number; status: string }>("SELECT id,status FROM loan_requests WHERE id=?", [loanId]);
  if (!loan || loan.status !== "pending") {
    res.status(404).json({ error: "Pending loan request not found" });
    return;
  }
  const user = currentUser(req);
  if (get("SELECT id FROM loan_approvals WHERE loan_id=? AND committee_user_id=?", [loanId, user.id])) {
    res.status(409).json({ error: "You already reviewed this request" });
    return;
  }
  run(
    "INSERT INTO loan_approvals(loan_id,committee_user_id,decision,comment) VALUES(?,?, 'approved',?)",
    [loanId, user.id, body.comment ?? null]
  );
  const approvalCount =
    get<{ count: number }>(
      "SELECT COUNT(*) AS count FROM loan_approvals WHERE loan_id=? AND decision='approved'",
      [loanId]
    )?.count ?? 0;
  if (approvalCount >= 4) {
    run("UPDATE loan_requests SET status='approved',decided_at=CURRENT_TIMESTAMP WHERE id=?", [loanId]);
  }
  saveDatabase();
  res.json({ ok: true, approvedBy: approvalCount, required: 4 });
});

app.post("/api/loans/:id/reject", auth, requireRole("committee"), (req, res) => {
  const body = parse(z.object({ comment: z.string().trim().max(300).optional() }), req.body, res);
  if (!body) return;
  const loanId = Number(req.params.id);
  const loan = get<{ id: number; status: string }>("SELECT id,status FROM loan_requests WHERE id=?", [loanId]);
  if (!loan || loan.status !== "pending") {
    res.status(404).json({ error: "Pending loan request not found" });
    return;
  }
  const user = currentUser(req);
  if (get("SELECT id FROM loan_approvals WHERE loan_id=? AND committee_user_id=?", [loanId, user.id])) {
    res.status(409).json({ error: "You already reviewed this request" });
    return;
  }
  run(
    "INSERT INTO loan_approvals(loan_id,committee_user_id,decision,comment) VALUES(?,?, 'rejected',?)",
    [loanId, user.id, body.comment ?? null]
  );
  run("UPDATE loan_requests SET status='rejected',decided_at=CURRENT_TIMESTAMP WHERE id=?", [loanId]);
  saveDatabase();
  res.json({ ok: true });
});

app.post("/api/loans/:id/repay", auth, requireRole("member"), (req, res) => {
  const body = parse(z.object({ amount: z.number().positive().max(100000000) }), req.body, res);
  if (!body) return;
  const loanId = Number(req.params.id);
  const loan = get<{ id: number; member_id: number; status: string; total_repayable: number; paid_amount: number }>(
    "SELECT id,member_id,status,total_repayable,paid_amount FROM loan_requests WHERE id=?",
    [loanId]
  );
  if (!loan || loan.member_id !== currentUser(req).id || !["approved", "repaid"].includes(loan.status)) {
    res.status(404).json({ error: "Approved loan not found" });
    return;
  }
  const paid = Math.min(loan.total_repayable, loan.paid_amount + body.amount);
  const status = paid >= loan.total_repayable ? "repaid" : "approved";
  run("UPDATE loan_requests SET paid_amount=?,status=? WHERE id=?", [paid, status, loanId]);
  saveDatabase();
  res.json({ ok: true, paid, remaining: loan.total_repayable - paid });
});

app.post("/api/settings/interest", auth, requireRole("committee"), (req, res) => {
  const body = parse(z.object({ rate: z.number().min(0).max(100) }), req.body, res);
  if (!body) return;
  run("INSERT OR REPLACE INTO settings(key,value) VALUES('loan_interest_rate',?)", [String(body.rate)]);
  saveDatabase();
  res.json({ ok: true, rate: body.rate });
});

app.post("/api/admin/users", auth, requireRole("admin"), (req, res) => {
  const body = parse(
    z.object({
      fullName: z.string().trim().min(2),
      email: z.string().trim().email(),
      phone: z.string().trim().min(7),
      password: z.string().min(6),
      committeeRole: z.enum(["president", "vice_president", "supervisor_1", "supervisor_2"]),
      isTreasurer: z.boolean()
    }),
    req.body,
    res
  );
  if (!body) return;
  if (get("SELECT id FROM users WHERE email=?", [body.email])) {
    res.status(409).json({ error: "An account with this email already exists" });
    return;
  }
  run(
    `INSERT INTO users(full_name,email,phone,password_hash,role,committee_role,is_treasurer)
     VALUES(?,?,?,?, 'committee',?,?)`,
    [body.fullName, body.email, body.phone, bcrypt.hashSync(body.password, 10), body.committeeRole, body.isTreasurer ? 1 : 0]
  );
  saveDatabase();
  res.status(201).json({ ok: true });
});

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const clientDirectory = path.resolve(currentDirectory, "../../dist/client");
app.use(express.static(clientDirectory));
app.get("/{*splat}", (_req, res) => {
  res.sendFile(path.join(clientDirectory, "index.html"));
});

initializeDatabase()
  .then(() => {
    app.listen(port, () => {
      console.log(`Ekimina API listening on http://localhost:${port}`);
    });
  })
  .catch((error: unknown) => {
    console.error("Failed to initialize database", error);
    process.exitCode = 1;
  });
