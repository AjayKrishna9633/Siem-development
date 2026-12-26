import React from 'react';
import { useSearchParams } from 'react-router';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Button.tsx';
import { Segmented } from '@/components/ui/Form.tsx';
import { Page, PageHeader } from '@/components/ui/PageHeader.tsx';
import { Panel } from '@/components/ui/Panel.tsx';
import { can, useAuthStore } from '@/features/auth';
import { isUuid } from '@/utils/validation.ts';
import { RuleDrawer } from '../components/RuleDrawer.tsx';
import { RulesTable } from '../components/RulesTable.tsx';
import { RULE_LIMITS } from '../constants/ruleFields.ts';
import { useRule, useRuleList } from '../hooks/useRules.ts';

const TABS = ['active', 'archived'] as const;
const OPEN_PARAM = 'rule';
const TAB_PARAM = 'tab';

export const RulesPage: React.FC = () => {
  const user = useAuthStore((s) => s.user);
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = searchParams.get(TAB_PARAM) === 'archived' ? 'archived' : 'active';
  const openParam = searchParams.get(OPEN_PARAM);
  const openId = openParam && isUuid(openParam) ? openParam : null;

  // Loaded on both tabs: it is what counts towards the limit.
  const active = useRuleList(false);
  const archived = useRuleList(true, tab === 'archived');
  const list = tab === 'archived' ? archived : active;
  const opened = useRule(openId);

  const canEdit = can(user, 'rules.edit');

  const show = (nextTab: (typeof TABS)[number], open: string | null) => {
    const params = new URLSearchParams();
    if (nextTab === 'archived') params.set(TAB_PARAM, nextTab);
    if (open) params.set(OPEN_PARAM, open);
    setSearchParams(params, { replace: true });
  };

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
      />

      <Panel className="bg-raised/30">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
          <Segmented options={TABS} value={tab} onChange={(next) => show(next, null)} />
          <div className="flex items-center gap-3">
            {active.loaded && (
              <span className="font-mono text-[11px] text-muted">
                {active.rules.length} of {RULE_LIMITS.RULES} rules
              </span>
            )}
            <Button
              size="sm"
              variant="outline"
              icon={<RefreshCw className="size-3.5" />}
              onClick={list.reload}
              disabled={list.firstLoad || list.refreshing}
            >
              Refresh
            </Button>
          </div>
        </div>

        {list.error ? (
          <div role="alert" className="flex flex-col items-center gap-3 px-4 py-12 text-center">
            <p className="text-sm text-high">{list.error}</p>
            <Button size="sm" variant="outline" onClick={list.reload}>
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
            onSelect={(rule) => show(tab, rule.id)}
          />
        )}
      </Panel>

      {openId && (
        <RuleDrawer
          rule={opened.rule}
          loading={opened.loading}
          error={opened.error}
          onClose={() => show(tab, null)}
        />
      )}
    </Page>
  );
};
