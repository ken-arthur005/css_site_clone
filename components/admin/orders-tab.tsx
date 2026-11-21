"use client";

import { useMemo, useState } from "react";
import type { MerchStoreContent } from "@/types/merch-store";
import type { StaffOrder } from "@/types/admin";
import { adminApi, cedis, downloadCsv, today, when, type StaffUser } from "./admin-api";
import { type BoardOrder, PAY_LABEL, STATUS_LABEL, committeeName, duplicateCodes, lineText, num, partial } from "./board";
import { BoardHeader, useBoard, useFiltered } from "./board-context";
import { OrderDetail } from "./order-detail";

export function itemsSummary(order: StaffOrder): string {
  return order.items.map((item) => `${item.quantity}× ${item.product_name}`).join(", ");
}

const PAGE = 100;

export function StatusPill({ order }: { order: BoardOrder }) {
  return <span className="admin-badge" data-status={order.status}>{STATUS_LABEL[order.status]}</span>;
}

function stagePill(order: BoardOrder) {
  if (order.status !== "paid") return null;
  if (order.ready_at) return <span className="admin-badge" data-stage="ready">Ready</span>;
  if (order.printing_at) return <span className="admin-badge" data-stage="printing">At printer</span>;
  return null;
}

/** Whole orders that contain a matching piece. Mark cash received, hand over and edit from the side panel. */
export function OrdersTab({ user, content }: { user: StaffUser; content: MerchStoreContent }) {
  const { board, refresh } = useBoard();
  const { orders } = useFiltered();
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<StaffOrder | null>(null);
  const [error, setError] = useState("");
  const dups = useMemo(() => duplicateCodes(board?.orders ?? []), [board]);

  async function openOrder(code: string) {
    setError("");
    try { setOpen(await adminApi<StaffOrder>(`orders/${code}/`)); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "That order couldn’t be opened."); }
  }
  function update(order: StaffOrder) { setOpen(order); void refresh(); }

  // The same columns as the old "Download orders (CSV)".
  function ordersCsv() {
    downloadCsv(`css-orders-${today()}.csv`,
      ["Order", "Old ref", "Date", "Status", "Payment", "Channel", "Buyer", "Phone", "Email", "Hall", "Items", "Subtotal", "Discount", "Discount code", "Total", "Paystack fee", "Group"],
      orders.map((o) => [o.code, o.legacy_ref, o.created_at.slice(0, 10), STATUS_LABEL[o.status], PAY_LABEL[o.payment], o.channel, o.buyer.name, o.buyer.phone, o.buyer.email, o.buyer.hall,
        o.lines.map((l) => lineText(o, l)).join(" | "), o.subtotal, o.discount, o.promo_code, o.total, o.fee, o.group === "exec" ? "Executive" : "Everyone else"]));
  }

  // Every order, every column: one row per order line (the old "Full export").
  function fullCsv() {
    const all = board?.orders ?? [];
    downloadCsv(`css-orders-full-${today()}.csv`,
      ["Order", "Old ref", "Created", "Paid at", "Status", "Status (new site)", "Old store status", "Payment", "Channel", "At the desk", "Cash taken by", "Group",
        "Buyer", "Phone", "Email", "Hall", "Subtotal", "Discount", "Discount code", "Earned code", "Paystack fee", "Total",
        "Line", "Product", "Qty", "Unit price", "Line total", "Pieces", "Magazine edition", "Exec name", "Committee", "Role", "Polo 3rd line", "ID verified", "ID photo",
        "Printing since", "Ready since", "Checked in", "Collected at", "Collected by", "Picked up by", "Edited", "Cancel reason"],
      all.flatMap((o) => (o.lines.length ? o.lines : [null]).map((l, i) => [
        o.code, o.legacy_ref, when(o.created_at), when(o.paid_at), STATUS_LABEL[o.status], o.state, o.legacy_status, PAY_LABEL[o.payment], o.channel, o.desk ? "yes" : "", o.cash_by, o.group,
        o.buyer.name, o.buyer.phone, o.buyer.email, o.buyer.hall, o.subtotal, o.discount, o.promo_code, o.perk_code, o.fee, o.total,
        i + 1, l?.name, l?.qty, l?.unit_price, l?.line_total, l ? lineText(o, l) : "", l?.edition,
        l?.exec?.person_name, committeeName(l?.exec?.committee), l?.exec?.role, l?.exec ? { "Committee head": "HEAD", "Deputy committee head": "DEPUTY HEAD" }[l.exec.role] ?? "" : "",
        l?.card ? (l.card.approved ? "yes" : "no") : "", l?.card ? (l.card.has_photo ? "yes" : "no") : "",
        when(o.printing_at), when(o.ready_at), when(o.checked_in_at), when(o.collected_at), o.collected_by, o.picked_up_by, o.edited ? "yes" : "", o.cancel_reason,
      ])));
  }

  return <div className="admin-stack">
    <BoardHeader />
    <div className="admin-split" data-open={!!open || undefined}>
      <div className="admin-stack">
        <div className="admin-toolbar">
          <p className="admin-muted">Whole orders that contain a matching piece. Click one to hand over, take cash or edit it.</p>
          <button type="button" className="admin-button" disabled={!orders.length} onClick={ordersCsv}>Download orders (CSV)</button>
          <button type="button" className="admin-button admin-button--ghost" disabled={!board} onClick={fullCsv}>Full export (every order, every column)</button>
        </div>
        <p className="admin-error" role="alert">{error}</p>
        <div className="admin-scroll">
          <table className="admin-table">
            <thead><tr><th>Order</th><th>Date</th><th>Buyer</th><th>Items</th><th className="admin-num">Total</th><th>Payment</th><th>Status</th></tr></thead>
            <tbody>{orders.slice(0, shown).map((o) => {
              const given = o.pieces.filter((p) => p.handed_at).length;
              return <tr key={o.code} data-selected={open?.code === o.code || undefined} onClick={() => void openOrder(o.code)}>
                <td><button type="button" className="admin-link" onClick={(e) => { e.stopPropagation(); void openOrder(o.code); }}>{o.code}</button>{o.legacy_ref && <small>{o.legacy_ref}</small>}</td>
                <td>{when(o.created_at)}</td>
                <td>{o.buyer.name}<small>{o.buyer.phone}</small><small>{o.buyer.email || "no email"}{o.buyer.hall && ` · ${o.buyer.hall}`}</small></td>
                <td>{o.lines.map((l) => <span key={l.id} className="admin-line">{lineText(o, l)}{l.card && <small>{l.card.approved ? "ID verified" : "ID not verified yet"}{l.card.has_photo ? " · photo" : " · no photo"}</small>}</span>)}</td>
                <td className="admin-num">{cedis(o.total)}{num(o.discount) > 0 && <small>−{cedis(o.discount)} ({o.promo_code || "discount"})</small>}{o.perk_code && <small>earned: {o.perk_code}</small>}</td>
                <td>{PAY_LABEL[o.payment]}{o.desk && <small>at the desk{o.cash_by && `, ${o.cash_by}`}</small>}{!o.desk && o.cash_by && <small>{o.cash_by}</small>}{o.channel && <small>{o.channel}</small>}</td>
                <td className="admin-pills"><StatusPill order={o} /> {stagePill(o)}
                  {o.edited && <span className="admin-badge">Edited</span>}
                  {partial(o) && <span className="admin-badge" data-tone="warn" title={`Still to hand over: ${o.pieces.filter((p) => !p.handed_at).map((p) => p.label).join(", ")}`}>{given} of {o.pieces.length} handed over</span>}
                  {dups.has(o.code) && <span className="admin-badge" data-tone="bad" title="Same phone and items as another order within 2 hours: was it paid twice? Refund one in Paystack and cancel it here.">Possible duplicate</span>}
                  {o.checked_in_at && o.status === "paid" && <small>In the pickup queue</small>}
                </td>
              </tr>;
            })}</tbody>
          </table>
        </div>
        {board && orders.length === 0 && <p className="admin-empty">No orders match these filters.</p>}
        {orders.length > shown && <button type="button" className="admin-button admin-button--ghost" onClick={() => setShown(shown + PAGE)}>Show {Math.min(PAGE, orders.length - shown)} more ({orders.length - shown} left)</button>}
      </div>
      {open && <aside className="admin-split__side"><OrderDetail key={open.id} order={open} user={user} content={content} onChange={update} onClose={() => setOpen(null)} /></aside>}
    </div>
  </div>;
}
