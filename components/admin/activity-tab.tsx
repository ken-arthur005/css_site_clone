"use client";

import { useCallback, useEffect, useState } from "react";
import { adminApi, cedis, downloadCsv, today, when } from "./admin-api";

type Event = { at: string; by: string; kind: string; text: string; order: string | null; buyer: string; amount: string | null };
type Person = { person: string; sales: number; cash: string; cash_orders: number; momo: string; momo_orders: number; pieces: number; served: number; last: { at: string; text: string } | null };
type Day = { day: string; feed: Event[]; people: Person[] };

const KINDS: [string, string][] = [["sale", "Desk sales"], ["cash", "Cash received"], ["momo", "MoMo received"], ["online", "Paid online"], ["check_in", "Brought to / scanned in at the desk"],
  ["serve", "Serving"], ["handover", "Hand-overs"], ["handover_undo", "Hand-overs undone"], ["edit", "Order edits"], ["print_sent", "Print batches"], ["print_back", "Back from printer"],
  ["cancel", "Cancellations"], ["magazine", "Magazine moved"], ["expense", "Expenses"], ["settings", "Settings"], ["stage", "Stage changes"]];
const LABEL = Object.fromEntries(KINDS);

/** Who handled what: every sale, payment, hand-over and print batch, with the person who did it. */
export function ActivityTab() {
  const [day, setDay] = useState(today());
  const [data, setData] = useState<Day | null>(null);
  const [person, setPerson] = useState("");
  const [kind, setKind] = useState("");
  const [q, setQ] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try { setData(await adminApi<Day>(`activity/day/?day=${day}`)); setError(""); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Activity couldn’t be loaded."); }
  }, [day]);
  useEffect(() => {
    queueMicrotask(() => void load());
    if (day !== today()) return;
    const timer = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 5000);
    return () => clearInterval(timer);
  }, [day, load]);

  const feed = (data?.feed ?? []).filter((e) => (!person || e.by === person) && (!kind || e.kind === kind)
    && (!q || [e.by, e.text, e.order, e.buyer].join(" ").toLowerCase().includes(q.toLowerCase())));
  const people = data?.people ?? [];

  return <div className="admin-stack">
    <div className="admin-toolbar">
      <label className="admin-inline">Day <input type="date" value={day} max={today()} onChange={(e) => setDay(e.target.value || today())} /></label>
      <label className="admin-inline">Person <select value={person} onChange={(e) => setPerson(e.target.value)}><option value="">Everyone</option>{people.map((p) => <option key={p.person}>{p.person}</option>)}</select></label>
      <label className="admin-inline">What <select value={kind} onChange={(e) => setKind(e.target.value)}><option value="">Everything</option>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <input type="search" placeholder="Name, order code, phone" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search activity" />
      {day === today() && <span className="admin-muted">Live: updates every few seconds</span>}
      <button type="button" className="admin-button admin-button--ghost" disabled={!feed.length} onClick={() => downloadCsv(`css-activity-${day}.csv`, ["Time", "Who", "What", "Details", "Buyer", "Order", "Amount"], feed.map((e) => [when(e.at), e.by, LABEL[e.kind] ?? e.kind, e.text, e.buyer, e.order, e.amount]))}>Download (CSV)</button>
    </div>
    <p className="admin-error" role="alert">{error}</p>

    <section className="admin-card">
      <h3>By person</h3>
      <div className="admin-scroll"><table className="admin-table">
        <thead><tr><th>Person</th><th className="admin-num">Desk sales</th><th className="admin-num">Cash taken</th><th className="admin-num">MoMo taken</th><th className="admin-num">Pieces handed over</th><th className="admin-num">Buyers served</th><th>Last thing they did</th></tr></thead>
        <tbody>{people.filter((p) => !person || p.person === person).map((p) => <tr key={p.person}>
          <td><strong>{p.person}</strong></td><td className="admin-num">{p.sales || ""}</td>
          <td className="admin-num">{p.cash_orders ? <>{cedis(p.cash)}<small>{p.cash_orders} order{p.cash_orders === 1 ? "" : "s"}</small></> : ""}</td>
          <td className="admin-num">{p.momo_orders ? <>{cedis(p.momo)}<small>{p.momo_orders} order{p.momo_orders === 1 ? "" : "s"}</small></> : ""}</td>
          <td className="admin-num">{p.pieces || ""}</td><td className="admin-num">{p.served || ""}</td>
          <td>{p.last ? <>{when(p.last.at, false)}<small>{p.last.text}</small></> : ""}</td>
        </tr>)}</tbody>
      </table></div>
      {data && !people.length && <p className="admin-empty">Nobody did anything this day.</p>}
    </section>

    <section className="admin-card">
      <h3>Everything, newest first <span className="admin-count">{feed.length}</span></h3>
      <div className="admin-scroll"><table className="admin-table">
        <thead><tr><th>Time</th><th>Who</th><th>What</th><th>Buyer</th><th>Order</th></tr></thead>
        <tbody>{feed.map((e, i) => <tr key={`${e.at}-${i}`}>
          <td>{when(e.at, false)}</td><td>{e.by || "—"}</td><td>{e.text}<small>{LABEL[e.kind] ?? e.kind}</small></td><td>{e.buyer}</td><td>{e.order ?? ""}</td>
        </tr>)}</tbody>
      </table></div>
      {data && !feed.length && <p className="admin-empty">Nothing matches.</p>}
    </section>
  </div>;
}
