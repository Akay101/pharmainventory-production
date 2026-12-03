// The CRM overview: money, conversions and this week's calls, from the leads
// and contacts as they are. Nothing here is stored or estimated.
const sales = require("./sales");
const { STATUS, ms } = require("./accounts");
const { DAY, IST_MS, istDay, weekOf, shiftWeek, weekStart } = require("./week");

const monthKey = (d) => istDay(d).slice(0, 7);
const lastMonths = (n, now) => {
  const ist = new Date(now.getTime() + IST_MS);
  return Array.from({ length: n }, (_, i) => new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() - (n - 1 - i), 1)).toISOString().slice(0, 7));
};

// Each sale once: online payments, and conversions recorded by hand
function salesRows(leads, manualBy) {
  const rows = [];
  for (const l of leads) {
    for (const o of l._orders) {
      if (sales.isSale(o)) rows.push({ lead: l, at: sales.paidAt(o), amount_paise: o.amount_paise, kind: sales.purposeOf(o) });
    }
    const m = manualBy.get(l.lead_id);
    if (m) rows.push({ lead: l, at: m.paid_on || m.at, amount_paise: m.amount_paise || 0, kind: "MANUAL" });
  }
  return rows;
}

async function overview(db, { leads, settings, week }, now = new Date()) {
  const weeks = Array.from({ length: 8 }, (_, i) => shiftWeek(week, i - 7));
  const [contacts, crm] = await Promise.all([
    db.collection("crm_contacts").find({ status: "DONE", week: { $in: weeks } }, { projection: { _id: 0, lead_id: 1, week: 1, outcome: 1, started_at: 1, by: 1 } }).toArray(),
    db.collection("admin_leads").find({ manual_conversion: { $exists: true } }, { projection: { _id: 0, lead_id: 1, manual_conversion: 1 } }).toArray(),
  ]);
  const manualBy = new Map(crm.filter((c) => c.manual_conversion).map((c) => [c.lead_id, c.manual_conversion]));
  const sold = salesRows(leads, manualBy);
  const sum = (rows) => rows.reduce((s, r) => s + r.amount_paise, 0);

  const accounts = leads.filter((l) => l.type === "ACCOUNT");
  const converted = accounts.filter((l) => l.converted);
  const months = lastMonths(12, now);
  const by_month = months.map((month) => {
    const rows = sold.filter((r) => monthKey(r.at) === month);
    const part = (k) => sum(rows.filter((r) => r.kind === k));
    return { month, total: sum(rows), PLAN: part("PLAN"), ADDON: part("ADDON"), CREDITS: part("CREDITS"), MANUAL: part("MANUAL"), sales: rows.length };
  });
  const byKind = (k) => ({ kind: k, amount_paise: sum(sold.filter((r) => r.kind === k)), sales: sold.filter((r) => r.kind === k).length });

  const signupWeeks = Array.from({ length: 12 }, (_, i) => shiftWeek(weekOf(now), i - 11));
  const growth = signupWeeks.map((w) => ({
    week: w,
    signups: accounts.filter((l) => l.created_at && weekOf(l.created_at) === w).length,
    converted: converted.filter((l) => l.converted_at && weekOf(l.converted_at) === w).length,
  }));

  const target = settings.weekly_target;
  const list = leads.filter((l) => l.week.in_list);
  const inWeek = contacts.filter((c) => c.week === week);
  const byAdmin = new Map();
  for (const c of inWeek) {
    const k = c.by?.id || c.by?.email || "?";
    const row = byAdmin.get(k) || { id: c.by?.id || null, name: c.by?.name || "Admin", contacts: 0, answered: 0, missed: 0, leads: new Set() };
    row.contacts += 1;
    row[c.outcome === "ANSWERED" ? "answered" : "missed"] += 1;
    row.leads.add(c.lead_id);
    byAdmin.set(k, row);
  }
  const days = Array.from({ length: 7 }, (_, i) => istDay(new Date(weekStart(week).getTime() + i * DAY + 36e5)));
  const history = weeks.map((w) => {
    const rows = contacts.filter((c) => c.week === w);
    const per = new Map();
    for (const c of rows) per.set(c.lead_id, (per.get(c.lead_id) || 0) + 1);
    return { week: w, contacts: rows.length, answered: rows.filter((c) => c.outcome === "ANSWERED").length, leads: per.size, full: [...per.values()].filter((n) => n >= target).length };
  });

  const daysTo = converted.filter((l) => l.converted_at && l.created_at).map((l) => Math.max(0, (ms(l.converted_at) - ms(l.created_at)) / DAY));
  const count = (st) => leads.filter((l) => l.status === st).length;
  const today = istDay(now);
  const slim = (l) => ({ lead_id: l.lead_id, name: l.name, pharmacy_name: l.pharmacy_name, mobile: l.mobile, status: l.status, stage: l.stage, week: l.week, next_follow_up_at: l.next_follow_up_at, plan: l.plan, abandoned_checkout_at: l.abandoned_checkout_at, last_contact: l.last_contact });
  const due = list.filter((l) => l.next_follow_up_at && istDay(l.next_follow_up_at) <= today).sort((a, b) => ms(a.next_follow_up_at) - ms(b.next_follow_up_at));
  const ending = leads.filter((l) => l.status === "TRIAL" && l.plan.days_left <= 7).sort((a, b) => a.plan.days_left - b.plan.days_left);
  const abandoned = leads.filter((l) => l.abandoned_checkout_at && now - ms(l.abandoned_checkout_at) < 30 * DAY).sort((a, b) => ms(b.abandoned_checkout_at) - ms(a.abandoned_checkout_at));

  return {
    week,
    weekly_target: target,
    revenue: {
      total_paise: sum(sold),
      taxable_paise: leads.reduce((s, l) => s + l.taxable_paise, 0),
      online_paise: leads.reduce((s, l) => s + l.online_paise, 0),
      manual_paise: leads.reduce((s, l) => s + l.manual_paise, 0),
      this_month_paise: by_month[11].total,
      last_month_paise: by_month[10].total,
      sales: sold.length,
      per_customer_paise: converted.length ? Math.round(sum(sold) / converted.length) : 0,
      by_month,
      by_kind: ["PLAN", "ADDON", "CREDITS", "MANUAL"].map(byKind),
    },
    leads: {
      total: leads.length,
      accounts: accounts.length,
      converted: converted.length,
      paying_now: count("PAID"),
      lapsed: count("PAID_LAPSED"),
      granted: count("GRANTED"),
      trial: count("TRIAL"),
      unfinished: count("UNFINISHED"),
      open: leads.length - converted.length,
      conversion_rate: accounts.length ? Math.round((converted.length / accounts.length) * 1000) / 10 : 0,
      days_to_convert: daysTo.length ? Math.round((daysTo.reduce((a, b) => a + b, 0) / daysTo.length) * 10) / 10 : null,
      extra_users: accounts.reduce((s, l) => s + l.users.length, 0),
      linked_pharmacies: accounts.reduce((s, l) => s + l.linked_pharmacies.length, 0),
      by_status: Object.keys(STATUS).map((id) => ({ id, ...STATUS[id], count: count(id) })),
      by_stage: settings.stages.map((s) => ({ id: s.id, label: s.label, tone: s.tone, count: leads.filter((l) => !l.converted && l.stage.id === s.id).length })),
      growth,
    },
    contacts: {
      to_contact: list.length,
      planned: list.length * target,
      left: list.reduce((s, l) => s + l.week.left, 0),
      made: inWeek.length,
      answered: inWeek.filter((c) => c.outcome === "ANSWERED").length,
      missed: inWeek.filter((c) => c.outcome !== "ANSWERED").length,
      // How many leads have had 0, 1, 2 … contacts this week; the last entry is "done"
      progress: Array.from({ length: target + 1 }, (_, n) => ({ done: n, leads: list.filter((l) => (n === target ? l.week.done >= target : l.week.done === n)).length })),
      by_day: days.map((day) => ({ day, answered: inWeek.filter((c) => istDay(c.started_at) === day && c.outcome === "ANSWERED").length, missed: inWeek.filter((c) => istDay(c.started_at) === day && c.outcome !== "ANSWERED").length })),
      by_admin: [...byAdmin.values()].map((r) => ({ ...r, leads: r.leads.size })).sort((a, b) => b.contacts - a.contacts),
      history,
    },
    attention: {
      follow_ups_due: due.length,
      follow_ups: due.slice(0, 8).map(slim),
      trials_ending: ending.length,
      trials: ending.slice(0, 8).map(slim),
      abandoned: abandoned.length,
      abandoned_leads: abandoned.slice(0, 8).map(slim),
      hot_left: list.filter((l) => l.stage.id === "HOT" && l.week.left > 0).length,
    },
  };
}

module.exports = { overview };
