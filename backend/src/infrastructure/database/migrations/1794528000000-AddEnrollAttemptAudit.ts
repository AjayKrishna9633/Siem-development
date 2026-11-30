import type { MigrationInterface, QueryRunner } from 'typeorm';

// Lets the enrollment service record its attempts in the audit log without any right on the
// audit table itself. siemple_enroll may only EXECUTE this function, which:
// - runs as its owner (SECURITY DEFINER) with a fixed search_path, so nothing on the caller's
//   path can stand in for the tables it uses;
// - accepts only the allowlisted agent.enroll.* actions, each with its one outcome, and requires
//   a pending agent id exactly for the actions that have one;
// - takes typed, length-capped fields only: action, outcome, pending agent id, IP, user agent.
//   There is no free-form metadata, so a token (or its hash) can't be written through it;
// - fills the actor and target itself, looking the agent's name and Wazuh id up by its id.
// Allowed actions and their outcomes. Keep in step with ENROLL_ATTEMPT_OUTCOMES in the domain.
const ACTIONS: readonly (readonly [string, 'success' | 'failure' | 'denied', boolean])[] = [
  // [action, outcome, needs a pending agent id]
  ['agent.enroll.page_opened', 'success', true],
  ['agent.enroll.script_downloaded', 'success', true],
  ['agent.enroll.refused_unknown', 'failure', false],
  ['agent.enroll.refused_expired', 'failure', true],
  ['agent.enroll.refused_already_downloaded', 'failure', true],
  ['agent.enroll.refused_connected', 'failure', true],
  ['agent.enroll.bad_request', 'failure', false],
  ['agent.enroll.unavailable', 'failure', false],
  ['agent.enroll.rate_limited', 'denied', false],
];

const SIGNATURE = 'public.enroll_record_attempt(text, text, uuid, inet, text)';

export class AddEnrollAttemptAudit1794528000000 implements MigrationInterface {
  name = 'AddEnrollAttemptAudit1794528000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const cases = ACTIONS.map(
      ([action, outcome, needsAgent]) =>
        `WHEN '${action}' THEN expected_outcome := '${outcome}'; needs_agent := ${needsAgent};`,
    ).join('\n          ');
    await queryRunner.query(`
      CREATE FUNCTION ${SIGNATURE.replace('(text, text, uuid, inet, text)', '(p_action text, p_outcome text, p_pending_agent_id uuid, p_ip inet, p_user_agent text)')}
      RETURNS void
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = pg_catalog, pg_temp
      AS $fn$
      DECLARE
        expected_outcome text;
        needs_agent boolean;
        agent_name text;
        agent_wazuh_id text;
      BEGIN
        CASE p_action
          ${cases}
          ELSE RAISE EXCEPTION 'enroll_record_attempt: action not allowed' USING ERRCODE = '22023';
        END CASE;
        IF p_outcome IS DISTINCT FROM expected_outcome THEN
          RAISE EXCEPTION 'enroll_record_attempt: wrong outcome for this action' USING ERRCODE = '22023';
        END IF;
        IF needs_agent AND p_pending_agent_id IS NULL THEN
          RAISE EXCEPTION 'enroll_record_attempt: this action needs a pending agent' USING ERRCODE = '22023';
        END IF;
        IF NOT needs_agent THEN
          p_pending_agent_id := NULL;
        END IF;

        IF p_pending_agent_id IS NOT NULL THEN
          SELECT a.name, a.wazuh_agent_id INTO agent_name, agent_wazuh_id
            FROM public.pending_agents a WHERE a.id = p_pending_agent_id;
        END IF;

        INSERT INTO public.audit_logs
          (actor_id, actor_username, actor_role, action, category, outcome,
           target_type, target_id, target_label, ip_address, user_agent, request_id, metadata)
        VALUES
          (NULL, 'enrollment-service', NULL, p_action, 'agent', p_outcome,
           CASE WHEN agent_wazuh_id IS NULL THEN NULL ELSE 'agent' END,
           agent_wazuh_id, agent_name,
           left(host(p_ip), 45),
           left(regexp_replace(coalesce(p_user_agent, ''), '[[:cntrl:]]', '', 'g'), 512),
           NULL, '{}'::jsonb);
      END
      $fn$`);
    await queryRunner.query(`REVOKE ALL ON FUNCTION ${SIGNATURE} FROM PUBLIC`);
    await queryRunner.query(`GRANT EXECUTE ON FUNCTION ${SIGNATURE} TO siemple_enroll`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP FUNCTION ${SIGNATURE}`);
  }
}
