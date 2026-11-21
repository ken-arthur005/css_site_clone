"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { adminApi, cedis } from "./admin-api";
import { type Board, type Filters, KIND, NO_FILTERS, SIZE_ORDER, STATUS_LABEL, filtered, filtersOn, sizeRank, stats } from "./board";

type BoardState = {
  board: Board | null; error: string; loading: boolean; loadedAt: number;
  refresh: () => Promise<void>;
  filters: Filters; setFilters: (next: Filters) => void;
};

const BoardContext = createContext<BoardState | null>(null);

/** Loads the working set once for the whole dashboard; tabs share it and its filters. */
export function BoardProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadedAt, setLoadedAt] = useState(0);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const busy = useRef<Promise<void> | null>(null);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    if (busy.current) return busy.current;
    setLoading(true);
    busy.current = adminApi<Board>("board/")
      .then((data) => { setBoard(data); setError(""); setLoadedAt(Date.now()); })
      .catch((failure) => setError(failure instanceof Error ? failure.message : "The orders couldn’t be loaded."))
      .finally(() => { setLoading(false); busy.current = null; });
    return busy.current;
  }, [enabled]);

  useEffect(() => { queueMicrotask(() => void refresh()); }, [refresh]);

  const value = useMemo(() => ({ board, error, loading, loadedAt, refresh, filters, setFilters }), [board, error, loading, loadedAt, refresh, filters]);
  return <BoardContext.Provider value={value}>{children}</BoardContext.Provider>;
}

export function useBoard(): BoardState {
  const state = useContext(BoardContext);
  if (!state) throw new Error("useBoard needs a BoardProvider");
  return state;
}

/** The filtered pieces and orders for the shared filters. */
export function useFiltered() {
  const { board, filters } = useBoard();
  return useMemo(() => (board ? filtered(board, filters) : { rows: [], orders: [] }), [board, filters]);
}

/** Stat cards: orders, pieces, money in, cash still due, at the printer. */
export function BoardStats() {
  const { board } = useBoard();
  const { rows, orders } = useFiltered();
  if (!board) return null;
  const s = stats(board, rows, orders);
  return <div className="admin-totals admin-stats">
    <div><strong>{s.orders}</strong><span>Orders</span></div>
    <div><strong>{s.pieces}</strong><span>Pieces</span></div>
    <div><strong>{cedis(s.moneyIn)}</strong><span>Money in</span><small>{s.paidOrders} paid order{s.paidOrders === 1 ? "" : "s"}</small></div>
    <div data-tone={s.cashDue ? "bad" : undefined}><strong>{cedis(s.cashDue)}</strong><span>Cash still due</span><small>{s.cashDueOrders} order{s.cashDueOrders === 1 ? "" : "s"}</small></div>
    {board.runs.length > 0 && <div><strong>{s.atPrinter}</strong><span>At the printer</span><small>{s.notSent} not sent yet</small></div>}
  </div>;
}

/** The one set of filters (Who, status, stage, batch, payment, item, …). */
export function BoardFilters({ only }: { only?: (keyof Filters)[] }) {
  const { board, filters, setFilters, refresh, loading, loadedAt } = useBoard();
  const [open, setOpen] = useState(false);
  const { rows, orders } = useFiltered();
  const options = useMemo(() => {
    const all = board ? board.orders.flatMap((o) => o.pieces) : [];
    const uniq = (f: (p: (typeof all)[number]) => string) => [...new Set(all.map(f).filter(Boolean))].sort();
    return {
      via: uniq((p) => p.via),
      colorway: uniq((p) => p.colorway_label),
      size: [...new Set([...SIZE_ORDER, ...uniq((p) => p.size)])].sort((a, b) => sizeRank(a) - sizeRank(b)),
      back: uniq((p) => p.back_label),
    };
  }, [board]);
  const set = <K extends keyof Filters>(key: K, value: Filters[K]) => setFilters({ ...filters, [key]: value });
  const show = (key: keyof Filters) => !only || only.includes(key);
  const on = filtersOn(filters);
  const units = rows.reduce((t, r) => t + r.qty, 0);

  return <div className="admin-filters">
    <div className="admin-toolbar">
      <label className="admin-inline">Who <select value={filters.group} onChange={(e) => set("group", e.target.value as Filters["group"])}>
        <option value="">Everyone (all orders)</option><option value="public">Everyone else</option><option value="exec">Executives</option></select></label>
      <input type="search" placeholder="Search name, order code, phone, committee…" value={filters.q} onChange={(e) => set("q", e.target.value)} aria-label="Search" />
      <button type="button" className="admin-button admin-button--ghost" aria-expanded={open} onClick={() => setOpen(!open)}>Filters{on ? ` (${on} on)` : ""}</button>
      {on > 0 && <button type="button" className="admin-link" onClick={() => setFilters(NO_FILTERS)}>Clear filters</button>}
      <button type="button" className="admin-button admin-button--ghost" disabled={loading} onClick={() => void refresh()}>{loading ? "Refreshing…" : "Refresh"}</button>
      <span className="admin-muted">Showing {units} piece{units === 1 ? "" : "s"} from {orders.length} order{orders.length === 1 ? "" : "s"}{loadedAt ? ` · loaded ${new Date(loadedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : ""}</span>
    </div>
    {open && <div className="admin-filter-grid">
      {show("status") && <label>Status<select value={filters.status} onChange={(e) => set("status", e.target.value)}>
        <option value="confirmed">Confirmed (paid, collected or cash due)</option>
        <option value="paidonly">Paid only (leaves out cash not paid yet)</option>
        <option value="">All statuses</option>
        {(Object.keys(STATUS_LABEL) as (keyof typeof STATUS_LABEL)[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        <option value="partial">Partly collected (pieces still owed)</option>
      </select></label>}
      {show("stage") && <label>Stage<select value={filters.stage} onChange={(e) => set("stage", e.target.value)}>
        <option value="">Any</option><option value="none">Not sent to printer yet</option><option value="printing">At the printer</option>
        <option value="back">Back from printer (not handed over)</option><option value="handed">Handed over</option></select></label>}
      {show("run") && <label>Print batch<select value={filters.run} onChange={(e) => set("run", e.target.value)}>
        <option value="">Any</option>{board?.runs.map((r) => <option key={r.id} value={String(r.id)}>{r.name}{r.back_at ? " (back)" : ""}</option>)}</select></label>}
      {show("pay") && <label>Payment<select value={filters.pay} onChange={(e) => set("pay", e.target.value)}>
        <option value="">Any</option><option value="online">Online (MoMo / card)</option><option value="cash">Cash</option><option value="momo">MoMo at the desk</option></select></label>}
      {show("kind") && <label>Item<select value={filters.kind} onChange={(e) => set("kind", e.target.value)}>
        <option value="">Any item</option>{Object.entries(KIND).map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select></label>}
      {show("via") && <label>Bought as<select value={filters.via} onChange={(e) => set("via", e.target.value)}>
        <option value="">Any</option>{options.via.map((v) => <option key={v}>{v}</option>)}</select></label>}
      {show("colorway") && <label>Colourway<select value={filters.colorway} onChange={(e) => set("colorway", e.target.value)}>
        <option value="">Any colourway</option>{options.colorway.map((v) => <option key={v}>{v}</option>)}</select></label>}
      {show("size") && <label>Size<select value={filters.size} onChange={(e) => set("size", e.target.value)}>
        <option value="">Any size</option>{options.size.map((v) => <option key={v}>{v}</option>)}</select></label>}
      {show("back") && <label>Back design<select value={filters.back} onChange={(e) => set("back", e.target.value)}>
        <option value="">Any back</option>{options.back.map((v) => <option key={v}>{v}</option>)}</select></label>}
      {show("given") && <label>Handed over<select value={filters.given} onChange={(e) => set("given", e.target.value as Filters["given"])}>
        <option value="">Any</option><option value="no">Not yet (still owed)</option><option value="yes">Handed over</option></select></label>}
      {show("from") && <label>From<input type="date" value={filters.from} onChange={(e) => set("from", e.target.value)} /></label>}
      {show("to") && <label>To<input type="date" value={filters.to} onChange={(e) => set("to", e.target.value)} /></label>}
    </div>}
  </div>;
}

/** Stats and filters together, as at the top of the old dashboard. */
export function BoardHeader() {
  const { error, board } = useBoard();
  return <div className="admin-stack admin-board-head admin-no-print">
    {!board && !error && <p className="admin-muted">Loading every order…</p>}
    <p className="admin-error" role="alert">{error}</p>
    <BoardStats />
    <BoardFilters />
  </div>;
}
