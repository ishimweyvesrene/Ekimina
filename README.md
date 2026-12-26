# Ekimina

A simple bilingual (English/Kinyarwanda) savings and loan web app for a Rwanda saving group.

## What it includes

- Admin dashboard for creating committee accounts and assigning the treasurer
- Committee dashboard for setting the loan profit rate and reviewing loans
- Four-member loan approval: president, vice president, supervisor 1, and supervisor 2
- Treasurer collection workflow for member savings
- Member registration, savings submissions, loan requests, and repayment
- Persistent SQLite database stored in `data/ekimina.db`
- English/Kinyarwanda language switch

## Run locally

Requires Node.js 22 or newer.

```powershell
npm install
npm run dev
```

Open `http://localhost:5173`.

For production:

```powershell
npm run build
npm start
```

Open `http://localhost:3000`.

## Demo accounts

| Role | Email | Password |
| --- | --- | --- |
| Admin | admin@ekimina.rw | admin123 |
| President | president@ekimina.rw | member123 |
| Vice president / Treasurer | vice@ekimina.rw | member123 |
| Supervisor 1 | supervisor1@ekimina.rw | member123 |
| Supervisor 2 | supervisor2@ekimina.rw | member123 |
| Member | member@ekimina.rw | member123 |

## Core rules

- A loan remains pending until all four committee users approve it.
- A single rejection rejects the loan.
- The treasurer is the only committee user who can collect pending savings.
- Loan profit is a manually set percentage and is applied to the requested amount.
- The database is created automatically with demo accounts on first run.
