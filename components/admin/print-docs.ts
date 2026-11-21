"use client";

import type { MerchStoreContent, TeeColourway } from "@/types/merch-store";
import { type Row, POLO_LINE, SIZE_ORDER, STATUS_LABEL, sizeRank, sum, unpaidUnits } from "./board";

/* The papers for the printer, as the old store made them: the print sheet (a
   WhatsApp-ready list, an overview of every design, one page per design, the
   Pink and Lacoste pages, exec polo name lists) and the Lacoste list. */

const esc = (text: unknown) => String(text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]!));
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Accra" });
const sizeLine = (by: Record<string, number>) => Object.keys(by).sort((a, b) => sizeRank(a) - sizeRank(b)).filter((s) => by[s]).map((s) => `${s} ${by[s]}`).join(", ");
const word = (colour: string) => colour.split(/[ /]/)[0].toUpperCase();

type Group = { title: string; by: Record<string, number>; total: number; rows: Row[]; cw?: TeeColourway; back?: string; backLabel?: string };

function colourways(content: MerchStoreContent): Map<string, TeeColourway> {
  const map = new Map<string, TeeColourway>();
  content.products.flatMap((p) => p.colourways).forEach((cw) => map.set(cw.name, cw));
  return map;
}

export function printPlan(rows: Row[], content: MerchStoreContent) {
  const cws = colourways(content);
  const add = (map: Map<string, Group>, key: string, make: () => Omit<Group, "by" | "total" | "rows">, row: Row) => {
    const group = map.get(key) ?? { ...make(), by: {}, total: 0, rows: [] };
    group.by[row.size || "—"] = (group.by[row.size || "—"] ?? 0) + row.qty;
    group.total += row.qty; group.rows.push(row); map.set(key, group);
  };
  const tees = new Map<string, Group>(), polos = new Map<string, Group>(), pink = new Map<string, Group>(), gpolo = new Map<string, Group>();
  const ids: Row[] = [];
  for (const row of rows) {
    const cw = cws.get(row.colorway_label);
    if (row.kind === "tee") add(tees, `${row.colorway_label}|${row.back}`, () => ({ cw, back: row.back, backLabel: row.back_label, title: cw ? `${cw.print} print on ${word(cw.base)} shirts` : `${row.colorway_label} shirts` }), row);
    else if (row.kind === "polo") add(polos, row.colorway_label, () => ({ cw, title: cw ? `${cw.print} print on ${word(cw.base)} polos` : `${row.colorway_label || "Exec"} polos` }), row);
    else if (row.kind === "pink") add(pink, "pink", () => ({ title: "Pink October tee" }), row);
    else if (row.kind === "gpolo") add(gpolo, "gpolo", () => ({ title: "General Lacoste" }), row);
    else if (row.kind === "id") ids.push(row);
  }
  const designs = [...tees.values()].sort((a, b) => (a.cw?.base ?? "").localeCompare(b.cw?.base ?? "") || (a.cw?.print ?? "").localeCompare(b.cw?.print ?? "") || (a.back ?? "").localeCompare(b.back ?? ""));
  const blanks: Record<string, Group> = {};
  const sizes: Record<string, number> = {};
  designs.forEach((g) => {
    const shirt = g.cw?.base ?? g.title;
    const blank = blanks[shirt] ?? (blanks[shirt] = { title: shirt, by: {}, total: 0, rows: [] });
    Object.entries(g.by).forEach(([s, n]) => { blank.by[s] = (blank.by[s] ?? 0) + n; blank.total += n; sizes[s] = (sizes[s] ?? 0) + n; });
  });
  return { designs, blanks, sizes, total: sum(designs, (g) => g.total), pink: pink.get("pink"), gpolo: gpolo.get("gpolo"), polos: [...polos.values()], ids };
}

/** The same list as plain text, ready to paste into WhatsApp. */
export function planText(plan: ReturnType<typeof printPlan>): string {
  const out: string[] = [];
  const backs = [...new Set(plan.designs.map((g) => g.backLabel))];
  const sizesOf = (by: Record<string, number>) => Object.keys(by).sort((a, b) => sizeRank(a) - sizeRank(b)).filter((s) => by[s]);
  if (plan.designs.length) {
    out.push(`*CSS Tee order: ${plan.total} shirts total*`);
    if (backs.length === 1) out.push(`All shirts get the *${backs[0]}* design on the back.`);
    plan.designs.forEach((g, i) => {
      out.push("", `*${i + 1}. ${g.title}${backs.length > 1 ? `, ${g.backLabel} back` : ""} (${g.total})*`);
      sizesOf(g.by).forEach((s) => out.push(`- ${s}: ${g.by[s]}`));
    });
    out.push("", "*Blank shirts needed:*");
    Object.values(plan.blanks).sort((a, b) => b.total - a.total).forEach((b) => out.push(`- ${b.title}: ${b.total} (${sizeLine(b.by)})`));
    out.push("", `*Size totals:* ${sizeLine(plan.sizes)} = *${plan.total}*`);
  }
  if (plan.pink) { out.push("", `*Pink October tee (${plan.pink.total})*`); sizesOf(plan.pink.by).forEach((s) => out.push(`- ${s}: ${plan.pink!.by[s]}`)); }
  if (plan.gpolo) { out.push("", `*General Lacoste: white polos, blue print (${plan.gpolo.total})*`); sizesOf(plan.gpolo.by).forEach((s) => out.push(`- ${s}: ${plan.gpolo!.by[s]}`)); }
  plan.polos.forEach((g) => {
    out.push("", `*Exec polo: ${g.title} (${g.total})*`);
    sizesOf(g.by).forEach((s) => out.push(`- ${s}: ${g.by[s]}`));
    out.push("Names:", ...g.rows.map((p) => `- ${p.size} · ${p.committee} · ${p.person}${POLO_LINE[p.role] ? ` · ${POLO_LINE[p.role]}` : ""}${p.qty > 1 ? ` (×${p.qty})` : ""}`));
  });
  if (plan.ids.length) out.push("", `*Exec ID cards: ${sum(plan.ids, (p) => p.qty)}* (print files: ID cards tab, ZIP)`);
  return out.join("\n");
}

const STYLE = `body{font:14px/1.45 Arial,sans-serif;color:#1a1e2c;margin:0}.page{padding:28px 32px;page-break-after:always}.page:last-child{page-break-after:auto}
h1{font-size:28px;margin:0 0 4px}h2{font-size:22px;margin:0}h3{font-size:16px;margin:18px 0 8px}.meta{color:#5d6680;margin:4px 0 14px}
.bar{display:flex;gap:8px;align-items:center;margin-bottom:16px}.bar button{font:inherit;padding:8px 14px;border:1px solid #1a1e2c;background:#1a1e2c;color:#fff;cursor:pointer}.bar button.alt{background:#fff;color:#1a1e2c}
.list{font-size:15px;line-height:1.6;border:1px solid #dde2ee;padding:18px 20px;max-width:640px}.warn{background:#fff4d9;color:#7a5300;padding:10px 12px}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:18px}figure{margin:0}figure img,.design img{width:100%;display:block}figcaption{display:flex;justify-content:space-between;margin-top:6px}figure small{color:#5d6680}
.blank{background:#f5f7fb;padding:14px 16px;font-size:13px}.blank h3{margin-top:0}.blank p{margin:0 0 10px}.label{display:flex;justify-content:space-between;margin-top:16px}
.boxes{display:flex;gap:10px;flex-wrap:wrap}.boxes div{min-width:72px;padding:8px 6px;border:2px solid #dde2ee;text-align:center;background:#f5f7fb}.boxes .t{border-color:#1a1e2c}
.boxes span{display:block;color:#5d6680;font-weight:bold;font-size:13px}.boxes b{font-size:22px}
table{border-collapse:collapse;width:100%}th,td{border:1px solid #c5ccdb;padding:6px 8px;text-align:left}th{background:#eef1f7}
@media print{.bar{display:none}.page{padding:0 0 12px}@page{margin:12mm}tr{page-break-inside:avoid}}`;

function openDoc(title: string, body: string): boolean {
  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${STYLE}</style></head><body>${body}</body></html>`);
  w.document.close(); w.focus();
  return true;
}

const boxes = (by: Record<string, number>, total = false) => `<div class="boxes">${Object.keys(by).sort((a, b) => sizeRank(a) - sizeRank(b)).filter((s) => by[s]).map((s) => `<div><span>${esc(s)}</span><b>${by[s]}</b></div>`).join("")}${total ? `<div class="t"><span>Total</span><b>${sum(Object.values(by), (n) => n)}</b></div>` : ""}</div>`;

export function openPrintSheet(rows: Row[], content: MerchStoreContent, filterText: string): boolean {
  const plan = printPlan(rows, content);
  const origin = location.origin;
  const photo = (g: Group) => g.cw?.photo ? `${origin}${g.back === "backbone" ? g.cw.photo.replace(/\.jpg$/, "-backbone.jpg") : g.cw.photo}` : "";
  const text = planText(plan);
  const listHTML = esc(text).replace(/\*([^*\n]+)\*/g, "<b>$1</b>").replace(/\n/g, "<br>");
  const unpaid = unpaidUnits(rows);
  const overview = plan.designs.length ? `<section class="page"><h1>CSS Tee · ${plan.total} shirts</h1>
    <p class="meta">${new Set(plan.designs.map((g) => g.backLabel)).size === 1 ? `Every shirt gets the ${esc(String(plan.designs[0].backLabel).toUpperCase())} back.` : "Two back designs: see each design."}</p>
    <div class="grid">${plan.designs.map((g, i) => `<figure>${photo(g) ? `<img src="${esc(photo(g))}" alt="">` : ""}<figcaption><b>${i + 1}. ${esc(g.title.replace(/s$/, ""))}</b><b>${g.total}</b></figcaption><small>${esc(g.backLabel)} back · ${esc(sizeLine(g.by))}</small></figure>`).join("")}
    <div class="blank"><h3>Blank shirts needed</h3>${Object.values(plan.blanks).map((b) => `<p><b>${esc(b.title)}: ${b.total}</b><br>${esc(sizeLine(b.by))}</p>`).join("")}<hr><p><b>Size totals: ${plan.total}</b><br>${esc(sizeLine(plan.sizes))}</p></div></div></section>` : "";
  const designPages = plan.designs.map((g, i) => `<section class="page design">${photo(g) ? `<img src="${esc(photo(g))}" alt="">` : ""}
    <div class="label"><h2>${i + 1}. ${esc(g.title.replace(/s$/, ""))}</h2><h2>${g.total} shirts</h2></div>
    <p class="meta">Colourway: ${esc(g.cw?.name ?? "")} · Back: ${esc(String(g.backLabel).toUpperCase())} · CSS merch print sheet ${today()}</p>${boxes(g.by)}</section>`).join("");
  const pinkPage = plan.pink ? `<section class="page design"><img src="${origin}/merch/pink/mockup.jpg" alt=""><div class="label"><h2>Pink October tee</h2><h2>${plan.pink.total} shirts</h2></div><p class="meta">debugCancer(cure) front · #BreastCancerAwareness back</p>${boxes(plan.pink.by)}</section>` : "";
  const gpoloPage = plan.gpolo ? `<section class="page design"><img src="${origin}/merch/lacoste/front.webp" alt=""><div class="label"><h2>General Lacoste</h2><h2>${plan.gpolo.total} polos</h2></div><p class="meta">White piqué · blue print: CSS logo and twin stripes front, The Backbone of MODERN TECHNOLOGY back</p>${boxes(plan.gpolo.by)}</section>` : "";
  const poloPages = plan.polos.map((g) => `<section class="page"><div class="label"><h2>Exec polo: ${esc(g.title)}</h2><h2>${g.total}</h2></div><p class="meta">Colourway: ${esc(g.cw?.name ?? g.rows[0]?.colorway_label ?? "")}</p>${boxes(g.by)}
    <h3>Names on the polos</h3><table><thead><tr><th>Size</th><th>Committee</th><th>Name</th><th>3rd line</th><th>Qty</th><th>Order</th><th>Exec verified</th></tr></thead>
    <tbody>${[...g.rows].sort((a, b) => sizeRank(a.size) - sizeRank(b.size)).map((p) => `<tr><td>${esc(p.size)}</td><td>${esc(p.committee)}</td><td><b>${esc(p.person)}</b></td><td>${esc(POLO_LINE[p.role] ?? "")}</td><td>${p.qty}</td><td>${esc(p.o.code)}</td><td>${p.o.lines.find((l) => l.id === p.line)?.card?.approved ? "yes" : "<b style='color:#9b1c1c'>NOT YET</b>"}</td></tr>`).join("")}</tbody></table></section>`).join("");
  if (!plan.designs.length && !plan.pink && !plan.gpolo && !plan.polos.length && !plan.ids.length) return true;
  const copyScript = `<textarea id="raw" hidden>${esc(text)}</textarea><script>document.getElementById("copy").onclick=async()=>{const t=document.getElementById("raw").value;try{await navigator.clipboard.writeText(t);document.getElementById("copied").textContent="Copied. Paste it in WhatsApp.";}catch(e){const r=document.getElementById("raw");r.hidden=false;r.select();document.execCommand("copy");r.hidden=true;document.getElementById("copied").textContent="Copied.";}};<\/script>`;
  return openDoc(`CSS merch print sheet ${today()}`, `<section class="page"><div class="bar"><button id="copy">Copy list for WhatsApp</button><button class="alt" onclick="print()">Print / save as PDF</button><span id="copied"></span></div>
    <h1>CSS merch print sheet</h1>${unpaid ? `<p class="warn">${unpaid} of these pieces are from cash orders that aren't paid yet. To print only what's paid, set Status to "Paid only".</p>` : ""}
    <p class="meta">${esc(new Date().toLocaleString("en-GB"))}${filterText ? ` · Filters: ${esc(filterText)}` : ""}</p><div class="list">${listHTML}</div></section>
    ${overview}${designPages}${pinkPage}${gpoloPage}${poloPages}${copyScript}`);
}

/** Exec polos with name, portfolio and size; General Lacoste as sizes only. */
export function lacosteList(rows: Row[]) {
  const execs = rows.filter((p) => p.kind === "polo").sort((a, b) => a.colorway_label.localeCompare(b.colorway_label) || sizeRank(a.size) - sizeRank(b.size) || a.committee.localeCompare(b.committee) || a.person.localeCompare(b.person));
  const by = (list: Row[]) => { const out: Record<string, number> = {}; list.forEach((p) => { out[p.size || "—"] = (out[p.size || "—"] ?? 0) + p.qty; }); return out; };
  const colours = [...new Set(execs.map((p) => p.colorway_label))].map((colour) => ({ colour, by: by(execs.filter((p) => p.colorway_label === colour)) }));
  const general = by(rows.filter((p) => p.kind === "gpolo"));
  const unpaid = sum(rows.filter((p) => (p.kind === "polo" || p.kind === "gpolo") && p.o.status === "awaiting_cash"), (p) => p.qty);
  return { execs, colours, general, unpaid };
}

export function openLacostePdf(rows: Row[], statusText: string): boolean {
  const L = lacosteList(rows);
  if (!L.execs.length && !Object.keys(L.general).length) return true;
  return openDoc(`CSS merch Lacoste list ${today()}`, `<section class="page"><div class="bar"><button onclick="print()">Print / save as PDF</button></div>
    <h1>CSS merch Lacoste list</h1><p class="meta">${esc(new Date().toLocaleString("en-GB"))} · Status: ${esc(statusText)}</p>
    ${L.unpaid ? `<p class="warn">${L.unpaid} of these Lacostes are from cash orders that aren't paid yet. To print only what's paid, set Status to "Paid only".</p>` : ""}
    ${L.execs.length ? `<h2>Exec Lacoste · ${sum(L.execs, (p) => p.qty)}</h2>${L.colours.map((c) => `<h3>${esc(c.colour)}</h3>${boxes(c.by, true)}`).join("")}
      <table><thead><tr><th>#</th><th>Name</th><th>Committee</th><th>Role</th><th>3rd line</th><th>Colour</th><th>Size</th><th>Qty</th></tr></thead><tbody>
      ${L.execs.map((p, n) => `<tr><td>${n + 1}</td><td><b>${esc(p.person)}</b></td><td>${esc(p.committee)}</td><td>${esc(p.role || "Committee member")}</td><td>${esc(POLO_LINE[p.role] ?? "")}</td><td>${esc(p.colorway_label)}</td><td><b>${esc(p.size)}</b></td><td>${p.qty}</td></tr>`).join("")}</tbody></table>` : ""}
    ${Object.keys(L.general).length ? `<h2>General Lacoste · ${sum(Object.values(L.general), (n) => n)}</h2><p class="meta">White piqué, blue print. Sizes only.</p>${boxes(L.general, true)}` : ""}</section>`);
}

/** An Excel workbook (SpreadsheetML: opens in Excel and Google Sheets) with one sheet each. */
export function downloadWorkbook(filename: string, sheets: { name: string; rows: (string | number | null | undefined)[][] }[]) {
  const cell = (v: string | number | null | undefined) => typeof v === "number"
    ? `<Cell><Data ss:Type="Number">${v}</Data></Cell>`
    : `<Cell><Data ss:Type="String">${esc(v ?? "")}</Data></Cell>`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Styles><Style ss:ID="h"><Font ss:Bold="1"/></Style></Styles>
${sheets.map((s) => `<Worksheet ss:Name="${esc(s.name.slice(0, 31))}"><Table>${s.rows.map((r, i) => `<Row${i === 0 ? ' ss:StyleID="h"' : ""}>${r.map(cell).join("")}</Row>`).join("")}</Table></Worksheet>`).join("")}
</Workbook>`;
  const url = URL.createObjectURL(new Blob([xml], { type: "application/vnd.ms-excel" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function lacosteWorkbook(rows: Row[]) {
  const L = lacosteList(rows);
  const sizeRows = (by: Record<string, number>) => [...Object.keys(by).sort((a, b) => sizeRank(a) - sizeRank(b)).map((s) => [s, by[s]]), ["Total", sum(Object.values(by), (n) => n)]];
  downloadWorkbook(`css-lacoste-list-${today()}.xls`, [
    { name: "Exec Lacoste", rows: [["#", "Name", "Committee", "Role", "3rd line on polo", "Colour", "Size", "Qty", "Phone", "Order", "Old ref", "Status"],
      ...L.execs.map((p, n) => [n + 1, p.person, p.committee, p.role || "Committee member", POLO_LINE[p.role] ?? "", p.colorway_label, p.size, p.qty, p.o.buyer.phone, p.o.code, p.o.legacy_ref, STATUS_LABEL[p.o.status]]),
      [], ["Sizes by colour"], ...L.colours.flatMap((c) => [[c.colour], ...sizeRows(c.by), []])] },
    { name: "General Lacoste", rows: [["Size", "Qty"], ...sizeRows(L.general)] },
  ]);
}

export const SIZES = SIZE_ORDER;
