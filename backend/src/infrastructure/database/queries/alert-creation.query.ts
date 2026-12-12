const utcText = (column: string) =>
  `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

// Uses the events primary key per partition. $1 cursor, $2 batch end, $3 minimum level.
export const ALERT_CANDIDATES_SQL = `
  SELECT security_events.id::text AS id, ${utcText('event_time')} AS event_time, rule_id,
         rule_level, rule_description, agent_id, agent_name, mitre_ids
    FROM security_events
   WHERE security_events.id > $1 AND security_events.id <= $2 AND rule_level >= $3
   ORDER BY security_events.id`;

// The open alert for a rule on an agent: IDX_alerts_open_group. $1 rule, $2 agent, $3 not before.
export const OPEN_ALERT_SQL = `
  SELECT id, first_seen, last_seen
    FROM alerts
   WHERE source = 'wazuh' AND rule_id = $1 AND agent_id = $2
     AND status IN ('new', 'acknowledged', 'investigating') AND last_seen >= $3
   ORDER BY last_seen DESC
   LIMIT 1
   FOR UPDATE`;

export const EVENT_TIME_TEXT = utcText('event_time');
