// Display names for the compliance frameworks on an SCA check. The keys are exactly the ones
// Wazuh sends (tests/fixtures/wazuh-sca/README.md); one it doesn't know here is shown as it is.
export const SCA_FRAMEWORK_LABELS: Readonly<Record<string, string>> = {
  cis: 'CIS',
  cis_csc_v7: 'CIS Controls v7',
  cis_csc_v8: 'CIS Controls v8',
  'cmmc_v2.0': 'CMMC 2.0',
  hipaa: 'HIPAA',
  'iso_27001-2013': 'ISO 27001:2013',
  mitre_mitigations: 'MITRE mitigations',
  mitre_tactics: 'MITRE tactics',
  mitre_techniques: 'MITRE techniques',
  'nist_sp_800-53': 'NIST SP 800-53',
  'pci_dss_v3.2.1': 'PCI DSS v3.2.1',
  'pci_dss_3.2.1': 'PCI DSS v3.2.1',
  'pci_dss_v4.0': 'PCI DSS v4.0',
  'pci_dss_4.0': 'PCI DSS v4.0',
  soc_2: 'SOC 2',
};

export const scaFrameworkLabel = (key: string): string => SCA_FRAMEWORK_LABELS[key] ?? key;

// A policy id goes into the Wazuh URL path, so it is limited to what Wazuh's own ids use
// ("cis_ubuntu24-04", "cis_win11_enterprise").
export const SCA_POLICY_ID = /^[A-Za-z0-9_.-]{1,64}$/;
