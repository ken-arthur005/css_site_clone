"use client";

import { useMemo, useState } from "react";
import { adminApi, can, downloadCsv, today, when, type StaffUser } from "./admin-api";
import { type BoardOrder, type Row, KIND, isToday, pieceText, rowsOf, sum } from "./board";
import { useBoard } from "./board-context";

type Check = { texted: number; in_record: number; missing: { code: string; ref: string; name: string; text_at: string; whole: boolean; expected: number; handed: number; pieces: number }[] };
type HRow = { o: BoardOrder; r: Row; at: string; by: string; to: string; owed: boolean };

const localNow = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const words = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean);

/** Every piece given out at the desk: when, to whom, and by which helper. */
export function HandedTab({ user }: { user: StaffUser }) {
  const { board, refresh } = useBoard();
  const isAdmin = can(user, "sales.undo_handover_order");
  const [group, setGroup] = useState<"" | "exec" | "public">("");
  const [mode, setMode] = useState<"given" | "partly">("given");
  const [whenFilter, setWhen] = useState<"" | "today">("");
  const [by, setBy] = useState("");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [check, setCheck] = useState<Check | null>(null);
  const [bf, setBf] = useState({ kind: "tee", size: "", at: localNow(), by: user.name ?? user.username, q: "" });
  const [off, setOff] = useState<Set<number>>(new Set());

  const orders = useMemo(() => (board?.orders ?? []).filter((o) => !group || o.group === group), [board, group]);
  const all = useMemo<HRow[]>(() => {
    const out: HRow[] = [];
    for (const o of orders) {
      const given = o.pieces.filter((p) => p.handed_at).length;
      if (mode === "partly" && !(o.status !== "collected" && given && given < o.pieces.length)) continue;
      for (const r of rowsOf(o)) {
        if (mode === "given" && !r.handed_at) continue;
        out.push({ o, r, at: r.handed_at ?? "", by: r.handed_by, to: r.handed_to, owed: !r.handed_at });
      }
    }
    return mode === "partly" ? out : out.sort((a, b) => b.at.localeCompare(a.at));
  }, [orders, mode]);
  const staff = [...new Set(all.map((h) => h.by).filter(Boolean))].sort();
  const rows = all.filter((h) => (!by || h.by === by) && (!whenFilter || isToday(h.at))
    && (!q || words(q).every((w) => [h.o.buyer.name, h.o.code, h.o.legacy_ref, h.o.buyer.phone, pieceText(h.r), h.to].join(" ").toLowerCase().includes(w))));
  const people = new Set(rows.map((h) => h.o.code)).size;
  const perStaff: Record<string, number> = {};
  rows.forEach((h) => { if (h.at) perStaff[h.by || "not recorded"] = (perStaff[h.by || "not recorded"] ?? 0) + h.r.qty; });

  async function run(work: () => Promise<string>) {
    setBusy(true); setError(""); setMessage("");
    try { setMessage(await work()); await refresh(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "That didn’t work."); }
    finally { setBusy(false); }
  }

  const undo = (h: HRow) => {
    if (!confirm(`${h.r.qty} × ${pieceText(h.r)} goes back to “still to collect” for ${h.o.buyer.name} (${h.o.code}). Only do this if it wasn’t actually handed over.`)) return;
    void run(async () => { await adminApi(`orders/${h.o.code}/handover/`, { method: "POST", body: { pieces: [h.r.id], undo: true } }); return "Hand-over undone."; });
  };

  const runCheck = () => run(async () => {
    const result = await adminApi<Check>("handover-check/");
    setCheck(result);
    return `${result.texted} ${result.texted === 1 ? "person was" : "people were"} texted about a hand-over. ${result.missing.length ? `${result.in_record} are in the record; ${result.missing.length} ${result.missing.length === 1 ? "isn’t" : "aren’t"} (below).` : "All of them are in the record."}`;
  });
  const restore = (m: Check["missing"][number]) => {
    const order = board?.orders.find((o) => o.code === m.code);
    const give = order?.pieces.filter((p) => !p.handed_at).map((p) => p.id) ?? [];
    if (!order || !give.length) return void runCheck();
    if (!confirm(`Record everything in ${order.code} as collected by ${order.buyer.name} on ${when(m.text_at)} (when they were texted)? No new text is sent. If an admin undid this on purpose, cancel.`)) return;
    void run(async () => {
      await adminApi(`orders/${order.code}/handover/`, { method: "POST", body: { pieces: give, quiet: true, at: m.text_at } });
      setCheck((c) => c && { ...c, missing: c.missing.filter((x) => x.code !== m.code), in_record: c.in_record + 1 });
      return `${order.code} recorded as collected.`;
    });
  };

  // Pieces handed out off the site: paid orders still owed this piece.
  const bfAll = useMemo(() => orders.filter((o) => o.status === "paid").flatMap(rowsOf).filter((r) => r.kind === bf.kind && !r.handed_at), [orders, bf.kind]);
  const bfSizes = [...new Set(bfAll.map((r) => r.size).filter(Boolean))];
  const bfList = bfAll.filter((r) => (!bf.size || r.size === bf.size) && (!bf.q || words(bf.q).every((w) => [r.o.buyer.name, r.o.code, r.o.legacy_ref, r.o.buyer.phone, r.person].join(" ").toLowerCase().includes(w))));
  const bfPicked = bfList.filter((r) => !off.has(r.id));
  const bfCash = orders.filter((o) => o.status === "awaiting_cash" && o.pieces.some((p) => p.kind === bf.kind)).length;
  const backfill = () => {
    const byOrder = new Map<string, number[]>();
    bfPicked.forEach((r) => byOrder.set(r.o.code, [...(byOrder.get(r.o.code) ?? []), r.id]));
    const at = (bf.at ? new Date(bf.at) : new Date()).toISOString(), giver = bf.by.trim() || (user.name ?? user.username);
    if (!bfPicked.length || !confirm(`${bfPicked.length} piece${bfPicked.length === 1 ? "" : "s"} (${KIND[bf.kind]}) for ${byOrder.size} ${byOrder.size === 1 ? "person" : "people"} get marked as handed over on ${when(at)} by ${giver}. No texts are sent. You can undo any of them below.`)) return;
    void run(async () => {
      let done = 0; const failed: string[] = [];
      for (const [code, pieces] of byOrder) {
        try { await adminApi(`orders/${code}/handover/`, { method: "POST", body: { pieces, quiet: true, at, given_by: giver } }); done++; }
        catch (failure) { failed.push(`${code}: ${failure instanceof Error ? failure.message : "failed"}`); }
      }
      setOff(new Set());
      return `Recorded ${done} ${done === 1 ? "person" : "people"}.${failed.length ? ` Not recorded: ${failed.join("; ")}` : ""}`;
    });
  };

  return <div className="admin-stack">
    <div className="admin-toolbar">
      <p className="admin-muted">Every piece given out at the desk: when, to whom, and by which helper.{isAdmin ? " Merch admins can undo a hand-over entered by mistake." : ""}</p>
      <button type="button" className="admin-button" disabled={!rows.length} onClick={() => downloadCsv(`css-handed-over-${today()}.csv`, ["Handed over", "Buyer", "Phone", "Group", "Order", "Old ref", "Qty", "Piece", "Given by", "Collected by"],
        rows.map((h) => [h.owed ? "still owed" : when(h.at), h.o.buyer.name, h.o.buyer.phone, h.o.group === "exec" ? "Executive" : "Everyone else", h.o.code, h.o.legacy_ref, h.r.qty, pieceText(h.r), h.by, h.to || (h.owed ? "" : "the buyer")]))}>Download (CSV)</button>
    </div>

    {isAdmin && <section className="admin-card">
      <h3>Check against the texts</h3>
      <p className="admin-muted">Every hand-over sends the buyer a text. This compares those texts with the record and lists anyone texted as handed over who isn’t showing.</p>
      <div className="admin-actions"><button type="button" className="admin-button" disabled={busy} onClick={() => void runCheck()}>Check now</button></div>
      {check && check.missing.map((m) => <div key={m.code} className="admin-found">
        <div><strong>{m.name}</strong><small>{m.code}{m.ref !== m.code && ` · was ${m.ref}`} · texted {when(m.text_at)} · {m.whole ? "texted as all collected" : `texted about ${m.expected} piece${m.expected === 1 ? "" : "s"}`}, record shows {m.handed} of {m.pieces}</small></div>
        {m.whole ? <button type="button" className="admin-button" disabled={busy} onClick={() => restore(m)}>Record all as collected</button> : <small className="admin-muted">Which pieces isn’t in the text log: record them below</small>}
      </div>)}
    </section>}

    {isAdmin && <details className="admin-card">
      <summary><strong>Record pieces already handed out</strong> (given out without ticking them here)</summary>
      <p className="admin-muted">Pick the piece, untick anyone who didn’t get it, and record. No texts are sent. Paid orders only, for the group picked below (Who).</p>
      <div className="admin-filter-grid">
        <label>Piece<select value={bf.kind} onChange={(e) => { setBf({ ...bf, kind: e.target.value, size: "" }); setOff(new Set()); }}>{Object.entries(KIND).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
        <label>Size<select value={bf.size} onChange={(e) => setBf({ ...bf, size: e.target.value })}><option value="">Any size</option>{bfSizes.map((s) => <option key={s}>{s}</option>)}</select></label>
        <label>Given on<input type="datetime-local" value={bf.at} onChange={(e) => setBf({ ...bf, at: e.target.value })} /></label>
        <label>Given by<input maxLength={150} value={bf.by} onChange={(e) => setBf({ ...bf, by: e.target.value })} /></label>
        <label>Search<input type="search" placeholder="Name, order code, phone" value={bf.q} onChange={(e) => setBf({ ...bf, q: e.target.value })} /></label>
      </div>
      <label className="admin-inline"><input type="checkbox" checked={bfList.every((r) => !off.has(r.id))} onChange={(e) => setOff(e.target.checked ? new Set([...off].filter((id) => !bfList.some((r) => r.id === id))) : new Set([...off, ...bfList.map((r) => r.id)]))} /> Tick everyone shown</label>
      <div className="admin-checklist">{bfList.map((r) => <label key={r.id}><input type="checkbox" checked={!off.has(r.id)} onChange={(e) => { const next = new Set(off); if (e.target.checked) next.delete(r.id); else next.add(r.id); setOff(next); }} />
        <span>{r.o.buyer.name} <small>· {r.o.code} · {r.qty} × {pieceText(r)}{r.person && ` · ${r.person}`}</small></span></label>)}
        {!bfList.length && <p className="admin-empty">Nobody here is still owed this piece.</p>}</div>
      {bfCash > 0 && <p className="admin-muted">{bfCash} order{bfCash === 1 ? "" : "s"} with cash still due aren’t listed: mark the cash received first (Orders tab).</p>}
      <div className="admin-actions"><button type="button" className="admin-button" disabled={busy || !bfPicked.length} onClick={backfill}>Record {bfPicked.length} as handed over</button></div>
    </details>}

    <div className="admin-toolbar">
      <label className="admin-inline">Who <select value={group} onChange={(e) => setGroup(e.target.value as "" | "exec" | "public")}><option value="">Everyone (executives and others)</option><option value="exec">Executives</option><option value="public">Everyone else</option></select></label>
      <label className="admin-inline">Show <select value={mode} onChange={(e) => setMode(e.target.value as "given" | "partly")}><option value="given">Pieces handed over</option><option value="partly">Partly collected: what’s still owed</option></select></label>
      <label className="admin-inline">When <select value={whenFilter} onChange={(e) => setWhen(e.target.value as "" | "today")}><option value="">Any day</option><option value="today">Today</option></select></label>
      <label className="admin-inline">Given by <select value={by} onChange={(e) => setBy(e.target.value)}><option value="">Anyone</option>{staff.map((n) => <option key={n}>{n}</option>)}</select></label>
      <input type="search" placeholder="Name, order code, phone, piece" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search hand-overs" />
    </div>
    <p className="admin-ok" role="status">{message}</p>
    <p className="admin-error" role="alert">{error}</p>
    <p>{mode === "partly"
      ? <><strong>{people}</strong> partly collected order{people === 1 ? "" : "s"}. Rows with a date were given then; <strong>Still owed</strong> is what they come back for.</>
      : <><strong>{sum(rows, (h) => h.r.qty)}</strong> piece{rows.length === 1 ? "" : "s"} to <strong>{people}</strong> {people === 1 ? "person" : "people"}{Object.keys(perStaff).length > 0 && ` · given by ${Object.entries(perStaff).map(([n, c]) => `${n} ${c}`).join(", ")}`}</>}</p>
    <div className="admin-scroll"><table className="admin-table">
      <thead><tr><th>{mode === "partly" ? "Status" : "When"}</th><th>Buyer</th><th>Order</th><th>Piece</th><th>Given by</th><th>Collected by</th>{isAdmin && <th aria-label="Undo" />}</tr></thead>
      <tbody>{rows.slice(0, 500).map((h) => <tr key={h.r.id}>
        <td>{h.owed ? <strong>Still owed</strong> : when(h.at)}</td>
        <td>{h.o.buyer.name}<small>{h.o.buyer.phone}{h.o.group === "exec" ? " · Executive" : ""}</small></td>
        <td>{h.o.code}{h.o.legacy_ref && <small>{h.o.legacy_ref}</small>}</td>
        <td>{h.r.qty} × {pieceText(h.r)}</td>
        <td>{h.by || (h.owed ? "" : "not recorded")}</td>
        <td>{h.to || (h.owed ? "" : "the buyer")}</td>
        {isAdmin && <td>{!h.owed && <button type="button" className="admin-link" disabled={busy} onClick={() => undo(h)}>Undo</button>}</td>}
      </tr>)}</tbody>
    </table></div>
    {board && !rows.length && <p className="admin-empty">{mode === "partly" ? "No partly collected orders here." : "Nothing handed over matches."}</p>}
    {rows.length > 500 && <p className="admin-muted">Showing the first 500; the download has all {rows.length}.</p>}
  </div>;
}
