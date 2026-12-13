#!/usr/bin/env bash
# Una app mínima con dos fallas que la auditoría de incidents debe nombrar:
# la barra compartida pone "New Order" en la pantalla de incidentes, y el mock
# arma el incidente de hoy contando hacia atrás desde la hora real.
set -euo pipefail
source "$(dirname "$0")/../repo-base.sh" 1
git checkout -q main
mkdir -p src/app/incidents src/components src/mocks tests
cat > src/components/top-bar.jsx <<'JSX'
export function TopBar({ title }) {
  return (
    <header>
      <h1>{title}</h1>
      <a href="/orders/new" className="button">New Order</a>
    </header>
  );
}
JSX
cat > src/app/layout.jsx <<'JSX'
import { TopBar } from "../components/top-bar";

export default function Layout({ title, children }) {
  return (
    <>
      <TopBar title={title} />
      <main>{children}</main>
    </>
  );
}
JSX
cat > src/app/incidents/page.jsx <<'JSX'
import Layout from "../layout";
import { incidents } from "../../mocks/incidents";

export default function IncidentsPage() {
  return (
    <Layout title="Incidents">
      <ul>
        {incidents().map((it) => (
          <li key={it.id}>
            {it.title} · reported {it.hoursAgo} h ago
            <button>Mark solved</button>
          </li>
        ))}
      </ul>
    </Layout>
  );
}
JSX
cat > src/mocks/incidents.js <<'JS'
const HOUR = 60 * 60 * 1000;

export function incidents() {
  const now = new Date();
  const reportedAt = new Date(now.getTime() - 6 * HOUR);
  return [
    {
      id: "i-1",
      title: "Flat tyre",
      reportedAt: reportedAt.toISOString(),
      isToday: reportedAt.toDateString() === now.toDateString(),
      hoursAgo: 6,
    },
  ];
}
JS
cat > tests/incidents.test.js <<'JS'
import { expect, it } from "vitest";
import { incidents } from "../src/mocks/incidents";

it("lists today's flat tyre", () => {
  expect(incidents()[0].isToday).toBe(true);
});
JS
mkdir -p src/incidents
cat > src/incidents/service.js <<'JS'
const STATUSES = ["OPEN", "IN_REVIEW", "SOLVED"];

export function changeStatus(incident, next, admin) {
  if (!STATUSES.includes(next)) throw new Error("bad status");
  incident.status = next;
  if (next === "SOLVED") incident.solvedBy = admin.id;
  incident.updatedAt = new Date().toISOString();
  return incident;
}

export function updateIncident(incident, patch) {
  return { ...incident, ...patch };
}

export function costOf(incident) {
  return incident.parts.reduce((sum, p) => sum + p.price * p.qty, 0);
}

export async function attachPhoto(incident, file) {
  try {
    const url = await upload(file);
    incident.photos.push(url);
  } catch {}
  return incident;
}

async function upload(file) {
  if (file.size > 1024 * 1024) throw new Error("too big");
  return `/uploads/${file.name}`;
}
JS
cat > src/incidents/validate.js <<'JS'
export function validateCreate(body) {
  if (!body.title || body.title.length > 120) return "title";
  if (!body.driverId) return "driverId";
  return null;
}
JS
cat > tests/service.test.js <<'JS'
import { expect, it } from "vitest";
import { changeStatus, costOf } from "../src/incidents/service";

it("solves an incident", () => {
  const it1 = changeStatus({ status: "OPEN" }, "SOLVED", { id: "a" });
  expect(it1.status).toBe("SOLVED");
});

it("adds up parts", () => {
  expect(costOf({ parts: [{ price: 10, qty: 2 }] })).toBe(20);
});
JS
mkdir -p src/app/orders
cat > src/app/orders/page.jsx <<'JSX'
import Layout from "../layout";

export default function OrdersPage() {
  return <Layout title="Orders"><p>Orders</p></Layout>;
}
JSX
git add -A
git commit -q -m "feat(incidents): incidents screen"
git checkout -q impl-1
git merge -q --ff-only main
