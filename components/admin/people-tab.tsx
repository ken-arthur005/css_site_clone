"use client";

import { useEffect, useMemo, useState } from "react";
import type { MerchStoreContent } from "@/types/merch-store";
import { downloadCsv, today, when } from "./admin-api";
import { type Row, KIND, PAY_LABEL, PIECE_STAGE, POLO_LINE, STATUS_LABEL, backRunsOf, pieceStage } from "./board";
import { BoardHeader, useBoard, useFiltered } from "./board-context";

type Column = [key: string, label: string, get: (row: Row) => string | number];

const PRESETS: Record<string, { label: string; cols: string[] }> = {
  default: { label: "Default", cols: ["order", "buyer", "phone", "item", "colorway", "size", "back", "name", "committee", "role", "qty", "payment", "status"] },
  tee: { label: "Tee printing", cols: ["order", "buyer", "item", "colorway", "shirt", "print", "back", "size", "qty"] },
  polo: { label: "Polo printing", cols: ["order", "buyer", "colorway", "shirt", "print", "size", "committee", "name", "roleLine", "qty"] },
  execs: { label: "Exec names & portfolios", cols: ["name", "committee", "role", "roleLine", "item", "colorway", "size", "phone", "status", "given"] },
  contacts: { label: "Contact list", cols: ["order", "buyer", "phone", "email", "hall", "payment", "status"] },
};
const STORE_KEY = "css-admin.people-cols";

function savedCols(): string[] | null {
  try { const raw = localStorage.getItem(STORE_KEY); return raw ? JSON.parse(raw) as string[] : null; } catch { return null; }
}

/** One row per piece; pick the columns you need: the table and the download show exactly those. */
export function PeopleTab({ content }: { content: MerchStoreContent }) {
  const { board } = useBoard();
  const { rows } = useFiltered();
  const [cols, setColsState] = useState<string[]>(PRESETS.default.cols);
  useEffect(() => { const saved = savedCols(); if (saved) queueMicrotask(() => setColsState(saved)); }, []);
  const [limit, setLimit] = useState(200);

  const COLS = useMemo<Column[]>(() => {
    const cws = new Map(content.products.flatMap((p) => p.colourways).map((cw) => [cw.name, cw]));
    const backRuns = board ? backRunsOf(board) : new Set<number>();
    const runName = new Map(board?.runs.map((r) => [r.id, r.name]) ?? []);
    const personal = (r: Row) => r.kind === "polo" || r.kind === "id";
    return [
      ["order", "Order", (r) => r.o.code], ["ref", "Old ref", (r) => r.o.legacy_ref ?? ""], ["date", "Date", (r) => r.o.created_at.slice(0, 10)],
      ["buyer", "Buyer", (r) => r.o.buyer.name], ["phone", "Phone", (r) => r.o.buyer.phone], ["email", "Email", (r) => r.o.buyer.email], ["hall", "Hall", (r) => r.o.buyer.hall],
      ["item", "Item", (r) => KIND[r.kind] ?? r.label], ["via", "Bought as", (r) => r.via],
      ["colorway", "Colourway", (r) => r.colorway_label], ["shirt", "Shirt colour", (r) => cws.get(r.colorway_label)?.base ?? ""], ["print", "Print colour", (r) => cws.get(r.colorway_label)?.print ?? ""],
      ["size", "Size", (r) => r.size], ["back", "Back design", (r) => (r.kind === "tee" ? r.back_label : "")], ["fit", "Fit", (r) => r.fit],
      ["name", "Name", (r) => r.person], ["committee", "Committee", (r) => r.committee],
      ["role", "Role", (r) => (personal(r) ? r.role : "")], ["roleLine", "Polo 3rd line", (r) => (r.kind === "polo" ? POLO_LINE[r.role] ?? "" : "")],
      ["photo", "ID photo", (r) => (r.kind === "id" && r.l.card?.has_photo ? "yes" : "")], ["verified", "ID verified", (r) => (r.kind === "id" ? (r.l.card?.approved ? "yes" : "no") : "")],
      ["qty", "Qty", (r) => r.qty], ["payment", "Payment", (r) => PAY_LABEL[r.o.payment]], ["status", "Status", (r) => STATUS_LABEL[r.o.status]],
      ["stage", "Stage", (r) => PIECE_STAGE[pieceStage(r, backRuns)]], ["batch", "Print batch", (r) => (r.run ? runName.get(r.run) ?? "" : "")],
      ["edited", "Edited", (r) => (r.o.edited ? "yes" : "")], ["given", "Handed over", (r) => (r.handed_at ? when(r.handed_at) : "")], ["givenBy", "Given by", (r) => r.handed_by],
    ];
  }, [board, content]);

  function setCols(next: string[]) {
    setColsState(next);
    try { localStorage.setItem(STORE_KEY, JSON.stringify(next)); } catch { /* storage off */ }
  }
  const shown = COLS.filter(([key]) => cols.includes(key));

  return <div className="admin-stack">
    <BoardHeader />
    <section className="admin-card">
      <div className="admin-toolbar">
        <p className="admin-muted">One row per piece. Pick the columns you need: the table and the download show exactly those.</p>
        <button type="button" className="admin-button" disabled={!rows.length} onClick={() => downloadCsv(`css-who-ordered-what-${today()}.csv`, shown.map(([, label]) => label), rows.map((r) => shown.map(([, , get]) => get(r))))}>Download these columns (CSV)</button>
      </div>
      <details className="admin-cols">
        <summary>Columns ({shown.length} of {COLS.length}) · click to choose</summary>
        <div className="admin-toolbar"><span className="admin-muted">Quick sets:</span>
          {Object.entries(PRESETS).map(([key, preset]) => <button key={key} type="button" className="admin-button admin-button--ghost" onClick={() => setCols(preset.cols)}>{preset.label}</button>)}
          <button type="button" className="admin-button admin-button--ghost" onClick={() => setCols(COLS.map(([key]) => key))}>Everything</button>
        </div>
        <div className="admin-checks">{COLS.map(([key, label]) => <label key={key}><input type="checkbox" checked={cols.includes(key)} onChange={(e) => setCols(e.target.checked ? COLS.map(([k]) => k).filter((k) => k === key || cols.includes(k)) : cols.filter((k) => k !== key))} /> {label}</label>)}</div>
      </details>
      <div className="admin-scroll"><table className="admin-table admin-table--wide">
        <thead><tr>{shown.map(([key, label]) => <th key={key}>{label}</th>)}</tr></thead>
        <tbody>{rows.slice(0, limit).map((r) => <tr key={r.id}>{shown.map(([key, , get]) => {
          const value = get(r);
          return <td key={key} className={key === "qty" ? "admin-num" : undefined}>{key === "size" || key === "name" ? <strong>{value || "—"}</strong> : value === "" ? "—" : value}</td>;
        })}</tr>)}</tbody>
      </table></div>
      {board && !rows.length && <p className="admin-empty">Nothing matches these filters.</p>}
      {rows.length > limit && <button type="button" className="admin-button admin-button--ghost" onClick={() => setLimit(limit + 500)}>Show more ({rows.length - limit} not shown; the download has them all)</button>}
    </section>
  </div>;
}
