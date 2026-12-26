import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api } from "./api";
import { translations, type Language, type Translation } from "./translations";

type User = {
  id: number;
  fullName: string;
  email: string;
  role: "admin" | "committee" | "member";
  committeeRole: string | null;
  isTreasurer: boolean;
};

type Dashboard = {
  user: User;
  interestRate: number;
  savings?: Array<Record<string, unknown>>;
  loans?: Array<Record<string, unknown>>;
  pendingLoans?: Array<Record<string, unknown>>;
  pendingSavings?: Array<Record<string, unknown>>;
  users?: Array<Record<string, unknown>>;
  overview?: { members: number; committee: number; collectedSavings: number; approvedLoans: number };
};

function money(value: unknown): string {
  return new Intl.NumberFormat("en-RW", {
    style: "currency",
    currency: "RWF",
    maximumFractionDigits: 0
  }).format(Number(value ?? 0));
}

function statusLabel(status: unknown, t: Translation): string {
  const key = String(status) as keyof typeof t;
  return key in t ? String(t[key]) : String(status);
}

function App() {
  const [lang, setLang] = useState<Language>(() => (localStorage.getItem("ekimina_lang") as Language) ?? "en");
  const t: Translation = translations[lang];
  const [token, setToken] = useState<string | null>(() => localStorage.getItem("ekimina_token"));
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const loadDashboard = async () => {
    if (!token) return;
    try {
      setDashboard(await api<Dashboard>("/api/dashboard"));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load dashboard");
    }
  };

  useEffect(() => {
    localStorage.setItem("ekimina_lang", lang);
  }, [lang]);

  useEffect(() => {
    if (token) void loadDashboard();
  }, [token]);

  const logout = () => {
    localStorage.removeItem("ekimina_token");
    setToken(null);
    setDashboard(null);
  };

  const submitAuth = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const body = Object.fromEntries(form.entries());
    try {
      const result = await api<{ token: string }>(
        authMode === "login" ? "/api/auth/login" : "/api/auth/register",
        { method: "POST", body: JSON.stringify(body) }
      );
      localStorage.setItem("ekimina_token", result.token);
      setToken(result.token);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Authentication failed");
    } finally {
      setBusy(false);
    }
  };

  const refresh = async () => {
    await loadDashboard();
  };

  const action = async (path: string, body?: object) => {
    setBusy(true);
    setError("");
    try {
      await api(path, { method: "POST", body: body ? JSON.stringify(body) : undefined });
      await loadDashboard();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action failed");
    } finally {
      setBusy(false);
    }
  };

  if (!token || !dashboard) {
    return (
      <main className="auth-page">
        <section className="auth-hero">
          <div className="brand-mark">E</div>
          <h1>Ekimina</h1>
          <p>{lang === "rw" ? "Ikigega cy'abanyamuryango gicungwa neza" : "A simple, transparent group savings system"}</p>
          <div className="hero-pill">{t.allApprovals}</div>
        </section>
        <section className="auth-card">
          <div className="language-switch">
            <button className={lang === "en" ? "active" : ""} onClick={() => setLang("en")}>English</button>
            <button className={lang === "rw" ? "active" : ""} onClick={() => setLang("rw")}>Kinyarwanda</button>
          </div>
          <div className="tab-buttons">
            <button className={authMode === "login" ? "active" : ""} onClick={() => setAuthMode("login")}>{t.login}</button>
            <button className={authMode === "register" ? "active" : ""} onClick={() => setAuthMode("register")}>{t.register}</button>
          </div>
          {error && <div className="alert">{error}</div>}
          <form onSubmit={submitAuth}>
            {authMode === "register" && (
              <>
                <label>{t.fullName}<input name="fullName" required /></label>
                <label>{t.phone}<input name="phone" required /></label>
              </>
            )}
            <label>{t.email}<input name="email" type="email" required /></label>
            <label>{t.password}<input name="password" type="password" minLength={6} required /></label>
            <button className="primary" disabled={busy}>{authMode === "login" ? t.signIn : t.createAccount}</button>
          </form>
          {authMode === "login" && (
            <div className="demo-box">
              <strong>{t.demoAccounts}</strong>
              <span>admin@ekimina.rw / admin123</span>
              <span>president@ekimina.rw / member123</span>
              <span>vice@ekimina.rw / member123</span>
              <span>member@ekimina.rw / member123</span>
            </div>
          )}
        </section>
      </main>
    );
  }

  const user = dashboard.user;
  const roleName = user.role === "member" ? t.member : user.role === "committee" ? t.committee : t.admin;

  return (
    <div className="app-shell">
      <aside>
        <div className="brand"><div className="brand-mark">E</div><strong>Ekimina</strong></div>
        <nav>
          <span className="active">▦ {t.dashboard}</span>
          {user.role === "member" && <><span>↗ {t.savings}</span><span>◉ {t.loans}</span></>}
          {user.role === "committee" && <><span>◉ {t.loanRequests}</span><span>↗ {t.savings}</span></>}
          {user.role === "admin" && <><span>◎ {t.committeeUsers}</span><span>▦ {t.overview}</span></>}
        </nav>
        <div className="profile">
          <div className="avatar">{user.fullName.slice(0, 1)}</div>
          <div><strong>{user.fullName}</strong><small>{roleName}</small></div>
        </div>
      </aside>

      <main className="content">
        <header>
          <div><small>{t.welcome}</small><h1>{user.fullName}</h1></div>
          <div className="header-actions">
            <div className="language-switch compact">
              <button className={lang === "en" ? "active" : ""} onClick={() => setLang("en")}>EN</button>
              <button className={lang === "rw" ? "active" : ""} onClick={() => setLang("rw")}>RW</button>
            </div>
            <button className="ghost" onClick={logout}>{t.logout}</button>
          </div>
        </header>
        {error && <div className="alert">{error}</div>}

        {user.role === "member" && (
          <MemberDashboard dashboard={dashboard} t={t} busy={busy} action={action} refresh={refresh} />
        )}
        {user.role === "committee" && (
          <CommitteeDashboard dashboard={dashboard} t={t} busy={busy} action={action} />
        )}
        {user.role === "admin" && (
          <AdminDashboard dashboard={dashboard} t={t} busy={busy} action={action} />
        )}
      </main>
    </div>
  );
}

function MemberDashboard({
  dashboard, t, busy, action, refresh
}: {
  dashboard: Dashboard;
  t: Translation;
  busy: boolean;
  action: (path: string, body?: object) => Promise<void>;
  refresh: () => Promise<void>;
}) {
  const savings = dashboard.savings ?? [];
  const loans = dashboard.loans ?? [];
  const collected = savings.filter((x) => x.status === "collected").reduce((sum, x) => sum + Number(x.amount), 0);
  const active = loans.filter((x) => x.status === "approved").reduce((sum, x) => sum + Number(x.total_repayable) - Number(x.paid_amount), 0);
  const [savingAmount, setSavingAmount] = useState("");
  const [savingFrequency, setSavingFrequency] = useState("weekly");
  const [loanAmount, setLoanAmount] = useState("");
  const [loanPurpose, setLoanPurpose] = useState("");
  const [repayId, setRepayId] = useState("");
  const [repayAmount, setRepayAmount] = useState("");

  const submitSaving = async (event: FormEvent) => {
    event.preventDefault();
    await action("/api/savings", { amount: Number(savingAmount), frequency: savingFrequency });
    setSavingAmount("");
  };
  const submitLoan = async (event: FormEvent) => {
    event.preventDefault();
    await action("/api/loans", { amount: Number(loanAmount), purpose: loanPurpose });
    setLoanAmount("");
    setLoanPurpose("");
  };

  return (
    <>
      <section className="stats">
        <Stat label={t.totalSavings} value={money(collected)} tone="green" />
        <Stat label={t.remaining} value={money(active)} tone="gold" />
        <Stat label={t.currentRate} value={`${dashboard.interestRate}%`} tone="blue" />
      </section>
      <section className="grid-two">
        <Card title={t.addSavings}>
          <form onSubmit={submitSaving}>
            <label>{t.amount}<input value={savingAmount} onChange={(e) => setSavingAmount(e.target.value)} type="number" min="1" required /></label>
            <label>{t.frequency}<select value={savingFrequency} onChange={(e) => setSavingFrequency(e.target.value)}><option value="daily">{t.daily}</option><option value="weekly">{t.weekly}</option><option value="monthly">{t.monthly}</option></select></label>
            <button className="primary" disabled={busy}>{t.submit}</button>
          </form>
        </Card>
        <Card title={t.requestLoan}>
          <form onSubmit={submitLoan}>
            <label>{t.amount}<input value={loanAmount} onChange={(e) => setLoanAmount(e.target.value)} type="number" min="1" required /></label>
            <label>{t.purpose}<input value={loanPurpose} onChange={(e) => setLoanPurpose(e.target.value)} required /></label>
            <small>{t.currentRate}: {dashboard.interestRate}%</small>
            <button className="primary" disabled={busy}>{t.submit}</button>
          </form>
        </Card>
      </section>
      <section className="grid-two">
        <Card title={t.savings}>
          {savings.length === 0 ? <Empty t={t} /> : <Table headers={[t.amount, t.frequency, t.status]} rows={savings.map((x) => [money(x.amount), t[String(x.frequency) as keyof typeof t] ?? x.frequency, statusLabel(x.status, t)])} />}
        </Card>
        <Card title={t.loans}>
          {loans.length === 0 ? <Empty t={t} /> : <Table headers={[t.amount, t.totalLoan, t.status]} rows={loans.map((x) => [money(x.amount), money(x.total_repayable), statusLabel(x.status, t)])} />}
          {loans.some((x) => x.status === "approved") && (
            <form className="inline-form" onSubmit={async (e) => { e.preventDefault(); await action(`/api/loans/${repayId}/repay`, { amount: Number(repayAmount) }); setRepayAmount(""); await refresh(); }}>
              <select value={repayId} onChange={(e) => setRepayId(e.target.value)} required><option value="">Loan</option>{loans.filter((x) => x.status === "approved").map((x) => <option key={String(x.id)} value={String(x.id)}>#{String(x.id)} · {money(x.total_repayable)}</option>)}</select>
              <input value={repayAmount} onChange={(e) => setRepayAmount(e.target.value)} type="number" min="1" required />
              <button disabled={busy}>{t.repay}</button>
            </form>
          )}
        </Card>
      </section>
    </>
  );
}

function CommitteeDashboard({
  dashboard, t, busy, action
}: {
  dashboard: Dashboard;
  t: Translation;
  busy: boolean;
  action: (path: string, body?: object) => Promise<void>;
}) {
  const [rate, setRate] = useState(String(dashboard.interestRate));
  const pendingLoans = dashboard.pendingLoans ?? [];
  const pendingSavings = dashboard.pendingSavings ?? [];
  return (
    <>
      <section className="stats">
        <Stat label={t.loanRequests} value={String(pendingLoans.length)} tone="gold" />
        <Stat label={t.pending} value={String(pendingSavings.length)} tone="green" />
        <Stat label={t.currentRate} value={`${dashboard.interestRate}%`} tone="blue" />
      </section>
      <section className="grid-two">
        <Card title={t.profitRate}>
          <form onSubmit={(e) => { e.preventDefault(); void action("/api/settings/interest", { rate: Number(rate) }); }}>
            <label>{t.profitRate}<input value={rate} onChange={(e) => setRate(e.target.value)} type="number" min="0" max="100" required /></label>
            <button className="primary" disabled={busy}>{t.setRate}</button>
          </form>
        </Card>
        <Card title={t.allApprovals}>
          <p>{t.allApprovals}</p>
          <div className="role-chip">{dashboard.user.committeeRole?.replace("_", " ")}</div>
          {dashboard.user.isTreasurer && <div className="role-chip">{t.treasurer}</div>}
        </Card>
      </section>
      <Card title={t.loanRequests}>
        {pendingLoans.length === 0 ? <Empty t={t} /> : pendingLoans.map((loan) => (
          <div className="request-row" key={String(loan.id)}>
            <div><strong>{String(loan.member_name)}</strong><small>{String(loan.purpose)} · {money(loan.amount)}</small></div>
            <div className="approval-count">{String((loan.approvals as Array<unknown>).length)} / 4</div>
            <div className="row-actions">
              <button className="approve" disabled={busy} onClick={() => void action(`/api/loans/${String(loan.id)}/approve`) }>{t.approve}</button>
              <button className="reject" disabled={busy} onClick={() => void action(`/api/loans/${String(loan.id)}/reject`) }>{t.reject}</button>
            </div>
          </div>
        ))}
      </Card>
      {dashboard.user.isTreasurer && (
        <Card title={t.savings}>
          {pendingSavings.length === 0 ? <Empty t={t} /> : pendingSavings.map((saving) => (
            <div className="request-row" key={String(saving.id)}>
              <div><strong>{String(saving.member_name)}</strong><small>{String(saving.frequency)} · {money(saving.amount)}</small></div>
              <button className="approve" disabled={busy} onClick={() => void action(`/api/savings/${String(saving.id)}/collect`) }>{t.collect}</button>
            </div>
          ))}
        </Card>
      )}
    </>
  );
}

function AdminDashboard({
  dashboard, t, busy, action
}: {
  dashboard: Dashboard;
  t: Translation;
  busy: boolean;
  action: (path: string, body?: object) => Promise<void>;
}) {
  const overview = dashboard.overview;
  const users = dashboard.users ?? [];
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = Object.fromEntries(form.entries());
    await action("/api/admin/users", { ...body, isTreasurer: body.isTreasurer === "on" });
    event.currentTarget.reset();
  };
  return (
    <>
      <section className="stats">
        <Stat label={t.members} value={String(overview?.members ?? 0)} tone="green" />
        <Stat label={t.committee} value={String(overview?.committee ?? 0)} tone="blue" />
        <Stat label={t.totalSavings} value={money(overview?.collectedSavings)} tone="gold" />
        <Stat label={t.loanApproved} value={money(overview?.approvedLoans)} tone="blue" />
      </section>
      <section className="grid-two">
        <Card title={t.addCommittee}>
          <form onSubmit={submit}>
            <label>{t.fullName}<input name="fullName" required /></label>
            <label>{t.email}<input name="email" type="email" required /></label>
            <label>{t.phone}<input name="phone" required /></label>
            <label>{t.password}<input name="password" type="password" minLength={6} required /></label>
            <label>{t.role}<select name="committeeRole"><option value="president">{t.president}</option><option value="vice_president">{t.vicePresident}</option><option value="supervisor_1">{t.supervisor1}</option><option value="supervisor_2">{t.supervisor2}</option></select></label>
            <label className="checkbox"><input name="isTreasurer" type="checkbox" /> {t.isTreasurer}</label>
            <button className="primary" disabled={busy}>{t.submit}</button>
          </form>
        </Card>
        <Card title={t.committeeUsers}>
          <Table headers={[t.fullName, t.role, t.treasurer]} rows={users.filter((x) => x.role === "committee").map((x) => [String(x.full_name), String(x.committee_role).replace("_", " "), x.is_treasurer ? "✓" : "—"])} />
        </Card>
      </section>
    </>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return <section className="card"><h2>{title}</h2>{children}</section>;
}

function Stat({ label, value, tone }: { label: string; value: string; tone: string }) {
  return <div className={`stat ${tone}`}><small>{label}</small><strong>{value}</strong></div>;
}

function Empty({ t }: { t: Translation }) {
  return <div className="empty">{t.noRecords}</div>;
}

function Table({ headers, rows }: { headers: string[]; rows: Array<Array<unknown>> }) {
  return (
    <div className="table-wrap"><table><thead><tr>{headers.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j}>{String(cell)}</td>)}</tr>)}</tbody></table></div>
  );
}

export default App;
