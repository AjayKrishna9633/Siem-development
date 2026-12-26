import { AppDataSource } from '../../src/infrastructure/database/data-source.ts';

// A disabled custom rule matching 5712 by agent, unless told otherwise. Returns its id.
export const insertRule = async (over: Record<string, unknown> = {}): Promise<string> => {
  const values: Record<string, unknown> = {
    name: 'Test rule',
    type: 'match',
    source: 'events',
    conditions: JSON.stringify([{ field: 'rule_id', op: 'equals', value: '5712' }]),
    group_by: 'agent_id',
    severity: 'high',
    mitre_ids: ['T1110'],
    last_event_id: 0,
    ...over,
  };
  const columns = Object.keys(values);
  const [row] = await AppDataSource.query<{ id: string }[]>(
    `INSERT INTO detection_rules (${columns.join(', ')})
     VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
    Object.values(values),
  );
  return row?.id ?? '';
};
