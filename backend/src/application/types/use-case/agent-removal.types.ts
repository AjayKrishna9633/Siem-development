export interface IRemovedAgent {
  wazuhId: string;
  name: string;
  // False: installed with the install command, so it registers again unless it's uninstalled.
  installedWithLink: boolean;
  // How many admins were emailed about it.
  notified: number;
}
