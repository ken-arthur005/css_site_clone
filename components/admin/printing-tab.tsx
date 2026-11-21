"use client";

import { useMemo, useState } from "react";
import type { MerchStoreContent } from "@/types/merch-store";
import { adminApi, downloadCsv, today, when } from "./admin-api";
import { type Board, type BoardRun, type Row, KIND, backRunsOf, bySize, rowsOf, sum } from "./board";
import { useBoard } from "./board-context";

const PR_KINDS = ["tee", "pink", "gpolo", "polo", "id"];
type Line = Row & { sent: number; returned: number; handed: number; left: number; at: string; unpaid: boolean };

/** Every piece of a paid (or cash due) order, first paid first, with where it is. */
function printLines(board: Board): Line[] {
  const back = backRunsOf(board);
  return board.orders.filter((o) => ["paid", "awaiting_cash", "collected"].includes(o.status)).flatMap(rowsOf).map((r) => {
    const sent = r.run != null ? r.qty : 0;
    return { ...r, sent, returned: r.run != null && back.has(r.run) ? sent : 0, handed: r.handed_at ? r.qty : 0,
      left: r.handed_at ? 0 : r.qty - sent, at: r.o.paid_at ?? r.o.created_at, unpaid: r.o.status === "awaiting_cash" };
  }).sort((a, b) => a.at.localeCompare(b.at) || a.o.code.localeCompare(b.o.code) || a.id - b.id);
}

// Sheet item names, loosely: "Pink October tee", "General Lacoste", "Exec Lacoste", "ID card", "CSS Tee".
const KIND_WORDS: [string, string][] = [["pink", "pink"], ["october", "pink"], ["id card", "id"], ["exec", "polo"], ["general", "gpolo"], ["lacoste", "gpolo"], ["polo", "polo"], ["tee", "tee"]];
const kindOf = (text: string) => KIND_WORDS.find(([w]) => text.toLowerCase().includes(w))?.[1] ?? "";
type SheetRow = { raw: string; kind: string; colorway: string; back: string; sizes: [string, number][]; bad: string };
function parseSheet(text: string): SheetRow[] {
  return text.split("\n").map((raw) => raw.replace(/\(.*?\)/g, "").trim()).filter((r) => r && !r.startsWith("#")).map((raw) => {
    const parts = raw.split("|").map((x) => x.trim());
    const kind = Object.keys(KIND).find((k) => KIND[k].toLowerCase() === parts[0].toLowerCase()) ?? kindOf(parts[0]);
    const last = parts.length > 1 ? parts[parts.length - 1] : "";
    const sizes: [string, number][] = /^\d+$/.test(last) ? [["", Number(last)]] : [...last.matchAll(/([a-z0-9]+)\s*[:=]?\s+(\d+)/gi)].map((m) => [m[1].toUpperCase(), Number(m[2])]);
    return { raw, kind, colorway: parts.length > 3 ? parts[1] : parts.length === 3 && kind === "tee" ? parts[1] : "", back: parts.length > 3 ? parts[2] : "", sizes,
      bad: !kind ? "item not recognised" : !sizes.length ? "no sizes" : "" };
  });
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- same props as the other tabs
export function PrintingTab({ content: _content }: { content: MerchStoreContent }) {
  const { board, refresh, error: loadError } = useBoard();
  const [mode, setMode] = useState<"next" | "sheet">("next");
  const [kind, setKind] = useState("tee");
  const [who, setWho] = useState<"" | "exec" | "public">("");
  const [want, setWant] = useState("");
  const [runId, setRunId] = useState("");
  const [name, setName] = useState("");
  const [sheet, setSheet] = useState("");
  const [cash, setCash] = useState(false);
  const [qKind, setQKind] = useState("");
  const [qText, setQText] = useState("");
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const lines = useMemo(() => (board ? printLines(board) : []), [board]);
  const runs = board?.runs ?? [];
  const openRuns = runs.filter((r) => !r.back_at);

  // What the send form would record, and (sheet mode) how each sheet row matched.
  const plan = useMemo(() => {
    const pool = lines.filter((l) => l.left > 0 && (!who || l.o.group === who) && (cash || !l.unpaid) && (l.o.status === "paid" || l.unpaid));
    const take: Line[] = [], used = new Set<number>();
    const grab = (match: (l: Line) => boolean, n: number) => {
      let left = n;
      for (const l of pool) {
        if (left <= 0) break;
        if (used.has(l.id) || !match(l)) continue;
        take.push(l); used.add(l.id); left -= l.left;
      }
      return n - Math.max(left, 0);
    };
    if (mode === "next") {
      const n = Math.max(0, parseInt(want, 10) || 0);
      grab((l) => l.kind === kind, n);
      return { take, want: n, inLine: sum(pool.filter((l) => l.kind === kind), (l) => l.left), rows: [] as (SheetRow & { cells: { size: string; want: number; got: number; already: number }[] })[] };
    }
    const same = (a: string, b: string) => !a || b.toLowerCase() === a.toLowerCase() || (a.length > 3 && b.toLowerCase().includes(a.toLowerCase()));
    const cell = (r: SheetRow, size: string) => (l: Row) => l.kind === r.kind && same(r.colorway, l.colorway_label) && same(r.back, l.back_label) && (!size || (l.size || "").toUpperCase() === size);
    const inRun = runId ? lines.filter((l) => String(l.run) === runId) : [];
    const rows = parseSheet(sheet).map((r) => ({ ...r, cells: r.bad ? [] : r.sizes.map(([size, n]) => {
      const already = Math.min(n, sum(inRun.filter(cell(r, size)), (l) => l.sent));
      return { size, want: n, already, got: already + grab(cell(r, size), n - already) };
    }) }));
    return { take, want: sum(rows, (r) => sum(r.cells, (c) => c.want)), inLine: 0, rows };
  }, [lines, mode, kind, who, want, cash, sheet, runId]);
  const got = sum(plan.take, (l) => l.left);
  const describe = (list: { kind: string; left: number }[]) => PR_KINDS.map((k) => [k, sum(list.filter((x) => x.kind === k), (x) => x.left)] as const).filter(([, n]) => n).map(([k, n]) => `${n} × ${KIND[k]}`).join(", ");

  async function run(work: () => Promise<string>) {
    setBusy(true); setError(""); setMessage("");
    try { setMessage(await work()); await refresh(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "That didn’t work."); }
    finally { setBusy(false); }
  }

  const send = () => {
    const target = openRuns.find((r) => String(r.id) === runId);
    const label = target ? `“${target.name}”` : `a new batch, “${name || `Batch ${runs.length + 1}`}”`;
    if (!confirm(`${describe(plan.take)}, first paid first, go into ${label}. Buyers following their order see “Printing”.`)) return;
    void run(async () => {
      const batch = await adminApi<{ id: number; name: string }>("print-runs/", { method: "POST", body: { pieces: plan.take.map((l) => l.id), name: name || `Batch ${runs.length + 1}`, run: target?.id ?? null, cash_due: cash } });
      setWant(""); setName(""); setSheet(""); setRunId(String(batch.id));
      return `${got} piece${got === 1 ? "" : "s"} recorded as sent to the printer in “${batch.name}” (${describe(plan.take)}).`;
    });
  };

  const batchAction = (r: BoardRun, act: "back" | "notback" | "rename" | "delete") => {
    if (act === "rename") {
      const next = prompt("New name for this batch", r.name);
      if (!next?.trim()) return;
      return void run(async () => { await adminApi(`print-runs/${r.id}/`, { method: "PATCH", body: { name: next.trim() } }); return `Renamed to “${next.trim()}”.`; });
    }
    if (act === "back") {
      if (!confirm(`Everything in “${r.name}” is back. Buyers whose whole order is now back get a “ready for pickup” text (exec packs only once the tee, polo and ID card are all back).`)) return;
      return void run(async () => { const res = await adminApi<{ ready: string[] }>(`print-runs/${r.id}/back/`, { method: "POST" }); return `“${r.name}” is back. ${res.ready.length} order${res.ready.length === 1 ? " is" : "s are"} now complete and ready for pickup.`; });
    }
    if (act === "notback") {
      if (!confirm(`“${r.name}” goes back to “at the printer”. Orders that were ready only because of it stop showing as ready (no texts are sent).`)) return;
      return void run(async () => { const res = await adminApi<{ not_ready: number }>(`print-runs/${r.id}/not-back/`, { method: "POST" }); return `“${r.name}” is at the printer again; ${res.not_ready} order(s) no longer ready.`; });
    }
    if (!confirm(`Takes every piece in “${r.name}” off the printer and puts it back in line. Use this for a batch recorded by mistake.`)) return;
    void run(async () => { await adminApi(`print-runs/${r.id}/`, { method: "DELETE" }); return `Undid “${r.name}”.`; });
  };

  const batchCsv = (r: BoardRun) => downloadCsv(`css-${r.name.replace(/[^\w-]+/g, "-").toLowerCase()}-${today()}.csv`,
    ["Order", "Old ref", "Buyer", "Phone", "Item", "Colourway", "Back", "Size", "Qty", "Name", "Committee", "Bought as", "Paid at", "Group"],
    lines.filter((l) => l.run === r.id).map((l) => [l.o.code, l.o.legacy_ref, l.o.buyer.name, l.o.buyer.phone, KIND[l.kind] ?? l.label, l.colorway_label, l.kind === "tee" ? l.back_label : "", l.size, l.sent, l.person, l.committee, l.via, when(l.o.paid_at), l.o.group === "exec" ? "Executive" : "Everyone else"]));

  // Orders sent / yet to be sent.
  const perOrder = new Map<string, { sent: boolean; left: boolean }>();
  lines.forEach((l) => { const s = perOrder.get(l.o.code) ?? { sent: false, left: false }; s.sent ||= l.sent > 0; s.left ||= !l.unpaid && l.left > 0; perOrder.set(l.o.code, s); });
  const sentOrders = [...perOrder.values()].filter((s) => s.sent).length, leftOrders = [...perOrder.values()].filter((s) => s.left).length;
  const head: [string, (l: Line) => number][] = [["Paid for", (l) => (l.unpaid ? 0 : l.qty)], ["Sent to printer", (l) => l.sent], ["Back from printer", (l) => l.returned],
    ["Handed over", (l) => l.handed], ["Still to send", (l) => (l.unpaid ? 0 : l.left)], ["Exec cash not paid yet", (l) => (l.unpaid ? l.left : 0)]];

  const queue = lines.filter((l) => l.left > 0 && (!qKind || l.kind === qKind));
  const pos = new Map(queue.map((l, i) => [l.id, i + 1]));
  const shownQueue = queue.filter((l) => !qText || [l.o.code, l.o.legacy_ref, l.o.buyer.name, l.o.buyer.phone].join(" ").toLowerCase().includes(qText.toLowerCase()));
  const unpaidLeft = sum(queue.filter((l) => l.unpaid), (l) => l.left);

  return <div className="admin-stack">
    <p className="admin-muted">Every piece, first paid first printed. Record each batch you send to the printer, then mark it back when it returns: buyers whose whole order is back get the “ready for pickup” text.</p>
    <p className="admin-error" role="alert">{loadError}</p>
    <div className="admin-totals">
      <div><strong>{sentOrders}</strong><span>Orders sent to printer</span><small>{sentOrders && leftOrders ? "Partly sent orders appear in both" : "Paid or collected orders only"}</small></div>
      <div><strong>{leftOrders}</strong><span>Orders yet to be sent</span><small>At least one piece still in line</small></div>
    </div>
    <section className="admin-card">
      <h3>Where every piece is</h3>
      <div className="admin-scroll"><table className="admin-table admin-table--matrix">
        <thead><tr><th>Item</th>{head.map(([h]) => <th key={h} className="admin-num">{h}</th>)}</tr></thead>
        <tbody>{PR_KINDS.map((k) => <tr key={k}><td>{KIND[k]}</td>{head.map(([h, f]) => <td key={h} className="admin-num">{h === "Still to send" ? <strong>{sum(lines.filter((l) => l.kind === k), f)}</strong> : sum(lines.filter((l) => l.kind === k), f)}</td>)}</tr>)}</tbody>
      </table></div>
      {!runs.length && <p className="admin-flag">No batches recorded yet. Record what’s already at the printer below (first paid first); everything else stays in line.</p>}
    </section>

    <section className="admin-card">
      <h3>Send to the printer</h3>
      <p className="admin-muted">Takes pieces in the order people paid. Use this for a batch you’re sending now, or one you already sent.</p>
      <div className="admin-filter-grid">
        <label>How<select value={mode} onChange={(e) => setMode(e.target.value as "next" | "sheet")}><option value="next">The next ones in line</option><option value="sheet">Match a print sheet</option></select></label>
        {mode === "next" && <label>Item<select value={kind} onChange={(e) => setKind(e.target.value)}>{PR_KINDS.map((k) => <option key={k} value={k}>{KIND[k]}</option>)}</select></label>}
        <label>Whose<select value={who} onChange={(e) => setWho(e.target.value as "" | "exec" | "public")}><option value="">Everyone, first paid first</option><option value="exec">Executive packs only</option><option value="public">Everyone else only</option></select></label>
        {mode === "next" && <label>How many<input type="number" min={1} inputMode="numeric" value={want} onChange={(e) => setWant(e.target.value)} /></label>}
        <label>Batch<select value={runId} onChange={(e) => setRunId(e.target.value)}><option value="">New batch</option>{openRuns.map((r) => <option key={r.id} value={String(r.id)}>{r.name} (add to it)</option>)}</select></label>
        {!runId && <label>New batch name<input maxLength={80} value={name} placeholder={`Batch ${runs.length + 1}`} onChange={(e) => setName(e.target.value)} /></label>}
      </div>
      {mode === "sheet" && <label className="admin-form"><span>The print sheet, one row per line: item | colourway | back | sizes. For each row, the first people who paid for exactly that get it.</span>
        <textarea rows={8} spellCheck={false} value={sheet} onChange={(e) => setSheet(e.target.value)} placeholder={"CSS Tee | Blue Screen | Spec Sheet | M 4, L 4, XL 5, XXL 2\nPink October Tee | M 3, L 8, XL 1\nGeneral Lacoste | S 7, M 32, L 36\nExec Polo | 60   (a number alone: any size)"} /></label>}
      <label className="admin-inline"><input type="checkbox" checked={cash} onChange={(e) => setCash(e.target.checked)} /> Include exec cash orders that aren’t paid yet</label>
      <div className="admin-preview">
        {mode === "next" ? (!plan.want ? <p>{plan.inLine} × {KIND[kind]} still in line for this. Enter how many are going to the printer.</p>
          : !got ? <p>Nobody is in line for {KIND[kind]}.</p>
          : <p><strong>{got} × {KIND[kind]}</strong>{got < plan.want ? ` (only ${got} in line)` : ""}: from {plan.take[0].o.buyer.name} (paid {when(plan.take[0].at)}) to {plan.take[plan.take.length - 1].o.buyer.name} (paid {when(plan.take[plan.take.length - 1].at)}).<br />By size: {bySize(plan.take.map((l) => ({ size: l.size, qty: l.left })))}.<br />{plan.inLine - got} still in line after this.</p>)
          : !plan.rows.length ? <p>Paste or type the print sheet above.</p>
          : <><p><strong>{got + sum(plan.rows, (r) => sum(r.cells, (c) => c.already))} of {plan.want} matched</strong>{got ? `: ${describe(plan.take)} to record` : ""}. Not matched means nobody (in this group) is waiting for it: extras, or already recorded.</p>
            <table className="admin-table admin-table--matrix"><tbody>{plan.rows.map((r) => { const g = sum(r.cells, (c) => c.got), w = sum(r.cells, (c) => c.want);
              return <tr key={r.raw}><td>{r.raw}{r.bad ? <small className="admin-error">{r.bad}</small> : r.cells.filter((c) => c.got < c.want).map((c) => <small key={c.size} className="admin-error">{c.size || "any size"}: {c.got} of {c.want}</small>)}</td><td className="admin-num" data-short={g < w || undefined}>{g} / {w}</td></tr>; })}</tbody></table></>}
      </div>
      <div className="admin-actions"><button type="button" className="admin-button" disabled={busy || !got} onClick={send}>Record {got || ""} as sent to printer</button></div>
      <p className="admin-ok" role="status">{message}</p>
      <p className="admin-error" role="alert">{error}</p>
    </section>

    <section className="admin-card">
      <h3>Batches</h3>
      {!runs.length && <p className="admin-empty">None yet.</p>}
      <div className="admin-runs">{[...runs].reverse().map((r) => {
        const mine = lines.filter((l) => l.run === r.id);
        const orders = new Set(mine.map((l) => l.o.code)).size;
        return <article key={r.id} className="admin-run" data-back={!!r.back_at || undefined}>
          <h4>{r.name} <span className="admin-badge" data-stage={r.back_at ? "ready" : "printing"}>{r.back_at ? `Back ${when(r.back_at)}` : "At the printer"}</span></h4>
          <p className="admin-muted">Sent {when(r.created_at)}{r.created_by && ` by ${r.created_by}`} · {orders} order{orders === 1 ? "" : "s"}</p>
          {PR_KINDS.filter((k) => mine.some((l) => l.kind === k)).map((k) => { const ks = mine.filter((l) => l.kind === k);
            return <p key={k}><strong>{sum(ks, (l) => l.sent)} × {KIND[k]}</strong> <span className="admin-muted">{bySize(ks.map((l) => ({ size: l.size, qty: l.sent })))}</span></p>; })}
          {!mine.length && <p className="admin-muted">Nothing in it any more.</p>}
          <div className="admin-actions">
            {r.back_at ? <button type="button" className="admin-button admin-button--ghost" disabled={busy} onClick={() => batchAction(r, "notback")}>Not back yet</button>
              : <button type="button" className="admin-button" disabled={busy} onClick={() => batchAction(r, "back")}>Back from printer</button>}
            <button type="button" className="admin-button admin-button--ghost" onClick={() => batchCsv(r)}>List (CSV)</button>
            <button type="button" className="admin-button admin-button--ghost" disabled={busy} onClick={() => batchAction(r, "rename")}>Rename</button>
            {!r.back_at && <button type="button" className="admin-link" disabled={busy} onClick={() => batchAction(r, "delete")}>Undo this batch</button>}
          </div>
        </article>;
      })}</div>
    </section>

    <section className="admin-card">
      <h3>Next in line</h3>
      <div className="admin-toolbar">
        <label className="admin-inline">Item <select value={qKind} onChange={(e) => { setQKind(e.target.value); setAll(false); }}><option value="">Every item</option>{PR_KINDS.map((k) => <option key={k} value={k}>{KIND[k]}</option>)}</select></label>
        <input type="search" placeholder="Name, order code, phone" value={qText} onChange={(e) => { setQText(e.target.value); setAll(false); }} aria-label="Search the queue" />
        <button type="button" className="admin-button admin-button--ghost" disabled={!queue.length} onClick={() => downloadCsv(`css-print-queue-${today()}.csv`, ["#", "Paid", "Order", "Buyer", "Item", "Size", "Colourway / back", "Qty", "Bought as", "Cash due"],
          queue.map((l) => [pos.get(l.id), when(l.at), l.o.code, l.o.buyer.name, KIND[l.kind] ?? l.label, l.size, [l.colorway_label, l.kind === "tee" ? l.back_label : ""].filter(Boolean).join(" / "), l.left, l.via, l.unpaid ? "yes" : ""]))}>Export queue</button>
      </div>
      <p>{sum(queue, (l) => l.left)} piece(s) not sent to the printer yet{unpaidLeft ? ` (${unpaidLeft} from exec cash orders not paid yet)` : ""}. The top of the list is next.</p>
      <div className="admin-scroll"><table className="admin-table">
        <thead><tr><th>#</th><th>Paid</th><th>Order</th><th>Buyer</th><th>Item</th><th>Size</th><th>Colourway / back</th><th className="admin-num">Qty</th><th>Bought as</th></tr></thead>
        <tbody>{(all ? shownQueue : shownQueue.slice(0, 100)).map((l) => <tr key={l.id}>
          <td>{pos.get(l.id)}</td><td>{when(l.at)}{l.unpaid && <small className="admin-error">cash due</small>}</td><td>{l.o.code}{l.o.legacy_ref && <small>{l.o.legacy_ref}</small>}</td><td>{l.o.buyer.name}</td>
          <td>{KIND[l.kind] ?? l.label}</td><td><strong>{l.size || "—"}</strong></td><td>{[l.colorway_label, l.kind === "tee" ? l.back_label : ""].filter(Boolean).join(" / ")}</td><td className="admin-num">{l.left}</td><td>{l.via}</td>
        </tr>)}</tbody>
      </table></div>
      {!queue.length && board && <p className="admin-empty">Nothing waiting.</p>}
      {!all && shownQueue.length > 100 && <button type="button" className="admin-button admin-button--ghost" onClick={() => setAll(true)}>Show everyone ({shownQueue.length})</button>}
    </section>
  </div>;
}
