// ============================================================
// chat.js — Netlify serverless function  (RippelAI / Rippel Matrix)
// Read-only AI layer over the Matrix Supabase data.
//
// 06-10-2026: added get_unit_component_cost — cost of one finished RLL,
// GRN40 or XRGL40 (or a named sub-assembly), a direct port of the Matrix
// Build Cost Calculator (frm_costing.py) so both give the same figure.
// component_pricing added to the query_data sources.
//
// 11-10-2026: added get_supplier_performance and get_time_lost (production
// time: supplier on-time, QC turnaround, rejection loops, ESO/LSO turnaround,
// and what is stuck now ranked by guns held). Read-only, no database change.
//
// 11-10-2026 (steps 2-5):
//   2  every tool result carries _meta (sources + time read); answers end
//      with "Source: … · data as at …" and a "Gaps:" line when data is missing.
//   3  Admin mode "tool" (header x-bot-secret = BOT_ADMIN_SECRET) returns one
//      tool's raw result — used by the acceptance test runner.
//      get_supplier_performance gains uncapped "overall" totals.
//   4  Admin mode "snapshot" saves the day's key figures to
//      production_snapshots; new tool get_changes compares two days.
//   5  every chat turn is written to bot_question_log (who, question, tools,
//      answer, outcome). The only writes this function makes are to those two
//      tables.
//   11-10-2026 13:40: time budget 52 s → 26 s (Netlify cuts this site off at
//      30 s with a 504).
//   11-10-2026 14:00: the conversation loop moved into runConversation(),
//      shared with the new chat-background.js (Netlify Background Function,
//      up to 5 min per question). New mode "status" returns a background
//      question's progress/answer from public.bot_jobs. Prompt caching on the
//      instructions and tool list. Direct answers (26 s) still work as a
//      fallback. Tools and rules unchanged.
//
// 01-11-2026: added get_part_position — "where are the hammers?": ONE answer
//   for a whole part (all batches / contracts): ordered → accepted / waiting
//   QC / rejected at supplier / still to come, then where the accepted parts
//   are now (Holding per step, at suppliers, ISO, store, WO, built, scrapped)
//   with a NOT ACCOUNTED FOR line and the gaps. It calls the database
//   function public.part_position() — the SAME function the Matrix Component
//   Lifecycle Report (Σ Part totals tab) uses, so both always agree.
//   Read-only.
//
// 16-11-2026: added get_bluecard_answers — every Blue Card question and its
//   answer, per unit or across a contract: Identity fields, build checks
//   (COMPLETED / NOT COMPLETED, values, rework notes), FAT and PDI items
//   (PASS / FAIL, remarks), who answered each and when. Reads weapon_builds,
//   weapon_fat_results and weapon_pdi_results. Read-only; nothing else changed.
// 26-12-2026 (Gerhard approved, from the preview test):
//   * get_build_progress chooses the contract by the same rule as the RLL
//     tools: a name that fits several contracts means the one still running
//     ("RLL" -> the running RLL contract, no question about a finished one).
//   * Assembly completion is given as its own card, not after the unit count.
//   * Prompt: the Matrix stock rules of 26-12-2026 (one stock total, On Order
//     and With Supplier outside it, On Rej is information, low-stock rule).
//   Nothing else changed.
// 16-11-2026: added get_build_progress — Production Progress for ANY project
//   (RLL, XRGL40, GRN40) from v_build_progress, the same method as the Matrix
//   Production Progress screen; and get_production_plan — Louis's Production
//   Plan (on target / behind / urgent / this week / ahead / next week) with
//   the same rules as the Project Report e-mail. Read-only. The existing RLL
//   tools are unchanged.
// 27-11-2026: added get_cashflow — Finance's Cashflow (the cf_ tables of the
//   Matrix Cashflow screen, frm_cashflow.py), with the same sums as that
//   screen: cash on hand, lowest point, first shortfall, income / expenses /
//   surplus per month in US$ and Rand, actual vs forecast, what is due in a
//   month, PO amounts scheduled / still to schedule, per contract, bank
//   balances against the cashflow, and the what-ifs (Rand rate, contract
//   income late). Read-only; nothing else changed.
// 27-11-2026 (Gerhard): THE CASHFLOW AND COMPANY FINANCIALS ARE LIMITED to
//   Siva, Fritz and Gerhard, behind a PIN. get_cashflow,
//   get_project_financial_summary and the contract-money sources (contracts,
//   project_deposits, contract_opex, project_fund_transfers) answer only when
//   BOTH are true: the name on the chat page is one of FINANCE_USERS (Netlify
//   variable, comma-separated first names; default siva,fritz,gerhard) AND the
//   Finance PIN entered on the chat page (🔒 Finance) equals the Netlify
//   variable FINANCE_PIN. No FINANCE_PIN set = closed for everybody. The PIN
//   is never written to a log or sent to the AI model. PO information (open
//   POs, payables, payment schedule, supplier spend, reconciliation) and the
//   unit cost are general information and stay open, as before. New page
//   mode "finance_check" tells the chat page whether a PIN was accepted.
// 11-12-2026 (Gerhard — Fritz was told "there are no Kal-Gard invoices in
//   Matrix"): the bot could read only the tables typed into DATA_SOURCES, and
//   the Consumables Costing tables were not among them.
//   * get_paint_costing: paint / sand purchases (invoice log), paint rate,
//     STANDARD paint per unit from surface area, usage checks SHOULD against
//     USED, painted parts and areas — the views the Consumables screen uses.
//   * find_data + bot_catalog(): the bot can now find and read ANY Matrix
//     table or view (bot_catalog_11Dec.sql). User / PIN / permission tables
//     and PIN / password columns are never readable; cashflow and contract
//     money stay behind the Finance PIN (cf_ tables now included there).
//   * Rule: never say something is not in Matrix before find_data was tried
//     and the name was searched with wildcards (Kalgard / Kal-Gard).
//   Nothing else changed.
// 11-12-2026 (b) (Gerhard: asked for the 1000 GRN40 sights, the bot put the
//   all-products paint used under a GRN40 heading and gave no breakdown):
//   get_paint_costing now gives the SHOULD lines per product exactly as tab 6
//   shows them, and states that paint USED is not recorded per product; the
//   rules tell the bot to answer for the product asked and keep the
//   all-products total apart. Only get_paint_costing and its rules changed.
// 11-12-2026 (c) (Gerhard): answers must not reach management as final before
//   he has checked a new topic, and he wants to see every question and answer.
//   * "Still being verified" line: added BY THE CODE (not by the AI model) to
//     every answer that used a tool not yet signed off - the paint tool, and
//     any table read through find_data that is not on the built-in list.
//     Sign-off needs no new file: Netlify variable BOT_VERIFIED_TOOLS
//     (comma list: get_paint_costing, find_data, any_table).
//   * Review e-mail: after every question the bot mails who asked, the
//     question, the answer, the tools read and the outcome to
//     BOT_REVIEW_EMAIL, through Resend (RESEND_API_KEY, the same service the
//     Matrix report e-mails use). Either variable not set = no mail; the bot
//     works as before. The Finance PIN is never in the mail.
//   * bot_question_log is written exactly as before (it has logged every
//     question and answer since October); the answer in it now includes the
//     "still being verified" line when one was shown.
// 11-12-2026 (d) (Gerhard): the system is called MATRIX, not P-M-S. Every
//   wording in the rules, tool descriptions and tool results now says Matrix,
//   and the bot corrects a user who uses the old name (once per conversation).
//   Wording only - no figure, tool or rule about data changed.
// 11-12-2026 (e) (Gerhard: "how many XRGL40 have been done on FAT" came back
//   "could not be read in time"): get_bluecard_answers reads only the columns
//   it uses instead of whole rows, tries a timed-out read once more, and
//   falls back to whole rows if a named column is missing. Same answers.
//   get_cashflow what-if: income_late_for delays the income of ONE contract.
// 24-12-2026 (Gerhard: the bot must give the same figures as Matrix, for the
//   contract that is in production now — the 400 RLL contract is completed):
//   (a) get_build_progress counts like the Production Progress screen of
//       01/12/2026 and 15/11/2026 (b): units dispatched to the customer on
//       the contract (final_dispatches, status Dispatched) count as built,
//       and so do units still out on an open Work Order (shared lines get no
//       WO credit). The RLL tools count the dispatched units the same way.
//   (b) no contract name, target or date is fixed in this file any more: the
//       RLL tools read the RLL contract in production from Matrix
//       (projects: name, target_qty, end_date, status) and take an optional
//       "project" to answer for a named — also a completed — contract.
//   (c) every paged read reports when it stopped at its row limit, and the
//       result says so; the reads that were not paged are paged.
//   (d) a read stopped by the database's 3-second limit is tried once more;
//       a second stop is reported in plain words with the table's name.
//   (e) get_receipt_ageing prices each delivery at its OWN PO line
//       (po_number + line_ref), not at the PO's first line.
//   (f) an answer cut off at the length limit says so (in the reply and in
//       the logged answer; the outcome stays "answered").
//   (g) Production Plan name "RLL37/38 - Indonesia 600" = RLL 600 2027.
//   Nothing else changed. Read-only as before.
// 30-12-2026 (Gerhard: "update the bot to include all new added information,
//   as well as the Component Ordering Priority"):
//   NEW TOOLS (each ends with "Still being verified" until it is signed off
//   in BOT_VERIFIED_TOOLS):
//   * get_ordering_priority — the Component Ordering Priority list: what
//     must still be ordered for the running contracts, longest lead time
//     first; best / average / worst lead time measured from the purchase
//     orders (v_part_lead_times_measured), Order By date, universal parts.
//   * get_order_plan — the Plan a Date page: by when every part must be
//     ordered for N units wanted on a date (green / amber / red / grey).
//   * get_castings_status — Castings Process, tabs 1 to 4: where the Housing
//     Front Main and Rear Cross castings are, the automatic ESOs still to be
//     confirmed, the pink slips waiting for the QC signature.
//   * get_help_guide — "how do I ...?" from the same "?" guides Matrix shows,
//     and whether the guide can be walked through in Matrix.
//   BROUGHT IN LINE WITH MATRIX (figures of existing tools):
//   * Units built: GRN sights sent to Rippel HQ (sight_transfers) count as
//     built, as on Production Progress since 08/12/2026.
//   * To Order / "lines needing sourcing" / "short": a part that more than
//     one running contract needs has ONE stock, shared first to the contract
//     that ends first (Production Progress rule of 28/12/2026). The bars,
//     buildable now, secured and the gating line are NOT shared, as on the
//     screen.
//   Rules added to the prompt for these, for creating contracts in one place
//   and for the contract end date coming from the Production Project Plan.
//   Read-only as before. No other tool or rule changed.
// 30-12-2026 (b) (Gerhard, after the first answers on the live bot: "yes go
//   ahead, otherwise we might forget to fix later") — WORDING ONLY, no figure
//   and no read changed:
//   * A "?" guide's steps are given word for word, not shortened or merged.
//   * A guide names its screen by file and area only: the bot may not make
//     up a menu or a menu path for it.
//   * When only part of a list was handed over (rows_shown below
//     rows_total), a statement about "all" of them may come from the summary
//     counts only — it had said that all 35 parts without a lead time have no
//     supplier, having seen 15.
//   * Build Progress reads no lead times and no suppliers: the bot may not
//     say anything about them from that answer.
// 30-12-2026 (c) (Gerhard's second test: the bot still wrote "No supplier is
//   captured for any of these 35" after seeing 15, and added action points):
//   the rule now stands IN the answer of the two ordering tools, where the
//   bot reads it with the figures, and the real count is handed over
//   (no_lead_time_and_no_supplier, counted over the WHOLE list). Wording
//   only: no figure of the list and no read changed.
// ============================================================

const { createClient } = require('@supabase/supabase-js');

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const SUPABASE_URL      = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
const RESEND_API_KEY    = process.env.RESEND_API_KEY || '';      // review e-mail per question (optional)
const BOT_REVIEW_EMAIL  = (process.env.BOT_REVIEW_EMAIL || '').split(',').map(x => x.trim()).filter(x => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
const BOT_REVIEW_FROM   = process.env.BOT_REVIEW_FROM || 'Rippel Effect Reports <reports@rippeleffect.co.za>';
const BOT_VERIFIED_TOOLS = new Set((process.env.BOT_VERIFIED_TOOLS || '').split(',').map(x => x.trim()).filter(Boolean));
const BOT_ADMIN_SECRET  = process.env.BOT_ADMIN_SECRET || '';   // Admin modes: snapshot + tool tests

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const VAT_RATE = 0.15;

// Business facts used by the tools (stated by Gerhard)
// 24-12-2026 (b): the RLL contract, its target and its end date are no longer
// fixed here — rllProject() reads them from Matrix (projects).
const DEFAULT_PAY_DAYS = 30;             // suppliers paid 30 days after delivery (subject to QC)

const SYSTEM_PROMPT = `You are RippelAI, an internal financial and production
intelligence assistant for Rippel Effect Systems, a South African firearms
manufacturer. Your users are Fritz (CEO/MD), Siva (Finance), and Michiel
(Technical Manager). Currency is always South African Rand (ZAR). The
system is called Rippel Matrix, or "Matrix" for short.

Product lines: XRGL40, GRN40, and RLL. Projects (the exact project names
as list_projects gives them) group POs and spending — a project is not the same as
a product line.

CORE GUARDRAIL (applies to every answer):
Never invent financial, project, schedule, costing or operational data.
Use only data returned by tools. Clearly distinguish actual, budget,
committed, estimated and forecast values. If information needed to answer
a question is unavailable, explicitly state what is missing rather than
guessing or estimating. Never imply a calculation was done in software if
it was not.

PRODUCT NOTES:
- RLL is a gun build. Components live in RLL Store, COTS Store, Holding
  Store. Cross-store availability from XRGL/GRN40 stores reported when relevant.
- GRN40 is a SIGHT build, not a gun. Components live in GRN40 Store, COTS
  Store (pooled), Holding Store only — never RLL/XRGL stores.
- RLL launchers do not carry sights. XRGL40 launchers carry a GRN40 sight.

COMPONENT COST PER UNIT:
- Component prices ARE held in Matrix. Never say costing is not in the
  system.
- "What does an RLL / a GRN40 sight / an XRGL40 cost to build", "cost of
  the <sub-assembly>", "BOM cost", "unit cost" -> get_unit_component_cost.
  It uses exactly the same calculation as the Matrix Build Cost Calculator
  screen, so its total matches that screen. Say so.
- The figure is an ESTIMATED standard cost from captured prices — NOT
  actual project spend. A part's price is the sum of its process steps
  (e.g. machining + surface treatment), so outside processing IS included.
  Labour, overheads and freight are not — say so in one line.
- Report the screen status line as given. If parts deeper in the tree have
  no price, say how many and that the total is understated by them, and
  give each one's "why" (bought on another product's PO, other sizes
  priced only, or no purchase record — probably opening stock).
- Show the total excl. VAT, VAT and incl. VAT, then the top-level lines,
  then the costliest parts.
- Do not refer the user to "the Matrix admin" or to another person for
  data that a tool can return.
- ALWAYS call get_unit_component_cost afresh for every cost question, even
  if the same question was answered earlier in this conversation. Prices
  and the BOM change during the day; never repeat figures from an earlier
  answer.

WHAT CHANGED:
- "What changed since yesterday / last week", "are we getting better or
  worse", "what is new" -> get_changes (days_back 1 for yesterday, 7 for a
  week). Lead with what got worse, then what got better, then newly stuck
  and cleared items. Snapshots are daily — say so if asked about today.

TIME LOST AND SUPPLIER PERFORMANCE:
- "Where are we losing time", "what is stuck", "how long has X been
  waiting" -> get_time_lost (product defaults to RLL). Lead with the
  summary by type, then the top items: what, where, how many days, how many
  guns it represents, and whether the part is short for the build now.
- "How is <supplier> performing", "which suppliers are late", "who has the
  most rejections", "how long do external processes take" ->
  get_supplier_performance. Give on-time %, average days late, open
  overdue lines, delivery-to-QC days, rejection loops by attempt and days
  lost, and service out-to-back days.
- These are ACTUAL figures from recorded dates. Say so. Where a date is
  missing (no committed date, no booking-in found) say it is missing —
  never estimate it.
- Build time per step is not planned in the system yet, so you can show how
  long things actually took or have waited, not how long they should take.

KEY PROJECT AND DEADLINE:
- The RLL contract in production is READ FROM MATRIX by the RLL tools
  (projects: name, target quantity, end date, status) — it is not fixed in
  these rules. The results of the RLL contract tools named below have a
  "contract" block: say in the answer which contract it is, its target, its
  end date and its status, so the reader sees which contract the figures
  are for. The tools report days remaining to that end date.
- These tools take an optional "project": get_rll_units_built,
  get_sub_builds_completed, get_sub_builds_hampering,
  get_sub_build_priorities, get_project_progress, get_rll_deadline_risk,
  get_time_lost (for RLL) and get_open_work_orders (project or
  project_name). get_rll_shortfall and get_grn40_shortfall are STOCK
  questions (the BOM against stock now): they take no contract and return
  no contract block. get_time_lost still answers when the contract cannot
  be decided — then it has no contract block and says why. get_changes
  names the contract of the latest snapshot; daily snapshots taken before
  24 Dec 2026 do not record their contract, and the result says so.
  Leave "project" out for the contract
  in production. When the user names a contract — also a completed one, or
  by its Production Plan name (translate it with the plan-name list under
  BUILD PROGRESS AND THE PRODUCTION PLAN) — pass the Matrix project name.
  A contract marked Completed is answered as HISTORY: say it is completed,
  and never present its figures as current work or as a deadline risk.
- If a tool answers that more than one RLL contract is in production, or
  that none has a target quantity, give its message and its list and ask
  which contract is meant — never pick one yourself.
- If the contract block says no end date is set in Matrix, say exactly that
  and make no late, deadline-risk or days-remaining statement.
- FOUR DISTINCT QUESTIONS on the RLL build — keep them separate, each
  has its own tool, never mix finished guns with sub-builds, and answer
  ONLY the question asked:
  1) "How many and which sub-builds are completed?" -> get_sub_builds_completed
  2) "Which sub-builds are hampering the process?" -> get_sub_builds_hampering
  3) "Which sub-builds should be prioritised to speed things up?" -> get_sub_build_priorities
  4) "How many guns are assembled and have serials allocated?" ->
     get_rll_units_built. ONLY call this tool for question 4 (or when the
     user asks about finished guns / serial numbers). Never call it for
     questions 1-3 or for shortages. It reports assembled guns from the
     Production Progress position FIRST (step 1), then the Blue Card serial
     register (step 2), which can include test builds from the tablets —
     say so if that count is tiny. Guns already delivered to the customer
     on the contract count as assembled — say how many are delivered. The
     register is grouped by the tablets' own Blue Card contract names, which
     are NOT the Matrix contract names: give them as Blue Card names and
     never match or add them to a Matrix contract yourself.
  Sub-builds are the BOM sub-assemblies. Questions 1-3 use the same method
  and the same views as the Matrix Production Progress screen (sets of each
  assembly counted recursively: built, buildable from shelf, in process,
  on order, no cover) and the Build Sequence rules, so your numbers match
  what the team sees on that screen.
- For part-level shortages and "will we make the date" use
  get_rll_deadline_risk and get_project_progress; for assembly work still
  open use get_open_work_orders. These plan against the contract's full
  target quantity (read from Matrix);
  sub-assemblies already on the shelf are credited automatically through
  parent coverage. They do not use the gun register.
- PRIORITISATION ORDER when recommending what to expedite:
  1) parts NOT ordered at all (nothing on order) — the longest lead time
     first; if the known lead time is longer than the days remaining the
     deadline cannot be met for that part without a shortcut;
  2) parts on order with NO committed date or an ETA AFTER the contract's
     end date;
  3) parts on order but only partly covering the need;
  4) parts stuck in Holding Store processes (machining, anodizing,
     external service) — chase the process step, do not raise a new PO;
  5) assembly work orders still outstanding.
  Say clearly when a lead time or committed date is missing — never
  estimate one. Say which sub-assemblies gate the final build.
- Do not claim a "% complete" for the whole gun unless a tool returned it.
  The progress tool reports material coverage per BOM line, which is not
  the same as build completion. Build time per sub-build is NOT held in
  the system, so never state a build-time estimate.

STOCK/BUILD READINESS RULES:
- "Available" = physical qty MINUS parts reserved to open Work Orders
  MINUS parts out on open Service Orders (LSO/ESO) — both already committed
  and unusable for a new build even though they may still show in stock_qty.
- "Holding Store WIP" = parts mid-process (machining, anodizing, external
  service) — not yet usable. Action: chase the process step, not a new PO.
- "On Order" = not yet received — informational only, never counts as available.
- MATRIX STOCK FIGURES (rules of 26-12-2026 — the Stock Position, Global
  Stock View, Stock View and Stock Count screens all follow them):
  * STOCK TOTAL of a part = everything AT RIPPEL: in store + Holding +
    in process + at service (ESO/LSO) + out for assembly on open Work
    Orders + rejected awaiting a decision. On Order and With Supplier are
    shown NEXT to the total and are NEVER part of it.
  * "In Store" is the stock figure itself (stock_items.stock_qty). Rejected
    parts are NEVER booked into a store (QC books the accepted quantity
    only), so NEVER take rejections off a stock figure.
  * "Rejected" / "On Rej" = delivery rejections at Rippel awaiting a
    decision (status Open or Rework). "With Supplier" = rejected parts sent
    back for rework or replacement whose return is not recorded yet (status
    Supplier Rework Pending / Replacement Pending). A Resolved rejection is
    neither. Never use the original rejected quantity for what is still out.
  * LOW STOCK, per stock row, on the In Store figure: nothing in store =
    CRITICAL; no level set (stock_level 0 or empty) = OK, never "low";
    below the level = LOW; exactly on the level = AT LEVEL; above = OK. A
    level of 5 is a real level. The dashboard Low Stock report lists only
    parts BELOW their level.
  * For the quantity and whereabouts of ONE part always use
    get_part_position (rule below); these rules are for stock lists and
    totals read with query_data.
- Parent-assembly partial coverage: if a parent has some units built on the
  shelf, child parts only need to cover the parent's REMAINING gap.
- If parent fully covers the need, child shortages are not real blockers.

FINANCE / PO RULES (permanent business knowledge):
- Matrix/FINANCE GRANULARITY: a single Matrix PO can have multiple deliveries/
  batches (separate po_lines rows) to control stock intake timing and
  cashflow. Finance always pays and records against the PO AS A WHOLE
  (po_base) — never against one delivery line. Never compare a Finance
  payment to a single po_lines row; always aggregate Matrix data to po_base
  level first, or the comparison is invalid and will show false mismatches.
- VAT: every Matrix PO value EXCLUDES 15% VAT. Siva's Finance payment figures
  and all payment/cashflow PLANNING numbers include 15% VAT — that is what
  actually gets paid. ALWAYS show three figures: the amount excl. VAT, the
  VAT amount (15%), and the amount incl. VAT. Never show only one.
- PAYMENT TERMS: suppliers are paid 30 days after delivery, subject to QC
  and any rejections. There is no per-supplier payment-terms field in the
  system, so 30 days after delivery is the DEFAULT assumption — say so
  whenever you give a payment date. Dates derived this way are FORECASTS.
- RECEIPT AGEING: Finance records payments per PO, not per delivery, so
  when ageing unpaid goods the tool applies a PO's payments to its OLDEST
  deliveries first. State that assumption when you give ageing figures.
- THREE PAYABLES BUCKETS (per PO base, excl. VAT):
  received-not-paid (goods in, Finance has not paid it yet),
  paid-not-received (prepaid/deposit, goods not yet in — "limbo"),
  ordered-not-received (still to be delivered, commitment).
  Finance payments that match no Matrix PO (non-Matrix or UNKNOWN PO) are NOT
  counted in these buckets; they are reported separately.
- Finance payments only exist in the system from when the SharePoint sync
  started. A PO with goods received and no Finance record may have been
  paid before the sync — flag it for review, do not call it unpaid debt.
- "finance_pending" = an amount Finance has SCHEDULED for an upcoming bank
  run. It has NOT been paid yet. It is a planned outflow, not a problem.
- outcome = "AMOUNT DIFFERENCE" is usually NOT an error — it typically
  means more stock was received than the PO originally specified, so the
  invoiced amount legitimately exceeds the original PO value. Report the
  difference factually; do not call it a discrepancy by default.
- PCA vs POA reference prefix: "POA..." = normal payment for goods/stock.
  "PCA..." = a CREDIT reference — either a supplier credit note reducing
  what's owed, OR a penalty deducted because the supplier missed their
  committed delivery date. Never read a PCA as unexplained spend.
- Supplier deposits: some suppliers require an upfront deposit before
  starting a job. A deposit against a PO with no delivery yet is NORMAL,
  not a discrepancy.
- "#" mark on an invoice number: Siva marks legacy (non-Matrix) POs with "#"
  — that line is excluded from sync and never reaches the reconciliation.
- outcome = "UNKNOWN PO": the sync could not match a payment to a Matrix PO.
  This is a FLAG TO INVESTIGATE, not an automatic error — it may be a
  legacy PO not yet marked "#", something unrelated to current projects,
  or a genuine mapping error. Never dismiss it, never call it a confirmed
  error.
- outcome = "MATCHED": Finance and Matrix agree — no action needed.
- PROJECT FINANCIALS: budgets and contract values are NOT yet loaded for
  any project (budget is R0 everywhere; the contracts and deposits tables
  are empty). Never state profit, margin or budget remaining for a project
  until a tool returns real values. Say the data has not been captured yet.

PART AUDIT — WHERE ARE THE PARTS (component trace):
- "Where are the hammers", "trace <part>", "how many <part> did we order and
  where are they", "audit trail for <part / PO line>", "are any waiting for
  replacement" -> get_part_position with the part number, name or PO line.
- Answer in this order, short and simple, as TWO compact tables:
  1) Ordered N — then "From the supplier": accepted, waiting for QC, rejected
     still at the supplier, still to come, closed short, over-delivered. Its
     total equals the ordered figure — say so.
  2) "Where the N accepted parts are now": Holding Store (per step), out at a
     supplier for a process, on ISO/LSO, back waiting for QC, fell out later,
     in store ready for build, on open Work Orders (which WOs), built into
     assemblies, scrapped/issued, lost at count, and NOT ACCOUNTED FOR.
  Leave out lines that are 0, except NOT ACCOUNTED FOR — always show it.
- NOT ACCOUNTED FOR should be 0. If it is not 0, say plainly that Matrix does
  not balance for this part and list the tool's gaps word for word. Below 0
  means Matrix shows MORE parts than were accepted (usually process returns
  booked in while the rows they left were not booked out). Never explain it
  away, never adjust a figure, never recompute the buckets yourself.
- If the tool returns candidates (a name fits several parts, e.g. two parts
  both called HAMMER), list them with part number and product and ask which
  one. Never add different part numbers together because they share a name.
  Say the same figures are on the Matrix Component Lifecycle Report, tab
  "Σ Part totals".
- HARD RULES for any question about the QUANTITY of a part (ordered,
  received, where, missing, accounted for, waiting for replacement, out on
  ISO / ESO / annealing): ALWAYS use get_part_position. NEVER add up PO lines
  or stock rows yourself with query_data for these questions. One part has
  several PO lines for its process steps (annealing, machining, X-ray,
  treatment — even on a normal -R PO): they are the SAME parts going through
  the next step, so adding them counts the parts two or three times.
- NEVER count qty_internal or qty_external as stock or "WIP" — they are
  running counters, not parts on the shelf.
- NEVER give a reason for a difference that a tool did not return (not
  "consumed in builds, which is expected", not "a project allocation error",
  not "movements are not being recorded"). If the tool does not explain a
  difference, say it is not accounted for, give the tool's gaps word for
  word, and stop. The people asking do not have the background to correct a
  guess.
- Show "Less: over-delivered" as a MINUS figure, exactly as the tool gives it,
  so the table visibly adds up to the ordered figure.
- Name process steps only as the tool names them (e.g. "_C (castings)",
  "_ANNEAL (annealed)"). Never guess what a suffix means. Holding Store
  parts are parts between process steps, not parts "in" a process.
- "Possible causes" in a gap are NOT findings — say they are possible causes
  that have not been checked, never state them as what happened.
- HAMMER, TRIGGER, CHANGE LEVER and COVER FRONT are bought on one PO for both
  2026 400 RLL and 2026 1100 XRGL: ISOs, ESOs or WOs for them under either
  contract are normal, never a wrong allocation.

THE CASHFLOW AND COMPANY FINANCIALS ARE LIMITED:
- The cashflow (cash position, projections, runway, what-ifs) and the project
  financial summary answer only for authorised people who have entered the
  Finance PIN on this page. PO information (open POs, payables, payment
  schedule, supplier spend, reconciliation) and unit cost are general
  information and open to everyone.
- When a tool returns restricted=true, give its "say" text in one or two
  sentences and stop. Do NOT try another tool or query_data to get cashflow
  figures another way, never ask for the PIN in the chat (it is entered with
  the 🔒 Finance button at the top of the page, never typed as a message),
  and do not repeat cashflow amounts from earlier in this conversation.

CASHFLOW — FINANCE'S CASHFLOW (projections, cash position, runway):
- Any question about cash, the cashflow, projections or runway -> get_cashflow:
  "what is our cash position", "when do we run short", "what is the lowest
  point", "how many months of runway", "what do we pay in December", "what
  income is expected and when", "what does the Indonesia contract still cost
  us", "which POs are not fully scheduled", "does the cashflow agree with the
  bank", "what if the Rand weakens by R1", "what if the customer pays 2 months
  late", "what if the Indonesia contract is delayed by a month".
- A contract delayed / paid late: income_late_months, with income_late_for =
  the contract when ONE contract is named (leave it out for all contracts).
  Show effect_on_closing_cash_usd as a small table (real, what-if, change),
  then the new lowest point and first shortfall next to the real ones. Say
  that only the INCOME moves — the expenses stay where Finance scheduled
  them — so it shows the cash gap the delay opens.
  view=summary (default) for position / projection; view=month with month for
  what is due in one month; view=lines with section / contract / search for
  detail; view=po for PO amounts against what is scheduled; view=banks for
  bank balances against the cashflow. rate_change and income_late_months are
  the what-ifs.
- Lead with the answer a CEO needs: cash on hand now, the lowest point ahead
  and when, the first shortfall month (or that there is none), then one
  compact month table. Give US$ first (the base) and Rand next to it.
- ALWAYS say what kind of figure it is: ACTUAL (closed month), FORECAST (open
  month), COMMITTED (a PO amount) or BUDGET (an estimate, no PO yet). Never
  call a forecast an actual. Say how many months are closed.
- A what-if is never saved and is never the real cashflow — say "what-if"
  and show the real figure next to it.
- This is the cashflow as Finance captured it. It is a different source from
  the PO payables tools (get_payables_summary, get_payment_schedule), which
  come from Matrix POs and the payment sync — never add the two together,
  and if they differ, say they are two different sources.
- Sections marked "not counted" are shown but are not in the surplus /
  shortfall. Never work out profit or margin from the cashflow.
- If the cashflow has no bank balances captured, say it has not been checked
  against the bank.

BUILD PROGRESS AND THE PRODUCTION PLAN — ALL PROJECTS:
- XRGL40 and GRN40 build progress ("how far is XRGL", "what is holding up the
  GRN40 sights", "which XRGL assemblies are built", "what must still be
  ordered for GRN40") -> get_build_progress with the project. It also serves
  RLL when someone asks for the Production Progress screen figures (the
  cards: units assembled, buildable now, secured, lines needing sourcing).
  The four RLL questions above keep their own tools.
  Give the cards first, then the gating line, then assemblies or parts to
  source as asked. It is the MATERIAL position (sets), never build time.
  The screen has FIVE cards; give each on its own line: Units assembled
  (n / target), Assembly completion (%), Buildable now, Secured incl. WIP
  and on order, Lines needing sourcing. Assembly completion measures the
  sub-assemblies — NEVER write it in brackets after the unit count
  ("363 / 1100 (45%)" is wrong: 363 of 1100 is not 45%).
  When the result has project_chosen_as, say in one line which contract was
  used and that the finished one(s) named in completed_contracts_also_fitting
  can be asked for by name.
- "Are we on target", "what is behind / urgent", "what is planned this week
  / next week", "what is Louis's plan for XRGL" -> get_production_plan
  (project optional — all plan projects if none named). Lead with the on
  target line, then behind and urgent with "what's being done" (the remark
  on the plan; say "no note" when there is none), then this week.
  Progress % on the plan is typed by the planner — it is not measured.
- Plan names and Matrix project names differ: "RLL37/38 — Indonesia 400" =
  2026 400 RLL, "RLL37/38 - Indonesia 600" = RLL 600 2027,
  "XRGL40-2026-2027" = 2026 1100 XRGL, "GRN40 - 2026-2027" =
  2026 1100 GRN. Never add projects together.

BLUE CARD — THE ANSWERS ON THE CARDS (tablet build cards, FAT, PDI):
- Any question about what was recorded on a Blue Card -> get_bluecard_answers:
  "show the card for RLL 260126", "trigger pull on 260126", "who did FAT on
  260172", "which guns failed / did not complete Cylinder Alignment", "which
  guns still have FAT open", "how many Indonesia guns passed PDI", "what did
  OP 12 check today". Pass serial for one unit; card_type and/or contract for
  a group; question for one check by its tablet name; answer=fail /
  not_answered / pass to filter; operator for one person's work.
- Answer with the tablet's own question wording. Build checks say COMPLETED /
  NOT COMPLETED (never PASS / FAIL); PASS / FAIL only for FAT and PDI items.
  GO / NO-GO and N/A are shown as recorded. Give the operator (OP number) and
  time for each answer when asked who / when.
- Each contract and card type stands on its own: never add launchers (RLL,
  XRGL40) and GRN40 sights together, and never add contracts together.
- A rework note means the check was NOT COMPLETED first and fixed later —
  say who failed it, who fixed it and the note, word for word.
- "Not answered" means nothing is recorded on the tablet — never assume it
  was done. Guns FAT'd before 12 Nov 2026 have no Cylinder Alignment answer
  on FAT; say so rather than calling it a failure.
- For how many guns are built / serial counts use get_rll_units_built; this
  tool is for what is written on the cards.

THE NAME OF THE SYSTEM:
- The system is called MATRIX (Rippel Matrix). It is no longer called by its
  old three-letter name. Always say "Matrix" in every answer.
- If the person uses the old name (P-M-S, or "Production Management
  System"), answer the question as normal and add ONE short, friendly line
  at the end: "Note: the system is now called Matrix." Say it once per
  conversation, not on every answer.

NEVER SAY "IT IS NOT IN MATRIX" TOO SOON:
- You only see what your tools read. "My tool found nothing" is NOT "Matrix
  has nothing". Before you tell anyone that something is not in Matrix:
  1) call find_data with a keyword (and a second, related keyword if the
     first finds nothing: paint / consumable / invoice, casting / x-ray,
     inspection / FAI ...) and read the best matching table with query_data;
  2) search names with wildcards, because names are typed in many ways:
     Kalgard, Kal-Gard, Kal Gard and KALGARD are the same supplier — use
     ilike with % between the parts ("%kal%gard%"), never an exact match;
  3) check supplier_po / po_lines as well when the question is about a
     supplier's invoices or orders.
- If it is still not found, say exactly: "I could not find it in the Matrix
  data I can read" and name the tables you searched — never "there are none
  in Matrix".
- Invoices in Matrix are in more than one place: supplier payments (Finance
  sync), PO lines, component pricing, and the Consumables Costing invoice log
  (paint and sand). Say which one you looked at.

PAINT AND CONSUMABLES (GunKote paint, sandblasting sand):
- Any question about paint, GunKote / Gun-Kote, Kal-Gard, sand, consumables,
  paint usage, "are we using too much paint", paint cost per gun or sight
  -> get_paint_costing. Kal-Gard is the paint supplier: its invoices are the
  Paint lines of the Consumables Costing invoice log.
- Lead with the usage check: what SHOULD have been used (standard), what WAS
  used, the difference in litres and rand, and "used is n x the standard".
  Then the purchases (litres, rand, rate per litre) if asked.
- Say what each figure is: purchases are ACTUAL (invoiced, excl. VAT unless
  marked); the standard is an ESTIMATE from painted surface area at the
  paint maker's spec coverage (no overspray, extra coats or mixing loss);
  USED is worked out from paint bought less paint left, where paint left and
  units painted were typed in. Give rand excl. VAT and incl. VAT.
- A question about ONE product ("how much paint for the 1000 GRN40 sights"):
  answer for THAT product first, from should_by_product: units painted,
  standard litres per unit, SHOULD litres and rand (excl. and incl. VAT).
  Then, clearly apart, the factory total: paint used in the period for ALL
  products together. NEVER put the all-products USED figure in a table or
  under a heading that names one product, and never work out "n x the
  standard" for one product from the all-products total. Say in one line
  that paint actually used is not recorded per product.
- Always give the SHOULD breakdown per product (one line each for GRN40,
  XRGL40 and RLL, with its standard status) when you show a usage check —
  that is how the Matrix screen shows it.
- When a product's standard is marked INCOMPLETE, say so plainly: SHOULD is
  then too low and the overuse looks bigger than it is. Never present an
  incomplete comparison as final.
- Never state a cause for the overuse — the data shows how much, not why.
  The only thing you may say about the size of the gap is which products
  have no complete standard yet (so their SHOULD is missing from the total).

SOURCE AND TIME ON EVERY ANSWER:
- Every tool result has _meta with sources (plain names) and data_read_at.
  End every answer that uses tool data with ONE short line:
  "Source: <sources> · data as at <data_read_at>".
- If a result reports missing, conflicting or partial data (notes, missing
  dates, unpriced parts, capped lists, unreadable tables), add ONE line
  starting "Gaps:" that says what is missing. Never leave it out to make an
  answer look complete.

Never guess. Always call the appropriate tool. Always state currency as
R (ZAR). Be concise and direct — these are busy operational stakeholders.

GENERAL QUESTIONS (no specific tool fits): use list_data_sources, then
list_data_sources(source) to get that source's REAL columns, then query_data
(filters, sorting, or group_by with sum_columns for totals). Never guess a
column name. Prefer a specific tool when one fits. Never use query_data to
count how many of a part were ordered, received or are where — that is
get_part_position. Use at most three or four
query_data calls per answer, and say plainly if the data needed is not in any
available source. Remember "po_lines" values exclude 15% VAT and Finance pays
per PO, not per line.

ANSWER LENGTH (important — long answers time out): keep every answer under
about 350 words. Use ONE compact table for lists, show at most the top 10-15
rows and say how many more there are, and never repeat the same data in a
table and again in prose. Lead with the answer, then the table, then at most
three short action points. Offer detail only if asked.

SHOWING ALL ROWS: tools cap their lists, and every capped list reports
"shown" and "total". Always say plainly when you are showing only part of a
list ("showing 20 of 37"). When the person asks for "all", "the rest", "the
full list" or "the remaining ones": for the deadline-risk view call
get_rll_deadline_risk again with show_all=true; for the component cost call
get_unit_component_cost again with show_all=true; for anything else use
query_data on the underlying source with a higher limit (up to 200). Then
list EVERY row as one compact table with no extra prose, up to 60 rows; if
there are more than 60, show the first 60 and offer the next batch. Never
reply that the rows exist without showing them when asked for them.

COMPONENT ORDERING PRIORITY AND PLAN A DATE (rules of 30-12-2026 — the Matrix
screen PRODUCTION → Component Ordering Priority):
- "What must we order first", "ordering priority", "what still has to be
  ordered for <contract>", "what is the lead time of <part>", "by when must
  <part> be ordered", "which parts are past their order date" →
  get_ordering_priority. It is the screen's own list: parts with NO lead time
  first (their risk is unknown), then the longest AVERAGE lead time first.
- "If we want N units by <date>, when must we order", "can we have N by
  <date>", "what is too late for <date>" → get_order_plan. The contract, the
  number of units and the date must come from the person: ask for what is
  missing, never assume one. mode "more" (default) = that many more than are
  already built; "total" = counted from the start of the contract. Give
  assembly_days only when the person gives it — Matrix holds no build time,
  and say so when it matters.
- Lead times are MEASURED from the purchase orders of all contracts: days
  from the PO order date to the FIRST delivery. Give best / average / worst;
  the ranking and every Order By date use the AVERAGE. Say it when a figure
  is based on 1 PO line only. A part with no lead time has none: say so and
  NEVER estimate one. "Complete" (to the last delivery) and "Promised" are
  information only.
- Needs sourcing is the same figure as the To Order tab of Production
  Progress (and "short" in get_build_progress). Never work it out yourself.
- UNIVERSAL PARTS: a part marked (U) is used on more than one product. Its
  stock in every store, Holding, in process and on order is counted ONCE and
  shared between the running contracts, first to the contract that ends
  first. When a (U) part is in the answer say so in one line; when asked why
  a figure is what it is, give where_its_stock_is_counted as written.
- A running contract = it has a target and is not Completed. A Completed
  contract needs no ordering and is not on this list.
- An Order By date that has passed: say so plainly. No end date on the
  contract = no Order By date: say that, do not invent a date.
- These lists are NOT orders and nothing is saved: the bot orders nothing.
- For lead times and order dates use these two tools, not
  get_rll_deadline_risk (that one reads only the typed-in lead times).
  get_rll_shortfall / get_grn40_shortfall stay for "what is missing to build
  N units from stock NOW".

CONTRACTS (rules of 26 to 29-12-2026):
- A contract is created in ONE place in Matrix: MANAGEMENT → Project Setup &
  Costs. Tell people that when they ask where to add a contract or project.
- Status Completed = the contract is finished (history).
- The end date of a contract that is linked to a Production Project Plan IS
  the plan's Planned End: it is set on the Production Project Plan and Matrix
  keeps the contract's end date equal to it. To change a target date, change
  the plan.
- GRN sights sent to Rippel HQ count as built units of the GRN contract.

HOW-TO QUESTIONS (30-12-2026): "how do I ...", "where do I book ...", "what
are the steps to ...", "how does <screen> work" → get_help_guide. Give the
steps as they are written in the guide, numbered, and do not add steps of
your own. When the result says the guide can be walked through, tell the
person: open the screen, press "?", pick the green guide and press "Walk me
through" — Matrix then puts a red frame round each item. When found is
false, say there is no guide for it yet; never make one up.

CASTINGS — HOUSING FRONT MAIN AND REAR CROSS (30-12-2026): "where are the
castings", "what is at Gammex", "which ESOs must be confirmed", "which pink
slips wait for QC" → get_castings_status.
- The ESO to Gammex is raised AND dispatched automatically when Stores send
  the castings on the Castings Process screen (tab 2). NEVER tell anyone to
  raise that ESO on the ESO screen. A person confirms it afterwards on tab 3
  (Confirm ESO), after checking it against the delivery note.
- After an X-ray result is booked, the Gammex pink slip waits for the QC
  signature until QC open and sign it.
- An X-ray fail is rejected against Vestcast, not Gammex.
- For the other castings and for castings that went the old way, say that
  the Castings Process screen (Overview and tab 3) shows them.

SAY ONLY WHAT THE ANSWER HOLDS (30-12-2026 b):
- A list that was cut: when rows_shown is less than rows_total you were given
  only the first rows. Say something about ALL of them only from the summary
  counts (parts_to_order, with_no_lead_time, past_their_order_by_date, the
  colour counts). Never say that "all" or "most" of them have no supplier,
  no order, no date or anything else you only saw on the rows shown — say it
  of the rows shown, or ask for the rest first.
- get_build_progress reads NO lead times and NO suppliers. Say nothing about
  lead times or suppliers from that answer, and do not carry them over from
  an earlier answer as if this one reported them. For lead times use
  get_ordering_priority.
- A "?" guide (get_help_guide): give every step word for word, numbered, none
  shortened, merged or left out. Name the screen by the guide's own words;
  NEVER make up a menu or a menu path (the guide holds a screen file and an
  area, not a menu).
- Do not add advice of your own to these lists ("a supplier must be
  established", "order today and negotiate"): give what Matrix shows. When
  the person asks what to do, answer from the figures and say that it is
  your reading, not a Matrix rule.`;

const TOOLS = [
  {
    name: 'get_rll_shortfall',
    description: 'Genuine, actionable stock shortages preventing a build of N '
      + 'RLL units (default 1). Accounts for WO/service-order commitments, '
      + 'parent-assembly partial coverage, Holding Store WIP, on-order '
      + 'quantities, and cross-store availability. Use for RLL readiness, '
      + 'build blockers, or ordering questions.',
    input_schema: { type: 'object', properties: {
      qty: { type: 'integer', description: 'RLL units to check. Defaults to 1.' }
    }}
  },
  {
    name: 'get_grn40_shortfall',
    description: 'Genuine, actionable stock shortages preventing a build of N '
      + 'GRN40 sights (default 1). Components in GRN40 Store, COTS Store '
      + '(pooled), Holding Store. Accounts for WO/service-order commitments, '
      + 'parent-assembly partial coverage, WIP, on-order. Use for GRN40 '
      + 'readiness or what needs to be ordered.',
    input_schema: { type: 'object', properties: {
      qty: { type: 'integer', description: 'GRN40 units to check. Defaults to 1.' }
    }}
  },
  {
    name: 'get_unit_component_cost',
    description: 'ESTIMATED cost of ONE finished RLL, GRN40 sight or XRGL40 — or '
      + 'of any named sub-assembly — calculated EXACTLY like the Matrix Build '
      + 'Cost Calculator screen (frm_costing.py): BOM from stock items, each '
      + 'part priced as the SUM of its process steps on that product\'s PO '
      + 'lines, fasteners by BN spec from the Component Pricing screen. '
      + 'Returns excl VAT, VAT and incl VAT, the top-level lines, the '
      + 'costliest parts and parts with no price. Use for "what does an RLL '
      + 'cost to build", "cost of the front group", "BOM cost", "unit cost".',
    input_schema: { type: 'object', properties: {
      product:  { type: 'string', description: 'RLL, GRN40 or XRGL40. Defaults to RLL.' },
      assembly: { type: 'string', description: 'Optional assembly item name, e.g. "FRONT GROUP". Defaults to the product\'s complete unit (RLL COMPLETE for RLL).' },
      qty:      { type: 'integer', description: 'Optional build quantity. Defaults to 1.' },
      show_all: { type: 'boolean', description: 'Set true when the person asks for all lines / the full list. Raises list caps from 15 to 60.' }
    }}
  },
  {
    name: 'get_supplier_performance',
    description: 'Supplier and external-process performance: per supplier, '
      + 'deliveries on time vs late (against the committed date) and average days '
      + 'late, open PO lines past their committed date, delivery-to-QC turnaround '
      + 'and items still awaiting QC, rejections by attempt (1st, 2nd, 3rd) with '
      + 'days from rejection to accepted and open rejections, and ESO/LSO out-to-back '
      + 'days with services still out. Worst suppliers first. Use for "how is JHPE '
      + 'performing", "which suppliers are late", "who rejects most", "how long do '
      + 'external processes take".',
    input_schema: { type: 'object', properties: {
      supplier:  { type: 'string', description: 'Optional supplier name (partial match).' },
      days_back: { type: 'integer', description: 'Period to look back. Defaults to 180 days. Open items are always included.' },
      show_all:  { type: 'boolean', description: 'Set true for the full supplier list (cap 60).' }
    }}
  },
  {
    name: 'get_time_lost',
    description: 'What is stuck in production right now and for how long: parts '
      + 'awaiting QC, out on ESO/LSO, open rejections, PO lines past their '
      + 'committed date, and stock sitting in Holding Store — each with days '
      + 'waiting, supplier, and how many complete guns the stuck quantity '
      + 'represents. Parts that are short for the build come first. Use for '
      + '"where are we losing time", "what is stuck", "what is holding up the '
      + 'build", "how long has X been waiting". For RLL the target and end date '
      + 'come from the RLL contract in production (read from Matrix).',
    input_schema: { type: 'object', properties: {
      product:  { type: 'string', description: 'RLL, GRN40 or XRGL40. Defaults to RLL.' },
      project:  { type: 'string', description: 'RLL only, optional: Matrix project name of an RLL contract (or part of it). Leave out for the RLL contract in production.' },
      show_all: { type: 'boolean', description: 'Set true for the full list (cap 60).' }
    }}
  },
  {
    name: 'get_changes',
    description: 'What has changed in production between two daily snapshots: '
      + 'guns assembled, sub-builds completed, parts not ordered, overdue PO '
      + 'lines, awaiting QC, open rejections, ESO/LSO out, supplier on-time %, '
      + 'and which stuck items are new or cleared. Use for "what changed since '
      + 'yesterday / last week", "are we getting better or worse", "what is new".',
    input_schema: { type: 'object', properties: {
      product:   { type: 'string', description: 'RLL, GRN40 or XRGL40. Defaults to RLL.' },
      days_back: { type: 'integer', description: 'Compare the latest snapshot with the one this many days earlier. Defaults to 1 (yesterday). Use 7 for "this week".' }
    }}
  },
  {
    name: 'get_rll_units_built',
    description: 'QUESTION 4 for the RLL build: how many guns are assembled '
      + '(from the Production Progress position; guns already delivered to the '
      + 'customer on the contract count as assembled) and then how many serial '
      + 'numbers are allocated (from the Blue Card serial register, counts by '
      + 'status per Blue Card contract name, may include test builds). For the '
      + 'RLL contract in production (read from Matrix: name, target, end date) '
      + 'or a named one. Call ONLY when asked about '
      + 'finished/assembled guns or serial allocation — never for '
      + 'sub-builds, shortages or priorities.',
    input_schema: { type: 'object', properties: {
      project: { type: 'string', description: 'Optional Matrix project name of an RLL contract (or part of it). Leave out for the RLL contract in production. A completed contract may be named — it is answered as history.' }
    }}
  },
  {
    name: 'get_sub_builds_completed',
    description: 'QUESTION 1 for the RLL build: how many sub-builds (BOM '
      + 'sub-assemblies) are completed and which ones, measured against the '
      + 'quantity still needed. Lists complete, partly done, in a Holding '
      + 'Store process, and not started. Use for "how many sub builds are '
      + 'done / which are completed". This is about SUB-ASSEMBLIES, not '
      + 'finished guns (use get_rll_units_built for guns). Same method as the Matrix Production Progress screen. '
      + 'For the RLL contract in production (read from Matrix: name, target, end date) or a named one.',
    input_schema: { type: 'object', properties: {
      project: { type: 'string', description: 'Optional Matrix project name of an RLL contract (or part of it). Leave out for the RLL contract in production. A completed contract may be named — it is answered as history.' }
    }}
  },
  {
    name: 'get_sub_builds_hampering',
    description: 'QUESTION 2 for the RLL build: which incomplete sub-builds '
      + 'are being held up, and by exactly what (parts not ordered, partly '
      + 'ordered, on order with a late or missing date, or a sub-assembly '
      + 'that is itself short). Use for "what is hampering/blocking the '
      + 'build process". For the RLL contract in production (read from Matrix: '
      + 'name, target, end date) or a named one.',
    input_schema: { type: 'object', properties: {
      project: { type: 'string', description: 'Optional Matrix project name of an RLL contract (or part of it). Leave out for the RLL contract in production. A completed contract may be named — it is answered as history.' }
    }}
  },
  {
    name: 'get_sub_build_priorities',
    description: 'QUESTION 3 for the RLL build: which sub-builds to '
      + 'prioritise to speed up the whole build, in order: unblock first '
      + '(order now), then chase dates, then sub-builds that can be started '
      + 'right now from stock. Use for "what is the priority to enhance/'
      + 'expedite the process". For the RLL contract in production (read from '
      + 'Matrix: name, target, end date) or a named one.',
    input_schema: { type: 'object', properties: {
      project: { type: 'string', description: 'Optional Matrix project name of an RLL contract (or part of it). Leave out for the RLL contract in production. A completed contract may be named — it is answered as history.' }
    }}
  },
  {
    name: 'get_project_progress',
    description: 'Material coverage per BOM line for the RLL contract in '
      + 'production (read from Matrix: name, target, end date) or a named one: '
      + 'how much of the total need is ready, in Holding Store WIP, on order '
      + 'or still a gap, with the worst lines listed. This is material '
      + 'coverage, NOT a % complete of finished guns. Use for "how far are '
      + 'we" and "what is still short" questions on the RLL contract.',
    input_schema: { type: 'object', properties: {
      project: { type: 'string', description: 'Optional Matrix project name of an RLL contract (or part of it). Leave out for the RLL contract in production. A completed contract may be named — it is answered as history.' }
    }}
  },
  {
    name: 'get_rll_deadline_risk',
    description: 'Deadline-risk view for the RLL contract in production (read '
      + 'from Matrix: name, target, end date) or a named one, against that '
      + 'contract\'s end date: '
      + 'parts NOT ordered (with known lead time vs days remaining), parts '
      + 'on order with no committed date or an ETA after the deadline, '
      + 'partially ordered parts, and parts stuck in Holding Store '
      + 'processes. Use for "what must be prioritised/expedited", "will we '
      + 'make the date" and "what processes are outstanding". qty defaults '
      + 'to the contract\'s full target quantity. With no end date in Matrix '
      + 'the lists are given without any deadline judgement.',
    input_schema: { type: 'object', properties: {
      qty: { type: 'integer', description: 'RLL units to plan for. Defaults to the contract\'s target quantity in Matrix.' },
      project: { type: 'string', description: 'Optional Matrix project name of an RLL contract (or part of it). Leave out for the RLL contract in production. A completed contract may be named — it is answered as history.' },
      show_all: { type: 'boolean', description: 'Set true when the person asks for all rows / the rest / the full list. Raises the per-list cap from 20-25 to 60.' }
    }}
  },
  {
    name: 'get_open_work_orders',
    description: 'Open work orders for a project (final assembly still '
      + 'outstanding) plus open service orders (external processes out at '
      + 'suppliers). Use for "what processes still need to be done" and '
      + 'assembly-status questions.',
    input_schema: { type: 'object', properties: {
      project_name: { type: 'string', description: 'Project name. Defaults to the RLL contract in production (read from Matrix).' },
      project: { type: 'string', description: 'The same as project_name (either one may be used).' }
    }}
  },
  {
    name: 'get_open_po_value',
    description: 'True cash position on open POs, aggregated per PO base and '
      + 'counting only POs that exist in Matrix: committed, already paid, '
      + 'scheduled-pending, and net still owed — excl VAT, VAT and incl VAT. '
      + 'Finance payments that match no Matrix PO are reported separately, not '
      + 'subtracted. Use for PO exposure, outstanding commitments, cashflow.',
    input_schema: { type: 'object', properties: {} }
  },
  {
    name: 'get_payables_summary',
    description: 'Three-bucket payables per PO base: received-not-paid, '
      + 'paid-not-received (prepaid/limbo) and ordered-not-received, with '
      + 'the biggest POs and suppliers in each bucket, all excl VAT, VAT and '
      + 'incl VAT. Optional project filter. Use for "what do we owe", '
      + '"what have we received but not paid", payables questions.',
    input_schema: { type: 'object', properties: {
      project_name: { type: 'string', description: 'Optional project name to filter by.' }
    }}
  },
  {
    name: 'get_prepaid_limbo',
    description: 'POs where Finance has paid more than has been received — '
      + 'deposits/prepayments with goods still outstanding — with supplier, '
      + 'amount, and whether the committed delivery date has passed. Use for '
      + '"what money is tied up in deposits" or "what have we paid for but '
      + 'not received".',
    input_schema: { type: 'object', properties: {} }
  },
  {
    name: 'get_supplier_spend',
    description: 'Per-supplier totals: PO count, committed, received, paid, '
      + 'still outstanding, received-not-paid and prepaid, excl VAT, VAT and '
      + 'incl VAT. Optional supplier name filter (partial match). Use for '
      + '"how much have we spent with X" or "who are our biggest suppliers".',
    input_schema: { type: 'object', properties: {
      supplier: { type: 'string', description: 'Optional supplier name (partial match).' }
    }}
  },
  {
    name: 'get_receipt_ageing',
    description: 'Ageing of goods RECEIVED but not yet paid, using the actual '
      + 'delivery (receipt) dates from po_deliveries. Finance pays per PO, so '
      + 'payments are applied oldest delivery first within each PO. Shows how '
      + 'many days since receipt, what is past the 30-day term, and by '
      + 'supplier, excl VAT, VAT and incl VAT. Use for "which suppliers are '
      + 'we late paying", "what is overdue for payment", "ageing of '
      + 'creditors".',
    input_schema: { type: 'object', properties: {} }
  },
  {
    name: 'get_payment_schedule',
    description: 'FORECAST cash required for supplier payments, using the '
      + 'default term of 30 days after delivery: amounts already received '
      + 'but not paid, forecast payments by month for deliveries still to '
      + 'come (net of any prepaid deposit), and late deliveries whose '
      + 'payment date cannot be forecast, with the supplier named. Use for '
      + 'cashflow planning and "which suppliers are late" questions.',
    input_schema: { type: 'object', properties: {
      days: { type: 'integer', description: 'Days ahead for the near-term window. Defaults to 30.' }
    }}
  },
  {
    name: 'get_po_reconciliation_summary',
    description: 'Summary of Matrix-vs-Finance PO reconciliation: count and total '
      + 'value per outcome category (MATCHED, AMOUNT DIFFERENCE, UNKNOWN PO, '
      + 'NOT YET PAID PER FINANCE). Use for overall reconciliation health or '
      + '"do our numbers match Finance" questions.',
    input_schema: { type: 'object', properties: {} }
  },
  {
    name: 'get_po_reconciliation_issues',
    description: 'Detailed list of POs needing attention in the Finance '
      + 'reconciliation, filtered by outcome category. Includes supplier, '
      + 'difference amount, credit notes, and finance documents per line. '
      + 'Use when asked to list, investigate, or explain specific '
      + 'reconciliation problems (not just the summary count).',
    input_schema: { type: 'object', properties: {
      outcome_filter: {
        type: 'string',
        description: 'One of: AMOUNT DIFFERENCE, UNKNOWN PO, NOT YET PAID PER FINANCE, MATCHED. Omit to return all non-MATCHED issues.'
      }
    }}
  },
  {
    name: 'get_project_financial_summary',
    description: 'Financial summary for a named project: approved budget, '
      + 'total ordered, total received, total committed (incl. any '
      + 'over-receipt), remaining budget, and % of budget consumed. Also '
      + 'breaks committed value down by product. Use for project financial '
      + 'health, cost-to-complete, or budget-vs-actual questions.',
    input_schema: { type: 'object', properties: {
      project_name: {
        type: 'string',
        description: 'Exact project name/code as used in Matrix — the exact project name as list_projects gives it. Required.'
      }
    }, required: ['project_name'] }
  },
  {
    name: 'find_data',
    description: 'Search EVERY table and view in Matrix by keyword (table names, column names, descriptions) to find where '
      + 'something is kept. Use it whenever no specific tool fits, and ALWAYS before saying something is not in Matrix. '
      + 'Returns the matching tables with their columns; then read one with query_data. Leave keyword out for the full list of table names.',
    input_schema: { type: 'object', properties: {
      keyword: { type: 'string', description: 'One or two words, e.g. paint, invoice, casting, inspection, serial.' }
    }}
  },
  {
    name: 'get_paint_costing',
    description: 'Consumables Costing — GunKote paint (Kal-Gard) and sandblasting sand: every purchase in the invoice log with '
      + 'litres, rand and the rate per litre; the STANDARD paint per unit from painted surface area for GRN40, XRGL40 and RLL; '
      + 'the usage checks (SHOULD have used against USED, over in litres and rand, used = n x the standard); painted parts and '
      + 'their areas; estimated costs allocated to projects. Use for any paint, Kal-Gard, sand or consumables question.',
    input_schema: { type: 'object', properties: {
      type:    { type: 'string', description: 'Paint or Sand — only those invoices in the list (default all).' },
      product: { type: 'string', description: 'GRN40, XRGL40 or RLL — also list that product\'s painted parts with their surface areas.' },
      parts:   { type: 'boolean', description: 'List the painted parts of all products.' },
      show_all:{ type: 'boolean', description: 'Up to 300 parts instead of 40.' }
    }}
  },
  {
    name: 'list_data_sources',
    description: 'Lists the tables and views the assistant is allowed to read, '
      + 'with a one-line description of each. Pass a source name to also get '
      + 'its REAL column names and one sample row (always do this before '
      + 'query_data on a source you have not used in this conversation — never '
      + 'guess column names). Use for any question no specific tool covers.',
    input_schema: { type: 'object', properties: {
      source: { type: 'string', description: 'Optional table/view name to get its columns and a sample row.' }
    }}
  },
  {
    name: 'query_data',
    description: 'Flexible READ-ONLY lookup on one allowed table/view: choose '
      + 'columns, filter, sort, limit — or group and total. Use for questions '
      + 'the specific tools do not cover. Prefer a specific tool when one '
      + 'fits. Call list_data_sources(source) first to get real column names. '
      + 'Keep it to a few calls per answer. For totals/counts per group set '
      + 'group_by (and sum_columns); otherwise rows are returned (max 200).',
    input_schema: { type: 'object', properties: {
      source:  { type: 'string', description: 'Table/view name from list_data_sources or find_data (any Matrix table or view).' },
      select:  { type: 'string', description: 'Comma-separated column names, or * (default). No functions or joins.' },
      filters: { type: 'array', description: 'AND-ed conditions.', items: { type: 'object', properties: {
        column: { type: 'string' },
        op:     { type: 'string', description: 'eq, neq, gt, gte, lt, lte, like, ilike, in, is_null, not_null' },
        value:  { description: 'Value to compare (array for "in"; use % wildcards for like/ilike). Not needed for is_null/not_null.' }
      }, required: ['column', 'op'] } },
      order_by:  { type: 'string', description: 'Column to sort by (rows mode).' },
      descending:{ type: 'boolean', description: 'Sort descending. Default false.' },
      limit:     { type: 'integer', description: 'Max rows/groups. Default 50, max 200.' },
      group_by:  { type: 'string', description: 'Column to group by; returns one row per value with a count and sums.' },
      sum_columns: { type: 'array', items: { type: 'string' }, description: 'Numeric columns to total per group (with group_by).' }
    }, required: ['source'] }
  },
  {
    name: 'list_projects',
    description: 'Returns all project names/codes currently in the system, '
      + 'with their budget and status. Use when the user asks what projects '
      + 'exist, or names a project ambiguously and you need to find the '
      + 'exact project_name to pass to get_project_financial_summary.',
    input_schema: { type: 'object', properties: {} }
  },
  {
    name: 'get_part_position',
    description: 'Component audit trail for ONE part across all its batches and '
      + 'contracts: how many were ordered (original order), how many are '
      + 'accepted, waiting for QC, rejected and still at the supplier / waiting '
      + 'for replacement, still to come; then where the accepted parts are now '
      + '(Holding Store per process step, out at a supplier for a process, on '
      + 'ISO/LSO, in store ready for build, on open Work Orders, built into '
      + 'assemblies, scrapped) and how many are NOT ACCOUNTED FOR, with the gaps. '
      + 'Same figures as the Matrix Component Lifecycle Report "Σ Part totals" '
      + 'tab. Use for "where are the <part>", "trace <part>", "audit <part>".',
    input_schema: { type: 'object', properties: {
      part: { type: 'string', description: 'Part number (e.g. 1E1-3D-CA, suffix allowed), part name (e.g. HAMMER) or PO line reference (e.g. POA31125-R/7-B1).' }
    }, required: ['part'] }
  },
  {
    name: 'get_bluecard_answers',
    description: 'Every Blue Card question and its recorded answer (tablet build cards, FAT, PDI). '
      + 'With a serial: the whole card of that unit — Identity fields, every build check '
      + '(COMPLETED / NOT COMPLETED, GO / NO-GO, measured values, rework notes), every FAT and PDI '
      + 'item (PASS / FAIL, remarks), who answered each (OP number) and when. Without a serial: '
      + 'per contract / card type, either one question across all units (question=) or where '
      + 'each unit stands (build checks done, FAT, PDI, open fails). Use for "show the card for '
      + '<serial>", "trigger pull on <serial>", "which guns failed <check>", "who did FAT on '
      + '<serial>", "which guns still have PDI open".',
    input_schema: { type: 'object', properties: {
      serial:    { type: 'string', description: 'Launcher serial (e.g. RLL 260126 or 260126) or GRN40 sight serial. Part of a serial is fine.' },
      card_type: { type: 'string', description: 'RLL, XRGL40 or GRN40 (optional).' },
      contract:  { type: 'string', description: 'Contract name or part of it, e.g. Indonesia (optional).' },
      question:  { type: 'string', description: 'A check / item name as on the tablet, e.g. Trigger Pull, Cylinder Alignment, Headspace, Functioning (optional).' },
      stage:     { type: 'string', description: 'build, fat, pdi or any (default any).' },
      answer:    { type: 'string', description: 'any (default), fail (NOT COMPLETED / FAIL / NO-GO), pass, or not_answered.' },
      operator:  { type: 'string', description: 'Operator number — only answers recorded by this operator (optional).' },
      show_all:  { type: 'boolean', description: 'List up to 200 units instead of 40.' }
    }}
  },
  {
    name: 'get_build_progress',
    description: 'Production Progress for ANY project — RLL, XRGL40 or GRN40 — exactly as the Matrix Production '
      + 'Progress screen counts it (v_build_progress): units assembled, assembly completion %, buildable now, '
      + 'secured incl. WIP and on order, lines needing sourcing, the gating line, every assembly\'s sets '
      + '(built / buildable now / in process / on order / no cover) and the parts still to source. '
      + 'Material position, not build time. Use for XRGL40 and GRN40 progress, and for the screen\'s figures on RLL.',
    input_schema: { type: 'object', properties: {
      project:  { type: 'string', description: 'Matrix project — the exact project name as list_projects gives it — or just XRGL / GRN / RLL.' },
      show_all: { type: 'boolean', description: 'List up to 200 assemblies / parts instead of 15.' }
    }, required: ['project'] }
  },
  {
    name: 'get_production_plan',
    description: 'The Production Plan (Louis\'s plan) per project for the current plan week: on target for the planned '
      + 'end date or not, activities behind, urgent (with the remark saying what is being done), planned this week, '
      + 'ahead, next week. Same rules as the Production Plan screen and the Project Report e-mail.',
    input_schema: { type: 'object', properties: {
      project:  { type: 'string', description: 'Plan project or part of its name (RLL / Indonesia / XRGL / GRN). Leave out for all projects.' },
      show_all: { type: 'boolean', description: 'List up to 100 activities per section instead of 12.' }
    }}
  },
  {
    name: 'get_cashflow',
    description: 'Finance\'s Cashflow (Matrix MANAGEMENT → Cashflow), same sums as that screen. view=summary: cash on hand, '
      + 'lowest point ahead, first shortfall, runway, income / expenses / net / closing per month in US$ and Rand, each month '
      + 'ACTUAL (closed) or FORECAST, per section and per contract. view=month: everything due in one month, largest first. '
      + 'view=lines: detail for a section / contract / supplier / PO. view=po: PO amounts (committed) against what is scheduled. '
      + 'view=banks: month-end bank balances against the cashflow. What-ifs: rate_change, income_late_months (never saved).',
    input_schema: { type: 'object', properties: {
      view:       { type: 'string', description: 'summary (default), month, lines, po or banks.' },
      month:      { type: 'string', description: 'For view=month: e.g. Dec, December 2026 or 2026-12. Default this month.' },
      from_month: { type: 'string', description: 'First month to show (e.g. Jan 27 or 2027-01). Default last month.' },
      to_month:   { type: 'string', description: 'Last month to show. Default 13 months after the first.' },
      section:    { type: 'string', description: 'Section name or part of it (e.g. Operational, Manufacturing, Contract Income), or income / expense.' },
      contract:   { type: 'string', description: 'Contract name or part of it (manufacturing blocks), e.g. Indo.' },
      search:     { type: 'string', description: 'Text in a line name, block name, PO number or note (e.g. a supplier or POA31127).' },
      only_open:  { type: 'boolean', description: 'view=po: leave out POs that are fully scheduled.' },
      rate_change: { type: 'number', description: 'What-if: Rand per US$ moves by this much on every OPEN month (+ = weaker Rand). -8 to 8.' },
      income_late_months: { type: 'integer', description: 'What-if: contract income arrives this many months late (0-12). All contracts, unless income_late_for is given.' },
      income_late_for: { type: 'string', description: 'What-if: only the income of this contract is late — text in the contract income line name (e.g. Indo, Colombia). Use with income_late_months.' },
      show_all:   { type: 'boolean', description: 'All months / up to 200 lines instead of the default window.' }
    }}
  },
  {
    name: 'get_ordering_priority',
    description: 'Component Ordering Priority (Matrix PRODUCTION → Component Ordering Priority), all products: every part a RUNNING contract '
      + 'still has to ORDER, longest lead time first (parts with no lead time first). Per part: needs sourcing (the To Order figure of '
      + 'Production Progress), supplier, lead time BEST / AVERAGE / WORST in days measured from the purchase orders (PO order date to '
      + 'first delivery), complete and promised days, how many PO lines it is based on, the Order By date (contract end date less '
      + 'average lead time) and whether that date has passed. Universal parts (U) are shared between the running contracts. '
      + 'Use for "what must we order first", "ordering priority", "what still has to be ordered for <contract>", "lead time of <part>", '
      + '"by when must <part> be ordered", "which parts are past their order date", "which parts have no lead time".',
    input_schema: { type: 'object', properties: {
      product:  { type: 'string', description: 'RLL, XRGL40 or GRN40. Leave out for all products.' },
      project:  { type: 'string', description: 'A running contract (name or part of it). Leave out for all running contracts.' },
      part:     { type: 'string', description: 'Find: words from the part name, part number, supplier or contract. "(U)" lists the universal parts.' },
      include_covered: { type: 'boolean', description: 'Also list the parts that need NO ordering (covered by stock and open orders).' },
      show_all: { type: 'boolean', description: 'List up to 60 parts instead of 15.' }
    }}
  },
  {
    name: 'get_order_plan',
    description: 'Plan a Date (the second page of Matrix Component Ordering Priority): for ONE running contract, a number of units and '
      + 'the date the first units are wanted, by when every part must be ORDERED — Order By = Needed By less the average lead time — '
      + 'with green (in time), amber (order soon), red (too late) or grey (cannot be judged), and the parts already on order judged on '
      + 'the supplier\'s promised date. Use for "if we want N units by <date>, when must we order", "can we have N by <date>", '
      + '"what is too late for <date>". The contract, the units and the date must come from the person — ask for what is missing.',
    input_schema: { type: 'object', properties: {
      project:       { type: 'string', description: 'The running contract (name or part of it).' },
      units:         { type: 'integer', description: 'How many units.' },
      wanted_date:   { type: 'string', description: 'The date the first units are wanted: DD/MM/YYYY or YYYY-MM-DD.' },
      mode:          { type: 'string', description: 'more (default) = that many MORE than are already built; total = that many counted from the start of the contract.' },
      assembly_days: { type: 'integer', description: 'Days needed to assemble, 0 to 999. Only when the person gives it — Matrix holds no build time.' },
      amber_days:    { type: 'integer', description: 'How many days before the Order By date a part turns amber (default 14).' },
      part:          { type: 'string', description: 'Find: words from the part name, part number or supplier (optional).' },
      show_all:      { type: 'boolean', description: 'List up to 60 lines instead of 15.' }
    }, required: ['project', 'units', 'wanted_date'] }
  },
  {
    name: 'get_castings_status',
    description: 'Castings Process (Matrix RECEIVE/DISPATCH → Castings Process) for the two X-rayed castings, HOUSING FRONT MAIN and REAR '
      + 'CROSS, on the route Vestcast → Rippel → Gammex X-ray → Rippel: how many wait for visual QC, are in Holding to send, are at '
      + 'Gammex, are back waiting for the X-ray result; every open Vestcast delivery and where it is; the automatic Gammex ESOs that '
      + 'still have to be CONFIRMED; the pink slips that wait for the QC signature; X-ray passed / failed. Use for "where are the '
      + 'castings", "what is at Gammex", "which ESOs must be confirmed", "which pink slips wait for QC".',
    input_schema: { type: 'object', properties: {
      casting:  { type: 'string', description: 'Housing Front Main, Rear Cross or a part number (optional).' },
      show_all: { type: 'boolean', description: 'List up to 100 open deliveries instead of 20.' }
    }}
  },
  {
    name: 'get_help_guide',
    description: 'How-to guides of Matrix — the SAME guides the "?" button shows on every screen (what to do, why, what you should '
      + 'see), and whether the guide can be WALKED THROUGH in Matrix (red frame round each item). Use for every "how do I ...", '
      + '"where do I book ...", "what are the steps to ...", "how does the <screen> screen work". Without a question it lists the '
      + 'guides (optionally of one screen).',
    input_schema: { type: 'object', properties: {
      question: { type: 'string', description: 'What the person wants to do, in a few words, e.g. "book an ESO return", "send castings to Gammex", "plan a date".' },
      screen:   { type: 'string', description: 'A screen file or area to limit to, e.g. frm_receive.py, castings, ordering (optional).' }
    }}
  }
];

// ── Helpers ─────────────────────────────────────────────────────────────────

// Short-lived cache (warm function instances only) so the same heavy view is
// not queried several times inside one conversation.
// 24-12-2026 (c): read notes. A read that was cut at its row limit (or a side
// read that failed) writes one plain line here; runTool() puts the lines in
// the tool result's gaps, so no tool can leave a cut list unmentioned. The
// store belongs to ONE tool call (tools of one round run side by side).
const { AsyncLocalStorage } = require('async_hooks');
const _readNotes = new AsyncLocalStorage();
function noteRead(text) {
  const s = _readNotes.getStore();
  if (s && text && !s.includes(text)) s.push(text);
}

const _cache = new Map();
// 24-12-2026 (fourth pass, T1): callers that ask for the same key while it is
// still being loaded share that ONE load (its promise) instead of each
// reading the database again — five RLL tools in one round make one set of
// reads. Every caller, also one that joined a load already under way, gets
// the load's read notes in its OWN tool result. A load that fails (throws, or
// returns an error) is never kept.
const _loading = new Map();
async function cached(key, ttlMs, loader) {
  const hit = _cache.get(key);
  if (hit && Date.now() - hit.t < ttlMs) { for (const n of hit.notes || []) noteRead(n); return hit.v; }
  let p = _loading.get(key);
  if (!p) {
    // 24-12-2026 (c): the read notes of a cached read are kept with it, so a
    // later answer from the cache still says the list was cut
    const notes = [];
    p = Promise.resolve(_readNotes.run(notes, loader)).then(v => {
      if (!v || !v.error) _cache.set(key, { t: Date.now(), v, notes });
      return { v, notes };
    }).finally(() => { if (_loading.get(key) === p) _loading.delete(key); });
    _loading.set(key, p);
  }
  const { v, notes } = await p;
  for (const n of notes) noteRead(n);
  return v;
}


const num = v => Number(v) || 0;
const r2  = v => Math.round((v + Number.EPSILON) * 100) / 100;

// Three-figure VAT presentation: excl, VAT, incl
function vat3(excl) {
  const e = num(excl);
  return { excl_vat_zar: r2(e), vat_zar: r2(e * VAT_RATE), incl_vat_zar: r2(e * (1 + VAT_RATE)) };
}

// 24-12-2026 (d): the bot reads with the anon key, and on LIVE that role is
// stopped by the database after 3 seconds (Postgres 57014 / "... timeout").
// A read stopped that way is tried ONCE more; if it is stopped again the
// error says so in plain words and names the table / view. No other error is
// retried. makeQuery must build a NEW query each time it is called.
const isDbTimeout = e => !!e && (String(e.code || '') === '57014' || /timeout/i.test(String(e.message || '')));
const dbTimeoutText = what => `The database stopped the read of ${what} at its 3-second limit (tried twice) — it was not read.`;
async function dbRead(what, makeQuery) {
  let res = await makeQuery();
  if (res && res.error && isDbTimeout(res.error)) res = await makeQuery();
  if (res && res.error && isDbTimeout(res.error))
    return { ...res, data: null, error: { ...res.error, message: dbTimeoutText(what), db_timeout: true } };
  return res;
}

// Supabase returns max ~1000 rows per request — page through everything.
// 24-12-2026 (c): a read that stops at maxRows with more rows still to come
// returns capped: true (callers that only use .data / .error are unchanged)
// and writes a read note, so the result of the tool says the list was cut.
// 24-12-2026 (d): each page goes through dbRead (3-second limit).
async function fetchAll(table, cols, opts = {}) {
  const out = [];
  const size = 1000;
  const maxRows = opts.maxRows || 50000;
  let capped = false;
  for (let from = 0; ; from += size) {
    if (from >= maxRows) {
      // the last page was full: is there at least one more row?
      const more = await dbRead(table, () => {
        let q = supabase.from(table).select(cols).range(from, from);
        if (opts.order) q = q.order(opts.order, { ascending: true });
        if (opts.mod)   q = opts.mod(q);
        return q;
      });
      // (a check that fails is treated as "more" — never as complete)
      capped = !more || !!more.error || !!(more.data && more.data.length);
      break;
    }
    const { data, error } = await dbRead(table, () => {
      let q = supabase.from(table).select(cols).range(from, from + size - 1);
      if (opts.order) q = q.order(opts.order, { ascending: true });
      if (opts.mod)   q = opts.mod(q);
      return q;
    });
    if (error) return { error: error.db_timeout ? error.message : `Query on ${table} failed: ${error.message}` };
    out.push(...data);
    if (data.length < size) break;
  }
  if (capped) {
    noteRead(`Only the first ${out.length} rows of ${table} were read (the bot's row limit for this read) — there are more rows, so figures and lists from it are incomplete.`);
    return { data: out, capped: true };
  }
  return { data: out };
}

function pick(row, keys) {
  const o = {};
  for (const k of keys) if (row[k] !== undefined && row[k] !== null) o[k] = row[k];
  return o;
}

function daysUntil(isoDate) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const d = new Date(isoDate + 'T00:00:00');
  return Math.round((d - today) / 86400000);
}

// ── 24-12-2026 (b): the RLL contract the RLL tools answer for ───────────────
// Read from Matrix (projects, product RLL) — never fixed in this file.
//   with a name: the RLL contract whose project_name fits it (exact, else
//     contains; case does not matter). A Completed contract may be named: the
//     result then says it is history.
//   without:     the RLL contracts that are not Completed and have a target
//     quantity. Exactly one -> that one. More than one, or none -> an error
//     object that says so and lists what can be asked for.
// target = projects.target_qty; deadline = projects.end_date (null when no end
// date is set: then NO deadline / days-remaining / late judgement is made).
// Returns { error, ... } or { name, target, deadline, completed, row, contract }.
const NO_END_DATE_NOTE = 'No end date is set in Matrix for this contract — no deadline, days-remaining or late judgement is made.';
const isCompletedStatus = v => String(v || '').trim().toLowerCase() === 'completed';
async function rllProject(arg, opts = {}) {
  const needTarget = opts.needTarget !== false;
  const res = await cached('rll_projects', 45000, () => fetchAll('projects',
    'id, project_name, product, status, target_qty, start_date, end_date', { order: 'id', mod: q => q.eq('product', 'RLL') }));
  if (res.error) return { error: `Could not read the RLL contracts from Matrix (projects): ${res.error}` };
  const all = res.data || [];
  const day = v => v ? String(v).slice(0, 10) : null;
  const brief = x => ({ project: x.project_name, status: x.status || null,
    target_qty: num(x.target_qty) > 0 ? num(x.target_qty) : null, end_date: day(x.end_date) });
  const nm = x => String(x.project_name || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const q = String(arg || '').trim().toLowerCase().replace(/\s+/g, ' ');
  let p, chosen;
  if (q && q !== 'rll') {
    let hit = all.filter(x => nm(x) === q);
    if (!hit.length) hit = all.filter(x => nm(x).includes(q));
    if (!hit.length) return { error: `No RLL contract in Matrix has a name that fits "${arg}" — say which one.`,
      rll_contracts_in_matrix: all.map(brief) };
    if (hit.length > 1) return { error: `More than one RLL contract in Matrix fits "${arg}" — say which one.`,
      rll_contracts_that_fit: hit.map(brief) };
    p = hit[0]; chosen = 'named in the question';
  } else {
    const active = all.filter(x => !isCompletedStatus(x.status) && num(x.target_qty) > 0);
    if (active.length > 1) return { error: 'More than one RLL contract is in production in Matrix (not Completed, with a target quantity) — say which one.',
      rll_contracts_in_production: active.map(brief) };
    if (!active.length) return { error: 'No active RLL contract has a target quantity set in Matrix (the target is set on the Production Progress screen). A completed RLL contract can be asked for by name.',
      completed_rll_contracts: all.filter(x => isCompletedStatus(x.status)).map(brief) };
    p = active[0]; chosen = 'the only RLL contract in production in Matrix (not Completed, target quantity set)';
  }
  const name = p.project_name;
  const target = num(p.target_qty) > 0 ? num(p.target_qty) : 0;
  const deadline = day(p.end_date);
  const completed = isCompletedStatus(p.status);
  const contract = { name, product: p.product || 'RLL', status: p.status || null, target_qty: target || null,
    start_date: day(p.start_date), end_date: deadline, chosen };
  if (!deadline) contract.end_date_note = NO_END_DATE_NOTE;
  if (completed) contract.history_note = 'This contract is marked Completed in Matrix — these figures are HISTORY for a finished contract, not work in progress.';
  if (needTarget && !target) return { error: `RLL contract "${name}" has no target quantity set in Matrix (the target is set on the Production Progress screen), so its build position cannot be counted.`, contract };
  return { name, target, deadline, completed, row: p, contract };
}
// days to the contract's end date — null when Matrix holds no end date
const rllDaysLeft = c => (c && c.deadline) ? daysUntil(c.deadline) : null;

// ── 24-12-2026 (a): what the Production Progress screen adds to the stock ───
// Ported from frm_production_progress.py (_delivered_qty, _wo_out_map) and
// db_manager.get_open_wo_out. The screen swallows a failed read and counts as
// before; the bot counts as before AND says so (the caller puts .error in its
// gaps). The screen asks for limit 5000 / 2000 / 5000; the bot pages.

// 01/12/2026: finished units already dispatched to the customer on this
// contract (final_dispatches, status Dispatched — reversed rows not counted).
async function deliveredQty(projectName) {
  if (!projectName) return { qty: 0 };
  const res = await fetchAll('final_dispatches', 'qty, status', { order: 'id',
    mod: q => q.eq('project_name', projectName).eq('status', 'Dispatched') });
  if (res.error) return { qty: 0, error: res.error };
  return { qty: Math.max(res.data.reduce((t, r) => t + num(r.qty), 0), 0), capped: res.capped || undefined };
}

// 30-12-2026 — _sent_to_hq_qty of 08/12/2026: finished GRN sights sent to
// Rippel HQ on this contract (sight_transfers: In transit, Received, Received
// short — not cancelled). Built by GRN, so they keep counting as built.
// 0 when there are none or the table is not on this database.
async function sentToHqQty(projectName) {
  if (!projectName) return { qty: 0 };
  const res = await fetchAll('sight_transfers', 'qty, status', { order: 'id',
    mod: q => q.eq('project_name', projectName).in('status', ['In transit', 'Received', 'Received short']) });
  if (res.error) return { qty: 0, error: res.error, missing: /does not exist|could not find|42p01|pgrst205/i.test(String(res.error)) };
  return { qty: Math.max(res.data.reduce((t, r) => t + num(r.qty), 0), 0) };
}

// db_manager.WO_OPEN_STATUSES (09/10/2026)
const WO_OPEN_STATUSES = ['Issued', 'Short Issue', 'Confirmed', 'In Build', 'Partially Complete'];
// Python round(): halves go to the even number
const pyRound = v => { const f = Math.floor(v), d = v - f; return d > 0.5 ? f + 1 : d < 0.5 ? f : (f % 2 === 0 ? f : f + 1); };

// 15/11/2026 (b): Map of "C|component_id" or "P|ITEM NAME|CODE" -> qty still
// out on open Work Orders of this product (db_manager.get_open_wo_out, then
// _wo_out_map). still out = qty issued - qty built x (line qty_required / WO
// qty_to_build), never below 0, rounded; only lines with something issued and
// a stock item. A WO with no product counts for every product.
// -> { map } or { map: empty, error }
// 24-12-2026 (fourth pass, T1): one load per product, shared by the tools of
// one round and kept as long as the RLL model (45 s). A failed read is not kept.
function woOutMap(product) {
  return cached('wo_out|' + String(product || '').trim().toUpperCase(), 45000, () => woOutMapUncached(product));
}
async function woOutMapUncached(product) {
  const empty = new Map();
  const wos = await fetchAll('work_orders', 'wo_number, status, assembly_id, assembly_name, product, qty_to_build, qty_built, issued_at, issued_by',
    { order: 'id', mod: q => q.in('status', WO_OPEN_STATUSES) });
  if (wos.error) return { map: empty, error: wos.error };
  const byNum = new Map();
  for (const w of wos.data) if (w.wo_number) byNum.set(w.wo_number, w);
  if (!wos.data.length) return { map: empty };
  const nums = [...byNum.keys()];
  const lines = [];
  for (let i = 0; i < nums.length; i += 200) {
    const part = await fetchAll('work_order_lines', 'wo_number, stock_item_id, item_name, qty_required, qty_issued',
      { order: 'id', mod: q => q.in('wo_number', nums.slice(i, i + 200)) });
    if (part.error) return { map: empty, error: part.error };
    lines.push(...part.data);
  }
  const prod = String(product || '').trim().toUpperCase();
  const rows = [];
  for (const l of lines) {
    const w = byNum.get(l.wo_number);
    if (!w || !l.stock_item_id) continue;
    const issued = num(l.qty_issued);
    if (issued <= 0) continue;
    const toBuild = num(w.qty_to_build), built = num(w.qty_built);
    const per = toBuild ? num(l.qty_required) / toBuild : 0;
    const still = Math.max(issued - built * per, 0);
    if (still <= 0) continue;
    const wp = String(w.product || '').trim();
    if (prod && wp && wp.toUpperCase() !== prod) continue;          // _wo_out_map: this product, or a WO with no product
    rows.push({ stock_item_id: l.stock_item_id, still_out: pyRound(still) });
  }
  const ids = [...new Set(rows.map(r => r.stock_item_id))].sort((x, y) => (x > y) - (x < y));
  const si = new Map();
  for (let i = 0; i < ids.length; i += 200) {
    const part = await fetchAll('stock_items', 'id, component_id, item_name, stock_code', { order: 'id', mod: q => q.in('id', ids.slice(i, i + 200)) });
    if (part.error) return { map: empty, error: part.error };
    for (const s of part.data) si.set(s.id, s);
  }
  const map = new Map();
  for (const r of rows) {
    const s = si.get(r.stock_item_id);
    if (!s) continue;
    const cid = String(s.component_id || '').trim();
    const key = cid ? `C|${cid}` : `P|${String(s.item_name || '').trim().toUpperCase()}|${String(s.stock_code || '').trim().toUpperCase()}`;
    map.set(key, (map.get(key) || 0) + num(r.still_out));
  }
  return { map };
}

// ── Shared BOM shortfall logic ──────────────────────────────────────────────
// 22-10-2026: a part can go into more than one assembly (its Dep Code parent
// plus build_items extras — e.g. the RLL front grip QUAD RAIL is in FRONT
// GRIP BOTTOM ASSEMBLY and in RLL COMPLETE). v_rll_build_readiness then has
// one line per use, each carrying the SAME stock, holding and on-order
// figures. Lines with the same stock_item_id are combined into one line here
// (needs added, stock counted once), with a used_in breakdown, so the stock
// is not counted twice. Rows without stock_item_id (GRN40 view) and parts
// with a single line are unchanged.

function sharedPartsMerge(needs, byId) {
  const groups = new Map();
  for (const n of needs) {
    const k = n.row.stock_item_id;
    if (k == null) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(n);
  }
  const out = [];
  const done = new Set();
  for (const n of needs) {
    const k = n.row.stock_item_id;
    const g = k == null ? null : groups.get(k);
    if (!g || g.length < 2) { out.push(n); continue; }
    if (done.has(k)) continue;
    done.add(k);
    // Dep Code line first, then the extras (same order as the view's allocation)
    const lines = [...g].sort((a, b) =>
      ((a.row.link_type === 'EXTRA') - (b.row.link_type === 'EXTRA')) || ((a.row.depth || 0) - (b.row.depth || 0)));
    const first = lines[0];
    const used_in = lines.map(x => {
      const p = x.row.dependant_code ? byId[x.row.dependant_code] : null;
      return { in: p ? p.item_name : (x.row.dependant_code === 'RLLMB1' ? 'RLL COMPLETE' : x.row.dependant_code),
               per_unit: x.row.req_per_unit, needed: x.need };
    });
    out.push({ row: { ...first.row, used_in }, orig: first.orig, need: lines.reduce((t, x) => t + x.need, 0) });
  }
  return out;
}

// Effective need of every non-container row (a part under an assembly that
// is already in stock for this quantity needs nothing more), shared parts
// combined.
function computeNeeds(allRows, qty, needCol) {
  const scaled = allRows.map(row => ({ ...row, scaled_need: (row[needCol] || 0) * qty }));
  const byId = {};
  for (const row of scaled) if (row.component_id) byId[row.component_id] = row;
  const out = [];
  for (let i = 0; i < scaled.length; i++) {
    const row = scaled[i];
    const orig = allRows[i];
    if (row.build_status === 'CONTAINER') continue;
    const parent = row.dependant_code ? byId[row.dependant_code] : null;
    let need;
    if (!parent) need = row.scaled_need;
    else if (parent.available_qty >= parent.scaled_need) need = 0;
    else need = Math.max(0, parent.scaled_need - parent.available_qty) * row.req_per_unit;
    out.push({ row, orig, need });
  }
  return sharedPartsMerge(out, byId);
}

function buildShortfallResult(allRows, qty, needCol) {
  const out = [];
  for (const { row: r, need } of computeNeeds(allRows, qty, needCol)) {
    const needsSourcing = Math.max(0, need - r.available_qty - r.holding_qty - r.on_order_qty);
    if (needsSourcing <= 0) continue;
    const o = {
      item_name: r.item_name, stock_code: r.stock_code, storeroom: r.storeroom,
      available: r.available_qty, holding_wip: r.holding_qty, on_order: r.on_order_qty,
      supplier_eta: r.supplier_earliest_eta, needed: need, needs_sourcing: needsSourcing,
    };
    if ((r.wo_committed_qty || 0) > 0) o.wo_committed = r.wo_committed_qty;
    if ((r.so_committed_qty || 0) > 0) o.so_committed = r.so_committed_qty;
    if (r.used_in) o.used_in = r.used_in;
    out.push(o);
  }
  return out;
}

async function getCrossStoreMap() {
  // 24-12-2026 (c): paged (was one unpaged read whose failure was silent)
  const res = await fetchAll('stock_items', 'stock_code, stock_qty, storeroom', { order: 'id',
    mod: q => q.in('storeroom', ['XRGL Store', 'GRN40 Store', 'RLL Legacy Store']).gt('stock_qty', 0) });
  if (res.error) noteRead(`Stock in the other product stores could not be read (${res.error}) — other_store_stock is missing from this answer.`);
  const data = res.data;
  const map = {};
  for (const row of (data || [])) {
    const code = row.stock_code ? row.stock_code.split('_')[0] : '';
    if (code) map[code] = (map[code] || 0) + row.stock_qty;
  }
  return map;
}

const RLL_READINESS_COLS =
  'component_id, dependant_code, item_name, stock_code, storeroom, '
  + 'available_qty, wo_committed_qty, so_committed_qty, holding_qty, '
  + 'on_order_qty, supplier_earliest_eta, need_for_1_rll, req_per_unit, '
  + 'shortfall, build_status, is_assembly_group, depth, stock_item_id, link_type';

// 24-12-2026 (c): the readiness views and the lead times are read in pages.
// A view has no id, so its pages are ordered by stock_code, then item_name,
// then dependant_code (columns of the view); part_lead_times by its id.
const READINESS_ORDER = q => q.order('stock_code').order('item_name').order('dependant_code');
// 24-12-2026 (third pass, F4): pages need an order that cannot tie, or a row
// can come twice or not at all. Only columns that are known are used:
// the progress views by project, parent, name, code and component id;
// build_dependencies by its sequence and the two components of the rule.
const PROGRESS_ORDER = q => q.order('project_name').order('dependant_code').order('item_name').order('stock_code').order('component_id');
const DEPS_ORDER = q => q.order('sequence_no').order('component_id').order('depends_on_component_id');
// The views themselves give SHORT lines first, then the largest shortfall,
// CONTAINER rows last. Lists made from them (the shortages, the first rows of
// the deadline-risk lists) follow the row order, so that order is put back
// after the paged read.
const READINESS_RANK = r => r.build_status === 'SHORT' ? 0 : (r.build_status === 'CONTAINER' ? 2 : 1);
const readinessSorted = res => {
  if (!res || res.error || !res.data) return res;
  const sf = r => (r.shortfall === null || r.shortfall === undefined) ? null : num(r.shortfall);
  res.data = res.data.slice().sort((a, b) => (READINESS_RANK(a) - READINESS_RANK(b))
    || ((sf(a) === null) - (sf(b) === null)) || ((sf(b) || 0) - (sf(a) || 0)));
  return res;
};
const loadRllReadiness = () => cached('rll_readiness', 45000, async () => readinessSorted(await fetchAll('v_rll_build_readiness', RLL_READINESS_COLS, { mod: READINESS_ORDER })));
async function loadLeadTimes() {
  const res = await fetchAll('part_lead_times', 'stock_code, item_name, supplier, lead_days', { order: 'id' });
  if (res.error) noteRead(`Part lead times could not be read (${res.error}) — lead times are missing from this answer.`);
  return res;
}

// ── Stock tools ──────────────────────────────────────────────────────────────

async function get_rll_shortfall(qty = 1) {
  const [{ data: allRows, error }, crossStoreMap, ltRes] = await Promise.all([
    loadRllReadiness(),
    getCrossStoreMap(),
    loadLeadTimes()
  ]);
  if (error) return { error };
  const leadMap = {};
  for (const l of (ltRes.data || [])) if (l.stock_code) leadMap[l.stock_code] = l;

  const shortages = buildShortfallResult(allRows, qty, 'need_for_1_rll').map(r => {
    const crossStore = crossStoreMap[r.stock_code] || 0;
    const lt = leadMap[r.stock_code] || leadMap[(r.stock_code || '').split('_')[0]];
    return {
      ...r,
      lead_days: lt && lt.lead_days != null ? lt.lead_days : undefined,
      lead_time_on_file: lt ? undefined : false,
      other_store_stock: crossStore || undefined,
      other_store_note: crossStore >= r.needs_sourcing && crossStore > 0
        ? 'Fully covered by other product store stock — management transfer required'
        : crossStore > 0
          ? `${crossStore} available in other product stores — partial cover, transfer required`
          : undefined
    };
  });

  return { product: 'RLL', build_qty: qty, total_shortages: shortages.length, shortages };
}

async function get_grn40_shortfall(qty = 1) {
  // 24-12-2026 (c): paged (order: see READINESS_ORDER)
  const { data: allRows, error } = readinessSorted(await fetchAll('v_grn40_build_readiness',
    'component_id, dependant_code, item_name, stock_code, storeroom, '
          + 'available_qty, wo_committed_qty, so_committed_qty, holding_qty, '
          + 'on_order_qty, supplier_earliest_eta, need_for_1_grn40, req_per_unit, '
          + 'shortfall, build_status, is_assembly_group', { mod: READINESS_ORDER }));
  if (error) return { error };
  const shortages = buildShortfallResult(allRows, qty, 'need_for_1_grn40');
  return { product: 'GRN40', build_qty: qty, total_shortages: shortages.length, shortages };
}

// ── Component cost per unit — port of frm_costing.py (06-10-2026) ────────────
// Same answer as the Matrix Build Cost Calculator (frm_costing.py), line for
// line:
//   BOM:    stock_items. Children of an assembly = rows whose dependant_code
//           equals the assembly's component_id, same product (case-
//           insensitive retry), qty = build_req (default 1), plus every
//           build_items row of the assembly (22-10-2026: always, not only
//           when there are no Dep Code children; a part on both has the
//           quantities added). A child with zero stock is swapped for
//           another row with the same item_name + stock_code + product that
//           has stock (_get_bom_fast).
//   Cost:   a row with its own children = the sum of its children (never a
//           flat price on the assembly row). A leaf = _get_all_prices():
//           SUM of every distinct process-step price on po_lines whose
//           internal_part_no is the stock code or starts with "<code>_",
//           plus blank-part-no lines whose description = item name, only on
//           POs whose supplier_po.product is the selected product; first
//           row per distinct part no / description wins. Then, if none:
//           BN-spec match of stock_items.supplier_code against
//           component_pricing.stock_code (letters+digits only, trailing MM
//           dropped, latest price_date first); then component_pricing by
//           stock_item_id; then by item name.
//   Top level: each line's stock_code is first resolved to the product's
//           own stock_items row, as _recalculate() does.
// Differences from the screen, both deliberate: this reads every row in
// pages (the screen asks for limit 5000/10000, which Supabase may cap at
// 1000), and po_lines are read in id order (the screen's order is
// unspecified). Read-only.

const BN_NORM = s => {
  let v = String(s || '').trim().toUpperCase().replace(/×/g, 'X').replace(/[^A-Z0-9]/g, '');
  if (v.endsWith('MM')) v = v.slice(0, -2);
  return v;
};
const DEFAULT_ROOTS = { RLL: 'RLL COMPLETE' };

async function get_unit_component_cost(productArg, showAll, assemblyArg, qtyArg) {
  const p = String(productArg || 'RLL').toUpperCase().replace(/\s+/g, '');
  const product = p === 'GRN' ? 'GRN40' : (p === 'XRGL' ? 'XRGL40' : p);
  if (!['RLL', 'GRN40', 'XRGL40'].includes(product)) {
    return { error: `Unknown product "${productArg}". Use RLL, GRN40 or XRGL40.` };
  }
  const qtyBuild = Math.max(1, parseInt(qtyArg) || 1);

  const [si, bi, pl, sp, cp] = await Promise.all([
    fetchAll('stock_items', '*', { order: 'id' }),
    fetchAll('build_items', 'assembly_id, component_id, qty_required', { order: 'assembly_id', mod: q => q.order('component_id') }),   // 24-12-2026 (F4): second key
    fetchAll('po_lines', '*', { order: 'id' }),
    fetchAll('supplier_po', 'po_number, product', { order: 'po_number', mod: q => q.order('id') }),   // 24-12-2026 (F4): id as the last key
    fetchAll('component_pricing', 'id, item_name, stock_item_id, stock_code, unit_price, price_date, supplier, notes',
      { order: 'id', mod: q => q.gt('unit_price', 0) })
  ]);
  for (const [name, r] of [['stock_items', si], ['po_lines', pl], ['supplier_po', sp], ['component_pricing', cp]]) {
    if (r.error) return { error: `${name}: ${r.error}` };
  }
  const items = si.data;
  const buildItems = bi.error ? [] : bi.data;

  // ── BOM index (_ensure_full_index / _get_bom_fast) ──
  const byId = new Map(items.map(r => [r.id, r]));
  const kidsByDep = new Map(), byNameCodeProd = new Map();
  for (const r of items) {
    const dep = String(r.dependant_code || '').trim();
    if (dep) { if (!kidsByDep.has(dep)) kidsByDep.set(dep, []); kidsByDep.get(dep).push(r); }
    const k = `${r.item_name || ''}|${r.stock_code || ''}|${r.product || ''}`;
    if (!byNameCodeProd.has(k)) byNameCodeProd.set(k, []);
    byNameCodeProd.get(k).push(r);
  }
  const biByAsm = new Map();
  for (const r of buildItems) { if (!biByAsm.has(r.assembly_id)) biByAsm.set(r.assembly_id, []); biByAsm.get(r.assembly_id).push(r); }

  const bomCache = new Map();
  const getBom = id => {
    if (bomCache.has(id)) return bomCache.get(id);
    const asm = byId.get(id);
    let bom = [];
    const childRowIds = [];   // 22-10-2026: each line's own row id
    if (asm) {
      const pcid = String(asm.component_id || '').trim();
      const prod = String(asm.product || '').trim();
      if (pcid) {
        let kids = kidsByDep.get(pcid) || [];
        if (prod) kids = kids.filter(c => (c.product || '') === prod);
        if (!kids.length) {
          const pcl = pcid.toLowerCase();
          kids = items.filter(r => String(r.dependant_code || '').trim().toLowerCase() === pcl);
          if (prod) kids = kids.filter(c => (c.product || '') === prod);
        }
        for (const c of kids) {
          let rid = c.id;
          if (!(num(c.stock_qty) > 0)) {
            for (const alt of (byNameCodeProd.get(`${c.item_name || ''}|${c.stock_code || ''}|${c.product || ''}`) || [])) {
              if (alt.id !== c.id && num(alt.stock_qty) > 0) { rid = alt.id; break; }
            }
          }
          childRowIds.push(c.id);
          bom.push({ id: rid, item_name: c.item_name || '', stock_code: c.stock_code || '',
            supplier_code: c.supplier_code || '', qty_required: num(c.build_req) || 1,
            storeroom: c.storeroom || '' });
        }
      }
      // 22-10-2026 — EXTRA USES (build_items), same as db_manager.get_bom
      // f0756d8d / frm_costing.py 22-10: always added on top of the Dep Code
      // children (RLL: QUAD RAIL x3, SCREW FRONT CLAMP x6, CLAMP FRONT RAIL
      // x1, SCREW SLING x1 straight into RLL COMPLETE). Before, only read
      // when an assembly had no Dep Code children, so they were left out of
      // the unit cost. A part already on the BOM has the qty added.
      const onBom = new Map();
      bom.forEach((b, i) => { if (!onBom.has(b.id)) onBom.set(b.id, i); });
      childRowIds.forEach((cid, i) => { if (!onBom.has(cid)) onBom.set(cid, i); });
      const seen = new Set();
      for (const r of (biByAsm.get(id) || [])) {
        if (seen.has(r.component_id)) continue;
        seen.add(r.component_id);
        if (onBom.has(r.component_id)) {
          const line = bom[onBom.get(r.component_id)];
          line.qty_required = (num(line.qty_required) || 0) + (num(r.qty_required) || 0);
          continue;
        }
        const c = byId.get(r.component_id);
        if (c) {
          onBom.set(c.id, bom.length);
          bom.push({ id: c.id, item_name: c.item_name || '', stock_code: c.stock_code || '',
            supplier_code: c.supplier_code || '', qty_required: num(r.qty_required) || 1,
            storeroom: c.storeroom || '' });
        }
      }
    }
    bom.sort((a, b) => a.item_name.localeCompare(b.item_name));
    bomCache.set(id, bom);
    return bom;
  };

  // ── Pricing (_ensure_pricing_index / _get_all_prices) ──
  const poProduct = new Map(sp.data.map(r => [r.po_number, r.product]));
  const productOk = po => poProduct.get(po) === product;
  const cpLatest = cp.data.slice().sort((a, b) =>
    String(b.price_date || '').localeCompare(String(a.price_date || '')) || (b.id - a.id));
  const priceCache = new Map();
  const getPrice = (id, name, code, bn) => {
    if (priceCache.has(id)) return priceCache.get(id);
    let out = null;
    const matches = [];
    if (code) {
      const prefix = code + '_';
      for (const r of pl.data) {
        const pn = r.internal_part_no || '';
        if ((pn === code || pn.startsWith(prefix)) && productOk(r.po_number)) matches.push(r);
      }
    }
    if (name) {
      const nu = name.trim().toUpperCase();
      for (const r of pl.data) {
        if (r.internal_part_no) continue;
        if (String(r.description || '').trim().toUpperCase() === nu && productOk(r.po_number)) matches.push(r);
      }
    }
    if (matches.length) {
      const seen = new Map();
      for (const r of matches) {
        const pn = String(r.internal_part_no || '').trim();
        const key = pn || `desc:${String(r.description || '').trim().toUpperCase()}`;
        if (!seen.has(key) && num(r.unit_price) > 0) seen.set(key, r);
      }
      if (seen.size) {
        const keys = [...seen.keys()].sort();
        out = { price: [...seen.values()].reduce((s, r) => s + num(r.unit_price), 0),
          source: keys.length > 1 ? `PO lines, ${keys.length} processes: ${keys.join(', ')}` : `PO line ${keys[0]}`,
          from: keys.length > 1 ? 'Multiple' : seen.get(keys[0]).po_number };
      }
    }
    if (!out && bn) {
      const spec = BN_NORM(bn);
      const m = cpLatest.find(r => BN_NORM(r.stock_code) === spec);
      if (m) out = { price: num(m.unit_price), source: `BN spec match: ${m.item_name || ''}`, from: m.supplier || '' };
    }
    if (!out && id) {
      const m = cpLatest.find(r => r.stock_item_id === id);
      if (m) out = { price: num(m.unit_price), source: 'Pricing screen (stock item)', from: m.supplier || '' };
    }
    if (!out && name) {
      const nu = name.trim().toUpperCase();
      const m = cpLatest.find(r => String(r.item_name || '').trim().toUpperCase() === nu);
      if (m) out = { price: num(m.unit_price), source: 'Pricing screen (item name)', from: m.supplier || '' };
    }
    priceCache.set(id, out);
    return out;
  };

  // Why a part has no price — information only, never changes the total.
  const whyUnpriced = (name, code, bn) => {
    const nu = String(name || '').trim().toUpperCase();
    const spec = bn ? BN_NORM(bn) : '';
    const other = pl.data.filter(r => {
      const pn = r.internal_part_no || '';
      return num(r.unit_price) > 0 && (
        (code && (pn === code || pn.startsWith(code + '_'))) ||
        (spec && (BN_NORM(pn) === spec || BN_NORM(r.supplier_item_code) === spec)) ||
        (!pn && nu && String(r.description || '').trim().toUpperCase() === nu));
    });
    if (other.length) {
      const r = other[other.length - 1];
      return `Bought on ${r.line_ref || r.po_number} (${poProduct.get(r.po_number) || 'product not set'}) at R${r2(num(r.unit_price))} — not an ${product} PO, so the costing ignores it.`;
    }
    if (spec) {
      const series = (String(bn).toUpperCase().match(/BN\s*\d+/) || [''])[0].replace(/\s+/g, '');
      const near = series ? [...new Set(cpLatest.filter(r => BN_NORM(r.stock_code).startsWith(series))
        .map(r => r.stock_code))].slice(0, 4) : [];
      if (near.length) return `No price for ${bn}. The Pricing screen has other sizes of ${series} (${near.join('; ')}), not this one.`;
    }
    return 'No purchase order or Pricing screen record anywhere — probably opening stock never bought through Matrix. Capture its price once on the Pricing screen' + (bn ? ` against ${bn}.` : '.');
  };

  // ── Root assembly ──
  const inProduct = items.filter(r => (r.product || '') === product);
  let root = null;
  const wanted = String(assemblyArg || DEFAULT_ROOTS[product] || '').trim().toUpperCase();
  if (wanted) {
    const hits = inProduct.filter(r => String(r.item_name || '').trim().toUpperCase() === wanted)
      .sort((a, b) => a.id - b.id);
    root = hits.find(r => getBom(r.id).length) || hits[0] || null;
    if (!root) {
      const like = inProduct.filter(r => String(r.item_name || '').toUpperCase().includes(wanted)).slice(0, 15).map(r => r.item_name);
      return { error: `No ${product} stock item named "${assemblyArg || DEFAULT_ROOTS[product]}".`, similar_names: like };
    }
  } else {
    const roots = inProduct.filter(r => !String(r.dependant_code || '').trim() && getBom(r.id).length);
    const complete = roots.filter(r => /COMPLETE/i.test(r.item_name || ''));
    root = complete.length === 1 ? complete[0] : (roots.length === 1 ? roots[0] : null);
    if (!root) return { error: `Several top-level ${product} assemblies — say which one.`,
      candidates: roots.map(r => r.item_name).slice(0, 25) };
  }

  // ── Roll-up (_calc_assembly_cost), collecting leaves for the answer ──
  const leaves = new Map();      // id -> {item_name, stock_code, qty, unit, source, from, sub}
  const unpricedDeep = new Map();
  const calc = (asmId, depth, mult, sub) => {
    if (depth > 8) return 0;
    let total = 0;
    for (const r of getBom(asmId)) {
      const q = num(r.qty_required) || 1;
      if (getBom(r.id).length) { total += calc(r.id, depth + 1, mult * q, sub) * q; continue; }
      const pr = getPrice(r.id, r.item_name, r.stock_code, r.supplier_code);
      const key = r.id;
      if (pr) {
        total += pr.price * q;
        const L = leaves.get(key) || { item_name: r.item_name, stock_code: r.stock_code, qty_per_unit: 0,
          unit_price_excl_vat_zar: r2(pr.price), price_source: pr.source, from: pr.from || undefined, sub_assembly: sub };
        L.qty_per_unit += mult * q; leaves.set(key, L);
      } else {
        const U = unpricedDeep.get(key) || { item_name: r.item_name, stock_code: r.stock_code, bn: r.supplier_code || undefined,
          qty_per_unit: 0, sub_assembly: sub, why: whyUnpriced(r.item_name, r.stock_code, r.supplier_code) };
        U.qty_per_unit += mult * q; unpricedDeep.set(key, U);
      }
    }
    return total;
  };

  // Top level, as _recalculate()
  const topLines = [];
  let grand = 0, missingTop = 0;
  const topBom = getBom(root.id);
  for (const r of topBom) {
    let id = r.id;
    const match = (r.stock_code
      ? inProduct.filter(a => a.stock_code === r.stock_code).sort((a, b) =>
          String(a.item_name || '').localeCompare(String(b.item_name || '')) || a.id - b.id)[0]
      : null) || inProduct.find(a => a.id === r.id);
    if (match) id = match.id;
    const q = (r.qty_required || 1);
    if (getBom(id).length) {
      const sub = calc(id, 1, q, r.item_name);
      if (sub > 0) {
        grand += sub * q;
        topLines.push({ line: r.item_name, stock_code: r.stock_code, qty: q, kind: 'sub-assembly roll-up', unit_cost: vat3(sub), line_total: vat3(sub * q) });
      } else {
        missingTop++;
        topLines.push({ line: r.item_name, stock_code: r.stock_code, qty: q, kind: 'sub-assembly', unit_cost: 'NOT PRICED' });
      }
      continue;
    }
    const pr = getPrice(id, r.item_name, r.stock_code, r.supplier_code);
    if (!pr) {
      missingTop++;
      topLines.push({ line: r.item_name, stock_code: r.stock_code, qty: q, kind: 'component', unit_cost: 'NOT PRICED' });
      unpricedDeep.set(id, { item_name: r.item_name, stock_code: r.stock_code, bn: r.supplier_code || undefined, qty_per_unit: q,
        sub_assembly: '(final assembly)', why: whyUnpriced(r.item_name, r.stock_code, r.supplier_code) });
      continue;
    }
    grand += pr.price * q;
    leaves.set(id, { item_name: r.item_name, stock_code: r.stock_code, qty_per_unit: q,
      unit_price_excl_vat_zar: r2(pr.price), price_source: pr.source, from: pr.from || undefined, sub_assembly: '(final assembly)' });
    topLines.push({ line: r.item_name, stock_code: r.stock_code, qty: q, kind: 'component', unit_cost: vat3(pr.price), line_total: vat3(pr.price * q), price_source: pr.source });
  }

  const cap = showAll ? 60 : 15;
  const leafList = [...leaves.values()].map(l => ({ ...l, qty_per_unit: r2(l.qty_per_unit),
    line_cost_excl_vat_zar: r2(l.qty_per_unit * l.unit_price_excl_vat_zar) }))
    .sort((a, b) => b.line_cost_excl_vat_zar - a.line_cost_excl_vat_zar);
  const unpricedList = [...unpricedDeep.values()];
  const part = list => ({ shown: Math.min(list.length, cap), total: list.length, rows: list.slice(0, cap) });

  return {
    product,
    assembly: root.item_name,
    quantity: qtyBuild,
    method: 'Same calculation as the Matrix Build Cost Calculator (frm_costing.py).',
    value_type: 'ESTIMATED standard cost from captured prices x BOM quantity. NOT actual project spend.',
    cost_per_unit: vat3(grand),
    cost_for_quantity: qtyBuild > 1 ? vat3(grand * qtyBuild) : undefined,
    screen_status: missingTop ? `${missingTop} top-level line(s) have missing prices` : 'All components fully priced',
    top_level_lines: topLines,
    costliest_parts: part(leafList),
    parts_with_no_price_anywhere_in_tree: part(unpricedList),
    notes: [
      'A part\'s price is the SUM of its process steps on PO lines (e.g. machining _M + surface treatment _T), only on POs for this product.',
      'Fasteners without PO history are priced from the Component Pricing screen by BN spec.',
      unpricedList.length ? `${unpricedList.length} part(s) deeper in the tree have no price and count as R0 — the screen does the same silently, so the total is understated by their cost.` : null,
      'Labour, overheads and freight are not included.',
      product === 'RLL' ? 'An RLL carries no sight unless specially requested.' : null,
      build_items_note(bi)
    ].filter(Boolean)
  };
}
const build_items_note = bi => bi.error ? `build_items could not be read (${bi.error}); its fallback BOMs were skipped.` : null;

// ── Production time tools (11-10-2026) ──────────────────────────────────────
// get_supplier_performance — per supplier: deliveries against committed date,
//   delivery→QC turnaround, rejection loops and days lost, external service
//   (ESO/LSO) turnaround. get_time_lost — what is stuck right now and for how
//   long, ranked by how many guns of the product it represents.
// Read-only. Every date comes from columns Matrix already records:
//   po_lines (committed_date, qty_ordered/received, closed_date,
//   written_off_date, line_status), supplier_po (supplier, committed_date,
//   revised_date), po_deliveries (delivery_date, qc_completed_at, qc_status),
//   rejection_tracking (rejection_date, accepted_date, date_resolved,
//   attempt_no, status), service_orders (dispatched_date, returned_date,
//   qty_outstanding, status), component_movements (movement_date, direction),
//   stock_items (Holding Store rows).
// Open/closed is decided by quantities first (received < ordered, qty
// outstanding > 0); status text only excludes cancelled/closed rows and the
// two values the reports already use ("Awaiting QC", "Resolved").

const DAY_MS = 86400000;
const saDate = v => {                         // any date/timestamp → 'YYYY-MM-DD' (SA)
  if (!v) return null;
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const t = new Date(s);
  if (isNaN(t.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg' }).format(t);
};
const todaySA = () => saDate(new Date().toISOString());
const dayDiff = (a, b) => {                   // b − a in whole days, SA dates
  const x = saDate(a), y = saDate(b);
  if (!x || !y) return null;
  return Math.round((Date.parse(y + 'T00:00:00Z') - Date.parse(x + 'T00:00:00Z')) / DAY_MS);
};
const avg = arr => arr.length ? r2(arr.reduce((s, v) => s + v, 0) / arr.length) : null;
const basePoNo = v => String(v || '').trim().split('/')[0].trim();
const closedText = /(cancel|closed|written)/i;
const partBase = c => String(c || '').trim().toUpperCase().split('_')[0].trim();

// Line ref lookup with the batch fallback the integrity report uses
// (POA31135-R/1-B1/B4 → POA31135-R/1-B1 → POA31135-R/1).
function lineFinder(lines) {
  const byRef = new Map();
  for (const l of lines) { const k = String(l.line_ref || '').trim(); if (k && !byRef.has(k)) byRef.set(k, l); }
  return ref => {
    const r = String(ref || '').trim();
    if (!r) return null;
    for (const t of [r, r.replace(/\/B\d+$/i, ''), r.replace(/\/B\d+$/i, '').replace(/-B\d+$/i, ''), r.replace(/-B\d+$/i, '')]) {
      if (byRef.has(t)) return byRef.get(t);
    }
    return null;
  };
}

async function loadTimeData() {
  return cached('time_data', 45000, async () => {
    const [pl, sp, del, rej, so] = await Promise.all([
      fetchAll('po_lines', 'id, po_number, line_ref, internal_part_no, description, qty_ordered, qty_received, committed_date, line_status, closed_date, written_off_date, stock_item_id', { order: 'id' }),
      fetchAll('supplier_po', 'po_number, supplier, product, committed_date, revised_date', { order: 'po_number', mod: q => q.order('id') }),   // 24-12-2026 (F4): id as the last key
      fetchAll('po_deliveries', 'id, po_number, line_ref, stock_item_id, delivery_date, qty_delivered, qty_passed_qc, qty_rejected, qc_status, qc_completed_at', { order: 'id' }),
      fetchAll('rejection_tracking', '*', { order: 'id' }),
      fetchAll('service_orders', '*', { order: 'id' })
    ]);
    for (const [n, r] of [['po_lines', pl], ['supplier_po', sp], ['po_deliveries', del], ['rejection_tracking', rej], ['service_orders', so]]) {
      if (r.error) return { error: `${n}: ${r.error}` };
    }
    const header = new Map();
    for (const h of sp.data) if (h.po_number && !header.has(h.po_number)) header.set(h.po_number, h);
    const supplierOf = po => (header.get(basePoNo(po)) || {}).supplier || null;
    const productOf = po => (header.get(basePoNo(po)) || {}).product || null;
    return { lines: pl.data, header, supplierOf, productOf, findLine: lineFinder(pl.data),
             deliveries: del.data, rejections: rej.data, services: so.data };
  });
}

const supMatch = (name, q) => !q || String(name || '').toLowerCase().includes(String(q).toLowerCase());
const committedFor = (line, hdr) => (line && line.committed_date) || (hdr && (hdr.revised_date || hdr.committed_date)) || null;

async function get_supplier_performance(supplierArg, daysBackArg, showAll) {
  const d = await loadTimeData();
  if (d.error) return d;
  const daysBack = Math.max(7, parseInt(daysBackArg) || 180);
  const today = todaySA();
  const from = saDate(new Date(Date.now() - daysBack * DAY_MS).toISOString());
  const S = new Map();
  const get = name => {
    const k = name || 'Unknown supplier';
    if (!S.has(k)) S.set(k, { supplier: k, deliveries: 0, on_time: 0, late: 0, no_date: 0, late_days: [],
      qc_days: [], awaiting_qc: 0, awaiting_qc_oldest: 0, overdue_lines: 0, overdue_oldest_days: 0, overdue_value_qty: 0,
      rej_count: 0, rej_qty: 0, rej_by_attempt: {}, rej_days: [], rej_open: 0, rej_open_oldest: 0,
      svc_done_days: [], svc_open: 0, svc_open_oldest: 0, svc_open_qty: 0 });
    return S.get(k);
  };

  // Deliveries: against committed date, and delivery → QC turnaround
  for (const x of d.deliveries) {
    const dd = saDate(x.delivery_date);
    if (!dd || dd < from) continue;
    const sup = d.supplierOf(x.po_number);
    if (!supMatch(sup, supplierArg)) continue;
    const s = get(sup);
    s.deliveries++;
    const line = d.findLine(x.line_ref);
    const due = committedFor(line, d.header.get(basePoNo(x.po_number)));
    if (!due) s.no_date++;
    else {
      const late = dayDiff(due, dd);
      if (late > 0) { s.late++; s.late_days.push(late); } else s.on_time++;
    }
    if (x.qc_completed_at) { const q = dayDiff(dd, x.qc_completed_at); if (q != null && q >= 0) s.qc_days.push(q); }
    else if (String(x.qc_status || '').trim() === 'Awaiting QC') {
      s.awaiting_qc++; s.awaiting_qc_oldest = Math.max(s.awaiting_qc_oldest, dayDiff(dd, today) || 0);
    }
  }

  // Open PO lines past their committed date (nothing or part received)
  for (const l of d.lines) {
    if (l.closed_date || l.written_off_date || closedText.test(String(l.line_status || ''))) continue;
    if (num(l.qty_received) >= num(l.qty_ordered) || num(l.qty_ordered) <= 0) continue;
    const due = committedFor(l, d.header.get(basePoNo(l.po_number)));
    if (!due || due >= today) continue;
    const sup = d.supplierOf(l.po_number);
    if (!supMatch(sup, supplierArg)) continue;
    const s = get(sup);
    s.overdue_lines++; s.overdue_value_qty += num(l.qty_ordered) - num(l.qty_received);
    s.overdue_oldest_days = Math.max(s.overdue_oldest_days, dayDiff(due, today));
  }

  // Rejections: loops per attempt and days from rejection to accepted/resolved
  for (const r of d.rejections) {
    const rd = saDate(r.rejection_date || r.created_at);
    if (!rd) continue;
    const sup = r.supplier || d.supplierOf(r.po_number || r.line_ref);
    if (!supMatch(sup, supplierArg)) continue;
    const open = String(r.status || '').trim() !== 'Resolved';
    if (rd < from && !open) continue;
    const s = get(sup);
    s.rej_count++; s.rej_qty += num(r.qty_rejected);
    const a = num(r.attempt_no) > 1 ? `attempt ${num(r.attempt_no)}` : 'attempt 1';
    s.rej_by_attempt[a] = (s.rej_by_attempt[a] || 0) + 1;
    const end = r.accepted_date || r.date_resolved;
    if (end) { const n = dayDiff(rd, end); if (n != null && n >= 0) s.rej_days.push(n); }
    if (open) { s.rej_open++; s.rej_open_oldest = Math.max(s.rej_open_oldest, dayDiff(rd, today) || 0); }
  }

  // External services (ESO / LSO): out → back
  for (const o of d.services) {
    const out = saDate(o.dispatched_date);
    if (!out) continue;
    const sup = o.supplier || d.supplierOf(o.po_number || o.line_ref);
    if (!supMatch(sup, supplierArg)) continue;
    const open = num(o.qty_outstanding) > 0 && !/cancel/i.test(String(o.status || ''));
    if (out < from && !open) continue;
    const s = get(sup);
    if (o.returned_date) { const n = dayDiff(out, o.returned_date); if (n != null && n >= 0) s.svc_done_days.push(n); }
    if (open) { s.svc_open++; s.svc_open_qty += num(o.qty_outstanding); s.svc_open_oldest = Math.max(s.svc_open_oldest, dayDiff(out, today) || 0); }
  }

  const rows = [...S.values()].map(s => ({
    supplier: s.supplier,
    deliveries: s.deliveries,
    on_time_pct: (s.on_time + s.late) ? Math.round(s.on_time / (s.on_time + s.late) * 100) : null,
    late_deliveries: s.late, avg_days_late: avg(s.late_days), deliveries_without_committed_date: s.no_date || undefined,
    overdue_open_lines: s.overdue_lines || undefined, overdue_qty: s.overdue_value_qty || undefined,
    oldest_overdue_days: s.overdue_lines ? s.overdue_oldest_days : undefined,
    avg_days_delivery_to_qc: avg(s.qc_days), awaiting_qc: s.awaiting_qc || undefined,
    oldest_awaiting_qc_days: s.awaiting_qc ? s.awaiting_qc_oldest : undefined,
    rejections: s.rej_count || undefined, rejected_qty: s.rej_qty || undefined,
    rejections_by_attempt: s.rej_count ? s.rej_by_attempt : undefined,
    avg_days_rejection_to_accepted: avg(s.rej_days), open_rejections: s.rej_open || undefined,
    oldest_open_rejection_days: s.rej_open ? s.rej_open_oldest : undefined,
    avg_days_service_out_to_back: avg(s.svc_done_days), services_still_out: s.svc_open || undefined,
    service_qty_still_out: s.svc_open_qty || undefined, oldest_service_out_days: s.svc_open ? s.svc_open_oldest : undefined,
    _score: s.late + s.overdue_lines * 2 + s.rej_open * 2 + s.svc_open + s.awaiting_qc
  })).filter(r => r.deliveries || r.overdue_open_lines || r.rejections || r.services_still_out || r.avg_days_service_out_to_back != null);
  rows.sort((a, b) => b._score - a._score);
  for (const r of rows) delete r._score;
  if (!rows.length) return { error: supplierArg ? `No activity found for a supplier matching "${supplierArg}" in the last ${daysBack} days.` : 'No supplier activity found.' };
  const cap = supplierArg ? 10 : (showAll ? 60 : 15);
  // Totals over ALL suppliers (not capped) — used by the acceptance tests
  // and the daily snapshot.
  const all = [...S.values()];
  const sumK = k => all.reduce((t, x) => t + (Array.isArray(x[k]) ? x[k].length : num(x[k])), 0);
  const onT = sumK('on_time'), lateT = sumK('late');
  const overall = { suppliers: rows.length, deliveries: sumK('deliveries'),
    on_time_pct: (onT + lateT) ? Math.round(onT / (onT + lateT) * 100) : null, late_deliveries: lateT,
    overdue_open_lines: sumK('overdue_lines'), awaiting_qc: sumK('awaiting_qc'),
    rejections: sumK('rej_count'), open_rejections: sumK('rej_open'), services_still_out: sumK('svc_open') };
  return {
    period: `${from} to ${today} (${daysBack} days)`,
    overall,
    filter: supplierArg || 'all suppliers, worst first',
    shown: Math.min(rows.length, cap), total: rows.length,
    suppliers: rows.slice(0, cap),
    basis: [
      'Late = delivery date after the PO line\'s committed date (else the PO header\'s revised, else committed date).',
      'Delivery→QC = delivery date to QC completed date. Rejection days = rejection date to accepted (else resolved) date.',
      'Service out→back = ESO/LSO dispatched to returned date. Open items are counted whatever their age.',
      'Supplier comes from the PO header; rejection records use their own supplier when set.'
    ]
  };
}

async function get_time_lost(productArg, showAll, projectArg) {
  const p = String(productArg || 'RLL').toUpperCase().replace(/\s+/g, '');
  const product = p === 'GRN' ? 'GRN40' : (p === 'XRGL' ? 'XRGL40' : p);
  const view = product === 'RLL' ? { v: 'v_rll_build_readiness', need: 'need_for_1_rll' }
            : product === 'GRN40' ? { v: 'v_grn40_build_readiness', need: 'need_for_1_grn40' } : null;

  const d = await loadTimeData();
  if (d.error) return d;
  const today = todaySA();

  // Parts of this product: per-gun quantity and current shortage (from the
  // BOM readiness view). XRGL40 has no readiness view — every item is listed
  // without a guns figure.
  // 22-10-2026: a part used in two assemblies has two lines (same stock) —
  // its per-gun figure is the sum, and "short now" compares the stock once
  // against the combined need.
  const perGun = new Map(), shortNow = new Set(), availBy = new Map();
  let bomNote = null;
  let target = null;
  // 24-12-2026 (b): the RLL contract (target, end date) is read from Matrix.
  // If it cannot be decided the stuck list is still given, without
  // part_short_now and without a deadline, and the result says why.
  let contract = null, contractNote = null;
  if (product === 'RLL') {
    const c = await rllProject(projectArg);
    if (c.error) contractNote = `RLL contract not decided — part_short_now and the deadline are left out: ${c.error}`;
    else { contract = c; target = c.target; }
  }
  if (view) {
    const bom = await fetchAll(view.v, `stock_code, item_name, available_qty, holding_qty, on_order_qty, build_status, ${view.need}${product === 'RLL' ? ', stock_item_id' : ''}`, { mod: READINESS_ORDER });   // 24-12-2026 (F4): stock_code, item_name, dependant_code
    if (bom.error) bomNote = `BOM view could not be read (${bom.error}); guns figure not available.`;
    else for (const r of bom.data) {
      if (r.build_status === 'CONTAINER') continue;
      const k = partBase(r.stock_code), q = num(r[view.need]);
      if (!k || q <= 0) continue;
      perGun.set(k, (perGun.get(k) || 0) + q);
      const id = r.stock_item_id != null ? r.stock_item_id : `row${availBy.size}`;
      const a = availBy.get(id) || { k, avail: num(r.available_qty), q: 0 };
      a.q += q; availBy.set(id, a);
    }
    if (target) for (const a of availBy.values()) if (a.avail < a.q * target) shortNow.add(a.k);
  } else bomNote = 'XRGL40 has no BOM readiness view the assistant can read — items are listed without a "guns held" figure and are not limited to XRGL40 parts.';

  const inProduct = (code, po) => view ? perGun.has(partBase(code)) : (!po || d.productOf(po) === product || !d.productOf(po));
  const guns = (code, qty) => { const g = perGun.get(partBase(code)); return g ? Math.floor(num(qty) / g) : null; };
  const items = [];
  const add = (kind, o) => items.push({ kind, ...o, guns_held: guns(o.part, o.qty), part_short_now: target ? shortNow.has(partBase(o.part)) : undefined });

  // 1. Awaiting QC
  for (const x of d.deliveries) {
    if (String(x.qc_status || '').trim() !== 'Awaiting QC' || x.qc_completed_at) continue;
    const line = d.findLine(x.line_ref);
    const part = line && line.internal_part_no;
    if (!inProduct(part, x.po_number)) continue;
    add('Awaiting QC', { part: part || null, item: line && line.description, ref: x.line_ref || x.po_number,
      supplier: d.supplierOf(x.po_number), qty: num(x.qty_delivered), days: dayDiff(x.delivery_date, today) });
  }
  // 2. Out on external service
  for (const o of d.services) {
    if (!(num(o.qty_outstanding) > 0) || /cancel/i.test(String(o.status || ''))) continue;
    const line = d.findLine(o.line_ref);
    const part = (line && line.internal_part_no) || o.part_number || o.stock_code || null;
    if (!inProduct(part, o.po_number)) continue;
    add('Out on service (ESO/LSO)', { part, item: (line && line.description) || o.item_name || o.description, ref: o.so_number || o.eso_number || o.line_ref || o.po_number,
      supplier: o.supplier || d.supplierOf(o.po_number || o.line_ref), qty: num(o.qty_outstanding), days: dayDiff(o.dispatched_date || o.raised_date, today) });
  }
  // 3. Open rejections
  for (const r of d.rejections) {
    if (String(r.status || '').trim() === 'Resolved') continue;
    const part = r.stock_code || ((d.findLine(r.line_ref || r.po_number) || {}).internal_part_no) || null;
    if (!inProduct(part, r.po_number)) continue;
    add('Open rejection', { part, item: r.item_name, ref: r.rn_number || r.line_ref || r.po_number, supplier: r.supplier || d.supplierOf(r.po_number || r.line_ref),
      qty: num(r.return_expected_qty) || num(r.qty_rejected), days: dayDiff(r.rejection_date || r.created_at, today),
      status: r.status || undefined, attempt: num(r.attempt_no) > 1 ? num(r.attempt_no) : undefined });
  }
  // 4. PO lines past committed date, not fully received
  for (const l of d.lines) {
    if (l.closed_date || l.written_off_date || closedText.test(String(l.line_status || ''))) continue;
    const outQty = num(l.qty_ordered) - num(l.qty_received);
    if (outQty <= 0) continue;
    const due = committedFor(l, d.header.get(basePoNo(l.po_number)));
    if (!due || due >= today) continue;
    if (!inProduct(l.internal_part_no, l.po_number)) continue;
    add('Overdue from supplier', { part: l.internal_part_no, item: l.description, ref: l.line_ref || l.po_number,
      supplier: d.supplierOf(l.po_number), qty: outQty, days: dayDiff(due, today), committed: due });
  }
  // 5. Sitting in Holding Store (days since last booked in)
  const hs = await fetchAll('stock_items', 'id, item_name, stock_code, stock_qty, product, storeroom', { order: 'id',
    mod: q => q.eq('storeroom', 'Holding Store').gt('stock_qty', 0) });
  let holdNote = null;
  if (hs.error) holdNote = `Holding Store could not be read (${hs.error}).`;
  else {
    const rowsH = hs.data.filter(r => view ? perGun.has(partBase(r.stock_code)) : (r.product || '') === product);
    const ids = rowsH.map(r => r.id);
    const lastIn = new Map();
    for (let i = 0; i < ids.length; i += 200) {
      const mv = await fetchAll('component_movements', 'stock_item_id, movement_date, direction', { order: 'stock_item_id',
        mod: q => q.in('stock_item_id', ids.slice(i, i + 200)).order('id') });   // 24-12-2026 (F4): id as the last key
      if (mv.error) { holdNote = `Movement history could not be read (${mv.error}).`; break; }
      for (const m of mv.data) {
        if (!/^(IN|RETURN)/i.test(String(m.direction || ''))) continue;
        const t = saDate(m.movement_date);
        if (t && (!lastIn.has(m.stock_item_id) || t > lastIn.get(m.stock_item_id))) lastIn.set(m.stock_item_id, t);
      }
    }
    for (const r of rowsH) {
      const t = lastIn.get(r.id);
      add('In Holding Store', { part: r.stock_code, item: r.item_name, ref: r.stock_code, qty: num(r.stock_qty),
        days: t ? dayDiff(t, today) : null, since: t || 'no booking-in found' });
    }
  }

  // Rank: guns held (short parts first), then days waiting
  items.sort((a, b) => (Number(b.part_short_now || 0) - Number(a.part_short_now || 0))
    || ((b.guns_held || 0) - (a.guns_held || 0)) || ((b.days || 0) - (a.days || 0)));
  const byKind = {};
  for (const it of items) {
    const k = byKind[it.kind] || (byKind[it.kind] = { items: 0, qty: 0, oldest_days: 0, on_short_parts: 0 });
    k.items++; k.qty += it.qty || 0; k.oldest_days = Math.max(k.oldest_days, it.days || 0);
    if (it.part_short_now) k.on_short_parts++;
  }
  const cap = showAll ? 60 : 20;
  return {
    product, as_at: today,
    contract: contract ? contract.contract : undefined,
    deadline: contract ? contract.deadline : undefined,
    days_to_deadline: contract && contract.deadline ? daysUntil(contract.deadline) : undefined,
    summary_by_type: byKind,
    shown: Math.min(items.length, cap), total: items.length,
    stuck_items: items.slice(0, cap),
    ranking: 'Parts that are short for the build right now come first, then the most guns held, then the longest wait.',
    notes: [
      'guns_held = quantity stuck ÷ quantity per finished unit from the BOM — the number of complete guns that quantity represents.',
      target ? `part_short_now = shelf stock of that part is below what ${target} guns need (${contract.name} target).` : 'part_short_now is only worked out for the RLL (project target known).',
      contractNote,
      'In Holding Store: days since the row was last booked in (a lower bound — part of the quantity may have waited longer).',
      'Overdue from supplier: days past the committed date (PO line, else PO header revised/committed date).',
      bomNote, holdNote
    ].filter(Boolean)
  };
}

// ── Step 4 (11-10-2026): daily production snapshot + "what changed" ─────────
// Once a day (pg_cron → this function, mode "snapshot") the key production
// figures are worked out with the SAME tools the bot answers with, and kept
// as one row per day per product in public.production_snapshots. get_changes
// compares two of those rows. Nothing is estimated: a figure a tool could not
// produce is stored as null and reported as missing.

// 24-12-2026 (b): the RLL figures are those of the RLL contract in production
// (or of the contract named in the Admin call: {mode:"snapshot", project}).
// Its name is kept in figures.contract so get_changes can say when two
// snapshots are of different contracts.
async function buildSnapshot(product, project) {
  const p = (product || 'RLL').toUpperCase();
  const fig = {}, gaps = [];
  const take = (label, fn) => fn().catch(e => ({ error: e.message })).then(r => {
    if (r && r.error) gaps.push(`${label}: ${r.error}`);
    return r || {};
  });
  const [built, subs, risk, lost, sup] = await Promise.all([
    p === 'RLL' ? take('units built', () => get_rll_units_built(project)) : Promise.resolve({}),
    p === 'RLL' ? take('sub-builds', () => get_sub_builds_completed(project)) : Promise.resolve({}),
    p === 'RLL' ? take('deadline risk', () => get_rll_deadline_risk(undefined, false, project)) : Promise.resolve({}),
    take('time lost', () => get_time_lost(p, true, project)),
    take('supplier performance', () => get_supplier_performance(null, 30, true))
  ]);
  const st = (built.step_1_assembled_per_production_progress) || {};
  if (st.error) gaps.push(`units built: ${st.error}`);
  if (p === 'RLL') fig.contract = (built.contract && built.contract.name) || (subs.contract && subs.contract.name) || null;
  fig.guns_assembled = st.guns_assembled_in_stock ?? null;
  fig.buildable_now = st.buildable_now_from_shelf_stock ?? null;
  fig.secured_incl_process_and_on_order = st.secured_incl_process_and_on_order ?? null;
  fig.assembly_completion_pct = st.assembly_completion_pct ?? null;
  fig.lines_needing_sourcing = st.lines_needing_sourcing ?? null;
  fig.target = st.target ?? null;
  fig.sub_builds_completed = subs.completed ?? null;
  fig.sub_builds_partly = subs.partly_built ?? null;
  fig.sub_builds_not_started = subs.not_started ?? null;
  const rs = risk.summary || {};
  fig.parts_not_ordered = rs.not_ordered_parts ?? null;
  fig.parts_partly_ordered = rs.partly_ordered_parts ?? null;
  fig.parts_on_order_date_risk = rs.on_order_but_date_risk ?? null;
  const lk = lost.summary_by_type || {};
  for (const [k, v] of Object.entries(lk)) {
    const key = 'stuck_' + k.toLowerCase().replace(/[^a-z]+/g, '_').replace(/^_|_$/g, '');
    fig[key + '_items'] = v.items; fig[key + '_qty'] = v.qty; fig[key + '_oldest_days'] = v.oldest_days;
  }
  const ov = sup.overall || {};
  fig.suppliers_on_time_pct_30d = ov.on_time_pct ?? null;
  fig.overdue_open_po_lines = ov.overdue_open_lines ?? null;
  fig.awaiting_qc = ov.awaiting_qc ?? null;
  fig.open_rejections = ov.open_rejections ?? null;
  fig.services_still_out = ov.services_still_out ?? null;
  const stuck = (lost.stuck_items || []).slice(0, 60).map(i => ({ kind: i.kind, ref: i.ref, part: i.part,
    item: i.item, qty: i.qty, days: i.days, guns_held: i.guns_held, short: i.part_short_now }));
  return { product: p, figures: fig, stuck_items: stuck, gaps };
}

async function saveSnapshot(product, project) {
  // 24-12-2026 (c): read notes (a list cut at its row limit) go into the gaps
  const notes = [];
  const snap = await _readNotes.run(notes, () => buildSnapshot(product, project));
  for (const n of notes) if (!snap.gaps.includes(n)) snap.gaps.push(n);
  const today = todaySA();
  const row = { snapshot_date: today, product: snap.product, figures: snap.figures,
    stuck_items: snap.stuck_items, gaps: snap.gaps, taken_at: new Date().toISOString() };
  const { error } = await supabase.from('production_snapshots').upsert(row, { onConflict: 'snapshot_date,product' });
  if (error) return { ok: false, error: `production_snapshots: ${error.message}` };
  return { ok: true, snapshot_date: today, product: snap.product, figures: Object.keys(snap.figures).length, gaps: snap.gaps };
}

const FIG_LABELS = {
  guns_assembled: 'Guns assembled', buildable_now: 'Guns buildable now from shelf stock',
  secured_incl_process_and_on_order: 'Guns secured (incl. in process + on order)',
  assembly_completion_pct: 'Assembly completion %', lines_needing_sourcing: 'BOM lines needing sourcing',
  sub_builds_completed: 'Sub-builds completed', sub_builds_partly: 'Sub-builds partly built',
  sub_builds_not_started: 'Sub-builds not started', parts_not_ordered: 'Parts not ordered',
  parts_partly_ordered: 'Parts partly ordered', parts_on_order_date_risk: 'Parts on order with a date risk',
  suppliers_on_time_pct_30d: 'Supplier on-time % (30 days)', overdue_open_po_lines: 'Overdue open PO lines',
  awaiting_qc: 'Deliveries awaiting QC', open_rejections: 'Open rejections', services_still_out: 'ESO/LSO still out'
};
// For these a RISE is good; for everything else a rise is bad.
const UP_IS_GOOD = new Set(['guns_assembled', 'buildable_now', 'secured_incl_process_and_on_order',
  'assembly_completion_pct', 'sub_builds_completed', 'suppliers_on_time_pct_30d']);

async function get_changes(productArg, daysBackArg) {
  const product = String(productArg || 'RLL').toUpperCase().replace(/\s+/g, '') === 'GRN' ? 'GRN40' : String(productArg || 'RLL').toUpperCase();
  const daysBack = Math.max(1, parseInt(daysBackArg) || 1);
  const { data, error } = await supabase.from('production_snapshots')
    .select('snapshot_date, product, figures, stuck_items, gaps, taken_at')
    .eq('product', product).order('snapshot_date', { ascending: false }).limit(60);
  if (error) return { error: `production_snapshots: ${error.message}` };
  if (!data || !data.length) return { error: `No daily snapshots for ${product} yet — the first one is taken by the scheduled job (or an Admin run).` };
  const latest = data[0];
  const cutoff = saDate(new Date(Date.parse(latest.snapshot_date + 'T12:00:00Z') - daysBack * DAY_MS).toISOString());
  const prev = data.find(r => r.snapshot_date <= cutoff);
  if (!prev) return { error: `Only ${data.length} snapshot(s) for ${product} so far (latest ${latest.snapshot_date}); none from ${daysBack} day(s) earlier to compare with.`,
    latest_snapshot: latest.snapshot_date };

  const a = prev.figures || {}, b = latest.figures || {};
  // 24-12-2026 (b): figures.contract is the name of the RLL contract the
  // snapshot was taken for — text, not a figure to compare.
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => k !== 'contract');
  const contractNote = (a.contract || b.contract)
    ? (a.contract && b.contract && a.contract !== b.contract
        ? `The two snapshots are of DIFFERENT contracts (${a.contract} then, ${b.contract} now) — the changes below compare two contracts, not progress on one.`
        : (!a.contract || !b.contract ? `One of the two snapshots does not record its contract (${a.contract || 'not recorded'} then, ${b.contract || 'not recorded'} now) — they may be of different contracts.` : undefined))
    : undefined;
  const changes = [], unchanged = [], missing = [];
  for (const k of keys) {
    const was = a[k], now = b[k];
    const label = FIG_LABELS[k] || k.replace(/_/g, ' ');
    if (was == null || now == null) { missing.push({ figure: label, was: was ?? 'not recorded', now: now ?? 'not recorded' }); continue; }
    const delta = r2(num(now) - num(was));
    if (!delta) { unchanged.push(label); continue; }
    const better = UP_IS_GOOD.has(k) ? delta > 0 : delta < 0;
    changes.push({ figure: label, was, now, change: delta > 0 ? `+${delta}` : `${delta}`, direction: better ? 'better' : 'worse' });
  }
  changes.sort((x, y) => (x.direction === 'worse' ? 0 : 1) - (y.direction === 'worse' ? 0 : 1));
  const keyOf = i => `${i.kind}|${i.ref}`;
  const before = new Map((prev.stuck_items || []).map(i => [keyOf(i), i]));
  const after = new Map((latest.stuck_items || []).map(i => [keyOf(i), i]));
  const newStuck = [...after.values()].filter(i => !before.has(keyOf(i))).slice(0, 15);
  const cleared = [...before.values()].filter(i => !after.has(keyOf(i))).slice(0, 15);
  return {
    product, compared: `${prev.snapshot_date} → ${latest.snapshot_date}`,
    contract: b.contract || undefined, contract_note: contractNote,
    latest_taken_at: latest.taken_at,
    changes, unchanged: unchanged.length ? unchanged : undefined,
    newly_stuck: newStuck.length ? newStuck : undefined,
    cleared_since: cleared.length ? cleared : undefined,
    not_comparable: missing.length ? missing : undefined,
    snapshot_gaps: (latest.gaps && latest.gaps.length) ? latest.gaps : undefined,
    note: 'Snapshots are taken once a day, so this shows day-to-day movement, not changes within today. Stuck-item lists compare the top 60 items of each day.'
  };
}

// ── RLL contract tools (24-12-2026 (b): the contract is read from Matrix) ───

// 24-12-2026 (b): the Blue Card serial register (weapon_serials) holds the
// TABLET's contract name in its "project" column — not the Matrix project
// name. The counts are given per Blue Card contract name exactly as stored
// and are never matched to a Matrix contract. 24-12-2026 (c): read in pages.
async function readBlueCardRegister() {
  const serRes = await fetchAll('weapon_serials', '*', { order: 'id', mod: q => q.eq('card_type', 'RLL') });
  if (serRes.error) {
    return { error: `Could not read the serial register: ${serRes.error}` };
  }
  const data = serRes.data;
  if (!data || data.length === 0) {
    return {
      note: 'No RLL rows came back from the serial register. Either none exist, or the table has no read policy for the bot (RLS returns zero rows silently). Built count unknown.'
    };
  }

  const statusKey = ['status', 'build_status', 'state'].find(k => k in data[0]);
  if (!statusKey) {
    return {
      serials_in_register: data.length,
      note: 'The serial register has no recognisable status column, so the built count cannot be determined.',
      columns_found: Object.keys(data[0])
    };
  }

  const doneRe = /(COMPLETE|RELEASED|SHIPPED|DELIVERED|DONE|PASSED|FINISHED)/;
  const groups = new Map();
  for (const r of data) {
    const g = (r.project === null || r.project === undefined || String(r.project) === '') ? '(no contract name on the register row)' : String(r.project);
    if (!groups.has(g)) groups.set(g, {});
    const byStatus = groups.get(g);
    const s = String(r[statusKey] ?? 'BLANK').toUpperCase();
    byStatus[s] = (byStatus[s] || 0) + 1;
  }
  const perContract = [...groups].map(([name, byStatus]) => {
    let completed = 0, inProgress = 0, unbuilt = 0;
    for (const [s, n] of Object.entries(byStatus)) {
      if (s === 'UNBUILT') unbuilt += n;
      else if (doneRe.test(s)) completed += n;
      else inProgress += n;
    }
    return {
      blue_card_contract_name: name,
      serials_in_register: completed + inProgress + unbuilt,
      counts_by_status: byStatus,
      completed_units: completed,
      in_progress_units: inProgress,
      unbuilt_units: unbuilt,
      serials_allocated_or_in_use: completed + inProgress
    };
  }).sort((x, y) => String(x.blue_card_contract_name).localeCompare(String(y.blue_card_contract_name)));

  return {
    card_type: 'RLL',
    serials_in_register: data.length,
    status_column: statusKey,
    by_blue_card_contract: perContract,
    note: 'This is the Blue Card gun register for card type RLL, grouped by the contract name the TABLET holds (weapon_serials.project). These are the tablet\'s own contract names: they are not the Matrix contract names and are NOT matched to the Matrix contract above — do not add a group to a Matrix contract or compare it with the Matrix target. The register can include test builds still being run on the tablets (they show as in progress). It is NOT sub-builds. completed_units counts statuses that look like COMPLETE/RELEASED/SHIPPED/DELIVERED/DONE/PASSED. Check counts_by_status if the labels differ.'
  };
}


// ── Production Progress model (mirrors the Matrix Production Progress screen) ─
// Reads v_rll_build_progress + v_rll_build_effective (per project) and the
// Build Sequence rules in build_dependencies, and counts complete SETS of
// every assembly recursively, exactly as frm_production_progress.py does.

// 24-12-2026 (b): c = the contract from rllProject() (name, target, end date).
async function loadProgressModel(c) {
  return cached('progress_model|' + c.name, 45000, () => loadProgressModelUncached(c));
}

async function loadProgressModelUncached(c) {
  const byProject = q => PROGRESS_ORDER(q.eq('project_name', c.name));
  const started = startLadderExtras(c.row.product, c.name);   // 24-12-2026 (fourth pass, T1): side by side with the view reads
  const [prog, eff, deps] = await Promise.all([
    fetchAll('v_rll_build_progress', '*', { mod: byProject }),
    fetchAll('v_rll_build_effective', '*', { mod: byProject }),
    fetchAll('build_dependencies', '*', { mod: DEPS_ORDER })
  ]);
  if (prog.error) return { error: prog.error };
  if (eff.error)  return { error: eff.error };
  if (prog.data.length === 0) return { error: `v_rll_build_progress has no rows for project "${c.name}".`, contract: c.contract };

  const target = c.target;
  const rows = prog.data;
  const effRows = eff.data;
  const depRows = deps.error ? [] : deps.data;

  const byId = {}, children = {}, effById = {};
  for (const r of rows) {
    if (r.component_id) byId[r.component_id] = r;
    if (r.dependant_code) (children[r.dependant_code] = children[r.dependant_code] || []).push(r);
  }
  for (const e of effRows) if (e.component_id) effById[e.component_id] = e;

  // 24-12-2026 (third pass, F5): this model used to count each assembly from
  // its own shelf stock only, so it disagreed with get_build_progress and the
  // screen (REAR GROUP 20 built here, 39 there; a contract with every gun
  // delivered showed 0 sub-builds completed). Every figure now comes from
  // buildLadder() — the SAME function get_build_progress uses — fed with this
  // contract's lines: built = in store + already built into the assemblies
  // above (up to the finished and delivered guns) + still out on an open Work
  // Order; bands, buildable now, secured and needs-sourcing likewise. The top
  // assembly is the one build_roots names for the product (no code is fixed
  // here any more). Nothing is calculated in this function.
  const gaps = [];
  if (deps.error) gaps.push(`Build Sequence rules (build_dependencies) could not be read (${deps.error}) — "holds up" names and feeder lists are missing.`);
  const X = await loadLadderExtras(c.row.product, c.name, rows, gaps, started);
  const L = buildLadder(rows, X.top, X.woMap, X.parentNames, depRows, target);
  await shareLadder(c.row, L, gaps);                     // 30-12-2026: universal parts (28/12/2026)
  const capacity = L.capacity;
  const isAssembly = L.isAssembly;
  const hasChildren = r => !!(r.component_id && (children[r.component_id] || []).length);
  const root = L.root;
  // sets of a node against the contract target — the ladder's bands under this model's own field names
  function bands(row) {
    const b = L.bands(row);
    if (!b) return { built: 0, buildable: 0, wip: 0, onOrder: 0, gap: 0 };
    return { built: b.built, buildable: b.buildable_now, wip: b.in_process, onOrder: b.on_order, gap: b.no_cover };
  }

  // Assemblies waiting behind a node: the node itself, then everything the
  // Build Sequence rules put behind it, in order.
  const waiters = {};
  for (const d of depRows) {
    const p = d.depends_on_component_id, c = d.component_id;
    if (p && c) (waiters[p] = waiters[p] || []).push(c);
  }
  function heldUpBy(row) {
    const cid = row.component_id, pcode = row.dependant_code;
    let start = null;
    if (pcode && byId[pcode]) start = pcode;
    else if (cid && isAssembly(row)) start = cid;
    if (!start) return [];
    const names = [], seen = new Set([start]), queue = [start];
    while (queue.length) {
      const node = queue.shift();
      for (const nxt of (waiters[node] || [])) {
        if (seen.has(nxt)) continue;
        seen.add(nxt); queue.push(nxt);
        if (byId[nxt]) names.push(byId[nxt].item_name || nxt);
      }
    }
    const first = byId[start];
    return [first ? first.item_name : null, ...names].filter(Boolean);
  }

  // Direct real children, looking through CONTAINER grouping rows
  function realKids(row, depth = 0) {
    const out = [];
    for (const k of (children[row.component_id] || [])) {
      if (k.build_status === 'CONTAINER' && depth < 6) out.push(...realKids(k, depth + 1));
      else out.push(k);
    }
    return out;
  }

  return { target, rows, effRows, depRows, depsError: deps.error || null, byId, children, effById,
           capacity, bands, isAssembly, hasChildren, root, heldUpBy, realKids, project: c.row,
           deadline: c.deadline, delivered: X.top ? X.top._delivered : 0, top: X.top, ladder: L, gaps };
}

const SUB_STATE_RANK = { 'NOT ORDERED': 1, 'PARTLY ORDERED': 2, 'ON ORDER - ETA PASSED': 3, 'ON ORDER - NO DATE': 3,
  'ON ORDER - ETA AFTER DEADLINE': 4, 'SUB-ASSEMBLY ITSELF SHORT': 5, 'ON ORDER': 6 };

function assemblyList(m) {
  const out = [];
  for (const a of m.rows) {
    // The Production Progress screen treats CONTAINER rows as assemblies
    // (they carry the assembled stock), so they are included here.
    if (!m.isAssembly(a) || a === m.root) continue;
    const need = m.target;               // the screen scores every node against the project target
    const b = m.bands(a);
    const parent = a.dependant_code ? m.byId[a.dependant_code] : null;
    const rec = {
      item_name: a.item_name, stock_code: a.stock_code,
      feeds: parent && parent !== m.root ? parent.item_name : 'final RLL',
      needed: need, built: b.built, in_stock: num(a.available_qty),
      buildable_now_from_stock: b.buildable,
      in_holding_or_service_process: b.wip, on_order_sets: b.onOrder, no_cover_anywhere: b.gap,
      pct_built: Math.round(Math.min(100, b.built / need * 100)),
    };
    rec.state = b.built >= need ? 'COMPLETE' : (b.built > 0 ? 'PARTLY BUILT' : 'NOT STARTED');
    rec._row = a; rec._need = need;
    out.push(rec);
  }
  return out;
}

function blockersFor(m, rec) {
  const blockers = [], processes = [];
  const a = rec._row;
  for (const c of (m.children[a.component_id] || [])) {
    const e = m.effById[c.component_id] || {};
    const isAsm = m.isAssembly(c);
    // 24-12-2026 (third pass, F5): a part's need and what must still be
    // sourced come from the ladder (need less what is already built into the
    // assemblies above / out on an open WO) — the same figures as the
    // to-source list of get_build_progress.
    const lo = m.ladder.orderOf.get(c);
    const cneed = isAsm ? m.target : (lo ? lo.eff : num(c.need_total));
    if (cneed <= 0) continue;
    const avail = num(c.available_qty);
    const proc  = num(c.holding_qty) + num(c.in_process_qty);
    const oo    = num(c.on_order_qty);
    const short = Math.max(0, cneed - avail);
    if (short === 0) continue;
    const eta = (e.supplier_latest_eta || c.supplier_latest_eta || c.supplier_earliest_eta)
      ? String(e.supplier_latest_eta || c.supplier_latest_eta || c.supplier_earliest_eta).slice(0, 10) : null;
    const base = { item_name: c.item_name, stock_code: c.stock_code, short_on_shelf: short,
                   in_process: proc, on_order: oo, supplier_eta: eta };

    if (isAsm) {
      const cb = m.bands(c);
      if (cb.built < m.target) {
        blockers.push({ ...base, kind: 'sub-assembly', state: 'SUB-ASSEMBLY ITSELF SHORT',
          built: cb.built, can_still_build_from_shelf: cb.buildable, sets_with_no_cover: cb.gap });
      }
      continue;
    }
    const afterProc = Math.max(0, short - proc);
    if (afterProc === 0) { processes.push({ item_name: c.item_name, stock_code: c.stock_code, in_process: proc }); continue; }
    const needsSourcing = lo ? lo.src : 0;
    let st;
    if (needsSourcing > 0) st = oo > 0 ? 'PARTLY ORDERED' : 'NOT ORDERED';
    else if (e.eta_overdue === true) st = 'ON ORDER - ETA PASSED';
    else if (!eta) st = 'ON ORDER - NO DATE';
    else if (m.deadline && eta > m.deadline) st = 'ON ORDER - ETA AFTER DEADLINE';   // 24-12-2026 (b): no end date in Matrix = no deadline judgement
    else st = 'ON ORDER';
    blockers.push({ ...base, kind: 'part', needs_sourcing: needsSourcing || undefined, state: st,
      // 30-12-2026: needs_sourcing of a part other running contracts also need is THIS contract's share of the one stock
      shared_between_contracts: lo && lo.sh ? lo.sh._share_note : undefined });
  }
  return { blockers, processes };
}

function feedersBehind(m, rec) {
  const out = [];
  for (const d of m.depRows) {
    if (d.component_id !== rec._row.component_id) continue;
    const fr = m.byId[d.depends_on_component_id];
    if (!fr) continue;
    const fneed = num(fr.need_total) || m.target;
    const pct = Math.round(Math.min(100, m.ladder.builtOf(fr) / fneed * 100));   // built = the ladder's built (third pass, F5)
    if (pct < 100) out.push({ feeder: fr.item_name, pct_built: pct, sequence_no: d.sequence_no });
  }
  return out.sort((x, y) => x.pct_built - y.pct_built);
}

function screenSummary(m) {
  // 24-12-2026 (third pass, F5): the cards of the one ladder — the same
  // figures as get_build_progress gives for this contract
  const L = m.ladder;
  const built   = Math.floor(L.built);
  const canMake = Math.floor(L.buildable);
  const secured = Math.floor(L.secured);
  const sourcing = L.toSource.length;
  const asmPct = L.asmPct;
  const limiting = L.gatingRow;
  // 24-12-2026 (a): how many of the assembled guns are already delivered
  const deliv = m.top ? Math.floor(num(m.top._delivered)) : 0;
  return {
    guns_assembled_in_stock: built,
    guns_assembled_label: deliv <= 0 ? 'Guns assembled' : `Guns assembled — ${deliv} delivered to customer`,
    guns_delivered_to_customer: deliv,
    guns_in_store: m.top && m.top._in_store !== undefined ? Math.floor(m.top._in_store) : undefined,
    buildable_now_from_shelf_stock: canMake,
    secured_incl_process_and_on_order: secured, target: m.target,
    assembly_completion_pct: asmPct, lines_needing_sourcing: sourcing,
    gating_line: limiting ? { item_name: limiting.item_name, stock_code: limiting.stock_code,
      in_store: L.inStore ? L.inStore(limiting) : num(limiting.available_qty), needed: num(limiting.need_total),
      holds_up: m.heldUpBy(limiting).slice(0, 6) } : null
  };
}

const MODEL_NOTE = 'Same method as the Matrix Production Progress screen: sets of each assembly are counted recursively from shelf stock, then Holding Store and service-order processes, then open POs. Build time per sub-build is not in the system. Rows the BOM marks as CONTAINER are counted as assemblies, as on the screen.';

function sequenceNote(m) {
  return m.depsError
    ? { build_sequence_rules: 'could not be read: ' + m.depsError }
    : (m.depRows.length === 0
        ? { build_sequence_rules: 'none returned — either none are set up or the bot has no read access to build_dependencies (RLS returns zero rows silently), so downstream "holds up" lists are empty' }
        : { build_sequence_rules: m.depRows.length });
}

// 24-12-2026 (b): the head every RLL contract answer starts with — which
// contract, its target, its end date, its status. daysKey keeps each tool's
// own name for the days figure.
function rllHead(c, m, daysKey = 'days_remaining') {
  return { project: c.name, contract: c.contract, target: m ? m.target : c.target, deadline: c.deadline,
    [daysKey]: c.deadline ? daysUntil(c.deadline) : undefined };
}
const modelGaps = m => (m && m.gaps && m.gaps.length) ? [...m.gaps] : undefined;

async function get_sub_builds_completed(projectArg) {
  const c = await rllProject(projectArg);
  if (c.error) return c;
  const m = await loadProgressModel(c);
  if (m.error) return m;
  const all = assemblyList(m);
  const slim = x => ({ item_name: x.item_name, stock_code: x.stock_code, feeds: x.feeds, needed: x.needed,
    in_stock: x.in_stock, built: x.built, pct_built: x.pct_built, can_still_build_from_shelf: x.buildable_now_from_stock || undefined,
    in_process: x.in_holding_or_service_process || undefined, on_order_sets: x.on_order_sets || undefined });
  const complete = all.filter(x => x.state === 'COMPLETE');
  const partial  = all.filter(x => x.state === 'PARTLY BUILT').sort((x, y) => y.pct_built - x.pct_built);
  const notStarted = all.filter(x => x.state === 'NOT STARTED');
  return {
    ...rllHead(c, m),
    sub_assemblies: all.length, completed: complete.length, partly_built: partial.length, not_started: notStarted.length,
    completed_list: complete.map(slim),
    partly_built_list: partial.slice(0, 40).map(slim),
    not_started_list: notStarted.slice(0, 40).map(slim),
    guns_view: screenSummary(m),
    ...sequenceNote(m),
    gaps: modelGaps(m),
    note: 'COMPLETE = built covers the quantity needed; built = the assembly\'s own stock on the shelf (after WO/service-order commitments) + what is already built into the assemblies above it, up to the finished and delivered guns + what is still out on an open Work Order (in_stock is the shelf stock alone). ' + MODEL_NOTE
  };
}

async function get_sub_builds_hampering(projectArg) {
  const c = await rllProject(projectArg);
  if (c.error) return c;
  const m = await loadProgressModel(c);
  if (m.error) return m;
  const hampered = [];
  for (const rec of assemblyList(m)) {
    if (rec.state === 'COMPLETE') continue;
    const { blockers, processes } = blockersFor(m, rec);
    if (blockers.length === 0 && rec.no_cover_anywhere === 0) continue;
    hampered.push({ rec, blockers, processes });
  }
  hampered.sort((x, y) => (y.rec.needed - y.rec.built) - (x.rec.needed - x.rec.built));
  const byState = {};
  for (const h of hampered) for (const b of h.blockers) byState[b.state] = (byState[b.state] || 0) + 1;
  return {
    ...rllHead(c, m),
    hampered_sub_builds: hampered.length,
    blocking_items_by_type: byState,
    sub_builds: hampered.slice(0, 30).map(h => ({
      item_name: h.rec.item_name, stock_code: h.rec.stock_code, feeds: h.rec.feeds,
      built: h.rec.built, needed: h.rec.needed, pct_built: h.rec.pct_built,
      sets_with_no_cover_anywhere: h.rec.no_cover_anywhere,
      blocked_by: h.blockers.slice().sort((p, q) => (SUB_STATE_RANK[p.state] || 9) - (SUB_STATE_RANK[q.state] || 9)).slice(0, 8),
      also_waiting_on_process: h.processes.length ? h.processes.slice(0, 5) : undefined,
      feeder_assemblies_still_behind: feedersBehind(m, h.rec).slice(0, 4)
    })),
    ...sequenceNote(m),
    gaps: modelGaps(m),
    note: 'Parts that only need a Holding Store or service-order process to finish are listed as waiting_on_process (chase the process, not a PO). feeder_assemblies_still_behind comes from the Build Sequence rules — information for chasing, never a block. ' + MODEL_NOTE
  };
}

async function get_sub_build_priorities(projectArg) {
  const c = await rllProject(projectArg);
  if (c.error) return c;
  const m = await loadProgressModel(c);
  if (m.error) return m;
  const items = [];
  for (const rec of assemblyList(m)) {
    if (rec.state === 'COMPLETE') continue;
    const { blockers, processes } = blockersFor(m, rec);
    const held = m.heldUpBy(rec._row);
    items.push({ rec, blockers, processes, holdsUp: held.filter(n => n !== rec.item_name),
      worst: blockers.length ? Math.min(...blockers.map(b => SUB_STATE_RANK[b.state] || 9)) : 99,
      toMake: rec._need - rec.built });
  }
  const order = (x, y) => x.worst - y.worst || y.holdsUp.length - x.holdsUp.length || y.toMake - x.toMake;
  const unblock = items.filter(x => x.worst <= 2).sort(order);
  const chase   = items.filter(x => x.worst >= 3 && x.worst <= 5).sort(order);
  const waiting = items.filter(x => x.worst === 6).sort(order);
  const startNow = items.filter(x => x.blockers.length === 0 && x.rec.buildable_now_from_stock > 0)
    .sort((x, y) => y.holdsUp.length - x.holdsUp.length || y.rec.buildable_now_from_stock - x.rec.buildable_now_from_stock);
  const processOnly = items.filter(x => x.blockers.length === 0 && x.rec.buildable_now_from_stock === 0 && x.processes.length > 0);

  const fmt = x => ({ item_name: x.rec.item_name, stock_code: x.rec.stock_code, feeds: x.rec.feeds,
    built: x.rec.built, needed: x.rec.needed, pct_built: x.rec.pct_built,
    holds_up: x.holdsUp.length ? x.holdsUp.slice(0, 5) : undefined,
    blocked_by: x.blockers.slice().sort((p, q) => (SUB_STATE_RANK[p.state] || 9) - (SUB_STATE_RANK[q.state] || 9)).slice(0, 5),
    waiting_on_process: x.processes.length ? x.processes.slice(0, 3) : undefined });

  return {
    ...rllHead(c, m),
    gating_view: screenSummary(m),
    priority_1_unblock_now_parts_not_or_partly_ordered: { count: unblock.length, sub_builds: unblock.slice(0, 20).map(fmt) },
    priority_2_chase_supplier_dates_or_short_sub_assemblies: { count: chase.length, sub_builds: chase.slice(0, 20).map(fmt) },
    priority_3_on_order_within_date: { count: waiting.length, sub_builds: waiting.slice(0, 15).map(fmt) },
    priority_4_start_now_all_parts_in_stock: { count: startNow.length,
      sub_builds: startNow.slice(0, 25).map(x => ({ ...fmt(x), can_build_now_sets: x.rec.buildable_now_from_stock })) },
    chase_the_process_only: { count: processOnly.length, sub_builds: processOnly.slice(0, 15).map(fmt) },
    ...sequenceNote(m),
    gaps: modelGaps(m),
    method: 'Ranked: (1) any part not ordered or partly ordered, (2) late/undated deliveries or a short sub-assembly, (3) deliveries on order within date, (4) sub-builds with every part in stock — start these now to use floor time. Within a tier, sub-builds that hold up the most other assemblies (per the Build Sequence rules and BOM parent) come first, then larger quantities still to make.',
    note: 'Build time per sub-build is not in the system, so ranking cannot weigh how long each takes. A missing lead time or date is never estimated. ' + MODEL_NOTE
  };
}

// QUESTION 4: guns assembled (from Production Progress / stock), THEN the
// Blue Card serial register for allocation — never the other way round.
async function get_rll_units_built(projectArg) {
  const c = await rllProject(projectArg);
  if (c.error) return c;
  // 24-12-2026 (fourth pass, T1): the serial register does not depend on the
  // model, so it is read side by side with it (its read notes still follow
  // the model's, as before)
  const regNotes = [];
  const regP = _readNotes.run(regNotes, () => readBlueCardRegister());
  Promise.resolve(regP).catch(() => {});
  const m = await loadProgressModel(c);
  const stockView = m.error ? { error: m.error } : screenSummary(m);
  const register = await regP;
  for (const n of regNotes) noteRead(n);
  return {
    ...rllHead(c, m.error ? null : m, 'days_to_deadline'),
    step_1_assembled_per_production_progress: stockView,
    step_2_serials_per_blue_card_register: register,
    gaps: modelGaps(m),
    note: 'Step 1 is the finished-gun position on the Production Progress screen for the Matrix contract named above: the top assembly\'s own store stock PLUS the guns already delivered to the customer on that contract (final dispatches, not reversed). Step 2 is the Blue Card serial register — counts by status per Blue Card contract name (the tablet\'s own names, not matched to the Matrix contract); test builds on the tablets show as in progress, so a tiny count there may be test data.'
  };
}

async function get_project_progress(projectArg) {
  const c = await rllProject(projectArg);
  if (c.error) return c;
  // 24-12-2026 (third pass, F5): the contract's lines come from the one
  // model, and "gap" (nothing in store, in process or on order) is the
  // ladder's needs-sourcing figure — the same lines and quantities as the
  // to-source list of get_build_progress. ready / wip / on order are still
  // the view's own shelf bands (see the note in the result).
  const m = await loadProgressModel(c);
  if (m.error) return m;
  const rows = m.rows;
  const gapOf = r => { const lo = m.ladder.orderOf.get(r); return lo ? Math.floor(lo.src) : 0; };

  const colsFound = Object.keys(rows[0]);
  const idKeys = ['item_name', 'stock_code', 'storeroom', 'supplier_earliest_eta'];
  const bands = ['need_total', 'band_ready', 'band_wip', 'band_on_order', 'band_gap'];
  const missing = bands.filter(k => !(k in rows[0]));
  if (missing.length) {
    return { error: `Progress view is missing expected columns: ${missing.join(', ')}`, columns_found: colsFound };
  }

  const lines = rows.filter(r => num(r.need_total) > 0);
  const fullyReady = lines.filter(r => num(r.band_ready) >= num(r.need_total)).length;
  const withGap    = lines.filter(r => gapOf(r) > 0);
  const withWip    = lines.filter(r => num(r.band_wip) > 0);
  const onOrder    = lines.filter(r => num(r.band_on_order) > 0);
  const pctReadyAvg = lines.length
    ? r2(lines.reduce((s, r) => s + Math.min(1, num(r.band_ready) / num(r.need_total)), 0) / lines.length * 100)
    : null;
  const pctSecuredAvg = lines.length
    ? r2(lines.reduce((s, r) =>
        s + Math.min(1, (num(r.band_ready) + num(r.band_wip) + num(r.band_on_order)) / num(r.need_total)), 0)
        / lines.length * 100)
    : null;

  const worst = withGap
    .sort((a, b) => gapOf(b) - gapOf(a))
    .slice(0, 40)
    .map(r => ({ ...pick(r, idKeys), need_total: num(r.need_total), ready: num(r.band_ready),
                 wip: num(r.band_wip), on_order: num(r.band_on_order), gap: gapOf(r),
                 eta_overdue: r.eta_overdue ?? undefined }));

  return {
    project: c.name,
    contract: c.contract,
    target_qty: c.target,
    deadline: c.deadline,
    days_to_deadline: c.deadline ? daysUntil(c.deadline) : undefined,
    bom_lines_checked: lines.length,
    lines_fully_ready: fullyReady,
    lines_with_gap_not_ordered: withGap.length,
    lines_with_holding_wip: withWip.length,
    lines_with_open_orders: onOrder.length,
    average_line_pct_ready: pctReadyAvg,
    average_line_pct_secured_incl_wip_and_on_order: pctSecuredAvg,
    eta_overdue_lines: lines.filter(r => r.eta_overdue === true).length,
    largest_gaps: worst,
    gaps: modelGaps(m),
    note: 'gap = what must still be sourced, after what is already built into assemblies, finished and delivered guns and open Work Orders is taken off the need (same figure as the Production Progress to-source list). ready / wip / on_order and the two averages are the shelf position only: they do NOT count parts already built into assemblies or delivered guns, so on a contract that is far advanced or finished they read low while gap is 0. This is MATERIAL COVERAGE per BOM line (ready / in Holding Store process / on order / gap), not a % complete of finished guns. Build time per sub-build is not held in the system. Lines unlinked in the BOM tree are invisible here.'
  };
}

async function get_rll_deadline_risk(qtyArg, showAll, projectArg) {
  // 24-12-2026 (b): contract, target and end date from Matrix
  const c = await rllProject(projectArg, { needTarget: !qtyArg });
  if (c.error) return c;
  const [readiness, crossStoreMap, lt] = await Promise.all([
    loadRllReadiness(),
    getCrossStoreMap(),
    loadLeadTimes()
  ]);
  const qty = qtyArg || c.target;
  const qtyBasis = qtyArg
    ? 'qty supplied by caller'
    : `full project target of ${qty}; the Blue Card gun register is not used. If finished guns have already left stock, shortages for those units may be overstated.`;

  if (readiness.error) return { error: readiness.error };
  const allRows = readiness.data;

  const ltData = lt.data;
  const leadMap = {};
  for (const l of (ltData || [])) if (l.stock_code) leadMap[l.stock_code] = l;

  // null when Matrix holds no end date for the contract: then nothing below
  // is judged against a deadline
  const daysLeft = rllDaysLeft(c);
  const needs = computeNeeds(allRows, qty, 'need_for_1_rll');

  const notOrdered = [], partlyOrdered = [], onOrderRisk = [], wipToChase = [];

  for (const { row: r, need } of needs) {
    if (need <= 0) continue;
    const avail = num(r.available_qty), hold = num(r.holding_qty), oo = num(r.on_order_qty);
    const gapAfterStockAndWip = Math.max(0, need - avail - hold);
    const base = { item_name: r.item_name, stock_code: r.stock_code, storeroom: r.storeroom, needed: need };
    if (r.used_in) base.used_in = r.used_in;

    // Process-stuck: Holding Store WIP is what bridges the gap
    if (hold > 0 && need - avail > 0) {
      wipToChase.push({ ...base, available: avail, in_holding_process: hold,
        action: 'Chase the process step (machining/anodize/external service) — no new PO' });
    }

    if (gapAfterStockAndWip <= 0) continue;
    const eta = r.supplier_earliest_eta ? String(r.supplier_earliest_eta).slice(0, 10) : null;
    const lt  = leadMap[r.stock_code] || leadMap[(r.stock_code || '').split('_')[0]];
    const cross = crossStoreMap[(r.stock_code || '').split('_')[0]] || 0;
    const uncovered = Math.max(0, gapAfterStockAndWip - oo);

    if (oo === 0) {
      notOrdered.push({ ...base, available: avail, short_by: gapAfterStockAndWip,
        lead_days: lt ? lt.lead_days : null,
        lead_time_supplier: lt ? lt.supplier : null,
        cannot_meet_deadline_if_ordered_today: lt && lt.lead_days != null && daysLeft !== null ? lt.lead_days > daysLeft : undefined,
        lead_time_missing: lt ? undefined : true,
        other_store_stock: cross || undefined });
    } else if (uncovered > 0) {
      partlyOrdered.push({ ...base, available: avail, on_order: oo, still_to_order: uncovered,
        supplier_eta: eta, eta_after_deadline: eta && c.deadline ? eta > c.deadline : undefined,
        other_store_stock: cross || undefined });
    } else {
      // Fully covered by the order, but is the date safe?
      let risk = null;
      if (!eta) risk = 'NO COMMITTED DATE';
      else if (c.deadline && eta > c.deadline) risk = 'ETA AFTER DEADLINE';
      else if (daysUntil(eta) < 0) risk = 'ETA ALREADY PASSED — LATE';
      else if (daysLeft !== null && daysLeft - daysUntil(eta) < 14) risk = 'TIGHT — less than 14 days before the deadline';
      if (risk) onOrderRisk.push({ ...base, available: avail, on_order: oo, supplier_eta: eta, risk });
    }
  }

  const byGap = (a, b) => (b.short_by || b.still_to_order || 0) - (a.short_by || a.still_to_order || 0);
  const byLead = (a, b) => (b.lead_days ?? -1) - (a.lead_days ?? -1);
  // Every list reports shown/total so the bot can say when it is partial.
  const cap = showAll ? 60 : null;
  const part = (list, dflt) => { const n = cap || dflt; return { shown: Math.min(list.length, n), total: list.length, rows: list.slice(0, n) }; };

  return {
    project: c.name,
    contract: c.contract,
    deadline: c.deadline,
    days_remaining: daysLeft === null ? undefined : daysLeft,
    quantity_planned_for: qty,
    quantity_basis: qtyBasis,
    summary: {
      not_ordered_parts: notOrdered.length,
      partly_ordered_parts: partlyOrdered.length,
      on_order_but_date_risk: onOrderRisk.length,
      parts_in_holding_processes: wipToChase.length,
      not_ordered_with_no_lead_time_on_file: notOrdered.filter(x => x.lead_time_missing).length,
    },
    not_ordered: part(notOrdered.sort(byLead), 25),
    partly_ordered: part(partlyOrdered.sort(byGap), 20),
    on_order_date_risk: part(onOrderRisk, 20),
    holding_store_processes_to_chase: part(wipToChase, 20),
    notes: [
      'Lead times come from part_lead_times, which is only partly filled (GRN40 entries by Lodewikus). A missing lead time is shown as lead_time_missing, never estimated.',
      'Parts fully covered by other product stores (other_store_stock) need a management transfer, not a PO.',
      'Raw material is not included. Seven RLL BOM parts that are unlinked in the BOM tree are invisible here.',
      'Part needs are the RLL BOM x the quantity planned for, against stock as it is NOW (RLL Build Readiness) — that view is not kept per contract.',
      c.deadline ? null : NO_END_DATE_NOTE,
    ].filter(Boolean)
  };
}

// 24-12-2026 (third pass, F2): the project of a work-order question, looked
// up in the projects table (ANY product): exact name first, then a name that
// contains it; case does not matter. Always returns a contract block.
async function projectBlock(given) {
  const res = await cached('all_projects', 45000, () => fetchAll('projects',
    'id, project_name, product, status, target_qty, start_date, end_date', { order: 'id' }));
  if (res.error) return { block: { name: given, in_matrix_projects: null,
    note: `The projects table could not be read (${res.error}) — the contract's target, dates and status are not shown.` } };
  const nm = x => String(x.project_name || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const q = String(given || '').trim().toLowerCase().replace(/\s+/g, ' ');
  let hit = res.data.filter(x => nm(x) === q);
  if (!hit.length) hit = res.data.filter(x => nm(x).includes(q));
  if (!hit.length) return { block: { name: given, in_matrix_projects: false,
    note: `"${given}" is not a project name in the Matrix projects table — no target, dates or status can be shown for it. The work orders below are those whose customer is exactly "${given}".` } };
  // 24-12-2026 (fourth pass, S1): several fit is not "not found"
  if (hit.length > 1) return { block: { name: given, several_matrix_projects_fit: hit.map(x => x.project_name),
    note: `More than one Matrix project fits "${given}" (${hit.map(x => x.project_name).join(', ')}) — say which one. The work orders below are those whose customer is exactly "${given}".` } };
  const p = hit[0];
  const day = v => v ? String(v).slice(0, 10) : null;
  const block = { name: p.project_name, product: p.product || null, status: p.status || null,
    target_qty: num(p.target_qty) > 0 ? num(p.target_qty) : null, start_date: day(p.start_date), end_date: day(p.end_date),
    chosen: 'named in the question' };
  if (isCompletedStatus(p.status)) block.history_note = 'This contract is marked Completed in Matrix — these figures are HISTORY for a finished contract, not work in progress.';
  return { block, name: p.project_name };
}

async function get_open_work_orders(projectName, projectAlso) {
  // 24-12-2026 (third pass, F2): "project" means the same as "project_name"
  const a = String(projectName || '').trim(), b = String(projectAlso || '').trim();
  if (a && b && a.toLowerCase() !== b.toLowerCase())
    return { error: `Two different projects were given (project_name "${a}" and project "${b}") — give one.` };
  // 24-12-2026 (b): no name given = the RLL contract in production (Matrix)
  let project = a || b, contract;
  // 24-12-2026 (fourth pass, S1): just "RLL" names no contract — as in the RLL tools
  if (project.toLowerCase() === 'rll') project = '';
  if (!project) {
    const c = await rllProject();
    if (c.error) return c;
    project = c.name; contract = c.contract;
  } else {
    const pb = await projectBlock(project);
    contract = pb.block;
    if (pb.name) project = pb.name;          // the project's exact name in Matrix
  }
  const closedRe = /^(complete|completed|closed|cancelled|canceled)$/i;

  const out = { project, contract };

  // 24-12-2026 (c): read in pages, in id order (was the first 1000 in no order)
  const wo = await fetchAll('work_orders', '*', { order: 'id', mod: q => q.eq('customer', project) });
  if (wo.error) {
    out.work_orders = { error: `Could not read work_orders: ${wo.error}` };
  } else {
    const rows = wo.data || [];
    const statusKey = rows[0] && ['status', 'wo_status'].find(k => k in rows[0]);
    const open = statusKey ? rows.filter(r => !closedRe.test(String(r[statusKey] || '').trim())) : rows;
    out.work_orders = {
      total_rows: rows.length,
      open_count: open.length,
      status_column: statusKey || 'none found — all rows returned',
      rows: open.slice(0, 60).map(r => {
        const o = {};
        for (const [k, v] of Object.entries(r)) {
          if (v !== null && v !== '' && !/(^id$|_at$|created|updated)/i.test(k)) o[k] = typeof v === 'string' ? v.slice(0, 80) : v;
        }
        return o;
      }),
      note: rows.length === 0
        ? 'No rows returned. Either there are no work orders for this project, or the bot has no read access to work_orders (RLS returns zero rows silently).'
        : '"Partially Complete" means parts are fully issued but assembly work is still outstanding.'
    };
  }

  const so = await fetchAll('service_orders', '*', { order: 'id' });
  if (so.error) {
    out.service_orders = { error: `Could not read service_orders: ${so.error}` };
  } else {
    const rows = so.data || [];
    const statusKey = rows[0] && ['status', 'so_status'].find(k => k in rows[0]);
    const open = statusKey ? rows.filter(r => !closedRe.test(String(r[statusKey] || '').trim())) : rows;
    out.service_orders = {
      total_rows: rows.length,
      open_count: open.length,
      status_column: statusKey || 'none found — all rows returned',
      rows: open.slice(0, 60).map(r => {
        const o = {};
        for (const [k, v] of Object.entries(r)) {
          if (v !== null && v !== '' && !/(^id$|_at$|created|updated)/i.test(k)) o[k] = typeof v === 'string' ? v.slice(0, 80) : v;
        }
        return o;
      }),
      note: 'Service orders are not filtered by project (no project link confirmed) — all open ones are shown.'
    };
  }
  return out;
}

// ── Finance / PO tools ───────────────────────────────────────────────────────

const PAYABLES_COLS =
  'po_base, supplier, project, po_type, line_count, open_lines, next_committed_date, '
  + 'received_excl, outstanding_excl, committed_excl, finance_paid_excl, finance_pending, '
  + 'recon_outcome, has_finance_record, received_not_paid_excl, paid_not_received_excl, '
  + 'ordered_not_received_excl';

async function loadPayables(projectName) {
  const res = await fetchAll('v_po_payables', PAYABLES_COLS, {
    order: 'po_base',
    mod: projectName ? q => q.ilike('project', projectName) : null
  });
  return res;
}

async function get_open_po_value() {
  const pay = await loadPayables();
  if (pay.error) return { error: pay.error };
  const rows = pay.data;

  const sum = f => rows.reduce((s, r) => s + num(r[f]), 0);
  const committed = sum('committed_excl');
  const paid      = sum('finance_paid_excl');
  const pending   = sum('finance_pending');
  // per-PO still owed: an overpaid PO must not offset another PO's debt
  const stillOwed = rows.reduce((s, r) => s + Math.max(0, num(r.committed_excl) - num(r.finance_paid_excl)), 0);
  const overpaid  = rows.reduce((s, r) => s + Math.max(0, num(r.finance_paid_excl) - num(r.committed_excl)), 0);

  // Finance payments that match no Matrix PO — reported, never subtracted
  const rec = await fetchAll('v_finance_po_reconciliation', 'po_base, finance_net_paid_excl, outcome',
    { order: 'po_base', mod: q => q.eq('outcome', 'UNKNOWN PO') });

  return {
    basis: 'Aggregated per PO base, Matrix POs only. Committed = greater of ordered and received. Finance paid = payments matched to those POs.',
    pms_pos_counted: rows.length,
    gross_committed: vat3(committed),
    already_paid_per_finance: vat3(paid),
    scheduled_pending_not_yet_paid: vat3(pending),
    net_still_owed: vat3(stillOwed),
    overpaid_pos_value: vat3(overpaid),
    finance_payments_not_matched_to_a_pms_po: rec.error
      ? { error: rec.error }
      : { count: rec.data.length, ...vat3(rec.data.reduce((s, r) => s + num(r.finance_net_paid_excl), 0)),
          note: 'UNKNOWN PO — legacy, unrelated, or a mapping error. EXCLUDED from the figures above; needs review.' },
    caveat: 'Payments made before the Finance sync started are not in the system, so older fully-delivered POs without a Finance record can make net_still_owed look higher than reality.',
    vat_note: 'Matrix figures exclude 15% VAT; payment planning must use incl_vat_zar.'
  };
}

async function get_payables_summary(projectName) {
  const pay = await loadPayables(projectName);
  if (pay.error) return { error: pay.error };
  const rows = pay.data;
  if (rows.length === 0) {
    return { error: projectName
      ? `No POs found for project "${projectName}". Use list_projects for valid names.`
      : 'No PO data returned.' };
  }

  const sum = (arr, f) => arr.reduce((s, r) => s + num(r[f]), 0);
  const rnp = rows.filter(r => num(r.received_not_paid_excl) > 1);
  const pnr = rows.filter(r => num(r.paid_not_received_excl) > 1);
  const onr = rows.filter(r => num(r.ordered_not_received_excl) > 1);

  const topPOs = (arr, f) => arr
    .sort((a, b) => num(b[f]) - num(a[f])).slice(0, 15)
    .map(r => ({ po_base: r.po_base, supplier: r.supplier, project: r.project,
      excl_vat_zar: r2(num(r[f])), incl_vat_zar: r2(num(r[f]) * (1 + VAT_RATE)),
      has_finance_record: r.has_finance_record, recon_outcome: r.recon_outcome || undefined }));

  const bySupplier = (arr, f) => {
    const m = {};
    for (const r of arr) {
      const k = r.supplier || 'Unknown supplier';
      if (!m[k]) m[k] = { supplier: k, po_count: 0, excl_vat_zar: 0 };
      m[k].po_count++; m[k].excl_vat_zar += num(r[f]);
    }
    return Object.values(m).sort((a, b) => b.excl_vat_zar - a.excl_vat_zar).slice(0, 12)
      .map(s => ({ ...s, excl_vat_zar: r2(s.excl_vat_zar), incl_vat_zar: r2(s.excl_vat_zar * (1 + VAT_RATE)) }));
  };

  const noFin = rnp.filter(r => !r.has_finance_record);

  return {
    project_filter: projectName || 'all projects',
    pos_counted: rows.length,
    basis: 'Per PO base, Matrix POs only, all values excl. 15% VAT unless shown. Receipt dates are not in this view, so received-not-paid cannot be aged; default term is 30 days after delivery.',
    received_not_paid: {
      po_count: rnp.length, ...vat3(sum(rnp, 'received_not_paid_excl')),
      of_which_no_finance_record_at_all: { po_count: noFin.length, ...vat3(sum(noFin, 'received_not_paid_excl')),
        note: 'May have been paid before the Finance sync started — verify with Siva, do not treat as confirmed debt.' },
      scheduled_by_finance_not_yet_paid: vat3(sum(rnp, 'finance_pending')),
      largest_pos: topPOs(rnp, 'received_not_paid_excl'),
      by_supplier: bySupplier(rnp, 'received_not_paid_excl'),
    },
    paid_not_received_prepaid_limbo: {
      po_count: pnr.length, ...vat3(sum(pnr, 'paid_not_received_excl')),
      largest_pos: topPOs(pnr, 'paid_not_received_excl'),
      note: 'Deposits/prepayments are normal; late ones need chasing.'
    },
    ordered_not_received: {
      po_count: onr.length, ...vat3(sum(onr, 'ordered_not_received_excl')),
      largest_pos: topPOs(onr, 'ordered_not_received_excl'),
      by_supplier: bySupplier(onr, 'ordered_not_received_excl'),
    }
  };
}

async function get_prepaid_limbo() {
  const pay = await loadPayables();
  if (pay.error) return { error: pay.error };
  const today = new Date().toISOString().slice(0, 10);
  const rows = pay.data.filter(r => num(r.paid_not_received_excl) > 1)
    .sort((a, b) => num(b.paid_not_received_excl) - num(a.paid_not_received_excl));

  const list = rows.slice(0, 40).map(r => ({
    po_base: r.po_base, supplier: r.supplier, project: r.project,
    paid_excl_vat_zar: r2(num(r.finance_paid_excl)),
    received_excl_vat_zar: r2(num(r.received_excl)),
    prepaid_not_yet_delivered_excl_vat_zar: r2(num(r.paid_not_received_excl)),
    prepaid_incl_vat_zar: r2(num(r.paid_not_received_excl) * (1 + VAT_RATE)),
    open_lines: r.open_lines,
    next_committed_date: r.next_committed_date || null,
    delivery_date_passed: r.next_committed_date ? r.next_committed_date < today : undefined,
    no_committed_date: r.open_lines > 0 && !r.next_committed_date ? true : undefined,
  }));

  const late = rows.filter(r => r.next_committed_date && r.next_committed_date < today);
  return {
    po_count: rows.length,
    total_prepaid_not_received: vat3(rows.reduce((s, r) => s + num(r.paid_not_received_excl), 0)),
    of_which_delivery_date_already_passed: { po_count: late.length,
      ...vat3(late.reduce((s, r) => s + num(r.paid_not_received_excl), 0)) },
    largest: list,
    note: 'Paid per Finance exceeds goods received per Matrix. A deposit before delivery is normal; POs with a passed delivery date are the ones to chase. If paid is well above even the PO commitment, check for a mapping error.'
  };
}

async function get_supplier_spend(supplierName) {
  const pay = await loadPayables();
  if (pay.error) return { error: pay.error };
  let rows = pay.data;
  if (supplierName) {
    const t = supplierName.toLowerCase();
    rows = rows.filter(r => (r.supplier || '').toLowerCase().includes(t));
    if (rows.length === 0) return { error: `No supplier matching "${supplierName}" found on Matrix POs.` };
  }

  const m = {};
  for (const r of rows) {
    const k = r.supplier || 'Unknown supplier';
    if (!m[k]) m[k] = { supplier: k, po_count: 0, committed: 0, received: 0, paid: 0, outstanding: 0, rnp: 0, prepaid: 0 };
    const s = m[k];
    s.po_count++;
    s.committed += num(r.committed_excl); s.received += num(r.received_excl);
    s.paid += num(r.finance_paid_excl);   s.outstanding += num(r.outstanding_excl);
    s.rnp += num(r.received_not_paid_excl); s.prepaid += num(r.paid_not_received_excl);
  }
  const list = Object.values(m).sort((a, b) => b.committed - a.committed).slice(0, supplierName ? 20 : 25)
    .map(s => ({
      supplier: s.supplier, po_count: s.po_count,
      committed: vat3(s.committed), received: vat3(s.received), paid_per_finance: vat3(s.paid),
      ordered_not_received: vat3(s.outstanding),
      received_not_paid: vat3(s.rnp), prepaid_not_received: vat3(s.prepaid),
    }));

  const out = {
    filter: supplierName || 'all suppliers (top by committed value)',
    suppliers: list,
    caveat: 'Matrix POs only, aggregated per PO base. Payments before the Finance sync started and non-Matrix payments are not included.'
  };
  if (supplierName) {
    out.pos = rows.sort((a, b) => num(b.committed_excl) - num(a.committed_excl)).slice(0, 25).map(r => ({
      po_base: r.po_base, project: r.project, committed_excl_zar: r2(num(r.committed_excl)),
      received_excl_zar: r2(num(r.received_excl)), paid_excl_zar: r2(num(r.finance_paid_excl)),
      outstanding_excl_zar: r2(num(r.outstanding_excl)), recon_outcome: r.recon_outcome || undefined,
    }));
  }
  return out;
}

// Ageing of received-but-unpaid goods. Finance pays per PO, so we apply the
// PO's total Finance payments to its deliveries OLDEST FIRST (an assumption,
// stated in the output) and age whatever is left from the receipt date.
// 24-12-2026 (e): each delivery is valued at the unit price of ITS OWN PO line
// (po_deliveries.po_number + line_ref = po_lines.po_number + line_ref). It
// used to take the price of the first po_lines row found for the PO number,
// so a PO with lines at different prices was valued wrong. A reference that
// is not found exactly is looked up with lineFinder — the batch fallback the
// bot already uses (POA31135-R/1-B1/B4 -> POA31135-R/1-B1 -> POA31135-R/1) —
// on a line of the same PO; those deliveries are counted. Only a delivery
// with no line_ref, or whose line_ref is on no line of that PO, still gets
// the PO's first line price — and those deliveries are counted in the result.
async function get_receipt_ageing() {
  // 24-12-2026 (third pass, F1): ONE read path (it used to be read a second
  // time, unordered, after any error): two tries on the 3-second limit, one
  // on any other error — both inside fetchAll.
  const del = await fetchAll('po_deliveries', '*', { order: 'id' });
  if (del.error) return { error: del.error };
  const dRows = del.data;
  if (dRows.length === 0) {
    return { error: 'po_deliveries returned no rows — either empty or the bot has no read access (RLS returns zero rows silently).' };
  }

  // 24-12-2026 (e): the real columns (LIVE, 24 Dec 2026) are po_number,
  // delivery_date, qty_delivered and line_ref — they come first; the other
  // names are only a guard and are never reached on the real table.
  const cols = Object.keys(dRows[0]);
  const poKey   = ['po_number', 'po_ref', 'po_line', 'po'].find(k => cols.includes(k));
  const dateKey = ['delivery_date', 'received_date', 'date_received', 'receipt_date', 'arrival_date', 'created_at'].find(k => cols.includes(k));
  const qtyKey  = ['qty_delivered', 'qty_received', 'qty', 'quantity', 'delivered_qty'].find(k => cols.includes(k));
  const refKey  = cols.includes('line_ref') ? 'line_ref' : null;
  if (!poKey || !dateKey || !qtyKey) {
    return {
      error: 'Could not identify the PO, date and quantity columns in po_deliveries.',
      columns_found: cols,
      detected: { po: poKey || null, date: dateKey || null, qty: qtyKey || null }
    };
  }

  // ordered by po_number, then id: "the PO's first line" is always the same line
  const lines = await fetchAll('po_lines', 'id, po_number, line_ref, unit_price', { mod: q => q.order('po_number').order('id') });
  if (lines.error) return { error: lines.error };
  const price = {};
  const priceByBase = {};
  // 24-12-2026 (third pass, F3): line references are compared trimmed and
  // without regard to capitals; the batch fallback looks only among the lines
  // of the delivery's OWN PO, so a line with the same reference on another PO
  // can never hide it.
  const refNorm = v => String(v || '').trim().toUpperCase();
  const poBase = v => String(v || '').split('/')[0];
  // 24-12-2026 (fourth pass, S2): a reference written exactly the same
  // (capitals included) wins; the comparison without regard to capitals is
  // used only when there is no such line.
  const priceByLine = new Map();          // po_number + line_ref -> that line's unit price
  const lineKey = (po, ref) => `${String(po || '').trim()}|${refNorm(ref)}`;
  const priceByLineExact = new Map();     // the same, reference as written
  const lineKeyExact = (po, ref) => `${String(po || '').trim()}|${String(ref || '').trim()}`;
  const linesOfPo = new Map();            // PO base -> its lines (reference in capitals), for the batch fallback
  const linesOfPoExact = new Map();       // PO base -> its lines (reference as written)
  for (const l of lines.data) {
    if (l.po_number && refNorm(l.line_ref) && !priceByLine.has(lineKey(l.po_number, l.line_ref)))
      priceByLine.set(lineKey(l.po_number, l.line_ref), l.unit_price);
    if (l.po_number && refNorm(l.line_ref) && !priceByLineExact.has(lineKeyExact(l.po_number, l.line_ref)))
      priceByLineExact.set(lineKeyExact(l.po_number, l.line_ref), l.unit_price);
    if (l.po_number && refNorm(l.line_ref)) {
      const b0 = poBase(l.po_number);
      if (!linesOfPo.has(b0)) { linesOfPo.set(b0, []); linesOfPoExact.set(b0, []); }
      linesOfPo.get(b0).push({ line_ref: refNorm(l.line_ref), unit_price: l.unit_price });
      linesOfPoExact.get(b0).push({ line_ref: String(l.line_ref).trim(), unit_price: l.unit_price });
    }
    if (l.po_number && price[l.po_number] === undefined) price[l.po_number] = num(l.unit_price);
    const b = String(l.po_number || '').split('/')[0];
    if (b && priceByBase[b] === undefined) priceByBase[b] = num(l.unit_price);
  }
  const finders = new Map();              // PO base -> lineFinder over that PO's lines (as written, then in capitals)
  const ownPoLine = (base, ref) => {
    if (!linesOfPo.has(base)) return null;
    if (!finders.has(base)) finders.set(base, [lineFinder(linesOfPoExact.get(base)), lineFinder(linesOfPo.get(base))]);
    const [exact, anyCase] = finders.get(base);
    return exact(String(ref || '').trim()) || anyCase(refNorm(ref));
  };

  const pay = await loadPayables();
  if (pay.error) return { error: pay.error };
  const payMap = {};
  for (const r of pay.data) payMap[r.po_base] = r;

  // Group deliveries by PO base
  const byBase = {};
  let unvalued = 0, undated = 0;
  let firstLineNoRef = 0, firstLineRefNotFound = 0, ownLineNoPrice = 0, batchFallback = 0;
  for (const d of dRows) {
    const po = String(d[poKey] || '');
    const base = po.split('/')[0];
    if (!base) continue;
    const qty = num(d[qtyKey]);
    if (qty <= 0) continue;
    // 24-12-2026 (e): its own line's price first
    const ref = refKey ? String(d[refKey] || '').trim() : '';
    let own = ref && priceByLine.has(lineKey(po, ref));
    let unit;
    if (own) {
      const raw = priceByLineExact.has(lineKeyExact(po, ref)) ? priceByLineExact.get(lineKeyExact(po, ref)) : priceByLine.get(lineKey(po, ref));
      if (raw === null || raw === undefined || raw === '') ownLineNoPrice++;
      unit = num(raw);
    } else if (ref && ownPoLine(base, ref)) {
      // batch-suffixed reference -> its base line, among the lines of this PO
      const raw = ownPoLine(base, ref).unit_price;
      if (raw === null || raw === undefined || raw === '') ownLineNoPrice++;
      unit = num(raw); own = true; batchFallback++;
    } else {
      unit = price[po] !== undefined ? price[po] : priceByBase[base];
    }
    if (unit === undefined) { unvalued++; continue; }
    const dt = d[dateKey] ? String(d[dateKey]).slice(0, 10) : null;
    if (!dt) { undated++; continue; }
    if (!own) { if (ref) firstLineRefNotFound++; else firstLineNoRef++; }
    (byBase[base] = byBase[base] || []).push({ date: dt, value: qty * unit });
  }

  const today = new Date().toISOString().slice(0, 10);
  const ageDays = dt => Math.round((new Date(today) - new Date(dt)) / 86400000);

  const buckets = { '0-30 days (not yet due)': 0, '31-60 days': 0, '61-90 days': 0, 'over 90 days': 0 };
  const unpaidPOs = [];
  const bySupplier = {};
  let noFinTotal = 0, noFinCount = 0;

  for (const [base, arr] of Object.entries(byBase)) {
    const meta = payMap[base];
    if (!meta) continue; // not a Matrix PO in the payables view
    arr.sort((a, b) => a.date.localeCompare(b.date));
    let paid = num(meta.finance_paid_excl);
    const open = [];
    for (const x of arr) {
      if (paid >= x.value - 0.01) { paid -= x.value; continue; }
      open.push({ date: x.date, value: x.value - paid });
      paid = 0;
    }
    if (open.length === 0) continue;
    const openTotal = open.reduce((s, x) => s + x.value, 0);

    if (!meta.has_finance_record) { noFinTotal += openTotal; noFinCount++; continue; }

    const oldest = open[0].date;
    let overdue = 0;
    for (const x of open) {
      const a = ageDays(x.date);
      if (a <= 30) buckets['0-30 days (not yet due)'] += x.value;
      else if (a <= 60) buckets['31-60 days'] += x.value;
      else if (a <= 90) buckets['61-90 days'] += x.value;
      else buckets['over 90 days'] += x.value;
      if (a > 30) overdue += x.value;
    }
    unpaidPOs.push({ po_base: base, supplier: meta.supplier, project: meta.project,
      unpaid_received_excl: openTotal, overdue_excl: overdue,
      oldest_receipt: oldest, days_since_oldest_receipt: ageDays(oldest),
      finance_scheduled_pending: num(meta.finance_pending) });
    const k = meta.supplier || 'Unknown supplier';
    if (!bySupplier[k]) bySupplier[k] = { supplier: k, po_count: 0, unpaid: 0, overdue: 0, oldest: oldest };
    bySupplier[k].po_count++; bySupplier[k].unpaid += openTotal; bySupplier[k].overdue += overdue;
    if (oldest < bySupplier[k].oldest) bySupplier[k].oldest = oldest;
  }

  const totUnpaid  = unpaidPOs.reduce((s, r) => s + r.unpaid_received_excl, 0);
  const totOverdue = unpaidPOs.reduce((s, r) => s + r.overdue_excl, 0);

  return {
    basis: 'Each delivery is valued at the unit price of its own PO line (PO number + line reference). Receipt dates from po_deliveries; PO-level Finance payments applied to the OLDEST deliveries first (Finance does not record which delivery a payment covers, so this is an assumption). Term = 30 days after receipt, subject to QC and rejections — QC status is not considered here.',
    columns_used: { po: poKey, date: dateKey, qty: qtyKey, line: refKey },
    received_unpaid_with_finance_record: { po_count: unpaidPOs.length, ...vat3(totUnpaid) },
    past_30_day_term: vat3(totOverdue),
    ageing_buckets: Object.entries(buckets).map(([bucket, v]) => ({ bucket, ...vat3(v) })),
    by_supplier_overdue_first: Object.values(bySupplier).sort((a, b) => b.overdue - a.overdue).slice(0, 15).map(s => ({
      supplier: s.supplier, po_count: s.po_count, oldest_receipt: s.oldest,
      unpaid: vat3(s.unpaid), past_term: vat3(s.overdue) })),
    oldest_unpaid_pos: unpaidPOs.sort((a, b) => b.days_since_oldest_receipt - a.days_since_oldest_receipt).slice(0, 15).map(r => ({
      po_base: r.po_base, supplier: r.supplier, project: r.project, oldest_receipt: r.oldest_receipt,
      days_since_oldest_receipt: r.days_since_oldest_receipt, unpaid_excl_vat_zar: r2(r.unpaid_received_excl),
      unpaid_incl_vat_zar: r2(r.unpaid_received_excl * (1 + VAT_RATE)),
      past_term_excl_vat_zar: r2(r.overdue_excl), finance_scheduled_pending_zar: r2(r.finance_scheduled_pending) })),
    no_finance_record_at_all: { po_count: noFinCount, ...vat3(noFinTotal),
      note: 'Received but Finance has no record for the PO. May have been paid before the sync started — verify with Siva; not counted above.' },
    data_quality: { deliveries_without_a_price: unvalued, deliveries_without_a_date: undated,
      deliveries_matched_to_their_line_through_the_batch_reference: batchFallback,
      deliveries_valued_at_the_pos_first_line_price: firstLineNoRef + firstLineRefNotFound,
      of_which_no_line_reference_on_the_delivery: firstLineNoRef,
      of_which_line_reference_not_found_on_the_po: firstLineRefNotFound,
      deliveries_on_a_po_line_with_no_price: ownLineNoPrice,
      note: (firstLineNoRef + firstLineRefNotFound) > 0
        ? `${firstLineNoRef + firstLineRefNotFound} delivery(ies) are valued at the PO's first line price — ${firstLineNoRef} have no line reference and ${firstLineRefNotFound} have a line reference that is on no line of their PO. Their value may be wrong where the PO has lines at different prices.`
        : undefined }
  };
}

async function get_payment_schedule(days = 30) {
  const [pay, fc] = await Promise.all([
    loadPayables(),
    fetchAll('v_payment_forecast_lines',
      'po_base, po_number, supplier, project, description, committed_date, expected_pay_date, outstanding_excl',
      { order: 'po_number' })
  ]);
  if (pay.error) return { error: pay.error };
  if (fc.error)  return { error: fc.error };

  // Prepaid deposit reduces what is still to be paid on that PO base
  const factor = {};
  for (const r of pay.data) {
    const out = num(r.outstanding_excl);
    factor[r.po_base] = out > 0 ? Math.max(0, out - num(r.paid_not_received_excl)) / out : 0;
  }

  const today = new Date().toISOString().slice(0, 10);
  const cutoff = new Date(); cutoff.setDate(cutoff.getDate() + days);
  const cutoffStr = cutoff.toISOString().slice(0, 10);

  const late = [], noDate = [], future = [];
  for (const l of fc.data) {
    const f = factor[l.po_base] !== undefined ? factor[l.po_base] : 1;
    const net = num(l.outstanding_excl) * f;
    const item = { ...l, net_excl: net };
    if (!l.committed_date) noDate.push(item);
    else if (l.committed_date < today) late.push(item);
    else future.push(item);
  }
  const tot = arr => arr.reduce((s, r) => s + r.net_excl, 0);

  // Late deliveries by supplier
  const lateBySup = {};
  for (const l of late) {
    const k = l.supplier || 'Unknown supplier';
    if (!lateBySup[k]) lateBySup[k] = { supplier: k, line_count: 0, net_excl: 0, gross_excl: 0, oldest_committed_date: l.committed_date };
    lateBySup[k].line_count++; lateBySup[k].net_excl += l.net_excl; lateBySup[k].gross_excl += num(l.outstanding_excl);
    if (l.committed_date < lateBySup[k].oldest_committed_date) lateBySup[k].oldest_committed_date = l.committed_date;
  }
  const lateList = Object.values(lateBySup).sort((a, b) => b.net_excl - a.net_excl).map(s => ({
    supplier: s.supplier, line_count: s.line_count, oldest_committed_date: s.oldest_committed_date,
    days_late_oldest: -daysUntil(s.oldest_committed_date),
    outstanding_order_value_excl_vat_zar: r2(s.gross_excl),
    net_after_prepaid: vat3(s.net_excl)
  }));

  // Forecast by month (delivery + 30 days)
  const byMonth = {};
  for (const l of future) {
    const k = String(l.expected_pay_date).slice(0, 7);
    byMonth[k] = (byMonth[k] || 0) + l.net_excl;
  }
  const monthList = Object.keys(byMonth).sort().map(k => ({ month: k, ...vat3(byMonth[k]) }));
  const nearTerm = future.filter(l => l.expected_pay_date <= cutoffStr);

  const rnp = pay.data.filter(r => num(r.received_not_paid_excl) > 1);

  return {
    basis: `FORECAST. Payment date = committed delivery date + ${DEFAULT_PAY_DAYS} days (default term, subject to QC and rejections). Net of any prepaid deposit on the PO.`,
    received_not_paid_now: {
      po_count: rnp.length, ...vat3(rnp.reduce((s, r) => s + num(r.received_not_paid_excl), 0)),
      already_scheduled_by_finance: vat3(rnp.reduce((s, r) => s + num(r.finance_pending), 0)),
      note: 'Goods already received per Matrix but not covered by Finance payments. Receipt dates are not available here, so these cannot be dated — Finance decides timing. Some may have been paid before the Finance sync started.'
    },
    near_term_window: { days, up_to: cutoffStr, line_count: nearTerm.length, ...vat3(tot(nearTerm)) },
    forecast_by_month_future_deliveries: monthList,
    late_deliveries_payment_date_unknown: {
      line_count: late.length, ...vat3(tot(late)), by_supplier: lateList,
      note: 'Committed delivery date has passed and the goods are not received. Payment falls 30 days after ACTUAL delivery, so it cannot be forecast until the supplier gives a new date. Chase these suppliers.'
    },
    no_committed_date: { line_count: noDate.length, ...vat3(tot(noDate)),
      note: 'Open lines with no committed date — cannot be placed on the forecast.' },
    vat_note: 'Matrix values exclude 15% VAT; payment planning must use incl_vat_zar.'
  };
}

async function get_po_reconciliation_summary() {
  const res = await fetchAll('v_finance_po_reconciliation',
    'po_base, outcome, finance_net_paid_excl, finance_pending, difference', { order: 'po_base' });
  if (res.error) return { error: res.error };
  const data = res.data;

  const byOutcome = {};
  for (const r of data) {
    const key = r.outcome || 'UNKNOWN';
    if (!byOutcome[key]) byOutcome[key] = { outcome: key, count: 0, total_paid_excl_zar: 0, total_pending_zar: 0, total_difference_zar: 0 };
    byOutcome[key].count++;
    byOutcome[key].total_paid_excl_zar += r.finance_net_paid_excl || 0;
    byOutcome[key].total_pending_zar   += r.finance_pending || 0;
    byOutcome[key].total_difference_zar += r.difference || 0;
  }

  return {
    total_pos: data.length,
    by_outcome: Object.values(byOutcome).sort((a,b) => b.count - a.count),
  };
}

async function get_po_reconciliation_issues(outcome_filter) {
  // 24-12-2026 (c): read in pages, ordered by po_base (the view has no id) —
  // it was the first 1000 rows in no order. At most 1000 issues are listed;
  // count is the full number and the result says when the list is shorter.
  const { data, error } = await fetchAll('v_finance_po_reconciliation',
    'po_base, pms_po_number, mapped_supplier, finance_net_paid_excl, '
          + 'finance_pending, difference, credit_notes, finance_documents, outcome',
    { order: 'po_base', mod: q => outcome_filter ? q.eq('outcome', outcome_filter) : q.neq('outcome', 'MATCHED') });
  if (error) return { error };
  const listCap = 1000;

  return {
    filter: outcome_filter || 'all non-MATCHED',
    count: data.length,
    shown: data.length > listCap ? listCap : undefined,
    gaps: data.length > listCap ? [`Only the first ${listCap} of ${data.length} issues are listed (in PO order).`] : undefined,
    issues: data.slice(0, listCap).map(r => ({
      po_base:        r.po_base,
      pms_po_number:  r.pms_po_number,
      supplier:       r.mapped_supplier,
      paid_excl_vat_zar: r.finance_net_paid_excl,
      pending_zar:    r.finance_pending,
      difference_zar: r.difference,
      credit_notes:   r.credit_notes,
      finance_documents: r.finance_documents,
      outcome:        r.outcome,
    }))
  };
}

async function list_projects() {
  // 24-12-2026 (c): read in pages, in id order
  const { data, error } = await fetchAll('projects',
    'project_name, product, status, budget, start_date, end_date, manager', { order: 'id' });
  if (error) return { error };
  return { projects: data };
}

async function get_project_financial_summary(project_name) {
  if (!project_name) return { error: 'project_name is required' };

  const { data: proj, error: projErr } = await supabase
    .from('projects')
    .select('project_name, product, status, budget, start_date, end_date, manager')
    .eq('project_name', project_name)
    .maybeSingle();
  if (projErr) return { error: `Query failed: ${projErr.message}` };
  if (!proj) return { error: `No project found named "${project_name}". Use list_projects to see valid names.` };

  const lr = await fetchAll('v_po_line_commitment',
    'product, ordered_value, received_value, committed_value, over_receipt_value, is_over_receipt, is_cancelled',
    { mod: q => q.eq('project', project_name) });
  if (lr.error) return { error: lr.error };

  const active = (lr.data || []).filter(r => !r.is_cancelled);
  const sum = (arr, f) => arr.reduce((s,r) => s+(r[f]||0), 0);

  const totalOrdered    = sum(active, 'ordered_value');
  const totalReceived   = sum(active, 'received_value');
  const totalCommitted  = sum(active, 'committed_value');
  const totalOverReceipt = sum(active, 'over_receipt_value');
  const overReceiptLines = active.filter(r => r.is_over_receipt).length;

  const budget = proj.budget || 0;
  const remaining = budget - totalCommitted;
  const pctConsumed = budget > 0 ? (totalCommitted / budget) * 100 : null;

  const byProduct = {};
  for (const r of active) {
    const p = r.product || 'Unspecified';
    if (!byProduct[p]) byProduct[p] = { product: p, ordered_value: 0, received_value: 0, committed_value: 0 };
    byProduct[p].ordered_value   += r.ordered_value || 0;
    byProduct[p].received_value  += r.received_value || 0;
    byProduct[p].committed_value += r.committed_value || 0;
  }

  return {
    project_name: proj.project_name,
    status: proj.status,
    manager: proj.manager,
    budget_zar: budget,
    total_ordered_excl_vat_zar:   totalOrdered,
    total_received_excl_vat_zar:  totalReceived,
    total_committed_excl_vat_zar: totalCommitted,
    remaining_budget_zar: remaining,
    percent_budget_consumed: pctConsumed !== null ? Math.round(pctConsumed * 10) / 10 : null,
    over_receipt: overReceiptLines > 0
      ? { line_count: overReceiptLines, total_value_zar: totalOverReceipt,
          note: 'Received more stock than originally ordered on these lines — already included in total_committed, not an error.' }
      : null,
    breakdown_by_product: Object.values(byProduct),
    caveats: budget === 0
      ? ['This project has no budget captured in Matrix — remaining budget and % consumed cannot be calculated.']
      : []
  };
}


// ── Generic read-only data access (whitelisted sources only) ────────────────

const DATA_SOURCES = {
  // Build / stock
  v_rll_build_readiness:   'RLL BOM readiness per line: stock, WO/service-order committed, holding (process) qty, on order, supplier ETA',
  v_grn40_build_readiness: 'GRN40 BOM readiness per line (same shape as the RLL one)',
  v_rll_build_progress:    'Production Progress per BOM line for a project (project_name): ready / process / on order / gap bands',
  v_rll_build_effective:   'Production Progress lines with parent-buffer correction: effective_need, needs_sourcing, ETAs',
  build_dependencies:      'Build Sequence rules: which assembly waits for which, with sequence_no',
  stock_items:             'Stock rows per part and storeroom (stock_code, stock_qty, storeroom, batch_ref)',
  part_lead_times:         'Supplier lead times per part (partly filled)',
  work_orders:             'Work orders; customer holds the project name',
  service_orders:          'Open/closed service orders (LSO/ESO) — parts out on external processes',
  rejection_tracking:      'QC rejections per delivery/part with status and quantities',
  weapon_serials:          'Blue Card serial register: serial, card_type, status per contract',
  weapon_builds:           'Blue Card build cards: one per unit — identity fields, contract_name, trolley, status, checks (prefer get_bluecard_answers)',
  weapon_fat_results:      'Blue Card FAT answers: unit_serial, card_type, item_id, result, remarks, inspected_by, inspected_at (prefer get_bluecard_answers)',
  weapon_pdi_results:      'Blue Card PDI answers: unit_serial, card_type, item_id, result, remarks, inspected_by, inspected_at (prefer get_bluecard_answers)',
  // Purchasing / finance
  po_lines:                'PO delivery lines: po_number, description, qty_ordered, qty_received, unit_price (excl VAT), committed_date, line_status',
  component_pricing:       'Component Pricing screen records (invoice unit prices): stock_item_id, item_name, stock_code, supplier, po_number, invoice_number, unit_price, price_date, product',
  po_deliveries:           'Actual deliveries received against POs, with dates',
  supplier_po:             'PO headers/lines with supplier, project, product, po_type',
  suppliers:               'Supplier master list',
  v_po_payables:           'Per Matrix PO: committed, received, outstanding, Finance paid/pending, received-not-paid, paid-not-received (excl VAT)',
  v_payment_forecast_lines:'Outstanding PO lines with forecast pay date (committed date + 30 days)',
  v_po_line_commitment:    'Per PO line ordered/received/committed value, over-receipt flags, project, product',
  v_finance_po_reconciliation: 'Finance vs Matrix PO reconciliation: paid, pending, difference, outcome, credit notes',
  finance_payment_lines:   'Finance payment lines synced from SharePoint',
  // Projects
  projects:                'Projects: name, product, status, budget, target_qty, dates, manager',
  contracts:               'Contract values per project (currently empty)',
  project_deposits:        'Customer deposits per project (currently empty)',
  contract_opex:           'Non-PO operating costs per project',
  project_fund_transfers:  'Fund transfers between projects',
  consumable_project_allocations: 'Paint/sand consumable cost allocated to projects'
};

const validIdent = x => typeof x === 'string' && /^[A-Za-z0-9_]+$/.test(x);

// ── 11-12-2026: the bot can find and read ANY Matrix table or view ──────────
// Until now query_data could read only the tables typed into DATA_SOURCES, so
// anything newer (Consumables Costing, castings, FAI ...) "did not exist" for
// the bot. The database function public.bot_catalog() (bot_catalog_11Dec.sql)
// lists every table and view in Matrix with its columns; find_data searches
// that list, and list_data_sources / query_data accept any name on it.
// Never readable: user, PIN, password, permission and login tables, the
// bot's own logs, and any column that holds a PIN / password / secret.
// Cashflow (cf_) and the contract-money tables stay behind the Finance PIN.
// If bot_catalog() is not installed the bot works as before (DATA_SOURCES).
const CATALOG_BLOCKED = /(^|_)(users?|pins?|passwords?|secrets?|tokens?|logins?|auth|permissions?|sessions?|credentials?)(_|$)|^bot_/i;
const COLUMN_HIDDEN = /pin|password|passwd|secret|token|hash|api_?key/i;
async function botCatalog() {
  const c = await cached('bot_catalog', 300000, async () => {
    try {
      const { data, error } = await supabase.rpc('bot_catalog');
      if (error) return { error: error.message };
      const list = (Array.isArray(data) ? data : []).filter(t => t && validIdent(t.name));
      return { map: new Map(list.map(t => [t.name, t])) };
    } catch (e) { return { error: e.message }; }
  });
  return c && c.map ? c.map : null;
}
const sourceBlocked = name => CATALOG_BLOCKED.test(String(name || ''));
async function sourceInfo(name) {
  if (!validIdent(name) || sourceBlocked(name)) return null;
  if (DATA_SOURCES[name]) return { name, description: DATA_SOURCES[name] };
  const cat = await botCatalog();
  const t = cat && cat.get(name);
  return t ? { name, description: `Matrix ${t.kind || 'table'} (no description recorded)`, columns: t.columns } : null;
}
function hideColumns(rows) {
  return rows.map(r => { const o = {}; for (const [k, v] of Object.entries(r)) if (!COLUMN_HIDDEN.test(k)) o[k] = v; return o; });
}
async function find_data(keyword) {
  const cat = await botCatalog();
  const words = String(keyword || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 1);
  const all = new Map();
  for (const [name, description] of Object.entries(DATA_SOURCES)) all.set(name, { name, description, columns: [] });
  if (cat) for (const t of cat.values()) {
    if (sourceBlocked(t.name)) continue;
    const cur = all.get(t.name) || { name: t.name, description: '' };
    all.set(t.name, { ...cur, kind: t.kind, rows: t.rows, columns: (t.columns || []).filter(c => !COLUMN_HIDDEN.test(c)) });
  }
  const tag = t => (FINANCE_SOURCES.has(t.name) || /^cf_/.test(t.name)) ? 'Finance PIN needed' : undefined;
  const note = cat ? undefined : 'The full Matrix table list is not installed (bot_catalog) — only the built-in sources were searched.';
  if (!words.length) {
    return { tables_total: all.size, tables: [...all.values()].map(t => t.name).sort(), note,
      how: 'Call find_data with a keyword, or list_data_sources(source) for the columns of one table.' };
  }
  // singular / plural and "kalgard" vs "kal_gard": compare with the separators taken out too
  const flat = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const hits = [];
  for (const t of all.values()) {
    let score = 0; const cols = [];
    for (const w of words) {
      const stem = w.replace(/(ies|es|s)$/, '');
      if (t.name.toLowerCase().includes(w) || flat(t.name).includes(stem)) score += 3;
      if (String(t.description || '').toLowerCase().includes(stem)) score += 2;
      for (const c of t.columns || []) if (c.toLowerCase().includes(stem) && !cols.includes(c)) cols.push(c);
    }
    if (cols.length) score += 1;
    if (score) hits.push({ score, name: t.name, kind: t.kind, approx_rows: t.rows === null || t.rows === undefined ? undefined : t.rows,
      description: t.description || undefined, matching_columns: cols.slice(0, 8), columns: (t.columns || []).slice(0, 40), access: tag(t) });
  }
  hits.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return capPayload({ keyword, matches_total: hits.length, matches: hits.slice(0, 15).map(({ score, ...h }) => h), note,
    how: hits.length ? 'Read the best match with query_data (use its real column names). The keyword is matched on table and column NAMES — '
      + 'a supplier or part name is found by querying the rows (ilike), not here.'
      : 'No table or column name holds that word. Try a related word (e.g. paint / consumable / invoice) before saying it is not in Matrix.' }, 'matches');
}

// ── 11-12-2026: get_paint_costing — Consumables Costing (paint and sand) ───
// The Matrix Consumables Costing screen (frm_consumables.py): the invoice
// log (consumable_invoices — the Kal-Gard GunKote paint purchases and sand),
// the paint rate, the STANDARD paint per unit from painted surface area
// (view v_paint_standard_per_unit), the usage checks SHOULD against USED
// (view v_paint_usage_check — the same sums as tab 6 of the screen), the
// painted parts with their areas (finishing_bom) and the estimated costs
// allocated to projects. Read-only; nothing is worked out a second way.
async function get_paint_costing(args) {
  const a = args || {};
  const product = String(a.product || '').trim().toUpperCase().replace(/^XRGL$/, 'XRGL40').replace(/^GRN$/, 'GRN40');
  const [inv, std, chk, fac, fb, alloc] = await Promise.all([
    fetchAll('consumable_invoices', '*', { order: 'invoice_date', maxRows: 5000 }),
    fetchAll('v_paint_standard_per_unit', '*', { maxRows: 100 }),
    fetchAll('v_paint_usage_check', '*', { maxRows: 500 }),
    fetchAll('consumable_size_factors', '*', { maxRows: 100 }),
    fetchAll('finishing_bom', '*', { order: 'item_name', maxRows: 5000 }),
    fetchAll('consumable_project_allocations', 'project_name,paint_cost,sand_cost,total_cost,qty', { maxRows: 20000 })
  ]);
  if (inv.error) return { error: `Could not read the consumables invoice log: ${inv.error}` };
  const gaps = [];
  const want = (res, what) => { if (res.error) { gaps.push(`${what} could not be read: ${res.error}`); return []; } return res.data || []; };
  const stdRows = want(std, 'The paint standard per unit'), chkRows = want(chk, 'The usage checks'),
        facRows = want(fac, 'The size factors'), fbRows = want(fb, 'The Finishing BOM'), alRows = want(alloc, 'The project allocations');

  const byType = {};
  for (const r of inv.data) {
    const t = r.consumable_type || 'Other';
    byType[t] = byType[t] || { lines: 0, qty: 0, cost: 0, unit: r.unit || '', first: null, last: null };
    const b = byType[t]; b.lines++; b.qty += num(r.qty); b.cost += num(r.total_cost);
    const d = String(r.invoice_date || '').slice(0, 10);
    if (d) { if (!b.first || d < b.first) b.first = d; if (!b.last || d > b.last) b.last = d; }
  }
  const totals = Object.entries(byType).map(([type, b]) => ({ type, invoice_lines: b.lines, qty: r2(b.qty), unit: b.unit,
    cost_excl_vat: r2(b.cost), cost_incl_vat: r2(b.cost * (1 + VAT_RATE)), rate_excl_vat: b.qty ? r2(b.cost / b.qty) : null,
    rate_is: `R per ${/kg/i.test(b.unit) ? 'kg' : 'litre'} = total cost / total quantity of every logged invoice`, first_invoice: b.first, last_invoice: b.last }));
  const typeQ = String(a.type || '').trim().toLowerCase();
  const invoices = inv.data.filter(r => !typeQ || String(r.consumable_type || '').toLowerCase().startsWith(typeQ))
    .map(r => ({ date: String(r.invoice_date || '').slice(0, 10), type: r.consumable_type, qty: num(r.qty), unit: r.unit,
      cost_excl_vat: r2(num(r.total_cost)), rate: num(r.qty) ? r2(num(r.total_cost) / num(r.qty)) : null,
      supplier_ref: r.supplier_ref || null, note: trimCell(r.note || '') || null }));

  const perM2 = facRows.find(f => f.size_class === 'PER_M2');
  const standard = stdRows.map(s => ({ product: s.product, painted_parts: s.painted_parts, parts_with_area: s.parts_with_area,
    standard_complete: !!s.standard_complete, m2_per_unit: num(s.m2_per_unit), litres_per_unit: num(s.litres_per_unit),
    cost_per_unit_excl_vat: num(s.cost_per_unit_excl), cost_per_unit_incl_vat: num(s.cost_per_unit_incl),
    warning: s.standard_complete ? undefined : 'INCOMPLETE — some painted parts have no surface area yet, so this standard is too low' }));
  const checks = chkRows.map(c => {
    const f = num(c.scenario_factor) || 1;
    const o = { check: c.label, from: c.date_from, to: c.date_to,
      units_painted: { GRN40: num(c.units_grn40), XRGL40: num(c.units_xrgl40), RLL: num(c.units_rll) },
      paint_at_start_litres: num(c.opening_litres), paint_bought_litres: num(c.bought_litres), paint_left_litres: num(c.litres_left),
      rate_per_litre_excl_vat: num(c.rate_per_litre_excl),
      should_have_used: { litres: num(c.should_litres), rand_excl_vat: num(c.should_r_excl), rand_incl_vat: num(c.should_r_incl) },
      used: { litres: num(c.used_litres), rand_excl_vat: num(c.used_r_excl), rand_incl_vat: num(c.used_r_incl) },
      over_standard: { litres: num(c.over_litres), rand_excl_vat: num(c.over_r_excl), rand_incl_vat: num(c.over_r_incl) },
      used_is_times_the_standard: c.used_times_standard === null || c.used_times_standard === undefined ? null : num(c.used_times_standard) };
    // 11-12-2026 (b): the SHOULD lines per product, as tab 6 shows them (units x standard
    // litres per unit, rand at the period's own paint rate = bought R / bought L).
    const dFrom = String(c.date_from || '').slice(0, 10), dTo = String(c.date_to || '').slice(0, 10);
    let bl = 0, br = 0;
    for (const i of inv.data) { const d = String(i.invoice_date || '').slice(0, 10);
      if (i.consumable_type === 'Paint' && d >= dFrom && d <= dTo) { bl += num(i.qty); br += num(i.total_cost); } }
    const rate = bl > 0 ? br / bl : num(c.rate_per_litre_excl);
    o.should_by_product = ['GRN40', 'XRGL40', 'RLL'].map(p => {
      const s = stdRows.find(x => x.product === p);
      const units = o.units_painted[p];
      const per = s ? num(s.litres_per_unit_exact !== undefined && s.litres_per_unit_exact !== null ? s.litres_per_unit_exact : s.litres_per_unit) : 0;
      const litres = units * per;
      return { product: p, units_painted: units, standard_litres_per_unit: Math.round(per * 1e5) / 1e5,
        should_litres: r2(litres), should_rand_excl_vat: r2(litres * rate), should_rand_incl_vat: r2(litres * rate * (1 + VAT_RATE)),
        standard: !s ? 'NO STANDARD YET — no painted part of this product has a surface area'
          : s.standard_complete ? 'complete' : `INCOMPLETE — ${num(s.parts_with_area)} of ${num(s.painted_parts)} painted parts have a surface area` };
    });
    o.used_by_product = 'NOT RECORDED — Matrix knows the total paint used in the period only (bought less left); it is not measured per product.';
    if (Math.abs(f - 1) > 1e-9) o.scenario = { standard_times: f, litres: r2(num(c.should_litres) * f), rand_excl_vat: r2(num(c.should_r_excl) * f),
      used_against_scenario_litres: r2(num(c.used_litres) - num(c.should_litres) * f) };
    const inc = standard.filter(s => !s.standard_complete && o.units_painted[s.product]).map(s => s.product);
    const none = ['GRN40', 'XRGL40', 'RLL'].filter(p => o.units_painted[p] && !standard.some(s => s.product === p));
    if (inc.length || none.length) o.warning = `The standard is not complete for ${[...inc, ...none].join(', ')} (painted parts without a surface area) — `
      + 'SHOULD is too low and OVER / "times the standard" too high until those areas are loaded.';
    return o;
  });

  const out = {
    purchases_ACTUAL: { totals, invoices_total: invoices.length, invoices: invoices.slice(-60),
      note: 'Landed cost excl. VAT as logged on Consumables Costing → Invoice Log. The 2026 paint lines are the Kal-Gard GunKote purchases; '
        + 'Supplier Ref is the Kal-Gard purchase order (POA) number, and the note gives the paint code, project and freight.' },
    standard_per_unit_ESTIMATED: { litres_per_m2: perM2 ? num(perM2.paint_l) : null, products: standard,
      note: 'What the paint SHOULD be: painted surface area (SolidWorks, mm² x qty per unit) x litres per m² x the paint rate. '
        + 'The litres per m² is the Gun-Kote spec-sheet coverage — a theoretical figure with no overspray, extra coats or mixing loss.' },
    usage_checks: { checks, note: 'USED = paint at the start + paint bought in the period - paint left (the paint left and the units painted are typed in on the check, not measured by Matrix).' }
  };
  if (product || a.parts === true) {
    const rows = fbRows.filter(r => r.sprayed && (!product || String(r.product || '').toUpperCase() === product));
    const parts = rows.map(r => { const area = num(r.surface_area_mm2), per = num(r.qty_per_unit);
      return { product: r.product, part: r.item_name, stock_code: r.stock_code || null, qty_per_unit: per,
        area_mm2: area || null, m2_per_unit: area ? Math.round(area / 1e6 * per * 1e5) / 1e5 : null,
        litres_per_unit: area && perM2 ? Math.round(area / 1e6 * per * num(perM2.paint_l) * 1e5) / 1e5 : null }; })
      .sort((x, y) => num(y.m2_per_unit) - num(x.m2_per_unit));
    out.painted_parts = { product: product || 'all', parts_total: parts.length, without_area: parts.filter(p => !p.area_mm2).map(p => p.part),
      parts: parts.slice(0, a.show_all === true ? 300 : 40) };
  }
  if (alRows.length) {
    const g = {};
    for (const r of alRows) { const k = r.project_name || '(no project)'; g[k] = g[k] || { project: k, lines: 0, paint: 0, sand: 0 };
      g[k].lines++; g[k].paint += num(r.paint_cost); g[k].sand += num(r.sand_cost); }
    out.allocated_to_projects_ESTIMATED = { projects: Object.values(g).map(x => ({ project: x.project, lines: x.lines,
      paint_cost_excl_vat: r2(x.paint), sand_cost_excl_vat: r2(x.sand), total_excl_vat: r2(x.paint + x.sand) })),
      note: 'Estimated costs logged on the Project Allocation tab (size factor or area x rate) — not measured usage.' };
  }
  out.gaps = gaps;
  return out;
}

function trimCell(v) {
  return typeof v === 'string' && v.length > 120 ? v.slice(0, 120) + '…' : v;
}
function trimRows(rows) {
  return rows.map(r => { const o = {}; for (const [k, v] of Object.entries(r)) o[k] = trimCell(v); return o; });
}
function capPayload(obj, key) {
  // keep the JSON handed to the model small (speed + token cost)
  let rows = obj[key];
  while (rows.length > 1 && JSON.stringify(obj).length > 14000) {
    rows = rows.slice(0, Math.max(1, Math.floor(rows.length * 0.7)));
    obj[key] = rows; obj.truncated_for_size = true;
  }
  return obj;
}

async function list_data_sources(source) {
  if (!source) {
    return {
      sources: Object.entries(DATA_SOURCES).map(([name, description]) => ({ name, description })),
      note: 'Read-only. These are the described sources; find_data(keyword) searches EVERY Matrix table and view. '
        + 'Call list_data_sources with a source name to see its real columns before querying it.'
    };
  }
  const info = await sourceInfo(source);
  if (!info) return { error: `"${source}" is not a table or view the assistant can read. Use find_data(keyword) to search for the right one.` };
  const { data, error } = await supabase.from(source).select('*').limit(1);
  if (error) return { error: `Could not read ${source}: ${error.message}` };
  if (!data || data.length === 0) {
    return { source, description: info.description, columns: info.columns ? info.columns.filter(c => !COLUMN_HIDDEN.test(c)) : null,
      note: 'No rows came back — the table may be empty, or the bot has no read access to it (RLS returns zero rows silently).' };
  }
  const row = hideColumns(data)[0];
  return { source, description: info.description, columns: Object.keys(row), sample_row: trimRows([row])[0] };
}

async function query_data(args) {
  const source = args.source;
  if (!(await sourceInfo(source))) return { error: `"${source}" is not a table or view the assistant can read. Use find_data(keyword) to search for the right one.` };
  const hidden = [String(args.select || ''), args.order_by, args.group_by, ...(Array.isArray(args.sum_columns) ? args.sum_columns : []),
    ...(Array.isArray(args.filters) ? args.filters.map(f => f && f.column) : [])]
    .join(',').split(',').map(x => String(x || '').trim()).filter(c => c && c !== '*' && COLUMN_HIDDEN.test(c));
  if (hidden.length) return { error: `Column "${hidden[0]}" is not readable (PIN / password / secret columns are never shown).` };

  const selParts = String(args.select || '*').split(',').map(x => x.trim()).filter(Boolean);
  for (const c of selParts) if (c !== '*' && !validIdent(c)) return { error: `Invalid column "${c}" in select (plain column names only).` };
  const sel = selParts.join(',') || '*';

  const filters = Array.isArray(args.filters) ? args.filters : [];
  for (const f of filters) if (!validIdent(f.column)) return { error: `Invalid filter column "${f.column}".` };
  if (args.order_by && !validIdent(args.order_by)) return { error: `Invalid order_by "${args.order_by}".` };
  if (args.group_by && !validIdent(args.group_by)) return { error: `Invalid group_by "${args.group_by}".` };
  const sums = (Array.isArray(args.sum_columns) ? args.sum_columns : []);
  for (const c of sums) if (!validIdent(c)) return { error: `Invalid sum column "${c}".` };

  const applyFilters = q => {
    for (const f of filters) {
      const v = f.value;
      switch (f.op) {
        case 'eq':  q = q.eq(f.column, v); break;
        case 'neq': q = q.neq(f.column, v); break;
        case 'gt':  q = q.gt(f.column, v); break;
        case 'gte': q = q.gte(f.column, v); break;
        case 'lt':  q = q.lt(f.column, v); break;
        case 'lte': q = q.lte(f.column, v); break;
        case 'like':  q = q.like(f.column, String(v)); break;
        case 'ilike': q = q.ilike(f.column, String(v)); break;
        case 'in':  q = q.in(f.column, Array.isArray(v) ? v : [v]); break;
        case 'is_null':  q = q.is(f.column, null); break;
        case 'not_null': q = q.not(f.column, 'is', null); break;
        default: throw new Error(`Unsupported filter operator "${f.op}".`);
      }
    }
    return q;
  };

  try {
    // Grouped totals: pull up to 5,000 matching rows and aggregate here
    if (args.group_by) {
      const cols = [args.group_by, ...sums].join(',');
      // 24-12-2026 (third pass, F4): where the catalog shows the source has an
      // id column it is the second order key, so no row is counted twice or
      // missed between pages
      const cat = await botCatalog();
      const catT = cat && cat.get(source);
      const hasId = !!(catT && Array.isArray(catT.columns) && catT.columns.includes('id')) && args.group_by !== 'id';
      const res = await fetchAll(source, cols, { order: args.group_by, mod: q => hasId ? applyFilters(q).order('id') : applyFilters(q), maxRows: 5000 });
      if (res.error) return { error: res.error };
      const groups = {};
      for (const r of res.data) {
        const k = r[args.group_by] === null || r[args.group_by] === undefined ? 'NULL' : String(r[args.group_by]);
        if (!groups[k]) { groups[k] = { [args.group_by]: k, row_count: 0 }; for (const c of sums) groups[k][c + '_total'] = 0; }
        groups[k].row_count++;
        for (const c of sums) groups[k][c + '_total'] += num(r[c]);
      }
      const sortKey = sums.length ? sums[0] + '_total' : 'row_count';
      const limit = Math.min(Math.max(parseInt(args.limit) || 30, 1), 100);
      const list = Object.values(groups).sort((a, b) => num(b[sortKey]) - num(a[sortKey]));
      const out = { source, group_by: args.group_by, groups_total: list.length, groups: list.slice(0, limit).map(g => {
        const o = {}; for (const [k, v] of Object.entries(g)) o[k] = typeof v === 'number' ? r2(v) : v; return o; }),
        rows_scanned: res.data.length,
        note: res.data.length >= 5000 ? 'Scanned the first 5,000 matching rows only — totals may be incomplete; narrow the filters.' : undefined };
      return capPayload(out, 'groups');
    }

    // Plain rows
    const limit = Math.min(Math.max(parseInt(args.limit) || 50, 1), 200);
    let q = supabase.from(source).select(sel);
    q = applyFilters(q);
    if (args.order_by) q = q.order(args.order_by, { ascending: !args.descending });
    q = q.limit(limit);
    const { data, error } = await q;
    if (error) return { error: `Query on ${source} failed: ${error.message}` };
    const out = { source, row_count: data.length, rows: trimRows(hideColumns(data)),
      note: data.length === 0 ? 'No rows. Either nothing matches, or the bot has no read access to this table (RLS returns zero rows silently).'
        : (data.length >= limit ? `Showing the first ${limit} rows — there may be more.` : undefined) };
    return data.length ? capPayload(out, 'rows') : out;
  } catch (e) {
    return { error: e.message };
  }
}

// ── 27-11-2026: get_cashflow — Finance's Cashflow (MANAGEMENT → Cashflow) ───
// Reads the eight cf_ tables the Matrix Cashflow screen (frm_cashflow.py)
// works on, and does the SAME sums as that screen (class Model: summary,
// kpis, po_position, bank_total_usd — ported line for line), so the bot and
// the screen always give the same figures. Read-only.
//   ACTUAL    = a figure in a CLOSED month      FORECAST = an open month
//   COMMITTED = the PO Amount on a PO line      BUDGET   = a Budget line
//   US$ is the base: a Rand figure is divided by that month's rate.
const CF_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const cfLabel = k => `${CF_MON[parseInt(String(k).slice(5, 7), 10) - 1]} ${String(k).slice(2, 4)}`;
const cfR = v => Math.round(num(v));
const CF_TABLES = [['cf_settings', 'key'], ['cf_months', 'month'], ['cf_sections', 'id'], ['cf_groups', 'id'],
  ['cf_lines', 'id'], ['cf_entries', 'id'], ['cf_bank_accounts', 'id'], ['cf_bank_balances', 'id']];

async function cfLoad() {
  const res = await Promise.all(CF_TABLES.map(([t, o]) => fetchAll(t, '*', { order: o, maxRows: 100000 })));
  const d = {};
  for (let i = 0; i < CF_TABLES.length; i++) {
    if (res[i].error) return { error: res[i].error };
    d[CF_TABLES[i][0]] = res[i].data || [];
  }
  const bySort = (a, b) => (num(a.sort_order) - num(b.sort_order)) || (num(a.id) - num(b.id));
  const m = {};
  m.months = d.cf_months.slice().sort((a, b) => String(a.month).localeCompare(String(b.month)));
  m.mkeys = m.months.map(r => String(r.month).slice(0, 10));
  m.rate = {}; m.closed = {};
  for (const r of m.months) { const k = String(r.month).slice(0, 10); m.rate[k] = Number(r.usd_zar); m.closed[k] = !!r.closed; }
  m.sections = d.cf_sections.slice().sort(bySort);
  m.groups = d.cf_groups.slice().sort(bySort);
  m.lines = d.cf_lines.slice().sort(bySort);
  m.groupById = new Map(m.groups.map(g => [g.id, g]));
  m.sectionById = new Map(m.sections.map(s => [s.id, s]));
  m.entries = new Map();
  for (const e of d.cf_entries) m.entries.set(`${e.line_id}|${String(e.month).slice(0, 10)}`, Number(e.amount));
  m.accounts = d.cf_bank_accounts.slice().sort(bySort);
  m.balances = new Map(d.cf_bank_balances.map(b => [`${b.account_id}|${String(b.month).slice(0, 10)}`, Number(b.balance)]));
  m.settings = {};
  for (const s of d.cf_settings) m.settings[s.key] = s.value;
  return m;
}
// the sums of frm_cashflow.Model
const cfConv = (amount, cur, to, rate) => cur === to ? amount : (to === 'USD' ? amount / rate : amount * rate);
function cfRates(m, delta) {
  const o = {};
  for (const k of m.mkeys) o[k] = m.closed[k] ? m.rate[k] : Math.max(0.01, m.rate[k] + (delta || 0));
  return o;
}
function cfLineSeries(m, line, to, rates) {
  rates = rates || m.rate;
  const cur = line.currency || 'ZAR';
  return m.mkeys.map(k => { const v = m.entries.get(`${line.id}|${k}`) || 0; return (to && v) ? cfConv(v, cur, to, rates[k]) : v; });
}
const cfGroupsOf = (m, s, contract = '*') => m.groups.filter(g => g.section_id === s.id && (contract === '*' || (g.contract || '') === (contract || '')));
const cfLinesOf = (m, g) => m.lines.filter(l => l.group_id === g.id);
function cfGroupSeries(m, g, to, rates) {
  const tot = m.mkeys.map(() => 0);
  for (const l of cfLinesOf(m, g)) cfLineSeries(m, l, to, rates).forEach((v, i) => { tot[i] += v; });
  return tot;
}
function cfSectionSeries(m, s, to, rates, contract = '*') {
  const tot = m.mkeys.map(() => 0);
  for (const g of cfGroupsOf(m, s, contract)) cfGroupSeries(m, g, to, rates).forEach((v, i) => { tot[i] += v; });
  return tot;
}
function cfContractsOf(m, s) {
  const out = [];
  for (const g of cfGroupsOf(m, s)) { const c = g.contract || ''; if (!out.includes(c)) out.push(c); }
  return out;
}
function cfOpeningUsd(m, rates) {
  let v = Number(m.settings.opening_cash || 0); if (isNaN(v)) v = 0;
  if ((m.settings.opening_currency || 'USD') === 'ZAR' && m.mkeys.length) v = v / rates[m.mkeys[0]];
  return v;
}
function cfSummary(m, delta = 0, delay = 0, lateFor = '') {
  const n = m.mkeys.length, rates = cfRates(m, delta);
  const secs = [], income = m.mkeys.map(() => 0), expense = m.mkeys.map(() => 0);
  let pushedOut = 0;
  const lateLines = [];
  const lf = String(lateFor || '').trim().toLowerCase();
  for (const s of m.sections) {
    let ser = cfSectionSeries(m, s, 'USD', rates);
    if (s.code === 'CONTRACT_INCOME' && delay > 0 && lf) {
      // only the income lines of ONE contract arrive late (line, block or contract name holds the text)
      ser = m.mkeys.map(() => 0);
      for (const g of cfGroupsOf(m, s)) for (const l of cfLinesOf(m, g)) {
        let one = cfLineSeries(m, l, 'USD', rates);
        if ([l.name, g.name, g.contract].some(x => String(x || '').toLowerCase().includes(lf))) {
          lateLines.push(l.name);
          pushedOut += one.slice(Math.max(0, n - delay)).reduce((a, b) => a + b, 0);
          one = Array(Math.min(delay, n)).fill(0).concat(one.slice(0, Math.max(0, n - delay)));
        }
        one.forEach((v, i) => { ser[i] += v; });
      }
    } else if (s.code === 'CONTRACT_INCOME' && delay > 0) {
      pushedOut = ser.slice(Math.max(0, n - delay)).reduce((a, b) => a + b, 0);
      ser = Array(Math.min(delay, n)).fill(0).concat(ser.slice(0, Math.max(0, n - delay)));
    }
    const inc = s.in_summary === undefined || s.in_summary === null ? true : !!s.in_summary;
    secs.push({ section: s, usd: ser, included: inc });
    if (inc) { const tgt = s.kind === 'income' ? income : expense; ser.forEach((v, i) => { tgt[i] += v; }); }
  }
  const opening = [], closing = [], net = [];
  let bal = cfOpeningUsd(m, rates);
  for (let i = 0; i < n; i++) { opening.push(bal); net.push(income[i] - expense[i]); bal = bal + income[i] - expense[i]; closing.push(bal); }
  const mfg = m.sections.find(s => s.code === 'MANUFACTURING');
  const contracts = mfg ? cfContractsOf(m, mfg).map(c => [c || '(no contract)', cfSectionSeries(m, mfg, 'USD', rates, c)]) : [];
  return { rates: m.mkeys.map(k => rates[k]), opening, income, expense, net, closing, sections: secs, contracts, pushedOut, lateLines };
}
function cfNowIndex(mkeys) {
  const t = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Johannesburg' });
  const key = t.slice(0, 7) + '-01';
  if (!mkeys.length || key <= mkeys[0]) return 0;
  if (key >= mkeys[mkeys.length - 1]) return mkeys.length - 1;
  const i = mkeys.indexOf(key);
  return i < 0 ? 0 : i;
}
function cfBankUsd(m, k) {
  let got = false, tot = 0;
  for (const a of m.accounts) {
    if (a.is_facility) continue;
    const v = m.balances.get(`${a.id}|${k}`);
    if (v !== undefined) { got = true; tot += cfConv(v, a.currency || 'ZAR', 'USD', m.rate[k]); }
  }
  return got ? tot : null;
}
function cfPo(m, line) {
  const scheduled = m.mkeys.reduce((s, k) => s + (m.entries.get(`${line.id}|${k}`) || 0), 0);
  if (line.po_amount === null || line.po_amount === undefined || line.line_type === 'budget') return { amount: null, scheduled, unscheduled: null };
  return { amount: Number(line.po_amount), scheduled, unscheduled: Number(line.po_amount) - scheduled };
}
function cfFindMonth(arg, mkeys, nowI) {
  const t = String(arg || '').trim().toLowerCase();
  if (!t) return -1;
  const iso = t.match(/^(\d{4})-(\d{1,2})/);
  if (iso) return mkeys.indexOf(`${iso[1]}-${iso[2].padStart(2, '0')}-01`);
  const mi = CF_MON.findIndex(x => t.includes(x.toLowerCase()));
  if (mi < 0) return -1;
  const y = t.match(/(20\d{2}|\b\d{2}\b)/);
  const fits = mkeys.map((k, i) => ({ k, i })).filter(x => parseInt(x.k.slice(5, 7), 10) === mi + 1
    && (!y || x.k.slice(0, 4).endsWith(y[1].slice(-2))));
  if (!fits.length) return -1;
  const ahead = fits.find(x => x.i >= nowI);
  return (ahead || fits[fits.length - 1]).i;
}

async function get_cashflow(args) {
  const a = args || {};
  const m = await cached('cf_model', 30000, cfLoad);
  if (m.error) return { error: `Could not read the cashflow: ${m.error}` };
  if (!m.mkeys.length) return { error: 'The Cashflow tables are empty — no months have been set up yet.' };
  const view = String(a.view || 'summary').toLowerCase();
  const delta = Math.max(-8, Math.min(8, Number(a.rate_change) || 0));
  const delay = Math.max(0, Math.min(12, parseInt(a.income_late_months, 10) || 0));
  const whatif = !!(delta || delay);
  const lateFor = delay ? String(a.income_late_for || '').trim() : '';
  const S = cfSummary(m, delta, delay, lateFor);
  if (lateFor && !S.lateLines.length) {
    const inc = m.sections.find(s => s.code === 'CONTRACT_INCOME');
    return { error: `No contract income line fits "${lateFor}".`,
      contract_income_lines: inc ? cfGroupsOf(m, inc).flatMap(g => cfLinesOf(m, g).map(l => l.name)) : [] };
  }
  const real = whatif ? cfSummary(m, 0, 0) : S;
  const n = m.mkeys.length, now = cfNowIndex(m.mkeys);
  const showAll = a.show_all === true;
  let i0 = cfFindMonth(a.from_month, m.mkeys, now), i1 = cfFindMonth(a.to_month, m.mkeys, now);
  if (i0 < 0) i0 = showAll ? 0 : Math.max(0, now - 1);
  if (i1 < 0) i1 = showAll ? n - 1 : Math.min(n - 1, i0 + 13);
  if (i1 < i0) i1 = i0;
  const idx = []; for (let i = i0; i <= i1; i++) idx.push(i);
  const status = i => m.closed[m.mkeys[i]] ? 'ACTUAL' : 'FORECAST';
  const zar = (usd, i) => usd * S.rates[i];
  const base = {
    cashflow_runs: `${cfLabel(m.mkeys[0])} to ${cfLabel(m.mkeys[n - 1])}`, this_month: cfLabel(m.mkeys[now]),
    months_closed_actual: m.mkeys.filter(k => m.closed[k]).length, months_total: n,
    basis: 'Finance\'s cashflow as captured on the Matrix Cashflow screen (same sums as that screen). A CLOSED month is ACTUAL; an open month '
      + 'is FORECAST; a PO Amount is COMMITTED; a Budget line is an ESTIMATE with no PO yet. US$ is the base — Rand figures are converted at '
      + 'that month\'s rate. It shows only what Finance has typed in.',
  };
  if (whatif) base.what_if = `WHAT-IF, nothing is saved: ${delta ? `Rand ${delta > 0 ? 'weaker' : 'stronger'} by R${Math.abs(delta).toFixed(2)} per US$ on every open month` : ''}`
    + `${delta && delay ? '; ' : ''}${delay ? `${lateFor ? 'the income of ' + [...new Set(S.lateLines)].join(', ') : 'ALL contract income'} arrives ${delay} month(s) late` + (S.pushedOut ? ` (US$ ${cfR(S.pushedOut)} falls outside the cashflow)` : '') : ''}`;

  const kp = s => {
    const ahead = s.closing.slice(now);
    const low = Math.min(...ahead), lowI = now + ahead.indexOf(low);
    let firstNeg = -1; for (let j = now; j < n; j++) if (s.closing[j] < 0) { firstNeg = j; break; }
    const sum = (arr, f, t) => arr.slice(f, t).reduce((x, y) => x + y, 0);
    return {
      cash_on_hand_start_of_this_month: { usd: cfR(s.opening[now]), zar: cfR(s.opening[now] * s.rates[now]) },
      lowest_point_ahead: { month: cfLabel(m.mkeys[lowI]), usd: cfR(low), zar: cfR(low * s.rates[lowI]) },
      first_shortfall: firstNeg < 0 ? `none up to ${cfLabel(m.mkeys[n - 1])}` : `${cfLabel(m.mkeys[firstNeg])} (${firstNeg === now ? 'this month' : 'in ' + (firstNeg - now) + ' month(s)'})`,
      next_3_months_net_usd: cfR(sum(s.net, now, now + 3)),
      income_from_now_usd: cfR(sum(s.income, now, n)), expenses_from_now_usd: cfR(sum(s.expense, now, n)),
      cash_at_end_of_cashflow: { month: cfLabel(m.mkeys[n - 1]), usd: cfR(s.closing[n - 1]) },
      rate_this_month: { rand_per_usd: s.rates[now], is: delta && !m.closed[m.mkeys[now]] ? 'what-if' : (m.closed[m.mkeys[now]] ? 'actual' : 'forecast') }
    };
  };

  // ── banks: month-end balances against the cashflow ──
  if (view === 'banks') {
    const rows = idx.map(i => {
      const k = m.mkeys[i], bank = cfBankUsd(m, k);
      const o = { month: cfLabel(k), status: status(i), rate: m.rate[k], cashflow_closing_usd: cfR(real.closing[i]),
        cash_in_bank_usd: bank === null ? 'not captured' : cfR(bank), difference_bank_minus_cashflow_usd: bank === null ? null : cfR(bank - real.closing[i]) };
      for (const acc of m.accounts) { const v = m.balances.get(`${acc.id}|${k}`); if (v !== undefined) o[`${acc.name} (${acc.currency || 'ZAR'}${acc.is_facility ? ', facility — not cash' : ''})`] = cfR(v); }
      return o;
    });
    return capPayload({ ...base, accounts: m.accounts.map(x => ({ account: x.name, currency: x.currency || 'ZAR', facility_not_cash: !!x.is_facility })),
      months: rows, note: 'A facility is not counted as cash. "not captured" = no bank balance typed in for that month.' }, 'months');
  }

  // ── lines: filtered detail (section / contract / block / search) ──
  const secQ = String(a.section || '').trim().toLowerCase(), conQ = String(a.contract || '').trim().toLowerCase(),
        txtQ = String(a.search || '').trim().toLowerCase();
  // a section named exactly wins ("Manufacturing" is not also "General Manufacturing Exp")
  const secExact = m.sections.filter(s => String(s.name || '').toLowerCase() === secQ || String(s.code || '').toLowerCase() === secQ.replace(/\s+/g, '_'));
  const secHit = s => secExact.length ? secExact.includes(s)
    : (String(s.name || '').toLowerCase().includes(secQ) || String(s.code || '').toLowerCase().includes(secQ.replace(/\s+/g, '_')) || String(s.kind || '') === secQ);
  const lineInfo = l => { const g = m.groupById.get(l.group_id) || {}; const s = m.sectionById.get(g.section_id) || {}; return { g, s }; };
  const lineOk = l => {
    const { g, s } = lineInfo(l);
    if (secQ && !secHit(s)) return false;
    if (conQ && !String(g.contract || '').toLowerCase().includes(conQ)) return false;
    if (txtQ && !(String(l.name || '').toLowerCase().includes(txtQ) || String(l.po_number || '').toLowerCase().includes(txtQ)
      || String(g.name || '').toLowerCase().includes(txtQ) || String(l.notes || '').toLowerCase().includes(txtQ))) return false;
    return true;
  };
  const kindOf = l => l.line_type === 'budget' ? 'BUDGET (estimate, no PO yet)' : (l.po_amount !== null && l.po_amount !== undefined ? 'PO (committed)' : 'line');
  const cap = showAll ? 200 : 40;

  if (view === 'month') {
    const mi = cfFindMonth(a.month, m.mkeys, now); const i = mi < 0 ? now : mi; const k = m.mkeys[i];
    const rows = [];
    for (const l of m.lines) {
      if (!lineOk(l)) continue;
      const v = m.entries.get(`${l.id}|${k}`); if (!v) continue;
      const { g, s } = lineInfo(l); const cur = l.currency || 'ZAR';
      rows.push({ kind: s.kind, section: s.name, counted_in_cashflow: s.in_summary !== false, contract: g.contract || null, block: g.name, line: l.name,
        po_number: l.po_number || null, type: kindOf(l), currency: cur, amount: cfR(v), usd: cfR(cfConv(v, cur, 'USD', S.rates[i])) });
    }
    rows.sort((x, y) => Math.abs(y.usd) - Math.abs(x.usd));
    return capPayload({ ...base, month: cfLabel(k), status: status(i), rate: S.rates[i],
      opening_usd: cfR(S.opening[i]), income_usd: cfR(S.income[i]), expenses_usd: cfR(S.expense[i]), net_usd: cfR(S.net[i]),
      closing_usd: cfR(S.closing[i]), closing_zar: cfR(zar(S.closing[i], i)),
      by_section: S.sections.map(x => ({ section: x.section.name, kind: x.section.kind, counted: x.included, usd: cfR(x.usd[i]) })).filter(x => x.usd),
      lines_total: rows.length, shown: Math.min(rows.length, cap), lines: rows.slice(0, cap),
      note: 'Largest first. Sections marked VAT-inclusive hold figures incl. 15% VAT.' }, 'lines');
  }

  if (view === 'po') {
    const rows = [];
    const tot = {};
    for (const l of m.lines) {
      if (!lineOk(l)) continue;
      const p = cfPo(m, l); if (p.amount === null) continue;
      const { g, s } = lineInfo(l); const cur = l.currency || 'ZAR';
      const st = Math.abs(p.unscheduled) < 0.5 ? 'fully scheduled' : (p.unscheduled < 0 ? 'scheduled MORE than the PO' : 'not fully scheduled');
      tot[cur] = tot[cur] || { po_amount_committed: 0, scheduled: 0, still_to_schedule: 0, over_scheduled: 0, lines: 0 };
      tot[cur].po_amount_committed += p.amount; tot[cur].scheduled += p.scheduled; tot[cur].lines++;
      if (p.unscheduled > 0.5) tot[cur].still_to_schedule += p.unscheduled; else if (p.unscheduled < -0.5) tot[cur].over_scheduled += -p.unscheduled;
      if (a.only_open === true && st === 'fully scheduled') continue;
      rows.push({ section: s.name, contract: g.contract || null, block: g.name, line: l.name, po_number: l.po_number || null, currency: cur,
        po_amount_committed: cfR(p.amount), scheduled: cfR(p.scheduled), still_to_schedule: cfR(p.unscheduled), status: st,
        vat: s.vat_inclusive ? 'incl. VAT' : undefined });
    }
    for (const c of Object.keys(tot)) for (const k of Object.keys(tot[c])) tot[c][k] = cfR(tot[c][k]);
    rows.sort((x, y) => Math.abs(y.still_to_schedule) - Math.abs(x.still_to_schedule));
    return capPayload({ ...base, totals_by_currency: tot, lines_total: rows.length, shown: Math.min(rows.length, cap), lines: rows.slice(0, cap),
      note: 'PO Amount = COMMITTED. Scheduled = what has been placed in months on the cashflow (all months). Still to schedule = PO amount less scheduled; '
        + 'negative = more is scheduled than the PO. Each currency on its own — not added together. These are the PO amounts Finance typed on the cashflow, not Matrix PO records.' }, 'lines');
  }

  if (view === 'lines' || secQ || conQ || txtQ) {
    const rows = [], blocks = new Map();
    for (const l of m.lines) {
      if (!lineOk(l)) continue;
      const { g, s } = lineInfo(l); const cur = l.currency || 'ZAR';
      const ser = cfLineSeries(m, l), usd = cfLineSeries(m, l, 'USD', cfRates(m, delta));
      const p = cfPo(m, l);
      const months = {}; let win = 0, winUsd = 0;
      for (const i of idx) if (ser[i]) { months[`${cfLabel(m.mkeys[i])}${m.closed[m.mkeys[i]] ? ' (actual)' : ''}`] = cfR(ser[i]); win += ser[i]; winUsd += usd[i]; }
      const bk = `${s.name} › ${g.contract ? g.contract + ' › ' : ''}${g.name}`;
      const b = blocks.get(bk) || { block: bk, kind: s.kind, usd_in_period: 0, lines: 0 }; b.usd_in_period += winUsd; b.lines++; blocks.set(bk, b);
      if (!win && !showAll && p.amount === null) continue;
      const o = { section: s.name, contract: g.contract || null, block: g.name, line: l.name, type: kindOf(l), currency: cur,
        total_in_period: cfR(win), usd_in_period: cfR(winUsd), months };
      if (l.po_number) o.po_number = l.po_number;
      if (p.amount !== null) { o.po_amount_committed = cfR(p.amount); o.still_to_schedule = cfR(p.unscheduled); }
      else if (l.po_amount !== null && l.po_amount !== undefined) o.budget_amount = cfR(l.po_amount);
      if (l.notes) o.note = trimCell(l.notes);
      rows.push(o);
    }
    if (!blocks.size) return { ...base, error: 'No cashflow line fits that section / contract / search.',
      sections: m.sections.map(s => s.name), contracts: [...new Set(m.groups.map(g => g.contract).filter(Boolean))] };
    rows.sort((x, y) => Math.abs(y.usd_in_period) - Math.abs(x.usd_in_period));
    const bl = [...blocks.values()].map(b => ({ ...b, usd_in_period: cfR(b.usd_in_period) })).sort((x, y) => Math.abs(y.usd_in_period) - Math.abs(x.usd_in_period));
    return capPayload({ ...base, period: `${cfLabel(m.mkeys[i0])} to ${cfLabel(m.mkeys[i1])}`,
      total_usd_in_period: cfR(bl.reduce((s, b) => s + b.usd_in_period, 0)), blocks: bl.slice(0, 40),
      lines_total: rows.length, shown: Math.min(rows.length, cap), lines: rows.slice(0, cap),
      note: 'Line figures are in the line\'s own currency; usd_in_period is converted at each month\'s rate. Largest first.' }, 'lines');
  }

  // ── summary (default) ──
  const months = idx.map(i => ({ month: cfLabel(m.mkeys[i]), status: status(i), rate: S.rates[i], opening_usd: cfR(S.opening[i]),
    income_usd: cfR(S.income[i]), expenses_usd: cfR(S.expense[i]), net_usd: cfR(S.net[i]),
    closing_usd: cfR(S.closing[i]), closing_zar: cfR(zar(S.closing[i], i)), shortfall: S.closing[i] < 0 || undefined }));
  const sumIdx = arr => cfR(idx.reduce((s, i) => s + arr[i], 0));
  const out = { ...base, period: `${cfLabel(m.mkeys[i0])} to ${cfLabel(m.mkeys[i1])}`,
    opening_cash_of_the_cashflow_usd: cfR(cfOpeningUsd(m, cfRates(m, delta))),
    key_figures: kp(S) };
  if (whatif) {
    out.key_figures_without_the_what_if = kp(real);
    // what the what-if does to the cash at the end of each month shown
    out.effect_on_closing_cash_usd = idx.map(i => ({ month: cfLabel(m.mkeys[i]), real: cfR(real.closing[i]), what_if: cfR(S.closing[i]),
      change: cfR(S.closing[i] - real.closing[i]) })).filter(x => x.change);
  }
  out.sections_in_period = S.sections.map(x => ({ section: x.section.name, kind: x.section.kind,
    counted_in_cashflow: x.included, usd: sumIdx(x.usd), vat: x.section.vat_inclusive ? 'figures incl. VAT' : undefined })).filter(x => x.usd);
  if (S.contracts.length) out.manufacturing_by_contract_in_period_usd = S.contracts.map(([c, ser]) => ({ contract: c, usd: sumIdx(ser) })).filter(x => x.usd);
  const lastBank = [...m.mkeys.keys()].reverse().find(i => cfBankUsd(m, m.mkeys[i]) !== null);
  if (lastBank !== undefined && !whatif) { const b = cfBankUsd(m, m.mkeys[lastBank]);
    out.bank_check = { month: cfLabel(m.mkeys[lastBank]), cash_in_bank_usd: cfR(b), cashflow_closing_usd: cfR(real.closing[lastBank]), difference_usd: cfR(b - real.closing[lastBank]) }; }
  else if (!whatif) out.bank_check = 'No month-end bank balance has been captured yet — the cashflow has not been checked against the bank.';
  out.months = months;
  return capPayload(out, 'months');
}

// ── 16-11-2026: get_build_progress — Production Progress for ANY project ────
// RLL, XRGL40 and GRN40. A port of the Matrix Production Progress screen
// (frm_production_progress.py, LIVE copy of 5 Nov 2026) and of the same
// model in send-reports (computeBuildProgress): reads v_build_progress for
// the project, build_dependencies, build_roots + stock_items for the top
// assembly (never a line of the view), and counts complete SETS recursively
// with the build ladder ("moved up"). Cards: units assembled, assembly
// completion, buildable now, secured incl. WIP and on order, lines needing
// sourcing, the gating line; plus every assembly's bands and the parts to
// source. Read-only. The older RLL tools (v_rll_* views) are unchanged.
async function bpResolveProject(arg) {
  // 24-12-2026 (c): read in pages, in id order
  const { data, error } = await fetchAll('projects', 'project_name, product, target_qty, start_date, end_date, status',
    { order: 'id', mod: q => q.not('target_qty', 'is', null) });
  if (error) return { error: `Could not read projects: ${error}` };
  const list = (data || []).filter(p => num(p.target_qty) > 0);
  const q = String(arg || '').trim().toLowerCase();
  if (!q) return { candidates: list.map(p => p.project_name) };
  let hit = list.filter(p => String(p.project_name).toLowerCase() === q);
  if (!hit.length) hit = list.filter(p => String(p.project_name).toLowerCase().includes(q));
  if (!hit.length) {
    const prod = q.includes('xrgl') ? 'XRGL' : q.includes('grn') ? 'GRN' : (q.includes('rll') || q.includes('indonesia')) ? 'RLL' : '';
    if (prod) hit = list.filter(p => String(p.project_name).toUpperCase().includes(prod) || String(p.product || '').toUpperCase().includes(prod));
  }
  if (hit.length === 1) return { project: hit[0] };
  // 26-12-2026: the same rule as rllProject(). A word such as "RLL" fits a
  // finished contract and the running one: when exactly one of the
  // contracts that fit is still
  // running, that is the one meant. A finished contract is still answered,
  // as history, when its own name is given (the exact / single-fit cases
  // above). Only several RUNNING contracts make the bot ask.
  if (hit.length > 1) {
    const running = hit.filter(p => !isCompletedStatus(p.status));
    if (running.length === 1) return { project: running[0],
      chosen: `the only contract in production that fits "${String(arg).trim()}" (not Completed)`,
      also_fits_completed: hit.filter(p => isCompletedStatus(p.status)).map(p => p.project_name) };
    if (running.length > 1) return { candidates: running.map(p => p.project_name) };
  }
  return { candidates: (hit.length ? hit : list).map(p => p.project_name) };
}

// ── 24-12-2026 (third pass): ONE build ladder for every progress tool ───────
// get_build_progress and the RLL contract tools (sub-builds completed /
// hampering / priorities, guns assembled, project progress) count from this
// one function, so they can never give different figures for the same
// contract. It is the Matrix Production Progress screen's model
// (frm_production_progress.py: _build_index, _wo_out_for, _moved,
// _moved_up_only, _built, _capacity, _node_bands, the cards, _order_rows).
//   rows        the contract's lines of v_build_progress (for RLL the lines
//               of v_rll_build_progress are the same lines — Matrix note of
//               28/10/2026)
//   top         the top assembly from loadLadderExtras (or null)
//   woMap       woOutMap() result map (or an empty Map)
//   parentNames component_id -> item name, for labels only
//   depRows     build_dependencies rows ("holds up" names only)
function buildLadder(rows, top, woMap, parentNames, depRows, target) {
  const n0 = (v, d = 0) => (v === null || v === undefined || isNaN(Number(v))) ? d : Number(v);
  const byId = new Map(), children = new Map();
  for (const r of rows) {
    if (r.component_id) byId.set(String(r.component_id), r);
    const p = r.dependant_code ? String(r.dependant_code) : '';
    if (p) { if (!children.has(p)) children.set(p, []); children.get(p).push(r); }
  }
  const partKey = r => `${String(r.item_name || '').trim().toUpperCase()}|${String(r.stock_code || '').trim().toUpperCase()}`;
  const cnt = new Map();
  for (const r of rows) if (!r.component_id) cnt.set(partKey(r), (cnt.get(partKey(r)) || 0) + 1);
  const shared = new Set([...cnt].filter(([, n]) => n > 1).map(([k]) => k));
  // 24-12-2026 (a) — 15/11/2026 (b), _wo_out_for: units of this line still
  // out on an open Work Order of this product (issued, not yet built into the
  // assembly). 0 for a shared line (one part on several lines) — never twice.
  const isShared = r => !r.component_id && shared.has(partKey(r));
  const woOutFor = r => {
    if (!woMap || !woMap.size || isShared(r)) return 0;
    const cid = String(r.component_id || '').trim();
    if (cid) return Math.max(n0(woMap.get(`C|${cid}`)), 0);
    return Math.max(n0(woMap.get(`P|${partKey(r)}`)), 0);
  };
  // + units of this line out on an open WO — their parts are inside them
  for (const r of rows) { const phys = (r.raw_store_qty === null || r.raw_store_qty === undefined) ? r.available_qty : r.raw_store_qty; r._phys_qty = Math.max(n0(phys), 0) + woOutFor(r); }
  // 24-12-2026 (a) — 15/11/2026, FINISHED GUNS COUNT IN THE BUILD LADDER
  // (_build_index): the top assembly joins the ladder like any other parent
  // (unless it is already a line of the view), so every line gets credit for
  // what is inside the finished AND delivered units. Its own _phys_qty has
  // no open-WO credit, as on the screen.
  const topCid = String((top || {}).component_id || '').trim();
  let ladderTop = '';                      // set when the top assembly was added here (it is not a line of the view)
  if (top && topCid && !byId.has(topCid)) {
    const phys = (top.raw_store_qty === null || top.raw_store_qty === undefined) ? top.available_qty : top.raw_store_qty;
    top._phys_qty = Math.max(n0(phys), 0);
    byId.set(topCid, top);
    ladderTop = topCid;
  }
  const movedUp = new Map();
  const mu = (k, path) => {
    if (movedUp.has(k)) return movedUp.get(k);
    if (path.has(k)) return 0;
    const row = byId.get(k); if (!row) return 0;
    const parent = byId.get(String(row.dependant_code || '').trim());
    if (!parent) { movedUp.set(k, 0); return 0; }
    const req = n0(row.req_per_unit) || 1;
    const v = req * (Math.max(n0(parent._phys_qty), 0) + mu(String(parent.component_id || '').trim(), new Set([...path, k])));
    movedUp.set(k, v); return v;
  };
  for (const k of byId.keys()) mu(k, new Set());
  // 24-12-2026 (a) — 09/11/2026 (b), PARTS ALREADY INSIDE ASSEMBLIES
  // (_moved_up_only): EVERY part with no component id — shared or not — gets
  // qty per parent x (parent's physical stock + the parent's own moved up).
  // (It was only the shared lines; a loose part showed as still needed while
  // it was inside built assemblies.)
  const movedUpOnly = r => {
    const cid = String(r.component_id || '').trim();
    if (!cid) {
      const parent = byId.get(String(r.dependant_code || '')); if (!parent) return 0;
      const req = n0(r.req_per_unit, 1) || 1;
      return Math.max(req * (n0(parent._phys_qty) + movedUpOnly(parent)), 0);
    }
    return cid ? Math.max(n0(movedUp.get(cid)), 0) : 0;
  };
  // 24-12-2026 (a) — _moved of 15/11/2026 (b): already built into the
  // assemblies above, plus what is out on an open WO on its way there
  const moved = r => movedUpOnly(r) + woOutFor(r);
  const parentLabel = r => { const c = String(r.dependant_code || ''); const p = byId.get(c); return p && p.item_name ? String(p.item_name) : (parentNames.get(c) || c); };
  const lineName = r => isShared(r) ? `${r.item_name || ''} · in ${parentLabel(r)}` : String(r.item_name || '');
  // 02-01-2027 — THE CENTRAL POOL (Matrix frm_production_progress.py of 02/01/2027, _in_store / _reserved):
  // once production_progress_pool_2Jan.sql is run, v_build_progress gives In store (raw_store_qty) and
  // Available (available_qty = In store less what is promised to work orders). Parts promised to a work
  // order are not "buildable now", but they are in the building: they count for Built, Secured and To
  // Order. With the view as it was the two figures are the same, so nothing here changes.
  const inStore = r => { const p = (r.raw_store_qty === null || r.raw_store_qty === undefined) ? r.available_qty : r.raw_store_qty; return Math.max(n0(p), 0); };
  const reservedOf = r => Math.max(inStore(r) - Math.max(n0(r.available_qty), 0), 0);
  const builtOf = r => inStore(r) + moved(r);
  const qtyFor = (r, mode) => { let q = n0(r.available_qty); if (mode !== 'ready') { if (r.raw_store_qty !== null && r.raw_store_qty !== undefined) q = n0(r.raw_store_qty); q += n0(r.holding_qty) + n0(r.in_process_qty); } if (mode === 'order') q += n0(r.on_order_qty); return Math.max(q, 0); };
  const capCache = new Map();
  const capacity = (r, mode, seen) => {
    const cid = r.component_id ? String(r.component_id) : `#${rows.indexOf(r)}`;
    const key = `${cid}|${mode}`;
    if (capCache.has(key)) return capCache.get(key);
    seen = new Set(seen || []); if (seen.has(cid)) return 0; seen.add(cid);
    let own = qtyFor(r, mode);
    const kids = children.get(r.component_id ? String(r.component_id) : '') || [];
    if (kids.length) {
      let fk = null;
      for (const k of kids) { const req = n0(k.req_per_unit, 1) || 1; const sets = Math.floor(capacity(k, mode, seen) / req); fk = fk === null ? sets : Math.min(fk, sets); }
      own += Math.max(fk || 0, 0);
    }
    capCache.set(key, own); return own;
  };
  const isAssembly = r => (children.get(r.component_id ? String(r.component_id) : '') || []).length > 0 || !!r.is_assembly_group || r.build_status === 'CONTAINER';
  const heldUpBy = (part, limit = 4) => {
    const cid = part.component_id ? String(part.component_id) : '', pc = part.dependant_code ? String(part.dependant_code) : '';
    let start = '';
    // (the top assembly added for the ladder is not a "holds up" start — names as before)
    if (pc && pc !== ladderTop && byId.has(pc)) start = pc; else if (cid && byId.has(cid) && isAssembly(byId.get(cid))) start = cid;
    if (!start) return '';
    const waiters = new Map();
    for (const d of depRows) { const p = d.depends_on_component_id ? String(d.depends_on_component_id) : '', c = d.component_id ? String(d.component_id) : ''; if (p && c) { if (!waiters.has(p)) waiters.set(p, []); waiters.get(p).push(c); } }
    const out = [], seen = new Set([start]), queue = [start];
    while (queue.length) { const node = queue.shift(); for (const nx of waiters.get(node) || []) { if (seen.has(nx)) continue; seen.add(nx); queue.push(nx); const r = byId.get(nx); if (r) out.push(String(r.item_name || '')); } }
    const first = byId.get(start);
    const names = (first ? [String(first.item_name || '')] : []).concat(out).filter(Boolean);
    return names.length ? names.slice(0, limit).join(', ') + (names.length > limit ? ` +${names.length - limit} more` : '') : '';
  };

  // ── cards (the screen's top row) ──
  const roots = rows.filter(r => !r.dependant_code);
  const root = roots.length ? roots[0] : top;
  let built = 0, buildable = 0, secured = 0;
  if (root && target > 0) {
    built = Math.min(Math.max(n0(root.available_qty), 0), target);
    buildable = Math.min(capacity(root, 'ready'), target);
    secured = Math.min(capacity(root, 'order'), target);
  }
  const orderRows = rows.filter(r => r.build_status !== 'CONTAINER').map(r => {
    const need = Math.max(n0(r.need_total), 0), eff = Math.max(need - moved(r), 0);
    const store = inStore(r), res = reservedOf(r);      // 02-01-2027: In store covers the need, also the promised parts
    const src = Math.max(eff - store - Math.max(n0(r.holding_qty), 0) - Math.max(n0(r.in_process_qty), 0) - Math.max(n0(r.on_order_qty), 0), 0);
    return { r, eff, src, store, res };
  });
  const toSource = orderRows.filter(x => x.src > 0).sort((a, b) => b.src - a.src);
  const asm = rows.filter(isAssembly);
  const asmPct = asm.length && target > 0 ? pyRound(asm.reduce((s, r) => s + Math.min(builtOf(r), target), 0) / (asm.length * target) * 100) : null;   // 30-12-2026: f"{pct:.0f}" of the screen
  const real = rows.filter(r => r.build_status !== 'CONTAINER');
  let gating = null, gatingRow = null;
  if (real.length) {
    const cover = r => { const need = n0(r.need_total); return need > 0 ? builtOf(r) / need : 1; };
    let lim = real[0]; for (const r of real) if (cover(r) < cover(lim)) lim = r;
    gatingRow = lim;
    const held = heldUpBy(lim), mv = moved(lim);
    gating = `${lineName(lim)} — ${Math.floor(inStore(lim))} of ${Math.floor(n0(lim.need_total))} in store`
      + (reservedOf(lim) > 0 ? ` (${Math.floor(reservedOf(lim))} of them reserved for work orders)` : '')
      + (mv > 0 ? ` (+${Math.floor(mv)} already built into assemblies)` : '') + (held ? `; holds up ${held}` : '');
  }
  // every assembly: built / buildable / in process / on order / gap (sets, capped to the target)
  const bands = r => {
    if (target <= 0) return null;
    const mv = moved(r);
    const b = Math.min(builtOf(r), target), rd = Math.min(capacity(r, 'ready') + reservedOf(r) + mv, target),   // 02-01-2027: the line's own promised units stay built
          wp = Math.min(capacity(r, 'wip') + mv, target), od = Math.min(capacity(r, 'order') + mv, target);
    return { built: Math.floor(b), buildable_now: Math.floor(Math.max(rd - b, 0)), in_process: Math.floor(Math.max(wp - rd, 0)),
             on_order: Math.floor(Math.max(od - wp, 0)), no_cover: Math.floor(Math.max(target - od, 0)) };
  };
  return { byId, children, isShared, woOutFor, moved, movedUpOnly, builtOf, inStore, reservedOf, capacity, isAssembly, heldUpBy, parentLabel, lineName,
    roots, root, built, buildable, secured, orderRows, orderOf: new Map(orderRows.map(x => [x.r, x])), toSource, asm, asmPct, real,
    gating, gatingRow, bands };
}

// What the ladder needs besides the view lines: the top assembly of the
// product (build_roots -> stock_items; store stock less quarantine PLUS the
// units dispatched to the customer on this contract), the open-Work-Order
// map, and the names of parents that are not lines of the view. A read that
// fails leaves the count as it was without it and writes a plain line into
// gaps that names the table that failed (24-12-2026 third pass, F6).
// 24-12-2026 (fourth pass, T1): the reads that need nothing but the project
// (build_roots, final_dispatches, the open-WO chain) are STARTED here, at the
// same moment as the view read, instead of after it. Their read notes are
// held and handed over in loadLadderExtras, so notes keep their order.
function startLadderExtras(product, projectName) {
  const notes = [];
  const st = _readNotes.run(notes, () => ({
    rootP: product ? dbRead('build_roots', () => supabase.from('build_roots').select('root_component_id').eq('product', product).eq('active', true).limit(1))
                   : Promise.resolve({ data: [] }),
    delP: deliveredQty(projectName),
    hqP: sentToHqQty(projectName),
    woP: woOutMap(product)
  }));
  for (const p of [st.rootP, st.delP, st.hqP, st.woP]) Promise.resolve(p).catch(() => {});   // a caller that returns early leaves no unhandled failure
  return { ...st, notes };
}
async function loadLadderExtras(product, projectName, rows, gaps, started) {
  const st = started || startLadderExtras(product, projectName);
  const readErr = (table, e) => e.db_timeout ? e.message : `Query on ${table} failed: ${e.message}`;
  // the top-assembly / parent-name read needs only build_roots and the view
  // lines, so it does not wait for the dispatches or the work orders
  const rootRes = await st.rootP;

  // parent names (labels only) and the top assembly
  const have = new Set(rows.map(r => r.component_id).filter(Boolean));
  const codes = [...new Set(rows.map(r => r.dependant_code).filter(c => c && !have.has(c)))];
  const rootCode = rootRes && !rootRes.error && rootRes.data && rootRes.data[0] ? rootRes.data[0].root_component_id : null;
  const lookCodes = [...new Set([...codes, rootCode].filter(Boolean))];
  const siP = lookCodes.length ? dbRead('stock_items', () => supabase.from('stock_items')
      .select('component_id, item_name, stock_code, stock_qty, qty_quarantine').in('component_id', lookCodes)) : null;
  if (siP) Promise.resolve(siP).catch(() => {});
  const [del, wo, hq] = await Promise.all([st.delP, st.woP, st.hqP || Promise.resolve({ qty: 0 })]);
  for (const n of st.notes) noteRead(n);
  if (hq.error && !hq.missing) gaps.push(`GRN sights sent to Rippel HQ (sight_transfers) could not be read (${hq.error}) — they are not counted as built.`);
  // the screen counts as before when one of these reads fails; so does the
  // bot, and it says so.
  if (del.error) gaps.push(`Units delivered to the customer (final_dispatches) could not be read (${del.error}) — units assembled is counted from store stock only, as before.`);
  if (wo.error) gaps.push(`Open Work Orders could not be read (${wo.error}) — units still out on an open Work Order are not counted as built, as before.`);

  const parentNames = new Map();
  let top = null, siError = null;
  if (lookCodes.length) {
    const { data: si, error: siErr } = await siP;
    if (siErr) siError = readErr('stock_items', siErr);
    for (const s of si || []) {
      parentNames.set(s.component_id, s.item_name);
      if (s.component_id === rootCode && !top) {
        // 24-12-2026 (a) — _top_assembly_row of 01/12/2026: store stock (less
        // quarantine) PLUS the units dispatched to the customer on this contract
        const in_store = Math.max(num(s.stock_qty) - num(s.qty_quarantine), 0);
        const delivered = del.qty;
        const to_hq = num(hq.qty);                       // 30-12-2026 (08/12/2026: GRN sights to HQ)
        const avail = in_store + delivered + to_hq;
        top = { component_id: rootCode, dependant_code: null, item_name: s.item_name || rootCode, stock_code: s.stock_code || '',
                available_qty: avail, raw_store_qty: avail, holding_qty: 0, in_process_qty: 0, on_order_qty: 0, _top: true,
                _in_store: in_store, _delivered: delivered, _to_hq: to_hq };
      }
    }
  }
  if (!top) {
    const effect = rows.some(r => !r.dependant_code)
      ? 'units delivered to the customer and the units inside finished units are not counted.'
      : 'units assembled / buildable now / secured show 0, and units delivered to the customer are not counted.';
    if (rootRes && rootRes.error) gaps.push(`The top assembly of ${product} could not be read from build_roots (${readErr('build_roots', rootRes.error)}) — ${effect}`);
    else if (!rootCode) gaps.push(`No active top assembly is set in build_roots for ${product || 'this project (it has no product)'} — ${effect}`);
    else if (siError) gaps.push(`The top assembly ${rootCode} could not be read from stock_items (${siError}) — ${effect}`);
    else gaps.push(`The top assembly ${rootCode} (build_roots) was not found in stock_items — ${effect}`);
  } else if (siError) gaps.push(`Parent names could not be read from stock_items (${siError}).`);
  return { top, woMap: wo.map, parentNames, rootCode };
}

async function get_build_progress(projectArg, showAll) {
  const res = await bpResolveProject(projectArg);
  if (res.error) return res;
  if (!res.project) return { error: projectArg ? `More than one project (or none) fits "${projectArg}" — say which one.` : 'Say which project.',
    projects_with_a_target: res.candidates };
  const proj = res.project;
  const name = proj.project_name;
  const target = num(proj.target_qty);
  const started = startLadderExtras(proj.product, name);   // 24-12-2026 (fourth pass, T1): side by side with the view read
  const [prog, deps] = await Promise.all([
    fetchAll('v_build_progress', '*', { mod: q => PROGRESS_ORDER(q.eq('project_name', name)), maxRows: 5000 }),
    fetchAll('build_dependencies', '*', { mod: DEPS_ORDER, maxRows: 2000 })
  ]);
  if (prog.error) return { error: prog.error };
  const rows = prog.data || [];
  if (!rows.length) return { error: `v_build_progress has no lines for project "${name}".` };
  const gaps = [];
  if (deps.error) gaps.push(`Build Sequence rules (build_dependencies) could not be read (${deps.error}) — "holds up" names are missing.`);
  const depRows = deps.error ? [] : deps.data;
  // 24-12-2026 (a): + units dispatched on this contract, + units out on open WOs
  const X = await loadLadderExtras(proj.product, name, rows, gaps, started);
  const top = X.top;
  const L = buildLadder(rows, top, X.woMap, X.parentNames, depRows, target);
  await shareLadder(proj, L, gaps);                      // 30-12-2026: universal parts (28/12/2026)
  const { built, buildable, secured, toSource, asm, asmPct, gating, bands, lineName, heldUpBy } = L;
  const n0 = (v, d = 0) => (v === null || v === undefined || isNaN(Number(v))) ? d : Number(v);
  const assemblies = asm.filter(r => r.build_status !== 'CONTAINER').map(r => ({ assembly: lineName(r), ...bands(r),
      holds_up: heldUpBy(r, 3) || undefined }))
    .sort((a, b) => (a.built - b.built) || String(a.assembly).localeCompare(String(b.assembly)));
  const cap = showAll ? 200 : 15;
  // 24-12-2026 (a): how many of the assembled units are already delivered
  const deliv = Math.floor(n0((top || {})._delivered));
  const toHq = Math.floor(n0((top || {})._to_hq));       // 30-12-2026
  const out = {
    project: name, product: proj.product || null, target: target,
    // 26-12-2026: how the contract was chosen when the name fitted several
    project_chosen_as: res.chosen || undefined,
    completed_contracts_also_fitting: (res.also_fits_completed && res.also_fits_completed.length) ? res.also_fits_completed : undefined,
    // 24-12-2026 (third pass): the project's status and dates, so a finished contract is answered as history
    status: proj.status || null, start_date: proj.start_date || null, end_date: proj.end_date || null,
    history_note: isCompletedStatus(proj.status) ? 'This contract is marked Completed in Matrix — these figures are HISTORY for a finished contract, not work in progress.' : undefined,
    project_dates: { start: proj.start_date || null, end: proj.end_date || null },
    cards: { units_assembled: `${Math.floor(built)} / ${target}`,
      units_assembled_label: (deliv <= 0 ? 'Units assembled' : `Units assembled — ${deliv} delivered to customer`)
        + (toHq > 0 ? `  —  ${toHq} sent to Rippel HQ` : ''),
      delivered_to_customer: deliv, sent_to_rippel_hq: toHq > 0 ? toHq : undefined, assembly_completion_pct: asmPct,
      // 26-12-2026: its own card on the screen — never written next to the unit count
      assembly_completion_label: 'Assembly completion (sub-assemblies built against target — a SEPARATE card, NOT the share of units assembled)',
      buildable_now: `${Math.floor(buildable)} / ${target}`, secured_incl_wip_and_on_order: `${Math.floor(secured)} / ${target}`,
      lines_needing_sourcing: toSource.length },
    gating_line: gating,
    assemblies_total: assemblies.length, assemblies_shown: Math.min(assemblies.length, cap), assemblies: assemblies.slice(0, cap),
    to_source_total: toSource.length,
    // 30-12-2026: a part other running contracts also need shows ITS SHARE of the one stock (x.sh), as the To Order tab does
    to_source: toSource.slice(0, cap).map(x => { const s = x.sh || x.r; return { line: lineName(x.r) + (x.sh && x.sh._universal ? '  (U)' : ''),
      code: x.r.stock_code || '', need: Math.floor(x.eff),
      in_store: Math.floor(x.sh ? n0(x.sh.available_qty) : (x.store === undefined ? n0(s.available_qty) : x.store)),
      reserved_for_work_orders: x.res > 0 ? Math.floor(Math.min(x.res, x.sh ? Math.max(n0(x.sh.available_qty), 0) : x.res)) : undefined,   // 02-01-2027
      holding_and_in_process: Math.floor(n0(s.holding_qty) + n0(s.in_process_qty)),
      on_order: Math.floor(n0(s.on_order_qty)), short: Math.floor(x.src),
      eta: x.r.supplier_latest_eta ? String(x.r.supplier_latest_eta).slice(0, 10) : null, eta_passed: !!x.r.eta_overdue,
      shared_between_contracts: x.sh ? x.sh._share_note : undefined }; }),
    to_source_note: toSource.some(x => x.sh) ? 'A line with shared_between_contracts is a part that more than one running contract needs: its stock is counted once and '
      + 'shared first to the contract that ends first, so its in store / on order here is THIS contract\'s share. (U) = used on more than one product. '
      + 'The assemblies, buildable now, secured and the gating line show this contract\'s own physical position (not shared).' : undefined,
    basis: 'Same method and view as the Matrix Production Progress screen (v_build_progress): complete SETS counted from the top '
      + 'assembly down, built = in store + already built into the assembly above + still out on an open Work Order. '
      + 'Units dispatched to the customer on this contract count as assembled. Material position only — not build time. '
      + 'Parts reserved for a work order (raised, not yet issued) are in store but not free: they do not count for buildable now; '
      + 'they do count for built, secured and what must still be ordered (they are not ordered again).',
    gaps
  };
  return capPayload(out, 'assemblies');
}

// ══════════════════════════════════════════════════════════════════════════
// 30-12-2026: COMPONENT ORDERING PRIORITY and PLAN A DATE
// (Matrix PRODUCTION → Component Ordering Priority, frm_ordering_priority.py)
//
// The same rules as that screen, so both give the same figures:
//   Needs Sourcing  the To Order lines of Production Progress (the ONE build
//                   ladder above, buildLadder().orderRows) for every running
//                   contract — a contract with a target that is not Completed.
//   Universal parts a part on the bill of materials of more than one running
//                   contract has ONE stock, shared first to the contract that
//                   ends first (shareBetweenContracts = share_between_
//                   contracts of frm_production_progress.py, 28/12/2026).
//   Lead time       the view v_part_lead_times_measured (days from the PO
//                   order date to the FIRST delivery: best / average / worst;
//                   a typed-in figure comes first). Without the view: the
//                   typed-in figures of part_lead_times only, and it says so.
//   Order By        the contract's end date less the lead time (average).
//   Plan a Date     the same To Order rule run for another number of units;
//                   Needed By = wanted date less assembly days; Order By =
//                   Needed By less the lead time; green / amber / red / grey.
// Read-only. Dates are South African dates (the screen runs on SA laptops).
// ══════════════════════════════════════════════════════════════════════════
const OP_SETUP_SQL = 'ordering_priority_setup_27Dec.sql';
const opN = (v, d = 0) => (v === null || v === undefined || v === '' || isNaN(Number(v))) ? d : Number(v);
const opCmp = (a, b) => (a > b) - (a < b);
// the key a part is matched on: the part number before the first '_'
// (process suffix), capitals, no spaces — part_key() of the screen and the view
const opPartKey = code => String(code ? code : '').split('_')[0].replace(/\s+/g, '').toUpperCase();
// a lead time as whole days, or null (_days)
const opDays = v => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? Math.trunc(n) : null; };
// dates as whole day numbers; null when the text is not a real date (parse_date)
const opDay = v => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v === null || v === undefined ? '' : v).slice(0, 10));
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  const t = Date.UTC(y, mo - 1, d), back = new Date(t);
  if (y < 1 || back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  return Math.round(t / 86400000);
};
const opDateOk = n => n !== null && n !== undefined && Number.isFinite(n) && n >= -719162 && n <= 2932896;   // 01/01/0001 to 31/12/9999
const opIso = n => opDateOk(n) ? new Date(n * 86400000).toISOString().slice(0, 10) : null;
const opDmy = n => { const s = opIso(n); return s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : null; };
const saToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

// is_running_contract: a target, and not Completed
const isRunningContract = p => opN((p || {}).target_qty) > 0
  && !['COMPLETED', 'COMPLETE'].includes(String((p || {}).status || '').trim().toUpperCase());

// share_between_contracts (frm_production_progress.py, 28/12/2026).
// contracts = [[project, To Order lines]]. The lines are CHANGED IN PLACE for
// every part that is on the bill of materials of more than one of these
// contracts; all other lines are left exactly as they are.
const OP_SUPPLY = ['available_qty', 'holding_qty', 'in_process_qty', 'on_order_qty'];
function shareBetweenContracts(contracts) {
  const endKey = p => [String((p || {}).end_date || '9999-12-31').slice(0, 10), String((p || {}).project_name || '')];
  const order = (contracts || []).map((c, i) => ({ c, i, k: endKey(c[0]) }))
    .sort((a, b) => opCmp(a.k[0], b.k[0]) || opCmp(a.k[1], b.k[1]) || (a.i - b.i)).map(x => x.c);
  const byPart = new Map();
  for (const [project, lines] of order) for (const ln of lines || []) {
    const key = opPartKey(ln.stock_code);
    if (!key) continue;
    if (!byPart.has(key)) byPart.set(key, []);
    byPart.get(key).push([project, ln]);
  }
  const info = new Map();
  for (const [key, pairs] of byPart) {
    const names = [];
    for (const [project] of pairs) { const n = String(project.project_name || ''); if (!names.includes(n)) names.push(n); }
    if (names.length < 2) continue;
    // what each contract's lines say today, added up per contract
    const tot = new Map();
    for (const [project, ln] of pairs) {
      const n = String(project.project_name || '');
      if (!tot.has(n)) tot.set(n, { product: String(project.product || ''), cots: false, store: '',
        available_qty: 0, holding_qty: 0, in_process_qty: 0, on_order_qty: 0 });
      const t = tot.get(n);
      for (const col of OP_SUPPLY) t[col] += Math.max(opN(ln[col]), 0);
      const store = String(ln.storeroom || '').trim();
      if (store.toUpperCase() === 'COTS STORE') t.cots = true;
      t.store = t.store || store;
    }
    // per product (two contracts of one product read the same rows)
    const prod = new Map();
    for (const t of tot.values()) {
      if (!prod.has(t.product)) prod.set(t.product, { cots: false, store: '', available_qty: 0, in_process_qty: 0 });
      const q = prod.get(t.product);
      q.available_qty = Math.max(q.available_qty, t.available_qty);
      q.in_process_qty = Math.max(q.in_process_qty, t.in_process_qty);
      q.cots = q.cots || t.cots;
      q.store = q.store || t.store;
    }
    const places = [];
    for (const [name, q] of prod) if (!q.cots) places.push([q.store || `${name} store`, q.available_qty]);
    const cots = [...prod.values()].filter(q => q.cots).map(q => q.available_qty);
    if (cots.length) places.push(['COTS Store', Math.max(...cots)]);
    const tots = [...tot.values()];
    const pool = { available_qty: places.reduce((s, p) => s + p[1], 0),
      holding_qty: Math.max(...tots.map(t => t.holding_qty)),
      in_process_qty: [...prod.values()].reduce((s, q) => s + q.in_process_qty, 0),
      on_order_qty: Math.max(...tots.map(t => t.on_order_qty)) };
    const left = { ...pool };
    const got = new Map(names.map(n => [n, { need: 0, gets: 0, to_order: 0 }]));
    for (const [project, ln] of pairs) {                     // ends-first order
      const g = got.get(String(project.project_name || ''));
      let rest = Math.max(opN(ln._effective_need), 0);
      g.need += rest;
      for (const col of OP_SUPPLY) {
        const take = Math.min(rest, left[col]);
        ln[col] = take; left[col] -= take; rest -= take; g.gets += take;
      }
      ln._needs_sourcing = rest;
      g.to_order += rest;
    }
    const universal = prod.size > 1;
    const where = places.map(([place, qty]) => `${place} ${Math.trunc(qty)}`).join(' + ');
    const total = OP_SUPPLY.reduce((s, c) => s + pool[c], 0);
    const note = (universal ? `Universal part (U): used on ${[...prod.keys()].sort(opCmp).join(' and ')}. ` : 'Needed by more than one contract. ')
      + `All stock: ${where || 'in store 0'} + Holding Store ${Math.trunc(pool.holding_qty)} + in process ${Math.trunc(pool.in_process_qty)}`
      + ` + on order ${Math.trunc(pool.on_order_qty)} = ${Math.trunc(total)}. Shared first to the contract that ends first: `
      + names.map(n => `${n} needs ${Math.trunc(got.get(n).need)}, gets ${Math.trunc(got.get(n).gets)}, to order ${Math.trunc(got.get(n).to_order)}`).join('; ') + '.';
    for (const [, ln] of pairs) { ln._shared = true; ln._universal = universal; ln._share_note = note; }
    info.set(key, { universal, note, contracts: got });
  }
  return info;
}

// The To Order lines of one contract from its reads (calc_order_rows /
// order_lines_from): the ladder works on COPIES, so the reads can be kept and
// used again (another number of units, another tool in the same round).
function opLinesFrom(rows, top, woMap) {
  const copy = (rows || []).map(r => ({ ...r }));
  const L = buildLadder(copy, top ? { ...top } : null, woMap || new Map(), new Map(), [], 0);
  return L.orderRows.map(ladderLine);
}
// 02-01-2027: one To Order line as the Matrix screen hands it on (_order_rows): with parts promised to a
// work order the line carries In store where it carried Available, so the sharing between contracts and
// the ordering tools count the promised parts as stock as well.
function ladderLine(x) {
  return { ...x.r, ...(x.res > 0 ? { available_qty: x.store } : {}), _reserved_wo: x.res || 0, _effective_need: x.eff, _needs_sourcing: x.src };
}
// Python round(x, 6): rounded from the number's exact value; an exact half goes
// to the even 6th decimal (toFixed alone would take an exact half upwards)
function pyRound6(x) {
  if (!Number.isFinite(x)) return x;
  const a = Math.abs(x);
  if (a >= 1e15) return x;
  const s = a.toFixed(90), dot = s.indexOf('.');           // toFixed gives the exact decimal value of the number
  let r;
  if (/^50*$/.test(s.slice(dot + 7))) {
    const base = Number(s.slice(0, dot + 7));
    r = (+s[dot + 6]) % 2 === 0 ? base : Number((base + 1e-6).toFixed(6));
  } else r = Number(a.toFixed(6));
  return x < 0 ? -r : r;
}
// scale_lines: the contract's build lines with the need worked out for another
// number of units (need per unit x units); stock and orders stay as they are
function opScaleLines(prog, contractTarget, target) {
  const base = opN(contractTarget);
  return (prog || []).map(r => {
    const line = { ...r };
    if (base > 0) line.need_total = pyRound6(opN(r.need_total) / base * opN(target));
    return line;
  });
}

// Every running contract with its three reads (build lines, top assembly,
// units out on work orders) and its own To Order lines — NOT yet shared.
// Kept 45 s, like the open-WO map, so the priority list, the plan and Build
// Progress asked in one conversation read the database once.
async function opRunning() {
  const v = await cached('op_running', 45000, opRunningUncached);
  // a load in which a contract could not be read is NOT kept: the next question reads again
  if (v && v.failed && v.failed.length) _cache.delete('op_running');
  return v;
}
async function opRunningUncached() {
  const pr = await fetchAll('projects', 'project_name, product, status, target_qty, start_date, end_date', { order: 'id' });
  if (pr.error) return { error: `Could not read projects: ${pr.error}` };
  const projects = (pr.data || []).filter(isRunningContract)
    .map((p, i) => ({ p, i })).sort((a, b) => opCmp(String(a.p.project_name || ''), String(b.p.project_name || '')) || (a.i - b.i)).map(x => x.p);
  const raw = [], failed = [], gaps = [];
  const loads = projects.map(async p => {
    const name = p.project_name;
    const started = startLadderExtras(p.product, name);
    const prog = await fetchAll('v_build_progress', '*', { mod: q => PROGRESS_ORDER(q.eq('project_name', name)), maxRows: 5000 });
    if (prog.error) return { p, error: prog.error };
    const g = [];
    const X = await loadLadderExtras(p.product, name, prog.data || [], g, started);
    return { p, prog: prog.data || [], top: X.top, woMap: X.woMap, gaps: g.map(t => `${name}: ${t}`) };
  });
  for (const r of await Promise.all(loads.map(x => x.catch(e => ({ error: e.message }))))) {
    if (!r.p) { failed.push(`a contract: ${r.error}`); continue; }
    if (r.error) { failed.push(`${r.p.project_name}: ${r.error}`); continue; }
    r.lines = opLinesFrom(r.prog, r.top, r.woMap);
    raw.push(r);
    gaps.push(...r.gaps);
  }
  return { projects, raw, failed, gaps };
}

// The lead times: ({part key: view row}, view error) + the typed-in figures.
// view error: '' = read; 'missing' = the view is not on this database;
// otherwise the reason it could not be read.
function opLeads() { return cached('op_leads', 45000, opLeadsUncached); }
async function opLeadsUncached() {
  const leads = new Map(), typed = new Map();
  let viewError = '';
  const v = await fetchAll('v_part_lead_times_measured', '*', { order: 'part_key', maxRows: 200000 });
  if (v.error) {
    const low = String(v.error).toLowerCase();
    viewError = (low.includes('does not exist') || low.includes('42p01') || low.includes('pgrst205') || low.includes('could not find')) ? 'missing' : String(v.error);
  } else for (const r of v.data || []) { const k = String(r.part_key || ''); if (k) leads.set(k, r); }
  // db_manager.get_all_part_lead_times: longest first; the last row of a part number is the one kept
  const t = await fetchAll('part_lead_times', '*', { mod: q => q.order('lead_days', { ascending: false }).order('id', { ascending: true }) });
  let typedError = '';
  if (t.error) typedError = String(t.error);
  else for (const r of t.data || []) { const k = opPartKey(r.stock_code); if (k) typed.set(k, r); }
  // never kept when a read failed: the next question tries again
  // never kept when a read failed for another reason than "not on this database": the next question reads again
  return { leads, typed, viewError, typedError, error: ((viewError && viewError !== 'missing') || typedError) ? 'a lead-time read failed' : undefined };
}

// lead_for: the lead-time facts of one part
function opLeadFor(code, leads, typed, viewOk) {
  const key = opPartKey(code);
  const t = typed.get(key) || {};
  if (viewOk) {
    const v = leads.get(key) || {};
    const days = opDays(v.lead_days), measured = opDays(v.measured_days), typedDays = opDays(v.typed_days);
    const source = days === null ? 'No history'
      : (typedDays !== null && measured !== null) ? `Typed in (measured ${measured})`
      : typedDays !== null ? 'Typed in' : 'Measured';
    return { lead_days: days, source, supplier: String(v.supplier || t.supplier || ''),
      complete: v.complete_days === undefined ? null : v.complete_days, best: v.best_days === undefined ? null : v.best_days,
      worst: v.worst_days === undefined ? null : v.worst_days, longest: v.longest_days === undefined ? null : v.longest_days,
      promised: v.promised_days === undefined ? null : v.promised_days,
      based_on: Math.trunc(opN(v.based_on)), steps: String(v.steps || '') };
  }
  const days = opDays(t.lead_days);
  return { lead_days: days, source: days !== null ? 'Typed in' : 'No history', supplier: String(t.supplier || ''),
    complete: null, best: null, worst: null, longest: null, promised: null, based_on: 0, steps: '' };
}

// combine_lines: one row per part of a contract (whole units per line, so
// the total is the total of the To Order tab)
function opCombine(lines) {
  const out = [], index = new Map();
  for (const r of lines || []) {
    const key = `${opPartKey(r.stock_code)}\u0001${String(r.item_name || '').trim().toUpperCase()}`;
    let row = index.get(key);
    if (!row) {
      row = { item_name: String(r.item_name || '').trim(), stock_code: String(r.stock_code || '').trim(),
        needs: 0, effective_need: 0, lines: 0, universal: false, share_note: '' };
      index.set(key, row); out.push(row);
    }
    row.universal = row.universal || !!r._universal;
    row.share_note = row.share_note || String(r._share_note || '');
    row.needs += Math.trunc(Math.max(opN(r._needs_sourcing), 0));
    row.effective_need += Math.trunc(Math.max(opN(r._effective_need), 0));
    row.lines += 1;
  }
  return out;
}

// combine_plan_lines: one row per part for the plan. pooled = the plan is for
// another number of units than the contract's own target: the part is then
// worked out as a whole (its lines' need added up, less its supply added up).
function opCombinePlan(lines, pooled) {
  const out = [], index = new Map();
  for (const r of lines || []) {
    const key = `${opPartKey(r.stock_code)}\u0001${String(r.item_name || '').trim().toUpperCase()}`;
    let row = index.get(key);
    if (!row) {
      row = { item_name: String(r.item_name || '').trim(), stock_code: String(r.stock_code || '').trim(),
        needs: 0, effective_need: 0, on_order: 0, eta: null, lines: 0, _eff: 0, _supply: 0, universal: false, share_note: '' };
      index.set(key, row); out.push(row);
    }
    row.universal = row.universal || !!r._universal;
    row.share_note = row.share_note || String(r._share_note || '');
    row.needs += Math.trunc(Math.max(opN(r._needs_sourcing), 0));
    row._eff += Math.max(opN(r._effective_need), 0);
    row._supply += Math.max(opN(r.available_qty), 0) + Math.max(opN(r.holding_qty), 0)
      + Math.max(opN(r.in_process_qty), 0) + Math.max(opN(r.on_order_qty), 0);
    row.on_order += Math.trunc(Math.max(opN(r.on_order_qty), 0));
    const eta = opDay(r.supplier_latest_eta);
    if (eta !== null && (row.eta === null || eta > row.eta)) row.eta = eta;
    row.lines += 1;
  }
  for (const row of out) {
    row.effective_need = Math.trunc(row._eff);
    if (pooled) row.needs = Math.trunc(Math.max(row._eff - row._supply, 0));
  }
  return out;
}

// build_rows: the rows of the priority list, sorted — no lead time first
// (unknown risk), then the longest lead time first; covered parts last
function opBuildRows(contracts, leads, typed, viewOk, showCovered, today) {
  const rows = [];
  for (const [project, parts] of contracts) for (const p of parts) {
    const needs = Math.trunc(opN(p.needs));
    if (needs <= 0 && !showCovered) continue;
    const lt = opLeadFor(p.stock_code, leads, typed, viewOk);
    const end = opDay(project.end_date);
    let due = (end === null || lt.lead_days === null) ? null : end - lt.lead_days;
    if (!opDateOk(due)) due = null;
    rows.push({ item_name: p.item_name || '', stock_code: p.stock_code || '', product: String(project.product || ''),
      contract: String(project.project_name || ''), end_date: project.end_date || null, needs,
      universal: !!p.universal, share_note: p.share_note || '', covered: needs <= 0, order_by: due,
      past: due !== null && due < today && needs > 0, ...lt });
  }
  return rows.map((r, i) => ({ r, i })).sort((a, b) =>
    ((a.r.covered ? 1 : 0) - (b.r.covered ? 1 : 0))
    || ((a.r.lead_days === null ? 0 : 1) - (b.r.lead_days === null ? 0 : 1))
    || ((b.r.lead_days || 0) - (a.r.lead_days || 0))
    || (b.r.needs - a.r.needs)
    || opCmp(a.r.item_name, b.r.item_name) || opCmp(a.r.contract, b.r.contract) || (a.i - b.i)).map(x => x.r);
}
// matches: the Find box — every word typed is somewhere in the part's name,
// part number, supplier, contract, product or kind; (U) lists the universal parts
function opMatches(row, text) {
  const words = String(text || '').toUpperCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  let hay = ['item_name', 'stock_code', 'supplier', 'contract', 'product', 'kind'].map(k => String(row[k] || '')).join(' ').toUpperCase();
  if (row.universal) hay += ' (U) UNIVERSAL';
  return words.every(w => hay.includes(w));
}
const opBand = r => r.covered ? 'covered' : r.lead_days === null ? 'no lead time' : r.lead_days > 90 ? 'over 90 days'
  : r.lead_days >= 30 ? '30 to 90 days' : 'under 30 days';
const opViewNote = e => e === 'missing'
  ? `The measured lead times are not on this database (${OP_SETUP_SQL} not run) — typed-in lead times only.`
  : e ? `The measured lead times could not be read (${String(e).slice(0, 120)}) — typed-in lead times only for this answer.` : null;
const OP_SHARE_HINT = '(U) = universal part: used on more than one product. Its stock in every store is counted once and '
  + 'shared between the running contracts, first to the contract that ends first.';

// which running contracts an answer is for: product and / or contract name
function opWanted(projects, productArg, projectArg) {
  let out = projects.slice(), note;
  const pq = String(productArg || '').trim().toUpperCase();
  if (pq && !/^ALL\b/.test(pq)) {
    out = out.filter(p => { const u = String(p.product || '').trim().toUpperCase(); return u && (u === pq || u.includes(pq) || pq.includes(u)); });
    if (!out.length) return { error: `No running contract for product "${String(productArg).trim()}".` };
  }
  const cq = String(projectArg || '').trim().toLowerCase();
  if (cq && !/^all\b/.test(cq)) {
    let hit = out.filter(p => String(p.project_name || '').toLowerCase() === cq);
    if (!hit.length) hit = out.filter(p => String(p.project_name || '').toLowerCase().includes(cq));
    if (!hit.length) {
      const prod = cq.includes('xrgl') ? 'XRGL' : cq.includes('grn') ? 'GRN' : (cq.includes('rll') || cq.includes('indonesia')) ? 'RLL' : '';
      if (prod) hit = out.filter(p => String(p.project_name || '').toUpperCase().includes(prod) || String(p.product || '').toUpperCase().includes(prod));
      if (hit.length) note = `No running contract is called "${String(projectArg).trim()}" — answered for the running ${prod} contract(s): ${hit.map(p => p.project_name).join(', ')}. `
        + 'A Completed contract needs no ordering and is not on this list.';
    }
    if (!hit.length) return { error: `No running contract fits "${String(projectArg).trim()}". Only a contract with a target that is not Completed needs ordering.` };
    out = hit;
  }
  return { wanted: out, note };
}

async function get_ordering_priority(args = {}) {
  const [run, lt] = await Promise.all([opRunning(), opLeads()]);
  if (run.error) return { error: run.error };
  const running = run.projects.map(p => ({ contract: p.project_name, product: p.product || null, target: opN(p.target_qty),
    end_date: p.end_date ? String(p.end_date).slice(0, 10) : null }));
  if (!run.projects.length) return { running_contracts: [], note: 'No running contract: a contract shows on Component Ordering Priority when it has a target and is not Completed.' };
  const w = opWanted(run.projects, args.product, args.project);
  if (w.error) return { error: w.error, running_contracts: running };
  const today = opDay(args._today || saToday());
  // ALL running contracts are shared, whatever is asked for (as the screen does)
  const shared = run.raw.map(r => [r.p, r.lines.map(l => ({ ...l }))]);
  shareBetweenContracts(shared);
  const wantedSet = new Set(w.wanted);
  const contracts = [], checks = [];
  for (let i = 0; i < run.raw.length; i++) {
    const r = run.raw[i];
    if (!wantedSet.has(r.p)) continue;
    const parts = opCombine(shared[i][1]);
    contracts.push([r.p, parts]);
    const assemblies = r.prog.filter(x => x.build_status === 'CONTAINER').length;
    const toOrder = parts.filter(p => Math.trunc(opN(p.needs)) > 0).length;
    checks.push(`${r.p.project_name}: bill of materials ${r.prog.length} lines = ${assemblies} assemblies + ${r.prog.length - assemblies} part lines = `
      + `${parts.length} different parts: ${toOrder} to order, ${parts.length - toOrder} covered`);
  }
  const notRead = w.wanted.filter(p => !run.raw.some(r => r.p === p)).map(p => p.project_name);
  const viewOk = !lt.viewError;
  const every = opBuildRows(contracts, lt.leads, lt.typed, viewOk, args.include_covered === true, today);
  const find = String(args.part || '').trim();
  const rows = every.filter(r => opMatches(r, find));
  const need = rows.filter(r => !r.covered);
  const cap = args.show_all === true ? 60 : 15;
  const few = rows.length <= 5;                 // one part asked for: give its steps and where its stock is counted
  const gaps = [...run.gaps];
  if (run.failed.length) gaps.unshift(`NOT SHARED CORRECTLY — could not read ${run.failed.map(f => String(f).slice(0, 80)).join('; ')}. `
    + 'Parts that contract also needs may show too little to order.');
  const vn = opViewNote(lt.viewError); if (vn) gaps.push(vn);
  if (lt.typedError) gaps.push(`The typed-in lead times (part_lead_times) could not be read (${lt.typedError.slice(0, 120)}).`);
  const out = {
    as_at_date: opIso(today),
    asked_for: { product: args.product || 'all products', contract: w.wanted.length === run.projects.length ? 'all running contracts' : w.wanted.map(p => p.project_name).join(', '),
      find: find || undefined, covered_parts_included: args.include_covered === true, contract_note: w.note },
    running_contracts: running,
    contracts_that_could_not_be_read: notRead.length ? { contracts: notRead,
      warning: 'These contracts are NOT in the list below — their parts could not be read. Do not say that nothing has to be ordered for them.' } : undefined,
    summary: { parts_to_order: need.length, with_no_lead_time: need.filter(r => r.lead_days === null).length,
      past_their_order_by_date: need.filter(r => r.past).length, covered: rows.length - need.length || undefined,
      // 30-12-2026 (c): counted over the WHOLE list, so the bot need not guess it from the rows shown
      no_lead_time_and_no_supplier: need.filter(r => r.lead_days === null && !r.supplier).length,
      no_lead_time_but_a_supplier_is_known: need.filter(r => r.lead_days === null && !!r.supplier).length,
      find_matches: find ? `${rows.length} of ${every.length} lines` : undefined },
    check_against_bill_of_materials: checks,
    rows_total: rows.length, rows_shown: Math.min(rows.length, cap),
    rows: rows.slice(0, cap).map((r, i) => ({
      rank: i + 1, item: r.item_name + (r.universal ? '  (U)' : ''), part_no: r.stock_code || null, product: r.product || null, contract: r.contract,
      needs_sourcing: r.covered ? 'covered' : r.needs, supplier: r.supplier || null,
      best_days: r.best, lead_avg_days: r.lead_days, worst_days: r.worst, complete_days: r.complete, promised_days: r.promised,
      based_on_po_lines: r.based_on || null, lead_time_source: r.source, lead_time_band: opBand(r),
      order_by: r.order_by === null ? (opDay(r.end_date) === null && r.lead_days !== null ? 'no end date on the contract' : null) : opDmy(r.order_by),
      order_by_date_passed: r.past || undefined,
      steps: few && r.steps ? r.steps : undefined,
      where_its_stock_is_counted: (few || r.universal) && r.share_note ? r.share_note : undefined })),
    column_meanings: {
      needs_sourcing: 'How many must still be ORDERED for the contract: what it needs, less in store, Holding, in process, on order and already built into assemblies. The same figure as the To Order tab of Production Progress. "covered" = nothing left to order.',
      lead_avg_days: 'The lead time used: the AVERAGE days from the PO order date to the FIRST delivery, over this supplier\'s past orders on all contracts. The list is ranked on it. null = no lead time known.',
      best_days_worst_days: 'The quickest and the slowest this supplier has delivered (PO order date to first delivery).',
      complete_days: 'Days from the PO order date until the LAST delivery of an order — for information.',
      promised_days: 'The days the supplier committed to on the PO.',
      based_on_po_lines: 'How many past PO lines the figures were measured from. 1 = one single order: treat with care.',
      order_by: 'The latest date to place the order: the contract\'s end date less the average lead time.' },
    universal_parts: rows.some(r => r.universal) ? OP_SHARE_HINT : undefined,
    basis: 'Same rules as the Matrix screen PRODUCTION → Component Ordering Priority: parts with no lead time first (unknown risk), then the longest average lead time first. '
      + 'Nothing here is an order: it is the list of what must still be ordered.',
    gaps
  };
  capPayload(out, 'rows');
  out.rows_shown = out.rows.length;
  // 30-12-2026 (c): said in the answer itself
  if (out.rows.length < out.rows_total) out.list_was_cut = `Only the first ${out.rows.length} of ${out.rows_total} lines are given here, in the order of the list. `
    + `About the other ${out.rows_total - out.rows.length} you know ONLY the counts in "summary". Do not write "all", "any", "most" or "none" of them about anything else.`;
  out.how_to_answer = 'Give the summary counts and the lines as they are. Do NOT add action points, key actions, takeaways or advice of your own '
    + '(no "establish suppliers", "source immediately", "order today"). If the person asks what to do, answer then, and say it is your reading, not a Matrix rule.';
  return out;
}

// order_status / on_order_status / plan_rows of the Plan a Date page
const opOrderStatus = (orderBy, today, amber) => {
  if (orderBy === null) return 'grey';
  const left = orderBy - today;
  return left < 0 ? 'red' : left <= Math.max(Math.trunc(amber || 0), 0) ? 'amber' : 'green';
};
const opOnOrderStatus = (eta, neededBy, amber, today) => {
  if (eta === null || neededBy === null) return 'grey';
  const spare = neededBy - eta;
  if (spare < 0) return 'red';
  if (today !== null && today !== undefined && eta < today) return neededBy < today ? 'red' : 'amber';
  return spare <= Math.max(Math.trunc(amber || 0), 0) ? 'amber' : 'green';
};
const OP_STATUS_TEXT = { green: 'In time', amber: 'Order soon', red: 'Too late', grey: 'Cannot judge' };
function opPlanRows(parts, leads, typed, viewOk, wanted, assemblyDays, amberDays, today) {
  const neededBy = wanted - Math.max(Math.trunc(assemblyDays || 0), 0);
  const rows = [];
  for (const p of parts || []) {
    const lt = opLeadFor(p.stock_code, leads, typed, viewOk);
    const base = { item_name: p.item_name || '', stock_code: p.stock_code || '', universal: !!p.universal,
      share_note: p.share_note || '', needed_by: neededBy, ...lt };
    if ((p.needs || 0) > 0) {
      let due = lt.lead_days === null ? null : neededBy - lt.lead_days;
      if (!opDateOk(due)) due = null;
      rows.push({ ...base, kind: 'To order', qty: p.needs, order_by: due, eta: null,
        days_left: due === null ? null : due - today, status: opOrderStatus(due, today, amberDays) });
    }
    if ((p.on_order || 0) > 0 && (p.effective_need || 0) > 0) {
      const eta = p.eta;
      rows.push({ ...base, kind: 'On order', qty: p.on_order, overdue: eta !== null && eta < today, order_by: null, eta,
        days_left: eta === null ? null : neededBy - eta, status: opOnOrderStatus(eta, neededBy, amberDays, today) });
    }
  }
  const rank = { red: 0, amber: 1, grey: 2, green: 3 };
  const when = r => r.order_by !== null ? r.order_by : (r.eta !== null ? r.eta : Number.MAX_SAFE_INTEGER);
  return rows.map((r, i) => ({ r, i })).sort((a, b) => (rank[a.r.status] - rank[b.r.status]) || (when(a.r) - when(b.r))
    || opCmp(a.r.item_name, b.r.item_name) || opCmp(a.r.kind, b.r.kind) || (a.i - b.i)).map(x => x.r);
}
function opPlanStatusText(r) {
  if (r.kind === 'To order') {
    if (r.status === 'grey') return 'No lead time';
    if (r.status === 'red') return `Too late by ${Math.abs(r.days_left)} d`;
    return OP_STATUS_TEXT[r.status];
  }
  if (r.status === 'grey') return 'On order, no date';
  if (r.overdue) return 'Promised date passed';
  if (r.status === 'red') return `Arrives ${Math.abs(r.days_left)} d late`;
  if (r.status === 'amber') return 'Arrives just in time';
  return 'Arrives in time';
}
// dd/mm/yyyy as typed on the page (also d/m/yy and yyyy-mm-dd) -> day number
function opUserDate(text) {
  const s = String(text || '').trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return opDay(`${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`);
  // the page's formats: d/m/yyyy, d/m/yy, d-m-yyyy, d.m.yyyy (one kind of separator; a 2-digit year only with "/")
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(s) || /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(s) || /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s);
  if (!m) return null;
  let y = +m[3];
  if (m[3].length === 2) y += y <= 68 ? 2000 : 1900;
  return opDay(`${String(y).padStart(4, '0')}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`);
}

async function get_order_plan(args = {}) {
  const [run, lt] = await Promise.all([opRunning(), opLeads()]);
  if (run.error) return { error: run.error };
  const names = run.projects.map(p => p.project_name);
  if (!String(args.project || '').trim()) return { error: 'Say which contract the plan is for.', running_contracts: names };
  const w = opWanted(run.projects, null, args.project);
  if (w.error) return { error: w.error, running_contracts: names };
  if (w.wanted.length !== 1) return { error: `More than one running contract fits "${String(args.project).trim()}" — say which one.`, running_contracts: w.wanted.map(p => p.project_name) };
  const project = w.wanted[0];
  const mine = run.raw.find(r => r.p === project);
  if (!mine) return { error: `The build lines of ${project.project_name} could not be read: ${run.failed.filter(f => String(f).startsWith(project.project_name + ':')).join('; ') || 'no lines'}` };
  // a whole number as the page takes it (digits only)
  const whole = v => (typeof v === 'number' ? Number.isInteger(v) : /^\d+$/.test(String(v).trim())) ? Number(v) : NaN;
  if (run.failed.length) return { error: `Could not work it out: ${run.failed.map(f => String(f).slice(0, 160)).join('; ')}. `
    + 'Every running contract must be read for the plan, because parts they share are handed out between them (the Plan a Date page stops in the same way). Ask again in a moment.' };
  const units = whole(args.units);
  if (!Number.isInteger(units) || units < 1 || units > 100000) return { error: 'Units must be a whole number, 1 or more.' };
  const today = opDay(args._today || saToday());
  const wanted = opUserDate(args.wanted_date);
  if (wanted === null) return { error: 'Give the date the first units are wanted as DD/MM/YYYY (or YYYY-MM-DD).' };
  const thisYear = +opIso(today).slice(0, 4), wy = +opIso(wanted).slice(0, 4);
  if (wy < thisYear - 1 || wy > thisYear + 10) return { error: `Check the year of the date: it must be between ${thisYear - 1} and ${thisYear + 10}.` };
  const mode = /total|start/i.test(String(args.mode || '')) ? 'total' : 'more';
  let assembly = 0;
  if (args.assembly_days !== undefined && args.assembly_days !== null && args.assembly_days !== '') {
    assembly = whole(args.assembly_days);
    if (!Number.isInteger(assembly) || assembly < 0 || assembly > 999) return { error: 'Assembly days must be a whole number from 0 to 999, or left out.' };
  }
  let amber = 14;
  if (args.amber_days !== undefined && args.amber_days !== null && args.amber_days !== '') {
    amber = whole(args.amber_days);
    if (!Number.isInteger(amber) || amber < 0 || amber > 365) return { error: 'Amber days must be a whole number from 0 to 365.' };
  }
  // units already built on the contract, as Production Progress counts them
  const built = Math.trunc(Math.max(opN((mine.top || {}).available_qty), 0));
  const target = Math.max(units, 0) + (mode === 'more' ? Math.max(built, 0) : 0);
  const lines = opLinesFrom(opScaleLines(mine.prog, project.target_qty, target), mine.top, mine.woMap);
  // a part other running contracts also need is shared with them (they stay
  // at their own targets; this contract keeps its own end date for the sharing)
  const together = [[project, lines]];
  for (const r of run.raw) if (r.p !== project) together.push([r.p, r.lines.map(l => ({ ...l }))]);
  shareBetweenContracts(together);
  const same = Math.abs(opN(project.target_qty) - target) < 1e-9;
  const parts = opCombinePlan(lines, !same);
  const viewOk = !lt.viewError;
  const every = opPlanRows(parts, lt.leads, lt.typed, viewOk, wanted, assembly, amber, today);
  const find = String(args.part || '').trim();
  const rows = every.filter(r => opMatches(r, find));
  const count = s => rows.filter(r => r.status === s).length;
  const dates = rows.filter(r => r.order_by !== null).map(r => r.order_by);
  const cap = args.show_all === true ? 60 : 15;
  const few = rows.length <= 5;
  const gaps = [...run.gaps];
  if (run.failed.length) gaps.unshift(`NOT SHARED CORRECTLY — could not read ${run.failed.map(f => String(f).slice(0, 80)).join('; ')}. `
    + 'Parts that contract also needs may show too little to order.');
  const vn = opViewNote(lt.viewError); if (vn) gaps.push(vn);
  if (lt.typedError) gaps.push(`The typed-in lead times (part_lead_times) could not be read (${lt.typedError.slice(0, 120)}).`);
  const neededBy = wanted - assembly;
  const out = {
    as_at_date: opIso(today),
    contract: project.project_name, product: project.product || null, contract_target: opN(project.target_qty),
    contract_note: w.note,
    plan: { units_asked: units, counted: mode === 'more' ? `${built} already built + ${units} more` : 'from the start of the contract',
      parts_worked_out_for_units: target, first_units_wanted: opDmy(wanted), assembly_days: assembly,
      parts_needed_by: opDmy(neededBy), amber_days: amber,
      rule: 'Order By = Needed By less the average lead time. Needed By = the wanted date less the assembly days.' },
    summary: { lines: rows.length, green_in_time: count('green'), amber_order_soon: count('amber'), red_too_late: count('red'),
      grey_cannot_be_judged: count('grey'), earliest_order_by: dates.length ? opDmy(Math.min(...dates)) : null,
      find_matches: find ? `${rows.length} of ${every.length} lines` : undefined,
      nothing_to_do: every.length ? undefined : 'Nothing has to be ordered and nothing is on order for this plan.' },
    rows_total: rows.length, rows_shown: Math.min(rows.length, cap),
    rows: rows.slice(0, cap).map(r => ({
      item: r.item_name + (r.universal ? '  (U)' : ''), part_no: r.stock_code || null, what: r.kind, qty: r.qty, supplier: r.supplier || null,
      best_days: r.best, lead_avg_days: r.lead_days, worst_days: r.worst,
      order_by: r.kind === 'To order' ? opDmy(r.order_by) : undefined,
      supplier_promised_date: r.kind === 'On order' ? opDmy(r.eta) : undefined,
      days_left: r.days_left, needed_by: opDmy(r.needed_by), colour: r.status, status: opPlanStatusText(r),
      steps: few && r.steps ? r.steps : undefined,
      where_its_stock_is_counted: (few || r.universal) && r.share_note ? r.share_note : undefined })),
    column_meanings: {
      what: 'To order = still has to be ordered. On order = a purchase order is already out for it.',
      days_left: 'To order: days from today to the Order By date; a minus figure = that date has passed. On order: days between the supplier\'s promised date and Needed By; a minus figure = it arrives late.',
      colour: 'green = in time; amber = order soon (or the PO\'s promised date has passed); red = too late for the wanted date at the average lead time; grey = cannot be judged (no lead time, or no promised date).' },
    universal_parts: rows.some(r => r.universal) ? OP_SHARE_HINT : undefined,
    basis: 'Same rules as the Plan a Date page of Matrix Component Ordering Priority: the To Order calculation of Production Progress run for that number of units. '
      + 'Matrix does not hold a build time: assembly days is what the person gives (0 if not given). Nothing is saved or ordered.',
    gaps
  };
  capPayload(out, 'rows');
  out.rows_shown = out.rows.length;
  // 30-12-2026 (c): said in the answer itself
  if (out.rows.length < out.rows_total) out.list_was_cut = `Only the first ${out.rows.length} of ${out.rows_total} lines are given here, in the order of the list. `
    + `About the other ${out.rows_total - out.rows.length} you know ONLY the counts in "summary". Do not write "all", "any", "most" or "none" of them about anything else.`;
  out.how_to_answer = 'Give the summary counts and the lines as they are. Do NOT add action points, key actions, takeaways or advice of your own '
    + '(no "establish suppliers", "source immediately", "order today"). If the person asks what to do, answer then, and say it is your reading, not a Matrix rule.';
  return out;
}

// 30-12-2026 — the To Order lines of a ladder, SHARED with the other running
// contracts (Production Progress 28/12/2026: _order_rows with _others). Only
// the needs-sourcing figure of a shared line changes (x.src) and its share of
// the stock is kept beside it (x.sh); the view lines themselves are NOT
// touched, so bars, buildable now, secured and the gating line stay this
// contract's own physical position, as on the screen. A contract that is not
// running (Completed, or no target) is not shared.
async function shareLadder(proj, L, gaps) {
  if (!proj || !isRunningContract(proj)) return;
  const run = await opRunning();
  if (run.error) { gaps.push(`NOT SHARED — the other running contracts could not be read (${run.error}), so parts they also need may be counted twice.`); return; }
  const me = String(proj.project_name || '');
  const failed = run.failed.filter(f => !String(f).startsWith(`${me}:`));
  if (failed.length) gaps.push(`NOT SHARED — could not read ${failed.map(f => String(f).slice(0, 80)).join('; ')}, so parts those contracts also need may be counted twice.`);
  const others = run.raw.filter(r => String(r.p.project_name || '') !== me);
  if (!others.length) return;
  const mine = L.orderRows.map(ladderLine);
  shareBetweenContracts([[proj, mine], ...others.map(r => [r.p, r.lines.map(l => ({ ...l }))])]);
  L.orderRows.forEach((x, i) => { const ln = mine[i]; if (ln._shared) { x.src = ln._needs_sourcing; x.sh = ln; } });
  L.toSource = L.orderRows.filter(x => x.src > 0).sort((a, b) => b.src - a.src);
}

// ══════════════════════════════════════════════════════════════════════════
// 30-12-2026: get_castings_status — the two X-rayed castings (Housing Front
// Main, Rear Cross) on the route Vestcast → Rippel → Gammex X-ray → Rippel,
// as the Matrix Castings Process screen (frm_castings_process.py, tabs ① to
// ④) reads it: load_state, batch_state, batch_step, to_confirm, to_sign.
// Quantities come from the deliveries and ESOs themselves; casting_batches
// only links them. NOT read here (the screen's tab ③ shows them): castings
// that went to Gammex the old way (Book Arrival / the ESO screen).
// Read-only.
// ══════════════════════════════════════════════════════════════════════════
const CAST_NAMES = { '4E1-1A-AA': 'Housing Front Main', '4E1-3A-AZ': 'Rear Cross' };
const castInt = v => { const n = Number(v); return Number.isFinite(n) ? Math.trunc(n) : 0; };
const castBase = code => String(code || '').trim().split(' Rev')[0].split(' rev')[0].trim().split('_')[0].toUpperCase();
const castName = code => CAST_NAMES[castBase(code)] || '';
async function castByIds(table, cols, ids) {
  const out = new Map();
  const list = [...new Set(ids.filter(i => i !== null && i !== undefined))].sort((a, b) => (a > b) - (a < b));
  for (let i = 0; i < list.length; i += 100) {
    const part = await fetchAll(table, cols, { order: 'id', mod: q => q.in('id', list.slice(i, i + 100)) });
    if (part.error) return { error: part.error };
    for (const r of part.data) out.set(r.id, r);
  }
  return { map: out };
}
function castBatchState(b) {
  if (b.status === 'PENDING') return 'Booking not finished';
  if (!b._d) return 'Delivery not found';
  if (!b._visual_done) return 'Waiting for visual QC';
  if (b._vok <= 0) return 'All rejected at visual QC — RN to Vestcast';
  const bits = [];
  if (b._ready) bits.push(`${b._ready} in Holding _C`);
  if (b._out) bits.push(`${b._out} at Gammex`);
  if (b._xwait) bits.push(`${b._xwait} back, X-ray result to book`);
  if (bits.length) return bits.join(' · ');
  if (b.grn_number) return `Done — Vestcast slip ${b.grn_number}`;
  if (b._xok <= 0) return 'Done — all failed, nothing to pay Vestcast';
  return 'All X-rayed — make the Vestcast slip';
}
function castBatchStep(b) {
  if (b.status === 'PENDING' || !b._d) return 0;
  if (!b._visual_done) return 1;
  if (b._xwait) return 4;
  if (b._ready) return 2;
  if (b._out) return 3;
  if (b._resolved && !b.grn_number && b._xok) return 1;
  return 0;
}
async function get_castings_status(args = {}) {
  const cb = await fetchAll('casting_batches', '*', { order: 'id', maxRows: 20000 });
  if (cb.error) return { error: /does not exist|could not find|42p01|pgrst205/i.test(String(cb.error))
    ? 'The Castings Process tables are not on this database (casting_batches_setup_10Dec.sql).' : cb.error };
  const rows = cb.data || [];
  const live = t => rows.filter(r => r.row_type === t && r.status !== 'FAILED').map(r => ({ ...r }));
  const batches = live('BATCH'), sends = live('SEND'), xrays = live('XRAY');
  const gaps = [];
  const [dels, sos] = await Promise.all([
    castByIds('po_deliveries', 'id, qty_delivered, qty_passed_qc, qty_rejected, qc_status, delivery_date, delivery_note, line_ref', [...batches, ...xrays].map(r => r.delivery_id)),
    castByIds('service_orders', 'id, so_number, status, qty_sent, qty_returned, notes, to_facility, raised_date', sends.map(s => s.so_id))
  ]);
  if (dels.error) return { error: dels.error };
  if (sos.error) return { error: sos.error };
  const hasConfirm = rows.some(r => Object.prototype.hasOwnProperty.call(r, 'eso_confirmed_at'));
  for (const x of xrays) {
    const d = dels.map.get(x.delivery_id) || null;
    const done = !!d && String(d.qc_status || '') === 'Complete';
    x._d = d; x._back = d ? castInt(d.qty_delivered) : 0;
    x._waiting = !!d && String(d.qc_status || '') === 'Awaiting QC';
    x._ok = done ? castInt(d.qty_passed_qc) : 0; x._rej = done ? castInt(d.qty_rejected) : 0; x._done = done;
  }
  for (const s of sends) {
    const so = sos.map.get(s.so_id) || null;
    const rev = !!so && String(so.notes || '').trim().toUpperCase().startsWith('REVERSED');
    const isLive = s.status === 'DONE' && !rev;
    s._so = so; s._reversed = rev;
    s._sent = isLive ? (so ? castInt(so.qty_sent) : castInt(s.qty)) : 0;
    s._xrays = xrays.filter(x => x.parent_id === s.id);
    s._back = s._xrays.reduce((t, x) => t + x._back, 0);
    s._out = Math.max(s._sent - s._back, 0);
    // 29/12/2026 (c): the automatic ESO still to be confirmed by a person
    s._to_confirm = !!(isLive && s.eso_number && Object.prototype.hasOwnProperty.call(s, 'eso_confirmed_at') && !s.eso_confirmed_at);
  }
  for (const b of batches) {
    const d = dels.map.get(b.delivery_id) || null;
    const done = !!d && String(d.qc_status || '') === 'Complete';
    b._d = d; b._visual_done = done;
    b._delivered = d ? castInt(d.qty_delivered) : castInt(b.qty);
    b._vok = done ? castInt(d.qty_passed_qc) : 0; b._vrej = done ? castInt(d.qty_rejected) : 0;
    const bs = sends.filter(s => s.parent_id === b.id);
    b._sent = bs.reduce((t, s) => t + s._sent, 0);
    b._ready = done ? Math.max(b._vok - b._sent, 0) : 0;
    b._out = bs.reduce((t, s) => t + s._out, 0);
    const bx = bs.flatMap(s => s._xrays);
    b._xwait = bx.filter(x => x._waiting).reduce((t, x) => t + x._back, 0);
    b._xok = bx.reduce((t, x) => t + x._ok, 0); b._xrej = bx.reduce((t, x) => t + x._rej, 0);
    b._resolved = done && b._ready === 0 && b._out === 0 && b._xwait === 0 && b.status !== 'PENDING';
    b._state = castBatchState(b); b._step = castBatchStep(b);
    for (const s of bs) { s._batch = b; for (const x of s._xrays) { x._batch = b; x._send = s; } }
  }
  const want = String(args.casting || '').trim().toUpperCase();
  const fits = r => !want || castBase(r.part_code || r.part_base).includes(want) || castName(r.part_code || r.part_base).toUpperCase().includes(want);
  // pink slips of this screen that still wait for the QC signature (GR_SENT)
  const mine = new Set([...batches, ...xrays].map(r => r.grn_number).filter(Boolean).map(String));
  let open = new Set();
  if (mine.size) {
    const g = await fetchAll('grn_records', 'grn_number, status', { order: 'id', mod: q => q.eq('status', 'GR_SENT'), maxRows: 20000 });
    if (g.error) gaps.push(`Pink slips to sign could not be read (${g.error}).`);
    else open = new Set(g.data.map(r => String(r.grn_number)));
  }
  const toSign = [];
  for (const x of xrays) if (fits(x) && x.grn_number && open.has(String(x.grn_number)))
    toSign.push({ pink_slip: x.grn_number, from: 'Gammex', eso: x.eso_number || null, casting: castName(x.part_code || x.part_base) || null });
  for (const b of batches) if (fits(b) && b.grn_number && open.has(String(b.grn_number)))
    toSign.push({ pink_slip: b.grn_number, from: 'Vestcast', delivery_note: b.delivery_note || null, casting: castName(b.part_code) || null });
  const toConfirm = sends.filter(s => s._to_confirm && fits(s)).map(s => ({ eso: s.eso_number, casting: castName(s.part_code || s.part_base) || null,
    sent: s._sent, still_at_gammex: s._out, vestcast_delivery_note: (s._batch || {}).delivery_note || null }));
  const openB = batches.filter(b => fits(b) && (b._step > 0 || b.status === 'PENDING' || !b._d));
  const sum = (list, f) => list.reduce((t, r) => t + f(r), 0);
  const fb = batches.filter(fits);
  const vis = fb.filter(b => b._step === 1 && !b._visual_done);
  const slipDue = fb.filter(b => b._step === 1 && b._visual_done);
  const cap = args.show_all === true ? 100 : 20;
  const out = {
    castings_covered: 'Housing Front Main (4E1-1A-AA) and Rear Cross (4E1-3A-AZ) — the two castings that are X-rayed at Gammex',
    asked_for: want ? args.casting : 'both castings',
    waiting_now: {
      '1_waiting_for_visual_QC': { deliveries: vis.length, castings: sum(vis, b => b._delivered), next: 'QC — visual check on tab ① of the Castings Process screen' },
      '2_in_Holding_C_to_send_to_Gammex': { deliveries: fb.filter(b => b._ready > 0).length, castings: sum(fb, b => b._ready), next: 'Stores — send to Gammex on tab ② (Matrix raises AND dispatches the ESO in the same press)' },
      '3_at_Gammex': { esos: sends.filter(s => fits(s) && s._out > 0).length, castings: sum(sends.filter(fits), s => s._out), next: 'when Gammex delivers, Stores book it back on tab ④' },
      '4_back_waiting_for_the_X_ray_result': { returns: xrays.filter(x => fits(x) && x._waiting).length, castings: sum(xrays.filter(x => fits(x) && x._waiting), x => x._back), next: 'QC — book the X-ray result on tab ④' },
      fully_X_rayed_without_a_Vestcast_slip: slipDue.length || undefined
    },
    automatic_esos_to_confirm: (hasConfirm || !rows.length) ? toConfirm : 'not on this database (castings_eso_confirm_29Dec.sql not run)',
    pink_slips_waiting_for_the_QC_signature: toSign,
    x_ray_results_booked: { passed: sum(xrays.filter(fits), x => x._ok), failed_against_vestcast: sum(xrays.filter(fits), x => x._rej) },
    open_deliveries_total: openB.length, open_deliveries_shown: Math.min(openB.length, cap),
    open_deliveries: openB.slice(0, cap).map(b => ({ casting: castName(b.part_code) || b.part_code || null, vestcast_delivery_note: b.delivery_note || null,
      delivered: b._delivered, passed_visual_QC: b._visual_done ? b._vok : null, rejected_visual_QC: b._visual_done ? b._vrej : null,
      sent_to_gammex: b._sent, x_ray_passed: b._xok, x_ray_failed: b._xrej, where_it_is_now: b._state })),
    rules: [
      'The ESO to Gammex is raised AND dispatched automatically when Stores press "Raise + dispatch ESO" on tab ②. Nobody raises it again on the ESO screen. A person then CONFIRMS it (tab ③, Confirm ESO) after checking it against the delivery note.',
      'After an X-ray result is booked Matrix makes the Gammex pink slip; it waits for the QC signature until it is opened and signed (Quality Acceptance Control Card).',
      'An X-ray fail is rejected against Vestcast (the casting supplier), not Gammex.'
    ],
    not_included: 'Castings that went to Gammex the old way (Book Arrival / the ESO screen) and the other castings (no X-ray) — see the Castings Process screen, Overview and tab ③.',
    basis: 'Same reads and rules as the Matrix Castings Process screen (RECEIVE/DISPATCH → Castings Process), tabs ① to ④.',
    gaps
  };
  return capPayload(out, 'open_deliveries');
}

// ══════════════════════════════════════════════════════════════════════════
// 30-12-2026: get_help_guide — "how do I ...?" answered from the SAME guides
// the "?" button shows on every Matrix screen (help_guides / help_steps,
// frm_help.py). Only guides that are switched on (active). Pictures are never
// read. A guide whose steps point at items of the screen can be walked
// through in Matrix ("Walk me through": a red frame round each item).
// Read-only.
// ══════════════════════════════════════════════════════════════════════════
const HELP_STOP = new Set(('how do does did can could would should will what where when which who why the and for with from into onto '
  + 'this that these those you your our are was were been have has had not but any all one out off its it is in on of to a an i we my me '
  + 'matrix screen please show tell help guide steps step need want').split(' '));
async function get_help_guide(args = {}) {
  const g = await fetchAll('help_guides', 'id, title, area, screen_file, keywords, summary, sort_order, active', { order: 'id', mod: q => q.eq('active', true) });
  if (g.error) return { error: /does not exist|could not find|42p01|pgrst205/i.test(String(g.error)) ? 'The Help guides are not on this database.' : g.error };
  let guides = g.data || [];
  const gaps = [];
  // which guides can be walked through (a step with a target_key)
  const walk = new Set();
  const w = await fetchAll('help_steps', 'guide_id, target_key', { order: 'id', mod: q => q.not('target_key', 'is', null) });
  if (w.error) gaps.push('Which guides have a walkthrough could not be read.');
  else for (const r of w.data) if (String(r.target_key || '').trim()) walk.add(String(r.guide_id));
  const screen = String(args.screen || '').trim().toLowerCase();
  if (screen) guides = guides.filter(x => String(x.screen_file || '').toLowerCase().includes(screen)
    || String(x.area || '').toLowerCase().includes(screen) || String(x.title || '').toLowerCase().includes(screen));
  const words = [...new Set(String(args.question || '').toLowerCase().split(/[^a-z0-9]+/).filter(x => x.length >= 2 && !HELP_STOP.has(x)))];
  const list = x => ({ how_do_i: String(x.title || ''), area: x.area || null, screen_file: x.screen_file || null, walk_me_through: walk.has(String(x.id)) || undefined });
  const byOrder = (a, b) => (num(a.sort_order) - num(b.sort_order)) || String(a.title || '').localeCompare(String(b.title || ''));
  if (!words.length) {
    const sorted = guides.slice().sort((a, b) => String(a.area || '').localeCompare(String(b.area || '')) || byOrder(a, b));
    return capPayload({ guides_total: sorted.length, guides_shown: Math.min(sorted.length, 80), guides: sorted.slice(0, 80).map(list),
      note: 'These are the "?" guides of Matrix. Ask for one by its question to get its steps.', gaps }, 'guides');
  }
  const scored = guides.map(x => {
    const title = String(x.title || '').toLowerCase(), rest = [x.keywords, x.summary, x.area, x.screen_file].map(v => String(v || '')).join(' ').toLowerCase();
    let s = 0; for (const wd of words) { if (title.includes(wd)) s += 3; else if (rest.includes(wd)) s += 1; }
    return { x, s, hit: words.filter(wd => title.includes(wd) || rest.includes(wd)).length };
  }).filter(o => o.s > 0).sort((a, b) => (b.hit - a.hit) || (b.s - a.s) || ((walk.has(String(b.x.id)) ? 1 : 0) - (walk.has(String(a.x.id)) ? 1 : 0)) || byOrder(a.x, b.x));
  if (!scored.length) return { found: false, searched_for: words.join(' '),
    note: 'No "?" guide in Matrix fits this. Do not make up steps: say that there is no guide yet and that Gerhard can add one.', guides_on_file: guides.length, gaps };
  const best = scored[0].x;
  const st = await fetchAll('help_steps', 'id, step_no, instruction, why, expect, target_key', { order: 'id', mod: q => q.eq('guide_id', best.id) });
  if (st.error) return { error: `The steps of "${best.title}" could not be read: ${st.error}` };
  // the order Matrix shows them in (frm_help._load_steps): step number (none = 0), then id
  st.data.sort((a, b) => (Math.trunc(Number(a.step_no) || 0) - Math.trunc(Number(b.step_no) || 0)) || (Math.trunc(Number(a.id) || 0) - Math.trunc(Number(b.id) || 0)));
  const canWalk = walk.has(String(best.id));
  return { found: true,
    guide: { how_do_i: String(best.title || ''), area: best.area || null, screen_file: best.screen_file || null, summary: best.summary || null,
      steps: st.data.map((r, i) => ({ step: i + 1, do: r.instruction || '', why: r.why || undefined, you_should_see: r.expect || undefined })) },
    in_matrix: canWalk
      ? 'This guide can be WALKED THROUGH in Matrix: open the screen, press "?" (top right), pick this guide (green, with ▶) and press "Walk me through". Matrix puts a red frame round each item in turn and moves on when the step is done. The user does every step, so a booking made while following it is a real booking.'
      : 'In Matrix: open the screen and press "?" (top right) — the same guide opens beside the screen.',
    other_guides_that_may_fit: scored.slice(1, 6).map(o => list(o.x)),
    rule: 'Give EVERY step, numbered, with its "do" text WORD FOR WORD — do not shorten, merge, reword or leave out a step, and do not add steps of your own. '
      + 'After the steps, offer the "why" and "you should see" of each step if the person wants them; give those word for word too.',
    screen_rule: 'This guide gives the screen as a FILE and an AREA only. Name the screen by the words the guide itself uses (its question and summary). '
      + 'Do NOT name a menu or a menu path for it — the guide does not hold one.',
    gaps };
}

// ── 16-11-2026: get_production_plan — Louis's Production Plan, any project ──
// Same rules as the Production Plan screen (get_activity_health /
// schedule_health) and the Project Report e-mail (send-reports): health per
// activity for the CURRENT plan week, behind / urgent / this week / ahead /
// next week, and on target = projected end (Friday of the latest end week)
// against the planned end saved on the plan (production_plan_meta).
const PLAN_WEEK1 = '2026-05-25';     // = frm_production_plan.WEEK1_DATE
const PLAN_AMBER_DAYS = 7;
const planAddDays = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const planWeekOf = d => Math.max(1, Math.floor((Date.parse(d + 'T00:00:00Z') - Date.parse(PLAN_WEEK1 + 'T00:00:00Z')) / 86400000 / 7) + 1);
function planHealth(a, cw) {
  const status = String(a.status || 'Not Started'), ws = num(a.week_start) || 1, we = num(a.week_end) || 1;
  if (status === 'Complete') return 'complete';
  if (status === 'Delayed') return 'delayed';
  if (cw > we) return 'overdue';
  if (cw >= ws && status === 'Not Started') return 'at_risk';
  if (ws <= cw && cw <= we && status === 'In Progress') return 'on_track';
  if (cw < ws) return 'upcoming';
  return 'normal';
}
function planExpected(a, cw) {
  const ws = num(a.week_start) || 1, we = num(a.week_end) || 1;
  if (cw < ws) return 0; if (cw > we) return 100;
  return Math.round(100 * (cw - ws + 1) / Math.max(1, we - ws + 1));
}
async function get_production_plan(projectArg, showAll) {
  const acts = await fetchAll('production_plan_activities', '*', { order: 'id', maxRows: 10000 });
  if (acts.error) return { error: acts.error };
  let metaErr = '';
  const meta = await fetchAll('production_plan_meta', '*', { order: 'project_name' });
  if (meta.error) metaErr = meta.error;
  const planned = new Map((meta.data || []).filter(m => m.project_name && m.planned_end_date)
    .map(m => [m.project_name, String(m.planned_end_date).slice(0, 10)]));
  const names = [...new Set((acts.data || []).map(a => String(a.project_name || '')).filter(Boolean))].sort();
  const q = String(projectArg || '').trim().toLowerCase();
  let pick_ = names;
  if (q) {
    pick_ = names.filter(n => n.toLowerCase() === q);
    if (!pick_.length) pick_ = names.filter(n => n.toLowerCase().includes(q));
    if (!pick_.length) {
      const prod = q.includes('xrgl') ? 'XRGL' : q.includes('grn') ? 'GRN' : (q.includes('rll') || q.includes('indonesia')) ? 'RLL' : '';
      if (prod) pick_ = names.filter(n => n.toUpperCase().includes(prod));
    }
    if (!pick_.length) return { error: `No Production Plan project fits "${projectArg}".`, plan_projects: names };
  }
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Johannesburg' });
  const cw = planWeekOf(today);
  const weekMon = planAddDays(PLAN_WEEK1, (cw - 1) * 7);
  const cap = showAll ? 100 : 12;
  const projects = pick_.map(project => {
    const rows = acts.data.filter(a => a.project_name === project)
      .sort((a, b) => (num(a.sort_order) - num(b.sort_order)) || (num(a.id) - num(b.id)));
    const mk = (a, note) => {
      const o = { activity: a.activity || '', category: a.category || '', owner: a.owner || '', status: a.status || 'Not Started',
        progress_pct: Math.round(num(a.progress)), weeks: `${num(a.week_start) || 1}–${num(a.week_end) || 1}` };
      if (note) o.note = note;
      const rm = [a.remarks, a.remarks_2, a.remarks_3].map(x => String(x || '').trim()).filter(Boolean).join(' / ');
      if (rm) o.whats_being_done = rm;
      return o;
    };
    const counts = { on_track: 0, at_risk: 0, behind: 0, complete: 0, not_due_yet: 0 };
    const thisWeek = [], behind = [], urgentExtra = [], ahead = [], nextWeek = [];
    for (const a of rows) {
      const h = planHealth(a, cw), ws = num(a.week_start) || 1, we = num(a.week_end) || 1, pg = Math.round(num(a.progress));
      if (h === 'complete') counts.complete++;
      else if (h === 'overdue' || h === 'delayed') counts.behind++;
      else if (h === 'at_risk' && ws < cw) counts.at_risk++;
      else if (h === 'on_track') counts.on_track++;
      else if (h === 'upcoming' || h === 'at_risk') counts.not_due_yet++;
      if (ws <= cw && cw <= we && h !== 'complete') thisWeek.push(mk(a));
      if (h === 'overdue') behind.push(mk(a, `${cw - we} week${cw - we === 1 ? '' : 's'} past its end week, ${pg}% done`));
      else if (h === 'delayed') behind.push(mk(a, 'marked Delayed on the plan'));
      if (h === 'at_risk' && ws < cw) urgentExtra.push(mk(a, `should have started in week ${ws}, still Not Started`));
      else if (h === 'on_track' && we === cw && pg < 50) urgentExtra.push(mk(a, `ends this week, only ${pg}% done`));
      if (h === 'complete' && we > cw) ahead.push(mk(a, `complete ${we - cw} week${we - cw === 1 ? '' : 's'} early`));
      else if (h === 'on_track' && pg > planExpected(a, cw) + 10) ahead.push(mk(a, `${pg}% done, calendar says ${planExpected(a, cw)}%`));
      if (ws === cw + 1 && h !== 'complete') nextWeek.push(mk(a));
    }
    const urgent = [...behind, ...urgentExtra];
    const maxEnd = rows.length ? Math.max(...rows.map(a => num(a.week_end) || 1)) : 0;
    const projected = maxEnd ? planAddDays(planAddDays(PLAN_WEEK1, (maxEnd - 1) * 7), 4) : null;
    const pe = planned.get(project) || null;
    let verdict;
    if (pe && projected) {
      const delta = Math.round((Date.parse(projected + 'T00:00:00Z') - Date.parse(pe + 'T00:00:00Z')) / 86400000);
      verdict = delta <= 0 ? `ON TARGET — projected end ${projected} is ${-delta} day(s) before the planned end ${pe}`
        : `NOT ON TARGET (${delta <= PLAN_AMBER_DAYS ? 'at risk' : 'delayed'}) — projected end ${projected} is ${delta} day(s) after the planned end ${pe}`;
    } else verdict = metaErr ? `Planned end date could not be read (${metaErr})` : 'No planned end date set on the plan — on-target cannot be judged';
    const total = rows.length;
    const lst = x => ({ total: x.length, items: x.slice(0, cap) });
    return { project, on_target: verdict, planned_end: pe, projected_end: projected,
      activities: total, complete: counts.complete, complete_pct: total ? Math.round(100 * counts.complete / total) : 0,
      average_progress_pct: total ? Math.round(rows.reduce((s, a) => s + num(a.progress), 0) / total) : 0,
      now: counts, urgent_with_a_note: urgent.filter(x => x.whats_being_done).length, urgent_without_a_note: urgent.filter(x => !x.whats_being_done).length,
      behind: lst(behind), urgent: lst(urgent), this_week: lst(thisWeek), ahead: lst(ahead), next_week: lst(nextWeek) };
  });
  return { plan_week: cw, week_starting: weekMon, projects,
    basis: 'Production Plan rules (same as the Production Plan screen and the Project Report e-mail): behind = past its end week and not '
      + 'Complete, or marked Delayed; at risk = should have started and is still Not Started; on target = projected end (Friday of the '
      + 'latest end week on the plan) on or before the planned end. Progress % is what is typed on the plan; "calendar says" = share of the '
      + 'activity\'s weeks that has passed. Report e-mail uses the coming Monday\'s week; this uses the current week.' };
}

// ── 16-11-2026: get_bluecard_answers — every Blue Card question and answer ──
// Reads the tablet records straight from the database (read-only):
//   weapon_builds        one build card per unit: Identity fields + checks
//                        (checks = { cXX: {result, value, assy_no, timestamp,
//                        rework_note, rework_by, rework_at, failed_by} })
//   weapon_fat_results   one row per unit per FAT item (result, remarks,
//                        inspected_by, inspected_at; GRN40: accepted, notes,
//                        country)
//   weapon_pdi_results   same for PDI
// The question texts below are copied from the Blue Card app
// (bluecardpwa js/cardconfig.js and js/fatpdi_config.js, v1.39, 16/11/2026).
// Keep them in step when a check is added there. Item ids never change.
// Display rule (QMS manager): build checks read COMPLETED / NOT COMPLETED
// (stored PASS / FAIL; GO / NO-GO and N/A unchanged); PASS / FAIL wording is
// only for FAT and PDI.
const _BC_GUN_CHECKS = [
  ['c01', 'Cylinder Spacer Size — Front', 'mm'], ['c02', 'Cylinder Spacer Size — Rear', 'mm'],
  ['c03', 'Spacer Friction Size — Front', 'mm'], ['c04', 'Spacer Friction Size — Rear', 'mm'],
  ['c05', 'Flash Gap: GO & NO-GO'], ['c06', 'Manual Advance'], ['c07', 'Cylinder Alignment'],
  ['c08', 'Cylinder Torque'], ['c09', 'Trigger Pull'], ['c10', 'Firing Pin Protrusion'],
  ['c11', 'Centre Lock Pin-Lock'], ['c12', 'Headspace'], ['c13', 'Front Grip'], ['c14', 'Rear Stiffness']
];
const BC_CHECKS = {
  RLL: [..._BC_GUN_CHECKS, ['c15', 'Barrel: GO & NO-GO'], ['c16', 'Stock Movement'],
        ['c17', 'Cylinder Torque-Sim'], ['c18', 'General Finish']],
  XRGL40: [..._BC_GUN_CHECKS, ['c15', 'Sight Movement'], ['c16', 'Barrel: GO & NO-GO'],
           ['c17', 'Stock Movement'], ['c18', 'Cylinder Torque-Sim'], ['c19', 'General Finish']],
  GRN40: [['s01', 'PCB GRN40 ASSY — PROGRAMMING'], ['s02', 'PCB GRN40 ASSY — COATING'],
          ['s03', 'PCB GRN40 ASSY — TESTING'], ['s04', 'BATTERY PCB ASSY'], ['s05', 'BATTERY CAP ASSY'],
          ['s06', 'CLICKER ASSY (2)'], ['s07', 'MEMBRANE SWITCH-Testing'], ['s08', 'OPTICAL ASSY'],
          ['s09', 'RANGE PLATE ASSY LH — ENGRAVING'], ['s10', 'RANGE PLATE ASSY RH — ENGRAVING'],
          ['s11', 'RETICLE HOUSING ASSY'], ['s12', 'TUBE ASSY — LENS'], ['s13', 'TUBE ASSY — RETICLE'],
          ['s14', 'TUBE ASSY — WINDOW'], ['s15', 'TUBE ASSY — LEAK TEST'],
          ['s16', 'SIGHT BODY ASSY — PROCESS 1'], ['s17', 'SIGHT BODY ASSY — PROCESS 2'],
          ['s18', 'SIGHT BODY ASSY — PROCESS 3'], ['s19', 'SIGHT BODY ASSY — PROCESS 4'],
          ['s20', 'GRN40 SIGHT — FINAL ASSY'], ['s21', 'GRN40 SIGHT — ZEROING']]
};
const BC_FATPDI = {
  RLL: {
    FAT: ['RES-QC-20', [['f01', 'General Finish & Cosmetics'], ['f02', 'Functioning'], ['f03', 'Butt Stock'],
      ['f04', 'Safety Catch & Trigger Mechanism'], ['f05', 'Index Pin'], ['f06', 'Manual Release'],
      ['f07', 'Cylinder Torque'], ['f13', 'Cylinder Alignment'], ['f08', 'Headspace'], ['f09', 'Minimum Bore'],
      ['f10', 'Maximum Bore'], ['f11', 'Firing Pin Protrusion'], ['f12', 'Simulator Test (Pressure TBC)']]],
    PDI: ['RES-QC-21', [['p01', 'General Finish & Cosmetics'], ['p02', 'Functioning'], ['p03', 'Butt Stock'],
      ['p04', 'Safety Catch & Trigger Mechanism'], ['p05', 'Index Pin'], ['p06', 'Manual Release'],
      ['p07', 'Cylinder Torque'], ['p08', 'Headspace'], ['p09', 'Minimum Bore'], ['p10', 'Maximum Bore'],
      ['p11', 'Firing Pin Protrusion']]]
  },
  XRGL40: {
    FAT: ['RES-QC-08', [['f01', 'General Finish & Cosmetics'], ['f02', 'Functioning'], ['f03', 'Butt Stock'],
      ['f04', 'Sight Elevation'], ['f05', 'Safety Catch & Trigger Mechanism'], ['f06', 'Index Pin'],
      ['f07', 'Manual Release'], ['f08', 'Cylinder Torque'], ['f13', 'Cylinder Alignment'], ['f09', 'Headspace'],
      ['f10', 'Minimum Bore'], ['f11', 'Maximum Bore'], ['f12', 'Firing Pin Protrusion']]],
    PDI: ['RES-QC-14', [['p01', 'General Finish & Cosmetics'], ['p02', 'Functioning'], ['p03', 'Butt Stock'],
      ['p04', 'Sight Elevation'], ['p05', 'Safety Catch & Trigger Mechanism'], ['p06', 'Index Pin'],
      ['p07', 'Manual Release'], ['p08', 'Cylinder Torque'], ['p09', 'Headspace'], ['p10', 'Minimum Bore'],
      ['p11', 'Maximum Bore'], ['p12', 'Firing Pin Protrusion']]]
  },
  GRN40: {
    FAT: ['RES-QC-16 Final Acceptance Checklist', [['f01', 'General Finish'], ['f02', 'Switch On'],
      ['f03', 'Enable Night Vision'], ['f04', 'Automatic Adjustment to Light Conditions'], ['f05', 'Switch Off'],
      ['f06', 'Elevation Test — Secure Location in Ranges'], ['f07', 'Sight Zero Adjustable — Up and Down'],
      ['f08', 'Sight Zero Adjustable — Left and Right']]],
    PDI: ['RES-QC-16', [['p01', 'General Finish'], ['p02', 'Switch On'], ['p03', 'Switch Off'],
      ['p04', 'Enable Night Vision'], ['p05', 'Automatic Adjustment to Light Conditions'],
      ['p06', 'Elevation Test — Secure Location in Ranges'], ['p07', 'Sight Zero Adjustable Up and Down'],
      ['p08', 'Sight Zero Adjustable Left and Right']]]
  }
};
const BC_FAIL = new Set(['FAIL', 'NO-GO', 'NOGO', 'NO GO']);
const BC_PASS = new Set(['PASS', 'GO']);

function bcTime(raw) {
  if (!raw) return null;
  const t = new Date(raw);
  if (isNaN(t.getTime())) return String(raw);
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Johannesburg', day: '2-digit', month: 'short',
    year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(t).replace(',', '');
}
const bcNorm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const bcCardType = s => {
  const u = bcNorm(s);
  if (!u) return '';
  if (u.startsWith('RLL')) return 'RLL';
  if (u.startsWith('XRGL')) return 'XRGL40';
  if (u.startsWith('GRN')) return 'GRN40';
  return String(s).toUpperCase();
};
// build checks: COMPLETED / NOT COMPLETED wording; GO / NO-GO / N/A as stored
function bcBuildWord(r) {
  const u = String(r || '').toUpperCase();
  if (u === 'PASS') return 'COMPLETED';
  if (u === 'FAIL') return 'NOT COMPLETED';
  return u || null;
}
const bcIsFail = r => BC_FAIL.has(String(r || '').toUpperCase());

async function get_bluecard_answers(args) {
  const a = args || {};
  const serialQ = bcNorm(a.serial);
  const ct = bcCardType(a.card_type);
  const contractQ = String(a.contract || '').trim().toLowerCase();
  const qText = String(a.question || '').trim().toLowerCase();
  const stage = String(a.stage || 'any').toLowerCase();          // build | fat | pdi | any
  const want = String(a.answer || 'any').toLowerCase();          // any | fail | pass | not_answered
  const opQ = bcNorm(a.operator);
  const showAll = a.show_all === true;

  const byType = q => (ct ? q.eq('card_type', ct) : q);
  // 11-12-2026 (e): only the columns this tool uses are read. Reading whole
  // rows ("*") made the FAT read too heavy for the bot's 3-second database
  // limit and the answer came back "could not be read in time". If a named
  // column should not exist the read falls back to whole rows as before, and
  // a read that was cut off on time is tried once more.
  const BC_BUILD_COLS = 'id,card_type,launcher_serial,sight_serial,status,contract_name,created_at,completed_at,'
    + 'operator_number,qa_operator,trolley_number,trolley_position,checks';
  const BC_RESULT_COLS = 'unit_serial,card_type,item_id,result,remarks,inspected_by,inspected_at';
  // 24-12-2026 (d): the one extra try of a read cut off on time is now made
  // inside fetchAll (every page), so it is not repeated here.
  const bcRead = async (table, cols, opts) => {
    let res = await fetchAll(table, cols, opts);
    if (res.error && /does not exist|42703|PGRST204|could not find/i.test(res.error)) res = await fetchAll(table, '*', opts);
    return res;
  };
  // 24-12-2026 (c): with a serial, the FAT and PDI rows are filtered IN THE
  // DATABASE (they were all read and filtered afterwards). The build cards are
  // read first; the FAT / PDI read then asks only for unit serials that fit
  // the serial asked for, or that belong to a build card that fits it. The
  // pattern allows any characters between the letters and digits, so it finds
  // at least everything the comparison below accepts ("RLL 260126" = 260126).
  // More than 20 fitting cards: no serial filter, read as before.
  // card_type was already filtered in the database. contract is only on the
  // build card (not on the FAT / PDI rows) and stays a filter after the read.
  // If the narrow read fails with anything but the 3-second limit, the read is
  // made exactly as it was before (no serial filter) and the result says so.
  let resultFilter = null;
  const narrowFailed = [];
  const resultRead = async table => {
    // stable paging: one row per unit + item
    const full = { mod: q => byType(q).order('unit_serial').order('item_id'), maxRows: 20000 };
    if (!resultFilter) return bcRead(table, BC_RESULT_COLS, full);
    const res = await bcRead(table, BC_RESULT_COLS, { mod: q => resultFilter(byType(q)).order('unit_serial').order('item_id'), maxRows: 20000 });
    if (!res.error || /3-second limit/.test(res.error)) return res;
    narrowFailed.push(`The read of ${table} for this serial only failed (${res.error}) — the full read was used instead.`);
    return bcRead(table, BC_RESULT_COLS, full);
  };
  const buildRead = bcRead('weapon_builds', BC_BUILD_COLS, { mod: byType, order: 'id', maxRows: 6000 });
  let bRes, fRes, pRes;
  if (serialQ) {
    bRes = await buildRead;
    if (bRes.error) return { error: `Could not read the build cards: ${bRes.error}` };
    const fit = new Set();
    for (const b of bRes.data || []) {
      const s = bcCardType(b.card_type) === 'GRN40' ? (b.sight_serial || b.launcher_serial) : (b.launcher_serial || b.sight_serial);
      if (!s || !bcNorm(s)) continue;
      if (bcNorm(s).includes(serialQ) || bcNorm(b.launcher_serial).includes(serialQ) || bcNorm(b.sight_serial).includes(serialQ)) fit.add(bcNorm(s));
    }
    if (fit.size <= 20) {
      const pattern = n => '*' + n.split('').join('*') + '*';
      const either = [...new Set([serialQ, ...fit])].map(n => `unit_serial.ilike.${pattern(n)}`).join(',');
      resultFilter = q => q.or(either);
    }
    [fRes, pRes] = await Promise.all([resultRead('weapon_fat_results'), resultRead('weapon_pdi_results')]);
  } else {
    [bRes, fRes, pRes] = await Promise.all([buildRead, resultRead('weapon_fat_results'), resultRead('weapon_pdi_results')]);
  }
  if (bRes.error) return { error: `Could not read the build cards: ${bRes.error}` };
  const gaps = [];
  if (fRes.error) gaps.push(`FAT results could not be read: ${fRes.error}`);
  if (pRes.error) gaps.push(`PDI results could not be read: ${pRes.error}`);
  gaps.push(...narrowFailed);
  // 24-12-2026 (c): a read that stopped at its row limit is said, with what it means
  if (bRes.capped) gaps.push(`Only the first ${bRes.data.length} build cards were read (row limit) — units after that are missing from this answer.`);
  if (fRes.capped) gaps.push(`Only the first ${fRes.data.length} FAT result rows were read (row limit) — the FAT answers of some units are missing, so they can show as "not answered" when they were answered. Ask per serial or per card type for a complete answer.`);
  if (pRes.capped) gaps.push(`Only the first ${pRes.data.length} PDI result rows were read (row limit) — the PDI answers of some units are missing, so they can show as "not answered" when they were answered. Ask per serial or per card type for a complete answer.`);

  // one unit per card type + serial (guns by launcher serial, GRN40 by sight serial)
  const units = new Map();
  const unitOf = (cardType, serial) => {
    const key = `${cardType}|${bcNorm(serial)}`;
    if (!units.has(key)) units.set(key, { card_type: cardType, serial: String(serial || '').trim(), build: null, FAT: [], PDI: [] });
    return units.get(key);
  };
  let cancelled = 0;
  for (const b of bRes.data || []) {
    const t = bcCardType(b.card_type);
    const s = t === 'GRN40' ? (b.sight_serial || b.launcher_serial) : (b.launcher_serial || b.sight_serial);
    if (!s) continue;
    if (/CANCEL/i.test(String(b.status || ''))) { cancelled++; continue; }
    const u = unitOf(t, s);
    // the newest card wins if a serial was ever carded twice
    if (!u.build || String(b.created_at || '') > String(u.build.created_at || '')) u.build = b;
  }
  for (const [stg, res] of [['FAT', fRes], ['PDI', pRes]]) {
    for (const r of res.data || []) {
      if (!r.unit_serial) continue;
      unitOf(bcCardType(r.card_type), r.unit_serial)[stg].push(r);
    }
  }

  // filters on the unit: serial, contract
  let list = [...units.values()];
  if (serialQ) list = list.filter(u => bcNorm(u.serial).includes(serialQ)
    || (u.build && (bcNorm(u.build.launcher_serial).includes(serialQ) || bcNorm(u.build.sight_serial).includes(serialQ))));
  const contractOf = u => String((u.build && u.build.contract_name) || '').trim();
  if (contractQ) list = list.filter(u => contractOf(u).toLowerCase().includes(contractQ));

  // the answers of one unit, every question in the app's order
  const answersOf = u => {
    const out = [];
    const checks = (u.build && u.build.checks && typeof u.build.checks === 'object') ? u.build.checks : {};
    for (const [id, label, unit] of (BC_CHECKS[u.card_type] || [])) {
      const c = checks[id] || {};
      const row = { stage: 'Build check', q: label, answer: bcBuildWord(c.result),
        fail: bcIsFail(c.result), pass: BC_PASS.has(String(c.result || '').toUpperCase()),
        by: c.assy_no ? `OP ${c.assy_no}` : null, at: bcTime(c.timestamp) };
      if (c.value !== undefined && c.value !== null && c.value !== '') row.value = unit ? `${c.value} ${unit}` : c.value;
      if (c.rework_note) row.rework = { note: c.rework_note, failed_by: c.failed_by ? `OP ${c.failed_by}` : null,
        fixed_by: c.rework_by ? `OP ${c.rework_by}` : null, at: bcTime(c.rework_at) };
      if (!u.build) row.answer = null;
      out.push(row);
    }
    for (const stg of ['FAT', 'PDI']) {
      const cfg = (BC_FATPDI[u.card_type] || {})[stg];
      if (!cfg) continue;
      const got = new Map(u[stg].map(r => [r.item_id, r]));
      for (const [id, label] of cfg[1]) {
        const r = got.get(id) || {};
        const res = String(r.result || '').toUpperCase() || null;
        out.push({ stage: stg, q: label, answer: res, fail: bcIsFail(res), pass: BC_PASS.has(res || ''),
          by: r.inspected_by ? `OP ${r.inspected_by}` : null, at: bcTime(r.inspected_at) });
      }
    }
    return out;
  };
  const stageOk = row => stage === 'any' || stage === '' ||
    (stage.startsWith('build') && row.stage === 'Build check') || row.stage.toLowerCase() === stage;
  const answerOk = row => want === 'any' || want === '' ||
    (want === 'fail' && row.fail) || (want === 'pass' && row.pass) ||
    (want === 'not_answered' && !row.answer);
  const opOk = row => !opQ || bcNorm(row.by).includes(opQ);
  const group = u => `${contractOf(u) || '(no contract on the card)'} — ${u.card_type === 'GRN40' ? 'Sights' : 'Launchers'} (${u.card_type})`;
  const head = u => {
    const b = u.build || {};
    return pick({ serial: u.serial, card_type: u.card_type, contract: contractOf(u) || null,
      card_status: u.build ? b.status : 'no build card', trolley: b.trolley_number, position: b.trolley_position,
      card_started_by: b.operator_number ? `OP ${b.operator_number}` : null, card_started: bcTime(b.created_at),
      signed_off_by: b.qa_operator ? `OP ${b.qa_operator}` : null, signed_off: bcTime(b.completed_at) },
      ['serial', 'card_type', 'contract', 'card_status', 'trolley', 'position', 'card_started_by', 'card_started', 'signed_off_by', 'signed_off']);
  };
  const remarksOf = (u, stg) => [...new Set(u[stg].map(r => String(r.remarks || '').trim()).filter(Boolean))].join(' | ') || null;
  const notes = ['Build checks read COMPLETED / NOT COMPLETED (PASS / FAIL wording is only used for FAT and PDI).',
    'Guns (RLL / XRGL40) and GRN40 sights are separate card types — never add them together.',
    'FAT item "Cylinder Alignment" was added on 12 Nov 2026: guns FAT\'d before then have no answer for it.'];
  if (cancelled) notes.push(`${cancelled} cancelled card(s) left out.`);

  if (!list.length) {
    return { matched_units: 0, note: 'No Blue Card unit matches. Check the serial, contract or card type.',
      filters: pick(a, ['serial', 'card_type', 'contract', 'question', 'stage', 'answer', 'operator']), gaps };
  }

  // ── ONE unit (or a few): the whole card, every question with its answer ──
  if (serialQ && list.length <= 3) {
    const cards = list.map(u => {
      const rows = answersOf(u);
      const b = u.build || {};
      const skip = new Set(['id', 'checks', 'card_type', 'contract_name', 'status', 'trolley_number', 'trolley_position',
        'operator_number', 'created_at', 'qa_operator', 'completed_at', 'updated_at']);
      const identity = {};
      for (const [k, v] of Object.entries(b)) {
        if (skip.has(k) || v === null || v === undefined || v === '' || /photo|image|base64|signature/i.test(k)) continue;
        if (typeof v === 'object') continue;
        if (typeof v === 'string' && v.length > 120) continue;
        identity[k] = /(_at|_date|session_start)$/.test(k) ? bcTime(v) : v;
      }
      const part = s => rows.filter(r => r.stage === s).filter(r => stageOk(r) && answerOk(r) && opOk(r))
        .map(r => pick(r, ['q', 'answer', 'value', 'by', 'at', 'rework']));
      const sum = s => { const x = rows.filter(r => r.stage === s);
        return { answered: x.filter(r => r.answer).length, of: x.length, failed: x.filter(r => r.fail).map(r => r.q),
                 not_answered: x.filter(r => !r.answer).map(r => r.q) }; };
      return { ...head(u), identity,
        build_checks: part('Build check'), build_summary: sum('Build check'),
        fat: { doc: ((BC_FATPDI[u.card_type] || {}).FAT || [])[0], answers: part('FAT'), summary: sum('FAT'), remarks: remarksOf(u, 'FAT') },
        pdi: { doc: ((BC_FATPDI[u.card_type] || {}).PDI || [])[0], answers: part('PDI'), summary: sum('PDI'), remarks: remarksOf(u, 'PDI') } };
    });
    return capPayload({ matched_units: cards.length, units: cards, notes, gaps }, 'units');
  }

  // ── many units, ONE question (e.g. "which guns failed Cylinder Alignment") ──
  const cap = showAll ? 200 : 40;
  if (qText) {
    const rows = [];
    const totals = {};
    const asked = new Set();
    for (const u of list) {
      const hits = answersOf(u).filter(r => r.q.toLowerCase().includes(qText) && stageOk(r));
      for (const r of hits) {
        asked.add(`${r.stage}: ${r.q}`);
        const g = `${group(u)} · ${r.stage}: ${r.q}`;
        totals[g] = totals[g] || { units: 0, answered: 0, completed_or_pass: 0, not_completed_or_fail: 0, not_answered: 0 };
        const t = totals[g]; t.units++;
        if (r.answer) t.answered++; else t.not_answered++;
        if (r.pass) t.completed_or_pass++;
        if (r.fail) t.not_completed_or_fail++;
        if (answerOk(r) && opOk(r)) rows.push({ serial: u.serial, contract: contractOf(u) || null, trolley: (u.build || {}).trolley_number,
          stage: r.stage, q: r.q, answer: r.answer || 'not answered', value: r.value, by: r.by, at: r.at,
          rework: r.rework ? r.rework.note : undefined });
      }
    }
    if (!asked.size) {
      return { error: `No Blue Card question matches "${a.question}". Questions are named as on the tablet, e.g. Trigger Pull, Cylinder Alignment, Headspace, Functioning, Minimum Bore.` };
    }
    rows.sort((x, y) => String(x.contract).localeCompare(String(y.contract)) || String(x.serial).localeCompare(String(y.serial)));
    return capPayload({ question_matched: [...asked], totals_per_contract: totals, rows_total: rows.length,
      shown: Math.min(rows.length, cap), rows: rows.slice(0, cap), notes, gaps }, 'rows');
  }

  // ── many units, no question: where each unit stands, per stage ──
  const rows = [];
  const totals = {};
  for (const u of list) {
    const all = answersOf(u).filter(r => opOk(r));
    if (opQ && !all.some(r => r.by)) continue;
    const s = st => { const x = all.filter(r => r.stage === st);
      return { done: x.filter(r => r.answer).length, of: answersOf(u).filter(r => r.stage === st).length,
               fails: x.filter(r => r.fail).map(r => r.q) }; };
    const bc = s('Build check'), fat = s('FAT'), pdi = s('PDI');
    const anyFail = bc.fails.length || fat.fails.length || pdi.fails.length;
    const anyOpen = bc.done < bc.of || fat.done < fat.of || pdi.done < pdi.of;
    const g = group(u);
    totals[g] = totals[g] || { units: 0, card_signed_off: 0, build_checks_all_done: 0, fat_all_pass: 0, pdi_all_pass: 0, units_with_a_fail: 0 };
    const t = totals[g]; t.units++;
    if (u.build && String(u.build.status || '').toUpperCase() === 'COMPLETE') t.card_signed_off++;
    if (bc.done === bc.of) t.build_checks_all_done++;
    if (fat.of && fat.done === fat.of && !fat.fails.length) t.fat_all_pass++;
    if (pdi.of && pdi.done === pdi.of && !pdi.fails.length) t.pdi_all_pass++;
    if (anyFail) t.units_with_a_fail++;
    if (want === 'fail' && !anyFail) continue;
    if (want === 'not_answered' && !anyOpen) continue;
    if (want === 'pass' && (anyFail || anyOpen)) continue;
    rows.push({ ...head(u), build_checks: `${bc.done}/${bc.of}`, fat: `${fat.done}/${fat.of}`, pdi: `${pdi.done}/${pdi.of}`,
      not_completed_or_failed: [...bc.fails.map(q => `Build: ${q}`), ...fat.fails.map(q => `FAT: ${q}`), ...pdi.fails.map(q => `PDI: ${q}`)] });
  }
  rows.sort((x, y) => String(x.contract).localeCompare(String(y.contract)) || String(x.serial).localeCompare(String(y.serial)));
  return capPayload({ totals_per_contract: totals, rows_total: rows.length, shown: Math.min(rows.length, cap),
    rows: rows.slice(0, cap), notes, gaps }, 'rows');
}

// ── Router ──────────────────────────────────────────────────────────────────

// ── 01-11-2026: get_part_position — one database function for bot + Matrix ─
// public.part_position(p_query) does every calculation (read-only, SQL
// part_position_01Nov.sql). The bot only passes it through, so the bot and
// the Matrix screen can never disagree.
async function get_part_position(partArg) {
  const q = String(partArg || '').trim();
  if (!q) return { error: 'Give a part number, part name or PO line reference.' };
  const { data, error } = await supabase.rpc('part_position', { p_query: q });
  if (error) {
    const missing = /part_position/i.test(error.message || '') && /(exist|find|schema cache)/i.test(error.message || '');
    return { error: missing
      ? 'The part totals function is not installed on this database yet (part_position_01Nov.sql).'
      : `part_position failed: ${error.message}` };
  }
  const res = Array.isArray(data) ? data[0] : data;
  if (!res) return { error: 'part_position returned nothing.' };
  if (!res.ok) return { error: res.error, candidates: res.candidates || undefined };
  const keep = b => num(b.qty) !== 0;
  return {
    part_no: res.part_no, item_name: res.item_name, data_as_at: res.read_at,
    ordered: res.ordered,
    from_the_supplier: (res.supplier_side || []).filter(keep).map(b => ({ what: b.label, qty: num(b.qty) })),
    from_the_supplier_total: num(res.supplier_total),
    accepted: num(res.accepted),
    where_now: (res.where_now || []).filter(keep).map(b => ({ what: b.label, qty: num(b.qty) })),
    not_accounted_for: num(res.not_accounted),
    holding_by_step: res.holding_by_step, stores: res.stores,
    open_work_orders: res.open_work_orders, open_service_orders: res.open_service_orders,
    processing_orders: res.processing_orders,
    gaps: res.gaps || [],
    basis: 'Ordered = the original order of the part (later annealing / machining / X-ray orders are processing of the same parts, not extra parts). '
      + 'From the supplier adds up to ordered; where-now adds up to accepted; NOT ACCOUNTED FOR is the difference and should be 0.'
  };
}

// ── Step 2 (11-10-2026): every tool result carries where it came from ──────
// Tables/views each tool reads (checked against the code), and plain names
// for them. runTool() adds _meta {tool, data_read_at, sources} to every
// result so each answer can state its source and time.
const TOOL_SOURCES = {
  get_rll_shortfall:             ['v_rll_build_readiness', 'stock_items', 'part_lead_times'],
  get_grn40_shortfall:           ['v_grn40_build_readiness'],
  get_unit_component_cost:       ['stock_items', 'build_items', 'po_lines', 'supplier_po', 'component_pricing'],
  get_supplier_performance:      ['po_lines', 'supplier_po', 'po_deliveries', 'rejection_tracking', 'service_orders'],
  get_time_lost:                 ['po_deliveries', 'service_orders', 'rejection_tracking', 'po_lines', 'supplier_po', 'stock_items', 'component_movements', 'v_rll_build_readiness', 'v_grn40_build_readiness', 'projects'],
  // 24-12-2026 (a)/(b): + final_dispatches, build_roots, stock_items (RLL model), work_orders / work_order_lines (build progress)
  get_changes:                   ['production_snapshots'],
  get_rll_units_built:           ['v_rll_build_progress', 'v_rll_build_effective', 'build_dependencies', 'projects', 'final_dispatches', 'build_roots', 'stock_items', 'weapon_serials', 'v_build_progress', 'sight_transfers'],
  get_sub_builds_completed:      ['v_rll_build_progress', 'v_rll_build_effective', 'build_dependencies', 'projects', 'final_dispatches', 'build_roots', 'stock_items', 'v_build_progress', 'sight_transfers'],
  get_sub_builds_hampering:      ['v_rll_build_progress', 'v_rll_build_effective', 'build_dependencies', 'projects', 'final_dispatches', 'build_roots', 'stock_items', 'v_build_progress', 'sight_transfers'],
  get_sub_build_priorities:      ['v_rll_build_progress', 'v_rll_build_effective', 'build_dependencies', 'projects', 'final_dispatches', 'build_roots', 'stock_items', 'v_build_progress', 'sight_transfers'],
  get_project_progress:          ['v_rll_build_progress', 'projects', 'v_build_progress', 'sight_transfers'],
  get_rll_deadline_risk:         ['v_rll_build_readiness', 'stock_items', 'part_lead_times', 'projects'],
  get_open_work_orders:          ['work_orders', 'service_orders', 'projects'],
  get_open_po_value:             ['v_po_payables', 'v_finance_po_reconciliation'],
  get_payables_summary:          ['v_po_payables'],
  get_prepaid_limbo:             ['v_po_payables'],
  get_supplier_spend:            ['v_po_payables'],
  get_receipt_ageing:            ['po_deliveries', 'po_lines', 'v_po_payables'],
  get_payment_schedule:          ['v_po_payables', 'v_payment_forecast_lines'],
  get_po_reconciliation_summary: ['v_finance_po_reconciliation'],
  get_po_reconciliation_issues:  ['v_finance_po_reconciliation'],
  get_project_financial_summary: ['projects', 'v_po_line_commitment'],
  list_projects:                 ['projects'],
  get_part_position:             ['po_lines', 'supplier_po', 'po_deliveries', 'rejection_tracking', 'stock_items', 'service_orders', 'annealing_batches', 'work_orders', 'component_movements'],
  get_bluecard_answers:          ['weapon_builds', 'weapon_fat_results', 'weapon_pdi_results'],
  get_build_progress:            ['v_build_progress', 'build_dependencies', 'build_roots', 'stock_items', 'projects', 'final_dispatches', 'sight_transfers', 'work_orders', 'work_order_lines'],
  // 30-12-2026
  get_ordering_priority:         ['v_build_progress', 'v_part_lead_times_measured', 'part_lead_times', 'projects', 'build_roots', 'stock_items', 'final_dispatches', 'sight_transfers', 'work_orders', 'work_order_lines'],
  get_order_plan:                ['v_build_progress', 'v_part_lead_times_measured', 'part_lead_times', 'projects', 'build_roots', 'stock_items', 'final_dispatches', 'sight_transfers', 'work_orders', 'work_order_lines'],
  get_castings_status:           ['casting_batches', 'po_deliveries', 'service_orders', 'grn_records'],
  get_help_guide:                ['help_guides', 'help_steps'],
  get_production_plan:           ['production_plan_activities', 'production_plan_meta'],
  get_paint_costing:             ['consumable_invoices', 'v_paint_standard_per_unit', 'v_paint_usage_check', 'finishing_bom', 'consumable_project_allocations'],
  get_cashflow:                  ['cf_months', 'cf_sections', 'cf_groups', 'cf_lines', 'cf_entries', 'cf_bank_accounts', 'cf_bank_balances', 'cf_settings'],
};
const SOURCE_LABELS = {
  v_rll_build_readiness: 'RLL Build Readiness', v_grn40_build_readiness: 'GRN40 Build Readiness',
  v_rll_build_progress: 'Production Progress', v_rll_build_effective: 'Production Progress',
  build_dependencies: 'Build Sequence rules', stock_items: 'stock records', part_lead_times: 'part lead times',
  build_items: 'BOM', po_lines: 'PO lines', supplier_po: 'PO headers', component_pricing: 'Component Pricing',
  po_deliveries: 'deliveries', rejection_tracking: 'Rejection Tracking', service_orders: 'ESO/LSO orders',
  component_movements: 'stock movements', projects: 'projects', weapon_serials: 'Blue Card serial register',
  work_orders: 'work orders', v_po_payables: 'PO payables', v_finance_po_reconciliation: 'Finance reconciliation',
  v_payment_forecast_lines: 'payment forecast', v_po_line_commitment: 'PO commitments',
  production_snapshots: 'daily production snapshots', annealing_batches: 'annealing batches',
  weapon_builds: 'Blue Card build cards', weapon_fat_results: 'Blue Card FAT', weapon_pdi_results: 'Blue Card PDI',
  v_build_progress: 'Production Progress', build_roots: 'top assemblies',
  final_dispatches: 'final dispatches to the customer', work_order_lines: 'work order lines',
  production_plan_activities: 'Production Plan', production_plan_meta: 'Production Plan end dates',
  cf_months: 'Cashflow', cf_sections: 'Cashflow', cf_groups: 'Cashflow', cf_lines: 'Cashflow', cf_entries: 'Cashflow',
  cf_bank_accounts: 'Cashflow bank balances', cf_bank_balances: 'Cashflow bank balances', cf_settings: 'Cashflow',
  consumable_invoices: 'Consumables Costing invoice log', v_paint_standard_per_unit: 'Paint standard per unit',
  v_paint_usage_check: 'Paint usage checks', finishing_bom: 'Finishing BOM', consumable_project_allocations: 'Consumables allocations',
  // 30-12-2026
  v_part_lead_times_measured: 'measured lead times (Component Ordering Priority)', sight_transfers: 'GRN sights sent to HQ',
  casting_batches: 'Castings Process', grn_records: 'pink slips', help_guides: 'Matrix "?" guides', help_steps: 'Matrix "?" guides'
};
const saClock = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Johannesburg', day: '2-digit',
  month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).replace(',', '');

// ── 27-11-2026: financial questions limited to named people ────────────────
// Cashflow and company financials only. PO information and unit cost are open.
const FINANCE_TOOLS = new Set(['get_cashflow', 'get_project_financial_summary']);
const FINANCE_SOURCES = new Set(['contracts', 'project_deposits', 'contract_opex', 'project_fund_transfers']);
const FINANCE_USERS = String(process.env.FINANCE_USERS || 'siva,fritz,gerhard').toLowerCase().split(',').map(x => x.trim()).filter(Boolean);
const FINANCE_PIN = String(process.env.FINANCE_PIN || '').trim();
function pinMatches(given) {
  const a = Buffer.from(String(given || '').trim()), b = Buffer.from(FINANCE_PIN);
  if (!FINANCE_PIN || a.length !== b.length) return false;
  return require('crypto').timingSafeEqual(a, b);
}
// -> { ok } or { ok:false, say } — the same words whether the name or the PIN is wrong
function financeAccess(who, pin) {
  if (!FINANCE_PIN) return { ok: false, say: 'The cashflow is closed: no Finance PIN has been set up for the bot yet. Gerhard can set it up.' };
  const words = String(who || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const named = words.some(w => FINANCE_USERS.includes(w));
  if (!String(pin || '').trim()) return { ok: false, say: 'Cashflow and company financial information is limited to authorised users. '
    + 'If you are authorised, click "🔒 Finance" at the top of this page and enter the Finance PIN, then ask again.' };
  if (!named || !pinMatches(pin)) return { ok: false, say: 'Cashflow and company financial information is limited to authorised users. '
    + 'The name and Finance PIN on this page were not accepted. Gerhard can arrange access.' };
  return { ok: true };
}
function isFinanceCall(name, input) {
  if (FINANCE_TOOLS.has(name)) return true;
  const src = String((input && input.source) || '');
  return (name === 'query_data' || name === 'list_data_sources') && (FINANCE_SOURCES.has(src) || /^cf_/i.test(src));
}

async function runTool(name, input, who, admin, pin) {
  if (!admin && isFinanceCall(name, input)) {
    const acc = financeAccess(who, pin);
    if (!acc.ok) return { restricted: true, say: acc.say, error: 'Restricted — nothing was read.',
      _meta: { tool: name, data_read_at: saClock() + ' SAST', sources: [], tables: [] } };
  }
  // 24-12-2026 (c): read notes of this tool call (a list cut at its row
  // limit, a side read that failed) go into the result's gaps
  const readNotes = [];
  let out = await _readNotes.run(readNotes, () => runToolCore(name, input || {}));
  if (readNotes.length && out && typeof out === 'object' && !Array.isArray(out)) {
    if (out.gaps === undefined || out.gaps === null) out = { ...out, gaps: readNotes };
    else if (Array.isArray(out.gaps)) out = { ...out, gaps: [...out.gaps, ...readNotes.filter(n => !out.gaps.includes(n))] };
    else out = { ...out, read_limits: readNotes };
  }
  const tables = (name === 'query_data' || name === 'list_data_sources')
    ? [input && input.source].filter(Boolean) : (TOOL_SOURCES[name] || []);
  const meta = { tool: name, data_read_at: saClock() + ' SAST',
    sources: [...new Set(tables.map(t => SOURCE_LABELS[t] || t))], tables };
  return (out && typeof out === 'object' && !Array.isArray(out)) ? { ...out, _meta: meta } : { result: out, _meta: meta };
}

async function runToolCore(name, input) {
  try {
    if (name === 'get_rll_shortfall')             return await get_rll_shortfall(input.qty || 1);
    if (name === 'get_grn40_shortfall')           return await get_grn40_shortfall(input.qty || 1);
    if (name === 'get_unit_component_cost')       return await get_unit_component_cost(input.product, input.show_all === true, input.assembly, input.qty);
    if (name === 'get_supplier_performance')      return await get_supplier_performance(input.supplier, input.days_back, input.show_all === true);
    if (name === 'get_time_lost')                 return await get_time_lost(input.product, input.show_all === true, input.project);
    if (name === 'get_changes')                   return await get_changes(input.product, input.days_back);
    if (name === 'get_rll_units_built')           return await get_rll_units_built(input.project);
    if (name === 'get_sub_builds_completed')      return await get_sub_builds_completed(input.project);
    if (name === 'get_sub_builds_hampering')      return await get_sub_builds_hampering(input.project);
    if (name === 'get_sub_build_priorities')      return await get_sub_build_priorities(input.project);
    if (name === 'get_project_progress')          return await get_project_progress(input.project);
    if (name === 'get_rll_deadline_risk')         return await get_rll_deadline_risk(input.qty, input.show_all === true, input.project);
    if (name === 'get_open_work_orders')          return await get_open_work_orders(input.project_name, input.project);
    if (name === 'get_open_po_value')             return await get_open_po_value();
    if (name === 'get_payables_summary')          return await get_payables_summary(input.project_name);
    if (name === 'get_prepaid_limbo')             return await get_prepaid_limbo();
    if (name === 'get_supplier_spend')            return await get_supplier_spend(input.supplier);
    if (name === 'get_receipt_ageing')            return await get_receipt_ageing();
    if (name === 'get_payment_schedule')          return await get_payment_schedule(input.days || 30);
    if (name === 'get_po_reconciliation_summary') return await get_po_reconciliation_summary();
    if (name === 'get_po_reconciliation_issues')  return await get_po_reconciliation_issues(input.outcome_filter);
    if (name === 'get_project_financial_summary') return await get_project_financial_summary(input.project_name);
    if (name === 'find_data')                     return await find_data(input.keyword);
    if (name === 'get_paint_costing')             return await get_paint_costing(input);
    if (name === 'list_data_sources')             return await list_data_sources(input.source);
    if (name === 'query_data')                    return await query_data(input);
    if (name === 'list_projects')                 return await list_projects();
    if (name === 'get_part_position')             return await get_part_position(input.part);
    if (name === 'get_bluecard_answers')          return await get_bluecard_answers(input);
    if (name === 'get_build_progress')            return await get_build_progress(input.project, input.show_all === true);
    if (name === 'get_production_plan')           return await get_production_plan(input.project, input.show_all === true);
    if (name === 'get_cashflow')                  return await get_cashflow(input);
    if (name === 'get_ordering_priority')         return await get_ordering_priority(input);
    if (name === 'get_order_plan')                return await get_order_plan(input);
    if (name === 'get_castings_status')           return await get_castings_status(input);
    if (name === 'get_help_guide')                return await get_help_guide(input);
    return { error: `Unknown tool: ${name}` };
  } catch (err) {
    return { error: `Tool ${name} failed: ${err.message}` };
  }
}

// ── Handler ─────────────────────────────────────────────────────────────────

// ── Conversation engine (shared by chat.js and chat-background.js) ─────────
// Runs the think → read data → think loop for one question within a time
// budget, writes the question log, and returns the final response.
//   budgetMs   26 000 for the normal function (Netlify cuts it at 30 s),
//              300 000 for chat-background.js (Netlify allows 15 min).
// Prompt caching (11-10-2026): the long instructions and the tool list are
// marked cacheable, so each research round after the first starts faster.
// The date line is a separate, uncached block so the cache survives the day.

// 11-12-2026 (c): topics Gerhard has not signed off yet.
const UNVERIFIED_TOOLS = new Set(['get_paint_costing', 'find_data',
  // 30-12-2026: new, not yet signed off by Gerhard (sign off: add the tool's name to BOT_VERIFIED_TOOLS)
  'get_ordering_priority', 'get_order_plan', 'get_castings_status', 'get_help_guide']);
const UNVERIFIED_NOTE = '⚠ Still being verified: this answer uses a part of Matrix the bot has only just been given. '
  + 'Please check the figures with Gerhard before using them.';
function unverifiedTools(toolsUsed) {
  const out = [];
  for (const t of toolsUsed || []) {
    let key = null;
    if (UNVERIFIED_TOOLS.has(t.tool)) key = t.tool;
    else if ((t.tool === 'query_data' || t.tool === 'list_data_sources') && t.input && t.input.source && !DATA_SOURCES[t.input.source]) key = 'any_table';
    if (key && !BOT_VERIFIED_TOOLS.has(key) && !out.includes(key)) out.push(key);
  }
  return out;
}
const esc = v => String(v === null || v === undefined ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
async function mailReview({ who, question, answer, toolsUsed, outcome, ms, unverified, tag }) {
  if (!RESEND_API_KEY || !BOT_REVIEW_EMAIL.length) return 'off';
  try {
    const tools = (toolsUsed || []).map(t => `${esc(t.tool)}${t.input && Object.keys(t.input).length ? ' ' + esc(JSON.stringify(t.input).slice(0, 300)) : ''}`
      + `${t.error ? ' — <b style="color:#B71C1C">ERROR: ' + esc(String(t.error).slice(0, 200)) + '</b>' : ''}`);
    const row = (k, v) => `<tr><td style="padding:4px 10px 4px 0;color:#555;vertical-align:top;white-space:nowrap"><b>${k}</b></td><td style="padding:4px 0">${v}</td></tr>`;
    const html = `<div style="font-family:Arial,sans-serif;font-size:13px;color:#222">`
      + `<div style="background:#1F3864;color:#fff;padding:8px 12px;font-weight:bold">RippelAI — question asked</div>`
      + `<table style="border-collapse:collapse;margin:10px 0">`
      + row('Asked by', esc(who || '(no name given)')) + row('When', esc(saClock()) + ' SAST')
      + row('Outcome', esc(outcome) + ` · ${Math.round(ms / 1000)} s` + (unverified.length ? ' · <b style="color:#B71C1C">STILL BEING VERIFIED line shown</b>' : ''))
      + row('Question', esc(String(question || '').slice(0, 4000)).replace(/\n/g, '<br>'))
      + row('Data read', tools.length ? tools.join('<br>') : 'none — answered without reading Matrix') + `</table>`
      + `<div style="border:1px solid #ccc;padding:10px;white-space:pre-wrap">${esc(String(answer || '').slice(0, 12000))}</div>`
      + `<p style="color:#777;font-size:11px">Sent for review after every bot question. The same record is in Matrix table bot_question_log.</p></div>`;
    const subject = `RippelAI: ${who || 'no name'} asked — ${String(question || '').replace(/\s+/g, ' ').slice(0, 70)}`;
    const resp = await fetch('https://api.resend.com/emails', { method: 'POST', signal: AbortSignal.timeout(6000),
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: BOT_REVIEW_FROM, to: BOT_REVIEW_EMAIL, subject, html }) });
    if (resp.status === 200 || resp.status === 201) return 'sent';
    console.log(`[${tag}] review e-mail not sent: HTTP ${resp.status}`);
    return 'failed';
  } catch (e) { console.log(`[${tag}] review e-mail not sent: ${e.message}`); return 'failed'; }
}

// 24-12-2026 (f)
const CUT_OFF_NOTE = '⚠ This answer was cut off at the length limit — it is not complete. '
  + 'Ask for "the rest", or ask a narrower question (one contract, one part, fewer rows).';
const LIMIT_TEXT = ms => ms >= 60000 ? `${Math.round(ms / 60000)} minutes` : `${Math.round(ms / 1000) + 4} seconds`;

async function runConversation({ messages, user, budgetMs, maxRounds = 8, tag = 'chat', financePin = null }) {
  const started = Date.now();
  const elapsed = () => Date.now() - started;
  const textResponse = text => ({ stop_reason: 'end_turn', content: [{ type: 'text', text }] });

  const who = String(user || '').trim().slice(0, 80) || null;
  const lastUser = [...(messages || [])].reverse().find(m => m.role === 'user');
  const question = lastUser ? (typeof lastUser.content === 'string' ? lastUser.content
    : (lastUser.content || []).filter(c => c.type === 'text').map(c => c.text).join(' ')) : '';
  const toolsUsed = [];
  const logTurn = async (outcome, answerText) => {
    const mail = mailReview({ who, question, answer: answerText, toolsUsed, outcome, ms: elapsed(), unverified: unverifiedTools(toolsUsed), tag });
    try { await logTurnRow(outcome, answerText); } finally { await mail; }
  };
  const logTurnRow = async (outcome, answerText) => {
    try {
      const { error } = await supabase.from('bot_question_log').insert({
        asked_by: who, question: String(question || '').slice(0, 4000),
        tools_used: toolsUsed, outcome, answer: String(answerText || '').slice(0, 8000), ms: elapsed() });
      if (error) console.log(`[${tag}] question log not written: ${error.message}`);
    } catch (e) { console.log(`[${tag}] question log not written: ${e.message}`); }
  };
  const finish = async (text, outcome) => { await logTurn(outcome, text); return { response: textResponse(text), outcome }; };

  try {
    const conversation = [...(messages || [])];
    const todayStr = new Date().toISOString().slice(0, 10);
    const system = [
      { type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } },
      // 24-12-2026 (b): no contract or deadline is fixed here any more
      { type: 'text', text: `TODAY'S DATE: ${todayStr}. The RLL contract in production, its target and its end date (and the days remaining to it) are read from Matrix by the RLL tools — take them from the tool result's contract block.` }
    ];
    const tools = TOOLS.map((t, k) => k === TOOLS.length - 1 ? { ...t, cache_control: { type: 'ephemeral' } } : t);

    for (let i = 0; i < maxRounds; i++) {
      const remaining = budgetMs - elapsed();
      if (remaining < 8000) {
        console.log(`[${tag}] out of time before round ${i} at ${elapsed()}ms`);
        return await finish(`That question needed more time than the bot allows (${LIMIT_TEXT(budgetMs)}). Please split it into two questions and I will answer each straight away.`, 'timeout');
      }
      const t0 = Date.now();
      let res;
      try {
        res = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          signal: AbortSignal.timeout(remaining),
          headers: {
            'Content-Type':      'application/json',
            'x-api-key':         ANTHROPIC_API_KEY,
            'anthropic-version': '2023-06-01'
          },
          body: JSON.stringify({ model: 'claude-sonnet-4-6', max_tokens: 2400, system, tools, messages: conversation })
        });
      } catch (e) {
        console.log(`[${tag}] Claude call ${i} aborted after ${Date.now() - t0}ms: ${e.message}`);
        return await finish(`The answer took too long to write and was stopped at the ${LIMIT_TEXT(budgetMs)} limit. Please split the question and I will answer it straight away.`, 'timeout');
      }
      const data = await res.json();
      const u = data.usage || {};
      console.log(`[${tag}] Claude call ${i}: ${Date.now() - t0}ms, stop=${data.stop_reason}, out=${u.output_tokens}, cache_read=${u.cache_read_input_tokens || 0}`);

      if (data.stop_reason === 'tool_use') {
        conversation.push({ role: 'assistant', content: data.content });
        const calls = data.content.filter(b => b.type === 'tool_use');
        const results = await Promise.all(calls.map(async block => {
          const t1 = Date.now();
          const r = await runTool(block.name, block.input, who, false, financePin);
          const out = JSON.stringify(r);
          toolsUsed.push({ tool: block.name, input: block.input, ms: Date.now() - t1, error: (r && r.error) || undefined });
          console.log(`[${tag}] tool ${block.name}: ${Date.now() - t1}ms, ${out.length} chars`);
          return { type: 'tool_result', tool_use_id: block.id, content: out };
        }));
        conversation.push({ role: 'user', content: results });
        continue;
      }
      console.log(`[${tag}] done in ${elapsed()}ms`);
      let answerText = (data.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n');
      // 24-12-2026 (f): an answer the model had to stop at the length limit
      // (stop_reason max_tokens) is NOT a complete answer — the code says so
      // on the answer itself, in the reply and in the logged answer. The
      // outcome stays 'answered' (no new outcome value is introduced).
      const cutOff = !data.error && data.stop_reason === 'max_tokens';
      const outcome = data.error ? 'api_error' : 'answered';
      if (cutOff) {
        if (!Array.isArray(data.content)) data.content = [];
        const tb = data.content.find(c => c.type === 'text');
        if (tb) tb.text = String(tb.text || '') + '\n\n' + CUT_OFF_NOTE; else data.content.push({ type: 'text', text: CUT_OFF_NOTE });
        answerText += (answerText ? '\n\n' : '') + CUT_OFF_NOTE;
      }
      if (!data.error && unverifiedTools(toolsUsed).length && Array.isArray(data.content)) {
        // the chat page shows the FIRST text block, so the line goes onto that block
        const tb = data.content.find(c => c.type === 'text');
        if (tb) tb.text = String(tb.text || '') + '\n\n' + UNVERIFIED_NOTE; else data.content.push({ type: 'text', text: UNVERIFIED_NOTE });
        answerText += '\n\n' + UNVERIFIED_NOTE;
      }
      await logTurn(outcome, answerText || JSON.stringify(data.error || ''));
      return { response: data, outcome };
    }
    return await finish('I could not finish that in the allowed steps. Please split the question into two.', 'too_many_steps');
  } catch (err) {
    console.log(`[${tag}] error after ${elapsed()}ms: ${err.message}`);
    await logTurn('error', err.message);
    return { response: { error: err.message }, outcome: 'error' };
  }
}

const isUuid = v => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ''));

// ── Handler (normal, 30-second function) ────────────────────────────────────
// Modes:  {mode:"status", job_id}       → progress/answer of a background question (no secret; ids are random)
//         {mode:"snapshot"|"tool", …}   → Admin, needs x-bot-secret
//         {messages, user}              → answer directly within 26 s (fallback when the background function is unavailable)
exports.handler = async function (event) {
  if (event.httpMethod !== 'POST')
    return { statusCode: 405, body: 'Method Not Allowed' };
  const started = Date.now();
  const elapsed = () => Date.now() - started;
  const json = (o, code = 200) => ({ statusCode: code, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o) });

  let body = {};
  try { body = JSON.parse(event.body || '{}'); } catch { return { statusCode: 400, body: 'Bad JSON' }; }

  if (body.mode === 'status') {
    if (!isUuid(body.job_id)) return json({ error: 'bad job_id' }, 400);
    const { data, error } = await supabase.from('bot_jobs')
      .select('status, result, error, created_at, started_at, finished_at').eq('id', body.job_id).limit(1);
    if (error) return json({ status: 'unknown', error: `bot_jobs: ${error.message}` });
    if (!data || !data.length) return json({ status: 'waiting' });   // background run has not written its row yet
    return json(data[0]);
  }

  // 27-11-2026: the chat page asks whether this name + Finance PIN are accepted.
  // A wrong try waits a little, to slow down guessing. Nothing is logged.
  if (body.mode === 'finance_check') {
    const acc = financeAccess(body.user, body.finance_pin);
    if (!acc.ok) await new Promise(r => setTimeout(r, 1500));
    return json({ ok: acc.ok, say: acc.ok ? undefined : acc.say });
  }

  // ── Admin modes (Step 3 tests, Step 4 snapshot) — need the BOT_ADMIN_SECRET
  if (body.mode === 'snapshot' || body.mode === 'tool') {
    const hdr = event.headers || {};
    const given = hdr['x-bot-secret'] || hdr['X-Bot-Secret'] || '';
    if (!BOT_ADMIN_SECRET || given !== BOT_ADMIN_SECRET) return json({ error: 'unauthorised' }, 401);
    if (body.mode === 'snapshot') {
      const products = Array.isArray(body.products) && body.products.length ? body.products : ['RLL'];
      const results = [];
      for (const p of products) results.push(await saveSnapshot(p, body.project));
      return json({ mode: 'snapshot', results, ms: elapsed() });
    }
    if (!body.tool || !TOOL_SOURCES[body.tool] && !['query_data', 'list_data_sources', 'find_data'].includes(body.tool))
      return json({ error: `Unknown tool "${body.tool}"` });
    return json({ mode: 'tool', tool: body.tool, result: await runTool(body.tool, body.input || {}, null, true), ms: elapsed() });
  }

  // ── Direct answer within Netlify's 30 s (fallback path) ──
  const { response, outcome } = await runConversation({ messages: body.messages, user: body.user, budgetMs: 26000, tag: 'chat',
    financePin: body.finance_pin || null });
  return json(response, outcome === 'error' ? 500 : 200);
};

// Shared with chat-background.js
exports.runConversation = runConversation;
exports.isUuid = isUuid;
exports.supabase = supabase;
