"use client";

import { useMemo } from "react";
import type { MerchStoreContent } from "@/types/merch-store";
import { downloadCsv, today } from "./admin-api";
import { type Row, KIND, KINDS, NO_FILTERS, SIZE_ORDER, STATUS_LABEL, filtered, sizeRank, sum, unpaidUnits } from "./board";
import { BoardHeader, useBoard, useFiltered } from "./board-context";
import { lacosteWorkbook, openLacostePdf, openPrintSheet } from "./print-docs";

type MatrixRow = { key: string; kind: string; cells: [string, string, string]; by: Record<string, number>; total: number };

/** Rows: item · colourway · back; columns: sizes (as the old Counts tab). */
export function countRows(rows: Row[]) {
  const map = new Map<string, MatrixRow>();
  for (const r of rows) {
    const cells: [string, string, string] = [KIND[r.kind] ?? r.label, r.colorway_label || "—", r.kind === "tee" ? r.back_label || "—" : "—"];
    const key = cells.join("|");
    const row = map.get(key) ?? { key, kind: r.kind, cells, by: {}, total: 0 };
    row.by[r.size || "—"] = (row.by[r.size || "—"] ?? 0) + r.qty;
    row.total += r.qty;
    map.set(key, row);
  }
  const used = new Set(rows.map((r) => r.size || "—"));
  const sizes = [...SIZE_ORDER, ...[...used].filter((s) => !SIZE_ORDER.includes(s)).sort((a, b) => sizeRank(a) - sizeRank(b))].filter((s) => used.has(s));
  const list = [...map.values()].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.key.localeCompare(b.key));
  return { list, sizes };
}

export function CountsTab({ content }: { content: MerchStoreContent }) {
  const { board, filters } = useBoard();
  const { rows } = useFiltered();
  const { list, sizes } = useMemo(() => countRows(rows), [rows]);

  // Packages bought: every order (both groups side by side), other filters applied.
  const packages = useMemo(() => {
    if (!board) return [];
    const { orders } = filtered(board, { ...filters, group: "" });
    const map = new Map<string, { exec: number; public: number }>();
    orders.forEach((o) => o.lines.forEach((l) => {
      const row = map.get(l.name) ?? { exec: 0, public: 0 };
      row[o.group] += l.qty; map.set(l.name, row);
    }));
    return [...map.entries()].sort((a, b) => (b[1].exec + b[1].public) - (a[1].exec + a[1].public));
  }, [board, filters]);

  // The Lacoste list: every order, with only the status and date filters applied.
  const lacosteRows = useMemo(() => board ? filtered(board, { ...NO_FILTERS, status: filters.status, from: filters.from, to: filters.to }).rows : [], [board, filters.status, filters.from, filters.to]);

  const byKind: Record<string, number> = {};
  rows.forEach((r) => { byKind[r.kind] = (byKind[r.kind] ?? 0) + r.qty; });
  const unpaid = unpaidUnits(rows);
  const colTotal = (s: string) => sum(list, (r) => r.by[s] ?? 0);
  const filterText = Object.entries(filters).filter(([k, v]) => v && !(k === "status" && v === "confirmed")).map(([k, v]) => `${k}: ${v}`).join(" · ");
  const statusText = filters.status === "confirmed" ? "Confirmed" : filters.status === "paidonly" ? "Paid only" : filters.status ? STATUS_LABEL[filters.status as keyof typeof STATUS_LABEL] ?? filters.status : "All statuses";
  const popupBlocked = () => alert("Allow pop-ups for this page to open it.");

  return <div className="admin-stack">
    <BoardHeader />
    <div className="admin-toolbar admin-no-print">
      <p className="admin-muted">How many of each item, colourway and back design, by size. Send this to the printer.</p>
      <button type="button" className="admin-button" disabled={!rows.length} onClick={() => { if (!openPrintSheet(rows, content, filterText)) popupBlocked(); }}>Print sheet (PDF)</button>
      <button type="button" className="admin-button admin-button--ghost" disabled={!lacosteRows.length} onClick={() => { if (!openLacostePdf(lacosteRows, statusText)) popupBlocked(); }}>Lacoste list (PDF)</button>
      <button type="button" className="admin-button admin-button--ghost" disabled={!lacosteRows.length} onClick={() => lacosteWorkbook(lacosteRows)}>Lacoste list (Excel)</button>
      <button type="button" className="admin-button admin-button--ghost" disabled={!list.length} onClick={() => downloadCsv(`css-counts-${today()}.csv`, ["Item", "Colourway", "Back", ...sizes.map((s) => (s === "—" ? "No size" : s)), "Total"],
        [...list.map((r) => [...r.cells, ...sizes.map((s) => r.by[s] ?? 0), r.total]), ["TOTAL", "", "", ...sizes.map(colTotal), sum(list, (r) => r.total)]])}>Download counts (CSV)</button>
    </div>

    <section className="admin-card">
      <h3>Packages bought</h3>
      <p className="admin-muted">Executives and everyone else side by side (the Who filter doesn’t narrow this table).</p>
      {packages.length ? <table className="admin-table admin-table--matrix">
        <thead><tr><th>Package / item</th><th className="admin-num">Executives</th><th className="admin-num">Everyone else</th><th className="admin-num">Total</th></tr></thead>
        <tbody>{packages.map(([name, r]) => <tr key={name}><td>{name}</td><td className="admin-num">{r.exec}</td><td className="admin-num">{r.public}</td><td className="admin-num"><strong>{r.exec + r.public}</strong></td></tr>)}</tbody>
        <tfoot><tr><td>Total</td><td className="admin-num">{sum(packages, ([, r]) => r.exec)}</td><td className="admin-num">{sum(packages, ([, r]) => r.public)}</td><td className="admin-num"><strong>{sum(packages, ([, r]) => r.exec + r.public)}</strong></td></tr></tfoot>
      </table> : <p className="admin-empty">Nothing matches these filters.</p>}
    </section>

    <section className="admin-card">
      <h3>Pieces by size</h3>
      {unpaid > 0 && <p className="admin-flag">{unpaid} of these pieces are from cash orders that aren’t paid yet. To print only what’s paid, set Status to “Paid only”.</p>}
      <div className="admin-totals">{KINDS.filter((k) => byKind[k]).map((k) => <div key={k}><strong>{byKind[k]}</strong><span>{KIND[k]}</span></div>)}</div>
      {list.length ? <div className="admin-scroll"><table className="admin-table admin-table--matrix">
        <thead><tr><th>Item</th><th>Colourway</th><th>Back</th>{sizes.map((s) => <th key={s} className="admin-num">{s === "—" ? "No size" : s}</th>)}<th className="admin-num">Total</th></tr></thead>
        <tbody>{list.map((r) => <tr key={r.key}>{r.cells.map((c, i) => <td key={i}>{c}</td>)}{sizes.map((s) => <td key={s} className="admin-num" data-zero={!r.by[s] || undefined}>{r.by[s] ?? 0}</td>)}<td className="admin-num"><strong>{r.total}</strong></td></tr>)}</tbody>
        <tfoot><tr><td colSpan={3}>Total</td>{sizes.map((s) => <td key={s} className="admin-num">{colTotal(s)}</td>)}<td className="admin-num"><strong>{sum(list, (r) => r.total)}</strong></td></tr></tfoot>
      </table></div> : board && <p className="admin-empty">Nothing matches these filters.</p>}
    </section>
  </div>;
}
