/**
 * The dashboard's working set (GET staff/board/): every order with its lines and
 * pieces. The old css-merch admin worked its figures out from exactly this, so
 * the rules below follow it: "confirmed" means paid, collected or cash due;
 * money in counts paid and collected orders; a piece's stage comes from its
 * print batch and hand-over.
 */

export type OldStatus = "paid" | "collected" | "awaiting_cash" | "pending_payment" | "failed" | "cancelled";
export type Kind = "tee" | "gpolo" | "pink" | "polo" | "id" | string;

export type BoardCard = { has_photo: boolean; has_mask: boolean; approved: boolean; approved_at: string | null; approved_by: string; photo_at: string | null; photo_by: string; fit: { eyeL: number[]; eyeR: number[]; face?: boolean } | null };
export type BoardLine = {
  id: number; product: string; name: string; kind: string; qty: number; unit_price: string; line_total: string; edition: string;
  exec: { person_name: string; committee: string; role: string } | null;
  card?: BoardCard;
};
export type BoardPiece = {
  id: number; line: number; kind: Kind; label: string; via: string; qty: number;
  size: string; colorway: string; colorway_label: string; back: string; back_label: string; fit: string; back_name: string;
  run: number | null; print_cost: string | null; handed_at: string | null; handed_by: string; handed_to: string;
};
export type BoardOrder = {
  code: string; ref: string; legacy_ref: string | null; created_at: string; paid_at: string | null;
  status: OldStatus; state: "pending" | "paid" | "collected" | "cancelled"; legacy_status: string;
  payment: "online" | "cash" | "momo"; channel: string; desk: boolean; group: "exec" | "public";
  buyer: { name: string; phone: string; email: string; hall: string };
  subtotal: string; discount: string; promo_code: string; perk_code: string; fee: string; total: string; net: string;
  cash_by: string; printing_at: string | null; ready_at: string | null; checked_in_at: string | null; serving_by: string;
  collected_at: string | null; collected_by: string; picked_up_by: string; cancel_reason: string; edited: boolean; magazine_locked: boolean;
  lines: BoardLine[]; pieces: BoardPiece[];
};
export type BoardRun = { id: number; name: string; created_at: string; created_by: string; back_at: string | null };
export type Board = { orders: BoardOrder[]; runs: BoardRun[] };

/** One piece with its order and line: the unit everything is counted in. */
export type Row = BoardPiece & { o: BoardOrder; l: BoardLine; committee: string; person: string; role: string };

export const KIND: Record<string, string> = { tee: "CSS Tee", gpolo: "General Lacoste", pink: "Pink October Tee", polo: "Exec Polo", id: "Exec ID card" };
export const KINDS = Object.keys(KIND);
export const SIZE_ORDER = ["S", "M", "L", "XL", "XXL", "3XL"];
export const CONFIRMED: OldStatus[] = ["paid", "collected", "awaiting_cash"];
export const PAID_IN: OldStatus[] = ["paid", "collected"];
export const STATUS_LABEL: Record<OldStatus, string> = {
  paid: "Paid", collected: "Collected", awaiting_cash: "Cash due", pending_payment: "Pending online payment", failed: "Failed", cancelled: "Cancelled",
};
export const PAY_LABEL: Record<string, string> = { online: "Online", cash: "Cash", momo: "MoMo (desk)" };
export const POLO_LINE: Record<string, string> = { "Committee head": "HEAD", "Deputy committee head": "DEPUTY HEAD" };
export const PIECE_STAGE: Record<string, string> = { none: "Not sent yet", printing: "At the printer", back: "Back from printer", handed: "Handed over" };

// Committees were typed many ways ("Developer's", "developers committee"): one spelling everywhere.
const COMMITTEE_NAMES: [string, string][] = [["academic", "Academic Board"], ["audit", "Audit Committee"], ["creative", "Creative Team"],
  ["developer", "Developers Committee"], ["editorial", "Editorial Board"], ["judicial", "Judicial Committee"], ["mentorship", "Mentorship Committee"],
  ["organi", "Organizing Committee"], ["publicity", "Publicity Committee"], ["ris", "RIS Committee"], ["sport", "Sports Committee"],
  ["technical", "Technical Team"], ["welfare", "Welfare Committee"], ["women", "Women's Commission"]];
export function committeeName(typed: string | null | undefined): string {
  const text = String(typed ?? "").trim();
  const key = text.toLowerCase().replace(/[^a-z ]/g, "");
  const hit = COMMITTEE_NAMES.find(([start]) => key.startsWith(start) && (start !== "ris" || /^ris\b/.test(key)));
  return hit ? hit[1] : text;
}

export const sizeRank = (size: string) => (SIZE_ORDER.includes(size) ? SIZE_ORDER.indexOf(size) : 99);
export const num = (value: string | number | null | undefined) => Number(value ?? 0) || 0;
export const sum = <T,>(list: T[], f: (item: T) => number) => list.reduce((total, item) => total + f(item), 0);

export function rowsOf(order: BoardOrder): Row[] {
  const lines = new Map(order.lines.map((line) => [line.id, line]));
  return order.pieces.map((piece) => {
    const l = lines.get(piece.line)!;
    const personal = piece.kind === "polo" || piece.kind === "id";
    return {
      ...piece, o: order, l,
      committee: personal ? committeeName(l.exec?.committee) : "",
      person: personal ? l.exec?.person_name ?? "" : piece.back_name ? `back: ${piece.back_name}` : "",
      role: personal ? l.exec?.role ?? "" : "",
    };
  });
}

/** none (not sent), printing, back (from the printer, not handed) or handed. */
export function pieceStage(row: BoardPiece, backRuns: Set<number>): "none" | "printing" | "back" | "handed" {
  if (row.handed_at) return "handed";
  if (row.run == null) return "none";
  return backRuns.has(row.run) ? "back" : "printing";
}
export const backRunsOf = (board: Board) => new Set(board.runs.filter((run) => run.back_at).map((run) => run.id));

/** Collected in parts: some pieces handed over, some still owed. */
export const partial = (order: BoardOrder) => order.status !== "collected" && order.pieces.some((p) => p.handed_at) && order.pieces.some((p) => !p.handed_at);

// ── Filters (one set drives Counts, Who ordered what, Orders and ID cards) ────

export type Filters = {
  group: "" | "exec" | "public"; status: string; stage: string; run: string; pay: string; kind: string; via: string;
  colorway: string; size: string; back: string; given: "" | "yes" | "no"; from: string; to: string; q: string;
};
export const NO_FILTERS: Filters = { group: "", status: "confirmed", stage: "", run: "", pay: "", kind: "", via: "", colorway: "", size: "", back: "", given: "", from: "", to: "", q: "" };
export const filtersOn = (f: Filters) => (Object.keys(f) as (keyof Filters)[]).filter((k) => f[k] && !(k === "status" && f[k] === "confirmed")).length;

const localDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Africa/Accra" });

export function orderMatches(order: BoardOrder, f: Filters): boolean {
  if (f.group && order.group !== f.group) return false;
  const st = f.status;
  if (st === "confirmed" ? !CONFIRMED.includes(order.status) : st === "paidonly" ? !PAID_IN.includes(order.status) : st === "partial" ? !partial(order) : st && order.status !== st) return false;
  if (f.pay && order.payment !== f.pay) return false;
  const day = localDay(order.created_at);
  if (f.from && day < f.from) return false;
  if (f.to && day > f.to) return false;
  return true;
}

export function rowMatches(row: Row, f: Filters, backRuns: Set<number>): boolean {
  if (f.kind && row.kind !== f.kind) return false;
  if (f.via && row.via !== f.via) return false;
  if (f.colorway && row.colorway_label !== f.colorway) return false;
  if (f.size && row.size !== f.size) return false;
  if (f.back && row.back_label !== f.back) return false;
  if (f.given && (f.given === "yes") !== Boolean(row.handed_at)) return false;
  if (f.stage && pieceStage(row, backRuns) !== f.stage) return false;
  if (f.run && String(row.run ?? "") !== f.run) return false;
  if (f.q) {
    const hay = [row.o.ref, row.o.code, row.o.buyer.name, row.o.buyer.phone, row.o.buyer.email, row.committee, row.person].join(" ").toLowerCase();
    if (!f.q.toLowerCase().split(/\s+/).every((word) => hay.includes(word))) return false;
  }
  return true;
}

/** The filtered pieces, and the orders that have at least one of them. */
export function filtered(board: Board, f: Filters): { rows: Row[]; orders: BoardOrder[] } {
  const backRuns = backRunsOf(board);
  const rows = board.orders.filter((o) => orderMatches(o, f)).flatMap(rowsOf).filter((row) => rowMatches(row, f, backRuns));
  const codes = new Set(rows.map((row) => row.o.code));
  // Orders with no pieces (magazines only) still show when no piece filter is on.
  const pieceFilter = f.kind || f.via || f.colorway || f.size || f.back || f.given || f.stage || f.run;
  const orders = board.orders.filter((o) => codes.has(o.code) || (!pieceFilter && !o.pieces.length && orderMatches(o, f) && textMatches(o, f.q)));
  return { rows, orders };
}
const textMatches = (o: BoardOrder, q: string) => !q || q.toLowerCase().split(/\s+/).every((w) => [o.ref, o.code, o.buyer.name, o.buyer.phone, o.buyer.email].join(" ").toLowerCase().includes(w));

/** The stat cards at the top of the dashboard. */
export function stats(board: Board, rows: Row[], orders: BoardOrder[]) {
  const backRuns = backRunsOf(board);
  const paidIn = orders.filter((o) => PAID_IN.includes(o.status));
  const cashDue = orders.filter((o) => o.status === "awaiting_cash");
  return {
    orders: orders.length,
    pieces: sum(rows, (r) => r.qty),
    moneyIn: sum(paidIn, (o) => num(o.total)), paidOrders: paidIn.length,
    cashDue: sum(cashDue, (o) => num(o.total)), cashDueOrders: cashDue.length,
    atPrinter: sum(rows.filter((r) => pieceStage(r, backRuns) === "printing"), (r) => r.qty),
    notSent: sum(rows.filter((r) => pieceStage(r, backRuns) === "none" && CONFIRMED.includes(r.o.status)), (r) => r.qty),
  };
}

/** Pieces from cash orders nobody has paid for yet. */
export const unpaidUnits = (rows: Row[]) => sum(rows.filter((r) => r.o.status === "awaiting_cash"), (r) => r.qty);

/** Paid twice? Same phone, same items, within two hours. */
export function duplicateCodes(orders: BoardOrder[]): Set<string> {
  const out = new Set<string>(), seen = new Map<string, BoardOrder>();
  [...orders].filter((o) => ["paid", "collected", "pending_payment"].includes(o.status))
    .sort((a, b) => a.created_at.localeCompare(b.created_at)).forEach((o) => {
      const key = o.buyer.phone.replace(/\D/g, "").slice(-9) + "|" + JSON.stringify(o.pieces.map((p) => [p.label, p.qty, p.colorway, p.size, p.back]));
      const prev = seen.get(key);
      if (prev && new Date(o.created_at).getTime() - new Date(prev.created_at).getTime() < 2 * 3600 * 1000) { out.add(o.code); out.add(prev.code); }
      seen.set(key, o);
    });
  return out;
}

/** What one order line is, in words ("1 × Dual Boot (Hyperlink, M · General Lacoste L)"). */
export function lineText(order: BoardOrder, line: BoardLine): string {
  const pieces = order.pieces.filter((p) => p.line === line.id);
  const bits = pieces.map((p) => [pieces.length > 1 ? p.label : "", p.colorway_label, p.back_label, p.size, p.back_name && `name ${p.back_name}`].filter(Boolean).join(" "));
  if (line.edition) bits.push(`${line.edition} edition`);
  if (line.exec?.person_name) bits.push(`ID: ${line.exec.person_name}, ${committeeName(line.exec.committee)}, ${line.exec.role || "Committee member"}`);
  return `${line.qty} × ${line.name}${bits.filter(Boolean).length ? ` (${bits.filter(Boolean).join(" · ")})` : ""}`;
}

export function pieceText(row: Pick<BoardPiece, "kind" | "label" | "colorway_label" | "back_label" | "size">): string {
  const name = KIND[row.kind] ?? row.label;
  return [name, row.colorway_label && row.kind !== "gpolo" && row.kind !== "pink" ? row.colorway_label : "", row.kind === "tee" ? row.back_label : "", row.size].filter(Boolean).join(" · ");
}

/** By size, in shop order: "S 2 · M 5". */
export function bySize(rows: { size: string; qty: number }[]): string {
  const by: Record<string, number> = {};
  rows.forEach((r) => { by[r.size || "no size"] = (by[r.size || "no size"] ?? 0) + r.qty; });
  return Object.entries(by).sort((a, b) => sizeRank(a[0]) - sizeRank(b[0])).map(([s, n]) => `${s} ${n}`).join(" · ");
}

export const localDate = localDay;
export const isToday = (iso: string | null) => Boolean(iso) && localDay(iso!) === new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Accra" });
