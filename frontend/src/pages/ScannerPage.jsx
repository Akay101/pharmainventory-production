import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  FileText,
  Link2,
  Loader2,
  Package,
  PlusCircle,
  Search,
  ShoppingCart,
  Sparkles,
  Trash2,
  Truck,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { parseMargin, marginPrice } from "../lib/margin";
import { lineNet, schemeDiscountOf, packCount } from "../lib/purchaseLine";
import SchemeDiscountField from "../components/purchases/SchemeDiscountField";
import { API, useAuth } from "../App";
import { compressForScan, runQueuedScan, scanErrorMessage } from "../components/scan/scanClient";
import { AiAmbient, AiMark, ConfidencePill, PhotoTray, Pill, ScanningView, useScanSteps } from "../components/scan/ScanUI";

// The purchase bill comes first and opens by default: it is what most people come
// to scan, and a bill put under "Single product" is read as one product only
const MODES = {
  bill: {
    label: "Purchase bill",
    note: "Reads all items",
    icon: FileText,
    max: 10,
    maxSide: 2200,
    quality: 0.85,
    title: "Upload your purchase bill",
    text: "Add a photo of every page, up to 10. AI reads all the items on your bill.",
    hint: "Keep each page flat, well lit and fully in the photo.",
    action: "Read purchase bill",
  },
  product: {
    label: "Single product",
    note: "Reads 1 product only",
    icon: Package,
    max: 6,
    maxSide: 1600,
    quality: 0.82,
    title: "Upload photos of one product",
    text: "Photograph the strip, box or bottle: front, back and the side with batch, expiry and MRP.",
    hint: "All photos must be of the same product. Scan the next product after this one.",
    action: "Read this product",
  },
};
const STEPS = {
  product: ["Uploading photos", "Reading the product with AI", "Linking to your catalog"],
  bill: ["Uploading purchase bill", "Reading every item with AI", "Linking items to your catalog"],
};

const preparePhoto = async (source, mode) => {
  const file = await compressForScan(source, { maxSide: MODES[mode].maxSide, quality: MODES[mode].quality });
  return { source, file, preview: URL.createObjectURL(file) };
};

const todayIst = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const num = (v) => parseFloat(v) || 0;
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

// Pick the catalog product a scanned line should be added to
function linkFromMatch(match) {
  if (!match) return { selected_product_id: "NEW", match_badge: null, inventory_suggestions: [] };
  let selected_product_id = "NEW";
  let selected_product_name = "";
  let match_badge = null;
  if (match.batch_match) {
    selected_product_id = match.batch_match.product_id;
    selected_product_name = match.batch_match.product_name;
    match_badge = { type: "batch_exact", label: "Batch in stock" };
  } else if (match.exact_name_match) {
    selected_product_id = match.exact_name_match.product_id;
    selected_product_name = match.exact_name_match.product_name;
    match_badge = { type: "name_exact", label: "In your catalog" };
  } else if (match.suggestions?.some((s) => s.is_exact)) {
    const top = match.suggestions.find((s) => s.is_exact);
    selected_product_id = top.product_id;
    selected_product_name = top.product_name;
    match_badge = { type: "name_exact", label: "In medicine database" };
    return {
      selected_product_id,
      selected_product_name,
      match_badge,
      inventory_suggestions: match.suggestions,
      ...(top.manufacturer ? { manufacturer: top.manufacturer } : {}),
      ...(top.salt_composition ? { salt_composition: top.salt_composition } : {}),
    };
  } else if (match.suggestions?.length) {
    // Close but not certain: the user decides, nothing is assumed
    return { selected_product_id, selected_product_name, match_badge: { type: "suggestion" }, needs_choice: true, inventory_suggestions: match.suggestions };
  }
  return { selected_product_id, selected_product_name, match_badge, inventory_suggestions: match.suggestions || [] };
}

function itemsFromResult(mode, result) {
  if (mode === "product") {
    const p = result.scanned_product || {};
    return [
      {
        id: uid(),
        product_name: p.product_name || "",
        manufacturer: p.manufacturer || "",
        salt_composition: p.salt_composition || "",
        pack_type: p.pack_type || "Strip",
        batch_no: p.batch_no || "",
        hsn_no: p.hsn_no || "",
        expiry_date: p.expiry_date || "",
        pack_quantity: 1,
        free_quantity: 0,
        units_per_pack: p.units_per_pack || 1,
        rate_pack: 0,
        mrp_pack: p.mrp_pack || p.mrp || 0,
        discount: 0,
        // Packs don't print GST; most medicines are 5% since Sept 2025
        gst_percent: 5,
        confidence: p.confidence,
        batch_legible: p.batch_legible,
        ...linkFromMatch(result.match),
      },
    ];
  }
  const bill = result.purchase_data || {};
  return (bill.items || []).map((it, i) => ({
    id: uid(),
    product_name: it.product_name || "",
    manufacturer: it.manufacturer || "",
    salt_composition: it.salt_composition || "",
    pack_type: it.units_per_pack > 1 ? "Strip" : /ml/i.test(it.pack || "") ? "Bottle" : "Strip",
    batch_no: it.batch_no || "",
    hsn_no: it.hsn_no || "",
    expiry_date: it.expiry_date || "",
    pack_quantity: it.quantity || 0,
    free_quantity: it.free_quantity || 0,
    units_per_pack: it.units_per_pack || 1,
    rate_pack: it.rate_pack || 0,
    mrp_pack: it.mrp || 0,
    discount: it.discount_percent || 0,
    gst_percent: it.gst_percent || 0,
    confidence: bill.confidence,
    ...linkFromMatch(result.matches?.[i]),
  }));
}

const lineTotal = (it) => lineNet(it.pack_quantity, it.rate_pack, it.discount, it).net * (1 + num(it.gst_percent) / 100);

// Which existing catalog product this line goes into (or a new one)
function CatalogLink({ item, onChange }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const isNew = !item.selected_product_id || item.selected_product_id === "NEW";
  const toChoose = isNew && item.needs_choice;
  const selected = item.inventory_suggestions.find((s) => s.product_id === item.selected_product_id);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`w-full flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition ${
          toChoose ? "border-amber-500/50 bg-amber-500/10 text-foreground" : isNew ? "border-border bg-background" : "border-emerald-500/40 bg-emerald-500/10 text-emerald-500"
        }`}
      >
        {isNew ? <PlusCircle className="h-4 w-4 text-orange-500 shrink-0" /> : item.match_badge?.type === "batch_exact" ? <Zap className="h-4 w-4 shrink-0" /> : <Link2 className="h-4 w-4 shrink-0" />}
        <span className="truncate flex-1">{toChoose ? `Closest: ${item.inventory_suggestions[0]?.product_name}. Tap to choose` : isNew ? "New catalog item" : `Adds to: ${selected?.product_name || item.selected_product_name || item.product_name}`}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="absolute z-30 mt-1 w-full rounded-xl border border-border bg-card p-1 shadow-2xl ai-pop-in">
          <button
            type="button"
            onClick={() => {
              onChange({ selected_product_id: "NEW", selected_product_name: "", needs_choice: false });
              setOpen(false);
            }}
            className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs ${isNew ? "bg-orange-500/10 text-orange-500" : "hover:bg-muted"}`}
          >
            <PlusCircle className="h-4 w-4" />
            <span className="flex-1">Create new catalog item "{item.product_name}"</span>
            {isNew && <Check className="h-4 w-4" />}
          </button>
          {item.inventory_suggestions.length > 0 && <p className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">In your catalog</p>}
          <div className="max-h-56 overflow-y-auto">
            {item.inventory_suggestions.map((s) => {
              const active = s.product_id === item.selected_product_id;
              return (
                <button
                  key={s.product_id}
                  type="button"
                  onClick={() => {
                    onChange({
                      selected_product_id: s.product_id,
                      selected_product_name: s.product_name,
                      needs_choice: false,
                      manufacturer: s.manufacturer || item.manufacturer,
                      salt_composition: s.salt_composition || item.salt_composition,
                    });
                    setOpen(false);
                  }}
                  className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs ${active ? "bg-emerald-500/10 text-emerald-500" : "hover:bg-muted"}`}
                >
                  {s.is_batch_match ? <Zap className="h-4 w-4 text-amber-500" /> : <Link2 className="h-4 w-4 text-emerald-500" />}
                  <span className="flex-1 truncate">{s.product_name}</span>
                  {s.source === "global" && <span className="shrink-0 text-[10px] text-muted-foreground">database</span>}
                  {s.is_batch_match && <Pill tone="amber">batch</Pill>}
                  {active && <Check className="h-4 w-4" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function Field({ label, children, className = "" }) {
  return (
    <label className={`block ${className}`}>
      <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
const inputCls = "mt-0.5 h-9 w-full rounded-lg border border-border bg-background px-2.5 text-sm outline-none focus:border-orange-500";

function ItemCard({ item, index, onChange, onRemove }) {
  const [expanded, setExpanded] = useState(index === 0);
  const set = (k) => (e) => onChange({ [k]: e.target.value });
  const units = (num(item.pack_quantity) + num(item.free_quantity)) * (num(item.units_per_pack) || 1);
  const mrpUnit = num(item.units_per_pack) > 1 ? num(item.mrp_pack) / num(item.units_per_pack) : num(item.mrp_pack);
  const missing = !item.product_name || !num(item.pack_quantity) || !num(item.rate_pack) || !num(item.mrp_pack);
  // What billing will sell a unit at with this margin (landed cost, MRP cap)
  const sell = parseMargin(item.margin) !== null && units > 0
    ? marginPrice({ purchase_price: lineTotal(item) / units, mrp: mrpUnit, margin_percent: item.margin })
    : null;

  return (
    <div className={`rounded-2xl border bg-card shadow-sm ai-pop-in ${missing ? "border-amber-500/40" : "border-border"}`}>
      <div className="flex items-start gap-3 p-3 sm:p-4">
        <div className="h-8 w-8 shrink-0 rounded-lg bg-muted text-xs font-bold flex items-center justify-center">{index + 1}</div>
        <div className="min-w-0 flex-1">
          <input
            value={item.product_name}
            onChange={set("product_name")}
            placeholder="Product name"
            className="w-full bg-transparent font-semibold text-sm sm:text-base outline-none border-b border-transparent focus:border-orange-500"
          />
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
            {item.match_badge && <Pill tone={item.match_badge.type === "suggestion" ? "sky" : "emerald"}>{item.match_badge.label}</Pill>}
            {item.batch_legible === false && <Pill tone="amber">check batch</Pill>}
            <ConfidencePill value={item.confidence} />
            <span>
              {num(item.pack_quantity)}
              {num(item.free_quantity) ? `+${num(item.free_quantity)}` : ""} × {item.pack_type || "pack"} of {item.units_per_pack} = {units} units
            </span>
          </div>
        </div>
        <div className="text-right shrink-0">
          <p className="text-sm font-bold">₹{lineTotal(item).toFixed(2)}</p>
          <div className="flex justify-end gap-1 mt-1">
            <button type="button" onClick={() => setExpanded((e) => !e)} className="h-7 w-7 rounded-lg hover:bg-muted flex items-center justify-center text-muted-foreground" aria-label="Edit details">
              <ChevronDown className={`h-4 w-4 transition-transform ${expanded ? "rotate-180" : ""}`} />
            </button>
            <button type="button" onClick={onRemove} className="h-7 w-7 rounded-lg hover:bg-destructive/10 hover:text-destructive flex items-center justify-center text-muted-foreground" aria-label="Remove">
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
      <div className="px-3 pb-3 sm:px-4">
        <CatalogLink item={item} onChange={onChange} />
      </div>
      {expanded && (
        <div className="grid grid-cols-2 gap-2 border-t border-border p-3 sm:grid-cols-4 sm:p-4">
          <Field label="Batch"><input value={item.batch_no} onChange={(e) => onChange({ batch_no: e.target.value.toUpperCase() })} className={`${inputCls} font-mono`} /></Field>
          <Field label="Expiry"><input type="date" value={item.expiry_date} onChange={set("expiry_date")} className={inputCls} /></Field>
          <Field label="Qty (packs)"><input type="number" step="any" inputMode="decimal" value={item.pack_quantity} onChange={set("pack_quantity")} className={inputCls} /></Field>
          <Field label="Scheme: free packs"><input type="number" step="any" inputMode="decimal" value={item.free_quantity} onChange={set("free_quantity")} className={inputCls} /></Field>
          <Field label="Units / pack"><input type="number" inputMode="numeric" value={item.units_per_pack} onChange={set("units_per_pack")} className={inputCls} /></Field>
          <Field label="Pack type">
            <select value={item.pack_type} onChange={set("pack_type")} className={inputCls}>
              {["Strip", "Bottle", "Tube", "Box", "Vial", "Ampoule", "Sachet", "Jar", "Packet"].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </Field>
          <Field label="Rate / pack ₹"><input type="number" inputMode="decimal" value={item.rate_pack} onChange={set("rate_pack")} className={inputCls} /></Field>
          <Field label="MRP / pack ₹"><input type="number" inputMode="decimal" value={item.mrp_pack} onChange={set("mrp_pack")} className={inputCls} /></Field>
          <Field label="Discount %"><input type="number" inputMode="decimal" value={item.discount} onChange={set("discount")} className={inputCls} /></Field>
          <Field label="Scheme discount">
            <SchemeDiscountField
              className="mt-0.5"
              height="h-9"
              value={item.scheme_discount}
              type={schemeDiscountOf(item).type}
              onValue={(v) => onChange({ scheme_discount: v })}
              onType={(t) => onChange({ scheme_discount_type: t })}
            />
          </Field>
          <Field label="GST %">
            <select value={item.gst_percent} onChange={set("gst_percent")} className={inputCls}>
              {[0, 5, 12, 18, 28].map((g) => (
                <option key={g} value={g}>{g}%</option>
              ))}
            </select>
          </Field>
          <Field label="Margin %">
            <input
              type="number"
              inputMode="decimal"
              min="0"
              value={item.margin ?? ""}
              onChange={(e) => onChange({ margin: e.target.value, margin_edited: true })}
              placeholder="Sell at MRP"
              className={inputCls}
            />
            {sell?.price > 0 && (
              <p className={`mt-0.5 text-[10px] font-semibold ${sell.capped ? "text-amber-600 dark:text-amber-400" : "text-sky-600 dark:text-sky-400"}`}>
                {sell.capped ? `Capped at MRP ₹${sell.price.toFixed(2)}/u` : `Sells at ₹${sell.price.toFixed(2)}/u`}
              </p>
            )}
          </Field>
          <Field label="HSN"><input value={item.hsn_no} onChange={set("hsn_no")} className={inputCls} /></Field>
          <Field label="MRP / unit"><p className="mt-0.5 h-9 flex items-center text-sm font-semibold">₹{mrpUnit.toFixed(2)}</p></Field>
          <Field label="Manufacturer" className="col-span-2"><input value={item.manufacturer} onChange={set("manufacturer")} className={inputCls} /></Field>
          <Field label="Composition" className="col-span-2"><input value={item.salt_composition} onChange={set("salt_composition")} className={inputCls} /></Field>
        </div>
      )}
    </div>
  );
}

// Supplier search over your suppliers and the global distributor directory.
// The supplier printed on the invoice is matched by GSTIN or name (in either
// list), or offered as a new supplier.
function SupplierPicker({ value, onChange, detected }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const seq = useRef(0);
  const listRef = useRef(null);

  const load = async (q, p) => {
    const s = ++seq.current;
    setLoading(true);
    try {
      const res = await axios.get(`${API}/suppliers`, { params: { search: q || undefined, page: p, limit: 20, include_global: true } });
      if (s !== seq.current) return;
      const rows = res.data.suppliers || [];
      setResults((prev) => (p === 1 ? rows : [...prev, ...rows]));
      setHasMore(res.data.pagination?.has_more ?? rows.length === 20);
      setPage(p);
      if (p === 1) setActive(0);
    } catch {
      if (s === seq.current && p === 1) setResults([]);
    } finally {
      if (s === seq.current) setLoading(false);
    }
  };

  useEffect(() => {
    if (value) return;
    const t = setTimeout(() => load(query.trim(), 1), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line
  }, [query, value]);

  // Auto-pick the supplier printed on the invoice
  useEffect(() => {
    if (!detected?.name || value) return;
    (async () => {
      try {
        const norm = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9]/g, "");
        const lookups = [detected.gstin, detected.name].filter(Boolean);
        for (const q of lookups) {
          const res = await axios.get(`${API}/suppliers`, { params: { search: q, limit: 10, include_global: true } });
          const list = res.data.suppliers || [];
          const hit =
            list.find((x) => detected.gstin && norm(x.gst_no || x.gstin) === norm(detected.gstin)) ||
            list.find((x) => norm(x.name) === norm(detected.name));
          if (hit) {
            onChange(toChoice(hit));
            return;
          }
        }
      } catch {}
    })();
    // eslint-disable-next-line
  }, [detected?.name, detected?.gstin]);

  const toChoice = (x) => ({ id: x.id, name: x.name, gst_no: x.gst_no || x.gstin || "", city: x.city || "", isGlobal: x.is_local === false || x.source === "global" });

  const options = [
    ...(detected?.name && !query ? [{ __new: true, name: detected.name, gst_no: detected.gstin }] : []),
    ...results,
  ];
  const pick = (o) => (o.__new ? onChange({ id: null, name: o.name, gst_no: o.gst_no || "", isNew: true }) : onChange(toChoice(o)));

  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (value) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2.5">
        <Truck className="h-4 w-4 text-emerald-500 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold truncate">{value.name}</p>
          <p className="text-[11px] text-muted-foreground truncate">
            {value.isNew
              ? `New supplier, will be added${value.gst_no ? ` · GSTIN ${value.gst_no}` : ""}`
              : value.isGlobal
              ? `Global distributor, added to your suppliers${value.gst_no ? ` · GSTIN ${value.gst_no}` : ""}`
              : `Your supplier${value.gst_no ? ` · GSTIN ${value.gst_no}` : ""}`}
          </p>
        </div>
        <button type="button" onClick={() => onChange(null)} className="text-xs font-semibold text-muted-foreground hover:text-foreground">
          Change
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border bg-background">
      <div className="flex items-center gap-2 px-3 border-b border-border">
        <Search className="h-4 w-4 text-muted-foreground" />
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, options.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter" && options[active]) {
              e.preventDefault();
              pick(options[active]);
            }
          }}
          placeholder="Search your suppliers & distributors…"
          className="h-10 w-full bg-transparent text-sm outline-none"
        />
        {loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      </div>
      <div
        ref={listRef}
        className="max-h-56 overflow-y-auto p-1"
        onScroll={(e) => {
          const el = e.currentTarget;
          if (hasMore && !loading && el.scrollTop + el.clientHeight >= el.scrollHeight - 40) load(query.trim(), page + 1);
        }}
      >
        {options.map((o, idx) => {
          const global = o.is_local === false || o.source === "global";
          return (
            <button
              key={o.__new ? "__new" : `${global ? "g" : "l"}-${o.id}`}
              type="button"
              data-idx={idx}
              onMouseEnter={() => setActive(idx)}
              onClick={() => pick(o)}
              className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left ${idx === active ? "bg-muted" : ""}`}
            >
              {o.__new && <Sparkles className="h-4 w-4 text-orange-500 shrink-0" />}
              <div className="min-w-0 flex-1">
                <p className="text-sm truncate">
                  {o.__new ? (
                    <>
                      Add "{o.name}" <span className="text-muted-foreground">(from the bill)</span>
                    </>
                  ) : (
                    o.name
                  )}
                </p>
                {!o.__new && (o.gst_no || o.gstin || o.city) && (
                  <p className="text-[11px] text-muted-foreground truncate font-mono">
                    {[o.gst_no || o.gstin, o.city].filter(Boolean).join(" · ")}
                  </p>
                )}
              </div>
              {!o.__new && <Pill tone={global ? "sky" : "emerald"}>{global ? "Distributor" : "Yours"}</Pill>}
            </button>
          );
        })}
        {loading && results.length > 0 && (
          <div className="py-2 flex justify-center">
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          </div>
        )}
        {!loading && results.length === 0 && <p className="px-3 py-4 text-center text-xs text-muted-foreground">No suppliers or distributors found</p>}
      </div>
    </div>
  );
}

export default function ScannerPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [mode, setMode] = useState("bill");
  const [photos, setPhotos] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [items, setItems] = useState([]);
  const [detectedSupplier, setDetectedSupplier] = useState(null);
  const [supplier, setSupplier] = useState(null);
  const [invoiceNo, setInvoiceNo] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(todayIst());
  const [paid, setPaid] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const ctrlRef = useRef(null);
  const step = useScanSteps(scanning, mode === "bill" ? [700, 3500] : [600, 2200]);

  useEffect(() => () => ctrlRef.current?.abort(), []);

  const total = useMemo(() => items.reduce((s, it) => s + lineTotal(it), 0), [items]);

  // The supplier's default margin on every line the user hasn't set one on
  const supplierMargin = parseMargin(supplier?.default_margin_percent);
  useEffect(() => {
    const m = supplierMargin === null ? "" : String(supplierMargin);
    setItems((prev) => (prev.some((r) => !r.margin_edited && (r.margin ?? "") !== m) ? prev.map((r) => (r.margin_edited ? r : { ...r, margin: m })) : prev));
  }, [supplierMargin, items]);

  const addPhotos = async (files) => {
    const added = await Promise.all(files.map((f) => preparePhoto(f, mode)));
    setPhotos((p) => [...p, ...added]);
  };

  // Photos added under the wrong tab come along, made again at that tab's size
  const [switching, setSwitching] = useState(false);
  const switchMode = async (next) => {
    if (next === mode || switching) return;
    const old = photos;
    setMode(next);
    if (!old.length) return;
    setSwitching(true);
    try {
      const moved = await Promise.all(old.slice(0, MODES[next].max).map((p) => preparePhoto(p.source, next)));
      setPhotos(moved);
      old.forEach((p) => URL.revokeObjectURL(p.preview));
    } catch {
      setPhotos(old.slice(0, MODES[next].max));
    } finally {
      setSwitching(false);
    }
  };

  const scan = async () => {
    if (!photos.length) return;
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;
    setScanning(true);
    try {
      const job = await runQueuedScan(mode, photos.map((p) => p.file), { signal: ctrl.signal });
      const result = job.result || {};
      const newItems = itemsFromResult(mode, result);
      if (!newItems.length) {
        toast.error(mode === "bill" ? "No items found on this bill. Check that the whole page is in the photo." : "Couldn't find a product in these photos");
        return;
      }
      setItems((prev) => [...prev, ...newItems]);
      if (mode === "bill") {
        const b = result.purchase_data || {};
        if (b.invoice_no) setInvoiceNo(b.invoice_no);
        if (b.invoice_date) setInvoiceDate(b.invoice_date);
        if (b.supplier_name) setDetectedSupplier({ name: b.supplier_name, gstin: b.supplier_gstin });
      }
      photos.forEach((p) => URL.revokeObjectURL(p.preview));
      setPhotos([]);
      toast.success(mode === "bill" ? `Read ${newItems.length} item${newItems.length > 1 ? "s" : ""} from the bill${job.cached ? " (cached)" : ""}` : `Read ${newItems[0].product_name || "product"}`);
    } catch (err) {
      const msg = scanErrorMessage(err);
      if (msg) toast.error(msg);
    } finally {
      setScanning(false);
      ctrlRef.current = null;
    }
  };

  // The purchase API body (a purchase draft stores the same)
  const purchaseBody = () => ({
    supplier_id: supplier?.id || null,
    supplier_name: supplier?.name || detectedSupplier?.name || "",
    ...(supplier?.isNew ? { supplier_data: { name: supplier.name, gst_no: supplier.gst_no || "" } } : {}),
    purchase_date: invoiceDate || todayIst(),
    payment_status: paid ? "Paid" : "Unpaid",
    items: items.map((it) => {
      const unitsPerPack = parseInt(it.units_per_pack) || 1;
      const linked = it.selected_product_id && it.selected_product_id !== "NEW";
      const gst = num(it.gst_percent);
      return {
        product_id: linked ? it.selected_product_id : `scanned_${uid()}`,
        selected_product_id: linked ? it.selected_product_id : undefined,
        product_name: linked && it.selected_product_name ? it.selected_product_name : it.product_name,
        manufacturer: it.manufacturer || null,
        salt_composition: it.salt_composition || null,
        pack_type: it.pack_type || "Strip",
        batch_no: it.batch_no || null,
        hsn_no: it.hsn_no || null,
        expiry_date: it.expiry_date || null,
        pack_quantity: packCount(it.pack_quantity) || 1,
        scheme: packCount(it.free_quantity),
        units_per_pack: unitsPerPack,
        pack_price: num(it.rate_pack),
        mrp_per_unit: unitsPerPack > 0 ? num(it.mrp_pack) / unitsPerPack : num(it.mrp_pack),
        discount: num(it.discount),
        scheme_discount: schemeDiscountOf(it).value,
        scheme_discount_type: schemeDiscountOf(it).type,
        cgst: gst / 2,
        sgst: gst / 2,
        // "" = no margin; left out = the supplier's default
        margin_percent: parseMargin(it.margin) !== null ? parseMargin(it.margin) : it.margin_edited ? "" : undefined,
      };
    }),
  });

  const createPurchase = async () => {
    if (!supplier) return toast.error("Choose a supplier");
    const bad = items.findIndex((it) => !it.product_name || num(it.pack_quantity) <= 0);
    if (bad >= 0) return toast.error(`Line ${bad + 1} needs a name and quantity`);
    const unsure = items.findIndex((it) => it.needs_choice);
    if (unsure >= 0) return toast.error(`Line ${unsure + 1}: choose the matching product, or create it as new`);
    setSubmitting(true);
    try {
      await axios.post(`${API}/purchases`, { ...purchaseBody(), invoice_no: invoiceNo || `SCAN-${Date.now()}` });
      toast.success("Purchase created and stock added");
      navigate("/purchases");
    } catch (err) {
      toast.error(err.response?.data?.detail || "Couldn't create the purchase");
    } finally {
      setSubmitting(false);
    }
  };

  // Keep what was read as a purchase draft to review on the Purchases page;
  // nothing touches stock until it is saved there
  const saveDraft = async () => {
    if (!items.some((it) => it.product_name)) return toast.error("Nothing to save yet");
    setDrafting(true);
    try {
      const res = await axios.post(`${API}/purchases/drafts`, { ...purchaseBody(), invoice_no: invoiceNo || "", source: "scanner" });
      toast.success(`Saved as draft ${res.data.draft.draft_no}. Review it and save to add stock.`);
      navigate("/purchases", { state: { openPurchaseDraft: res.data.draft.id } });
    } catch (err) {
      toast.error(err.response?.data?.detail || "Couldn't save the draft");
    } finally {
      setDrafting(false);
    }
  };

  if (!user) return null;
  const M = MODES[mode];

  return (
    <div className="relative isolate min-h-screen bg-background text-foreground pb-32" data-testid="scanner-page">
      <AiAmbient />
      <header className="sticky top-0 z-40 border-b border-border bg-background/80 max-md:pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-2xl items-center gap-3 px-4 py-3">
          <button type="button" onClick={() => navigate("/purchases")} className="h-9 w-9 rounded-xl hover:bg-muted flex items-center justify-center" aria-label="Back">
            <ArrowLeft className="h-5 w-5" />
          </button>
          <AiMark />
          <div className="min-w-0 flex-1">
            <h1 className="text-base font-bold leading-tight">AI purchase bill scan</h1>
            <p className="text-[11px] text-muted-foreground truncate">Photo of your bill in, purchase ready to check</p>
          </div>
          {items.length > 0 && <Pill tone="violet">{items.length} item{items.length > 1 ? "s" : ""}</Pill>}
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-3 px-4 py-4">
        <div className="grid grid-cols-2 gap-1 rounded-2xl border border-border bg-card p-1">
          {Object.entries(MODES).map(([key, m]) => (
            <button
              key={key}
              type="button"
              disabled={scanning || switching}
              onClick={() => switchMode(key)}
              aria-pressed={mode === key}
              data-testid={`scan-mode-${key}`}
              className={`flex min-h-[3.25rem] items-center justify-center gap-2 rounded-xl px-2 py-1.5 text-left transition ${
                mode === key ? "text-primary-foreground shadow bg-primary" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <m.icon className="h-5 w-5 shrink-0" />
              <span className="min-w-0">
                <span className="block text-sm font-bold leading-tight">{m.label}</span>
                <span className="block text-[11px] font-medium leading-tight">{m.note}</span>
              </span>
            </button>
          ))}
        </div>

        {scanning ? (
          <ScanningView photo={photos[0]?.preview} steps={STEPS[mode]} active={step} subtitle={`${photos.length} ${mode === "bill" ? "page" : "photo"}${photos.length > 1 ? "s" : ""}`} />
        ) : (
          <section className="rounded-2xl border border-border bg-card p-3 sm:p-4 shadow-sm">
            <h2 className="text-lg font-bold leading-tight">{M.title}</h2>
            <p className="mb-3 mt-1 text-sm text-muted-foreground">{M.text}</p>
            {mode === "product" && (
              <div className="mb-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5" data-testid="scan-single-note">
                <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">This reads only one product, not a bill.</p>
                <button type="button" onClick={() => switchMode("bill")} className="mt-1 inline-flex min-h-[2rem] items-center gap-1.5 text-sm font-bold text-orange-600 underline underline-offset-2 dark:text-orange-400">
                  <FileText className="h-4 w-4" /> Have a bill? Scan the purchase bill
                </button>
              </div>
            )}
            <PhotoTray cameraLabel={photos.length ? (mode === "bill" ? "Next page" : "Next photo") : "Take photo"} disabled={switching} photos={photos} onAdd={addPhotos} onRemove={(i) => setPhotos((p) => p.filter((_, idx) => idx !== i))} max={M.max} hint={M.hint} />
            <button
              type="button"
              disabled={!photos.length || switching}
              onClick={scan}
              className="mt-3 h-12 w-full rounded-xl text-primary-foreground font-semibold flex items-center justify-center gap-2 shadow-lg disabled:opacity-40 active:scale-[0.99] bg-primary"
            >
              <Sparkles className="h-4 w-4" /> {M.action}{photos.length ? ` (${photos.length} ${mode === "bill" ? "page" : "photo"}${photos.length > 1 ? "s" : ""})` : ""}
            </button>
          </section>
        )}

        {items.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-sm font-semibold">Review before adding</h2>
              <button type="button" onClick={() => setItems([])} className="text-xs text-muted-foreground hover:text-destructive">
                Clear all
              </button>
            </div>
            {items.map((it, i) => (
              <ItemCard
                key={it.id}
                item={it}
                index={i}
                onChange={(patch) => setItems((prev) => prev.map((x) => (x.id === it.id ? { ...x, ...patch } : x)))}
                onRemove={() => setItems((prev) => prev.filter((x) => x.id !== it.id))}
              />
            ))}
          </section>
        )}

        {!items.length && !scanning && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 pt-2">
            {[
              ["Batch-aware", "Lines whose batch you already stock are linked to that product automatically."],
              ["Every detail", "Pack size, free qty, discount, GST and expiry come straight off the bill."],
              ["You confirm", "Nothing is saved until you review and create the purchase."],
            ].map(([t, d]) => (
              <div key={t} className="rounded-2xl border border-border bg-card/60 p-3">
                <p className="text-xs font-semibold">{t}</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">{d}</p>
              </div>
            ))}
          </div>
        )}
      </main>

      {items.length > 0 && sheetOpen && (
        <div className="fixed inset-0 z-30 bg-black/50 ai-pop-in" onClick={() => !submitting && setSheetOpen(false)} />
      )}
      {items.length > 0 && (
        <div
          className={`fixed inset-x-0 bottom-0 z-40 border-t border-border pb-[env(safe-area-inset-bottom)] ${
            sheetOpen ? "bg-background rounded-t-3xl shadow-2xl" : "bg-background/90"
          }`}
        >
          <div className="mx-auto max-w-2xl px-4 py-3">
            {sheetOpen && (
              <div className="mb-3 space-y-3 ai-pop-in">
                <div className="mx-auto -mt-1 mb-1 h-1 w-10 rounded-full bg-border" />
                <SupplierPicker value={supplier} onChange={setSupplier} detected={detectedSupplier} />
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Bill no">
                    <input value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} placeholder="Auto if empty" className={inputCls} />
                  </Field>
                  <Field label="Bill date">
                    <input type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} className={inputCls} />
                  </Field>
                </div>
                <div className="flex h-10 rounded-xl border border-border bg-background p-1 text-xs font-semibold">
                  {[["Unpaid", false], ["Paid", true]].map(([label, v]) => (
                    <button key={label} type="button" onClick={() => setPaid(v)} className={`flex-1 rounded-lg transition ${paid === v ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-lg font-bold leading-tight">₹{total.toFixed(2)}</p>
                <p className="text-[11px] text-muted-foreground">incl. GST · {items.length} line{items.length > 1 ? "s" : ""}</p>
              </div>
              <button
                type="button"
                onClick={saveDraft}
                disabled={drafting || submitting}
                title="Review and edit on the Purchases page before stock is added"
                className="h-11 px-3 rounded-xl border border-orange-500/40 bg-orange-500/5 text-orange-500 text-sm font-semibold flex items-center gap-1.5 disabled:opacity-40"
                data-testid="scan-save-draft"
              >
                {drafting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />} Save draft
              </button>
              {sheetOpen ? (
                <button
                  type="button"
                  onClick={createPurchase}
                  disabled={submitting || !supplier}
                  className="h-11 px-4 rounded-xl text-primary-foreground text-sm font-semibold flex items-center gap-2 shadow-lg disabled:opacity-40 bg-primary"
                >
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShoppingCart className="h-4 w-4" />} Create purchase
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setSheetOpen(true)}
                  className="h-11 px-4 rounded-xl text-primary-foreground text-sm font-semibold flex items-center gap-2 shadow-lg bg-primary"
                >
                  <Truck className="h-4 w-4" /> Supplier & save
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
