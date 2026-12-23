import ExcelJS from "exceljs";
import { uuid } from "@/domain/operations";
import { authorized, operation, transaction, OperationError } from "@/lib/operation-api";

export async function GET(request: Request) {
  let download: Response | undefined;
  const response = await operation(async () => {
    await authorized(request, "accounting:read");
    const params = new URL(request.url).searchParams;
    const mode = params.get("mode") ?? "balances";
    const search = params.get("q") || "";
    if (search.length > 150) throw new OperationError("Use a search up to 150 characters.");
    if (!["balances", "statement", "daybook"].includes(mode)) throw new OperationError("Choose a ledger report.");
    const from = params.get("from") || "", to = params.get("to") || "";
    for (const date of [from, to]) if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)) throw new OperationError("Choose valid report dates.");
    if (from && to && from > to) throw new OperationError("Report end must follow its start.");
    const accountId = params.get("accountId") ? uuid(params.get("accountId")) : null;
    const periodId = params.get("periodId") ? uuid(params.get("periodId")) : null;
    const page = Number(params.get("page") || 0), status = params.get("status") || "posted";
    if (!Number.isSafeInteger(page) || page < 0 || page > 10000 || !["all", "draft", "returned", "submitted", "approved", "posted", "rejected"].includes(status)) throw new OperationError("Choose valid report filters.");
    if (mode === "statement" && !accountId) throw new OperationError("Choose an account for its statement.");
    const exporting = params.get("format") === "xlsx", limit = exporting ? 1001 : 51, offset = exporting ? 0 : page * 50;
    const data = await transaction(async client => {
      await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
      const values = [from, to, periodId, accountId];
      const balances = (await client.query(`SELECT a.id,a.code,a.name,a.class,g.name AS group_name,p.purpose,
        coalesce(sum(l.debit_paise-l.credit_paise) FILTER(WHERE $1::text<>'' AND j.entry_date<nullif($1,'')::date),0)::text AS opening_paise,
        coalesce(sum(l.debit_paise) FILTER(WHERE ($1::text='' OR j.entry_date>=nullif($1,'')::date) AND ($2::text='' OR j.entry_date<=nullif($2,'')::date)),0)::text AS debit_paise,
        coalesce(sum(l.credit_paise) FILTER(WHERE ($1::text='' OR j.entry_date>=nullif($1,'')::date) AND ($2::text='' OR j.entry_date<=nullif($2,'')::date)),0)::text AS credit_paise
        FROM tpa.ledger_accounts a LEFT JOIN tpa.ledger_account_profiles p ON p.account_id=a.id
        LEFT JOIN tpa.ledger_groups g ON g.id=p.group_id
        LEFT JOIN (tpa.journal_lines l JOIN tpa.journal_entries j ON j.id=l.journal_id AND j.status='posted' AND ($3::uuid IS NULL OR j.period_id=$3)) ON l.account_id=a.id
        WHERE ($4::uuid IS NULL OR a.id=$4) AND ($5::text='' OR position(lower($5) in lower(concat_ws(' ',a.code,a.name,g.name,p.purpose)))>0) GROUP BY a.id,g.name,p.purpose ORDER BY a.class,g.name NULLS LAST,a.code`, [...values, mode === "balances" ? search : ""])).rows.map(row => ({ ...row, closing_paise: (BigInt(row.opening_paise) + BigInt(row.debit_paise) - BigInt(row.credit_paise)).toString() }));
      if (exporting && mode === "balances" && balances.length > 1000) throw new OperationError("This export exceeds 1,000 accounts. Narrow the account search.");
      const basis = "Posted journals only. Opening is posted movement before the start date; proposed opening balances are not included. Analytical review, not certified financial statements.";
      if (mode === "balances") return { mode, basis, balances, rows: [], page: 0, hasMore: false, filters: { from, to, periodId, accountId, status } };
      const rows = mode === "statement" ? (await client.query(`SELECT j.id,j.entry_date::text,j.narration,j.status,j.version,l.line_number,l.memo,l.debit_paise::text,l.credit_paise::text,
        (coalesce((SELECT sum(before_line.debit_paise-before_line.credit_paise) FROM tpa.journal_lines before_line JOIN tpa.journal_entries before_j ON before_j.id=before_line.journal_id WHERE before_line.account_id=$4 AND before_j.status='posted' AND $1::text<>'' AND before_j.entry_date<nullif($1,'')::date AND ($3::uuid IS NULL OR before_j.period_id=$3)),0)
        +sum(l.debit_paise-l.credit_paise) OVER(ORDER BY j.entry_date,j.created_at,j.id,l.line_number))::text AS running_paise
        FROM tpa.journal_entries j JOIN tpa.journal_lines l ON l.journal_id=j.id
        WHERE j.status='posted' AND l.account_id=$4 AND ($3::uuid IS NULL OR j.period_id=$3)
          AND ($1::text='' OR j.entry_date>=nullif($1,'')::date) AND ($2::text='' OR j.entry_date<=nullif($2,'')::date)
        ORDER BY j.entry_date,j.created_at,j.id,l.line_number LIMIT $5 OFFSET $6`, [...values, limit, offset])).rows
        : (await client.query(`SELECT j.id,j.entry_date::text,j.narration,j.status,j.version,coalesce(v.kind,'journal') AS kind,p.code AS period_code,
          coalesce(sum(l.debit_paise),0)::text AS debit_paise,coalesce(sum(l.credit_paise),0)::text AS credit_paise
          FROM tpa.journal_entries j JOIN tpa.accounting_periods p ON p.id=j.period_id
          LEFT JOIN tpa.journal_lines l ON l.journal_id=j.id LEFT JOIN tpa.accounting_voucher_details v ON v.journal_id=j.id
          WHERE ($1::text='' OR j.entry_date>=nullif($1,'')::date) AND ($2::text='' OR j.entry_date<=nullif($2,'')::date)
          AND ($3::uuid IS NULL OR j.period_id=$3) AND ($4::text='all' OR j.status=$4)
          GROUP BY j.id,p.code,v.kind ORDER BY j.entry_date DESC,j.created_at DESC,j.id LIMIT $5 OFFSET $6`, [from, to, periodId, status, limit, offset])).rows;
      if (exporting && rows.length > 1000) throw new OperationError("This export exceeds 1,000 rows. Narrow the date range or accounting period.");
      return { mode, basis: mode === "daybook" ? "Daybook statuses are shown separately. Proposals are not posted ledger balances." : basis, balances, rows: rows.slice(0, exporting ? 1000 : 50), page, hasMore: !exporting && rows.length > 50, filters: { from, to, periodId, accountId, status } };
    });
    if (exporting) {
      const workbook = new ExcelJS.Workbook(), sheet = workbook.addWorksheet("Ledger review");
      sheet.addRow(["Tollygunge Professional Association", mode]);
      sheet.addRow(["From", from || "All dates", "To", to || "All dates"]);
      sheet.addRow(["Basis", data.basis]);
      sheet.addRow(["Generated", new Date().toISOString(), "Amounts", "INR rupees; signed balance: debit positive, credit negative. Very large amounts are exact text."]);
      const rows = mode === "balances" ? data.balances : data.rows;
      const keys = mode === "balances" ? ["code", "name", "class", "group_name", "purpose", "opening_paise", "debit_paise", "credit_paise", "closing_paise"] : mode === "statement" ? ["entry_date", "id", "narration", "memo", "debit_paise", "credit_paise", "running_paise"] : ["entry_date", "id", "kind", "narration", "status", "period_code", "debit_paise", "credit_paise"];
      sheet.addRow(keys.map(key => key.endsWith("_paise") ? key.replace("_paise", " (INR)") : key));
      rows.forEach(row => sheet.addRow(keys.map(key => {
        if (!key.endsWith("_paise")) return String(row[key] ?? "");
        const paise = BigInt(row[key] || 0), absolute = paise < BigInt(0) ? -paise : paise;
        return absolute <= BigInt(100_000_000_000_000) ? Number(paise) / 100 : `${paise < BigInt(0) ? "-" : ""}${absolute / BigInt(100)}.${String(absolute % BigInt(100)).padStart(2,"0")}`;
      })));
      keys.forEach((key, index) => { if (key.endsWith("_paise")) sheet.getColumn(index + 1).numFmt = '#,##0.00;[Red](#,##0.00)'; });
      sheet.columns.forEach(column => { column.width = 25; });
      sheet.views = [{ state: "frozen", ySplit: 5 }];
      const bytes = await workbook.xlsx.writeBuffer();
      download = new Response(new Uint8Array(bytes), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="TPA-${mode}-${from || "all"}-${to || "all"}.xlsx"`, "Cache-Control": "private, no-store" } });
    }
    return data;
  });
  return download ?? response;
}
