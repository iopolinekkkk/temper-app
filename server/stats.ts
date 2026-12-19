import type { Pool } from 'pg'

export async function statistics(pool: Pool, id: string | null, group: boolean, owner?: string, cafe?: string) {
  const result = await pool.query(
    `
    WITH members AS (
      SELECT id FROM temper.users WHERE role='student' AND ($1::uuid IS NULL OR ${group ? 'mentor_id' : 'id'}=$1) AND ($2::uuid IS NULL OR mentor_id=$2) AND ($3::uuid IS NULL OR cafe_id=$3)
    ), scored AS (
      SELECT a.* FROM temper.attempts a WHERE NOT a.used_hint AND
      ${cafe ? 'a.cafe_id=$3' : 'a.user_id IN (SELECT id FROM members)'}
    ), counts AS (
      SELECT category, count(*) total, count(*) FILTER (WHERE correct) correct FROM scored GROUP BY category
    ), mistakes AS (
      SELECT e.code, min(e.label) label, count(*) occurrences FROM scored a
      JOIN temper.attempt_errors e ON (e.user_id,e.attempt_id)=(a.user_id,a.id) WHERE ($3::uuid IS NULL OR a.was_student) GROUP BY e.code ORDER BY occurrences DESC,label LIMIT ${id === null ? '5' : 'ALL'}
    )
    SELECT (SELECT count(*)::int FROM members) members,
      count(*)::int total, count(*) FILTER (WHERE correct)::int correct,
      COALESCE((SELECT json_agg(counts) FROM counts),'[]') categories,
      COALESCE((SELECT json_agg(mistakes ORDER BY occurrences DESC,label) FROM mistakes),'[]') errors
    FROM scored`,
    [id, owner, cafe],
  )
  return result.rows[0]
}
