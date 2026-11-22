const { pool } = require('../db');

const record = (source) => pool.query(
  'INSERT INTO qr_scans (source) VALUES ($1)',
  [source]
);

const count = () => pool.query('SELECT COUNT(*)::int AS total FROM qr_scans');

const countBySource = () => pool.query(
  'SELECT source, COUNT(*)::int AS total FROM qr_scans GROUP BY source ORDER BY total DESC'
);

const listSources = () => pool.query(
  "SELECT DISTINCT COALESCE(NULLIF(source, ''), 'general') AS source FROM qr_scans ORDER BY source"
);

const dailySeries = ({ from, to, source = null }) => pool.query(
  `WITH days AS (
     SELECT generate_series($1::date, $2::date, INTERVAL '1 day')::date AS day
   )
   SELECT TO_CHAR(d.day, 'YYYY-MM-DD') AS date,
          COUNT(q.id)::int AS total
   FROM days d
   LEFT JOIN qr_scans q
     ON q.scanned_at::date = d.day
    AND ($3::text IS NULL OR COALESCE(NULLIF(q.source, ''), 'general') = $3)
   GROUP BY d.day
   ORDER BY d.day`,
  [from, to, source || null]
);

const countBySourceRange = ({ from, to }) => pool.query(
  `SELECT COALESCE(NULLIF(source, ''), 'general') AS source,
          COUNT(*)::int AS total
   FROM qr_scans
   WHERE scanned_at::date BETWEEN $1::date AND $2::date
   GROUP BY 1
   ORDER BY total DESC`,
  [from, to]
);

const recordDailyVisit = (visitorId) => pool.query(
  `INSERT INTO catalog_visits (visit_date, visitor_id)
   VALUES (CURRENT_DATE, $1)
   ON CONFLICT (visit_date, visitor_id)
   DO UPDATE SET last_seen = CURRENT_TIMESTAMP`,
  [visitorId]
);

const dailyVisitsSeries = ({ from, to }) => pool.query(
  `WITH days AS (
     SELECT generate_series($1::date, $2::date, INTERVAL '1 day')::date AS day
   )
   SELECT TO_CHAR(d.day, 'YYYY-MM-DD') AS date,
          COUNT(v.visitor_id)::int AS total
   FROM days d
   LEFT JOIN catalog_visits v
     ON v.visit_date = d.day
   GROUP BY d.day
   ORDER BY d.day`,
  [from, to]
);

module.exports = {
  record,
  count,
  countBySource,
  listSources,
  dailySeries,
  countBySourceRange,
  recordDailyVisit,
  dailyVisitsSeries,
};