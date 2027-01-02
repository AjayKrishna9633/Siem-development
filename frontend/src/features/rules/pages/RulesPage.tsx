import React from 'react';
import { useSearchParams } from 'react-router';
import { Plus, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Button.tsx';
import { Segmented } from '@/components/ui/Form.tsx';
import { Page, PageHeader } from '@/components/ui/PageHeader.tsx';
import { Panel } from '@/components/ui/Panel.tsx';
import { can, useAuthStore } from '@/features/auth';
import { isUuid } from '@/utils/validation.ts';
import { RuleActionDialog } from '../components/RuleDialogs.tsx';
import { RuleDrawer } from '../components/RuleDrawer.tsx';
import { RulesTable } from '../components/RulesTable.tsx';
import { RULE_LIMITS } from '../constants/ruleFields.ts';
import { useRuleActions } from '../hooks/useRuleActions.ts';
import { useRule, useRuleList } from '../hooks/useRules.ts';
import type { IRule } from '../types/rule.types.ts';
import { NEW_RULE, ruleStartFrom } from '../utils/links.ts';

const TABS = ['active', 'archived'] as const;
const OPEN_PARAM = 'rule';
const TAB_PARAM = 'tab';

export const RulesPage: React.FC = () => {
  const user = useAuthStore((s) => s.user);
  const canEdit = can(user, 'rules.edit');
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = searchParams.get(TAB_PARAM) === 'archived' ? 'archived' : 'active';
  const openParam = searchParams.get(OPEN_PARAM);
  const openId = openParam && isUuid(openParam) ? openParam : null;
  const isNew = openParam === NEW_RULE && canEdit;

  // Loaded on both tabs: it is what counts towards the limit.
  const active = useRuleList(false);
  const archived = useRuleList(true, tab === 'archived');
  const list = tab === 'archived' ? archived : active;
  const opened = useRule(openId);

  const refresh = (rule?: IRule) => {
    active.refresh(rule);
    if (tab === 'archived') archived.refresh(rule);
  };
  const changed = (rule: IRule) => {
    opened.update(rule);
    refresh(rule);
  };
  const actions = useRuleActions({
    onDone: changed,
    onFailed: () => {
      refresh();
      if (openId) opened.reload();
    },
  });

  const show = (nextTab: (typeof TABS)[number], open: string | null) => {
    const params = new URLSearchParams();
    if (nextTab === 'archived') params.set(TAB_PARAM, nextTab);
    if (open) params.set(OPEN_PARAM, open);
    actions.clearError();
    setSearchParams(params, { replace: true });
  };

  const full = active.rules.length >= RULE_LIMITS.RULES;
  const onlyBuiltin = active.loaded && active.rules.every((rule) => rule.builtin);
  const newRule = (
    <Button
      variant="primary"
      icon={<Plus className="size-4" />}
      disabled={!active.loaded || full}
      onClick={() => show('active', NEW_RULE)}
    >
      New rule
    </Button>
  );

  return (
    <Page>
      <PageHeader
        crumbs={[{ label: 'Detection rules' }]}
        title="Detection rules"
        description={
          canEdit
            ? "SIEMple's own rules. They raise alerts next to the ones from Wazuh."
            : "SIEMple's own rules. They raise alerts next to the ones from Wazuh. Tier 2 analysts and administrators can change them."
        }
        actions={canEdit && newRule}
      />

      {actions.error && !openId && (
        <p
          role="alert"
          className="rounded border border-high/40 bg-high/10 px-3 py-2 text-sm text-high"
        >
          {actions.error}
        </p>
      )}

      <Panel className="bg-raised/30">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
          <Segmented options={TABS} value={tab} onChange={(next) => show(next, null)} />
          <div className="flex flex-wrap items-center gap-3">
            {active.loaded && (
              <span className="font-mono text-[11px] text-muted">
                {active.rules.length} of {RULE_LIMITS.RULES} rules
                {full && canEdit && '. Archive one to add another.'}
              </span>
            )}
            <Button
              size="sm"
              variant="outline"
              icon={<RefreshCw className="size-3.5" />}
              onClick={() => refresh()}
              disabled={list.firstLoad || list.refreshing}
            >
              Refresh
            </Button>
          </div>
        </div>

        {list.error ? (
          <div role="alert" className="flex flex-col items-center gap-3 px-4 py-12 text-center">
            <p className="text-sm text-high">{list.error}</p>
            <Button size="sm" variant="outline" onClick={() => refresh()}>
              Try again
            </Button>
          </div>
        ) : (
          <RulesTable
            rules={list.rules}
            loading={list.firstLoad}
            refreshing={list.refreshing}
            selectedId={openId}
            emptyText={tab === 'archived' ? 'No archived rules.' : 'No rules.'}
            actions={actions}
            onSelect={(rule) => show(tab, rule.id)}
          />
        )}
        {tab === 'active' && onlyBuiltin && !list.error && (
          <p className="border-t border-line px-4 py-6 text-center text-sm text-muted">
            No rules of your own yet.
            {canEdit && ' New rule adds one for what matters on your systems.'}
          </p>
        )}
      </Panel>

      {(openId || isNew) && (
        <RuleDrawer
          key={openParam}
          isNew={isNew}
          start={isNew ? ruleStartFrom(searchParams) : null}
          rule={opened.rule}
          loading={opened.loading}
          error={opened.error}
          actions={actions}
          onSaved={(rule) => {
            changed(rule);
            if (isNew) show('active', rule.id);
          }}
          onClose={() => show(tab, null)}
        />
      )}
      <RuleActionDialog actions={actions} />
    </Page>
  );
};
