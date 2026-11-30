import React from 'react';
import { PackageSearch } from 'lucide-react';
import { EmptyState } from '@/components/ui/Misc.tsx';

// An agent that has never connected has sent no inventory yet. Once it connects, Wazuh collects
// it within a few minutes.
export const NoInventory: React.FC<{ compact?: boolean }> = ({ compact }) =>
  compact ? (
    <p className="p-4 text-sm text-muted">Not reported yet.</p>
  ) : (
    <div className="p-4">
      <EmptyState
        icon={<PackageSearch className="size-6" />}
        title="No inventory yet"
        description="Wazuh collects it within a few minutes of the agent connecting."
      />
    </div>
  );
