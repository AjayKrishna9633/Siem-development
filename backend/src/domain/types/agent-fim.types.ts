// A file (or, on Windows, a registry key or value) that Wazuh's FIM currently tracks on an agent.
// Times are ISO strings as Wazuh gives them; any field may be null.
export interface IFimFile {
  path: string;
  // file, registry_key or registry_value.
  type: string;
  size: number | null;
  permissions: string | null;
  uid: string | null;
  user: string | null;
  gid: string | null;
  group: string | null;
  md5: string | null;
  sha1: string | null;
  sha256: string | null;
  // When the file itself last changed.
  mtime: string | null;
  // When Wazuh last recorded it.
  recordedAt: string | null;
  // How many changes Wazuh has seen to it.
  changes: number | null;
  // Windows file attributes (e.g. ARCHIVE); empty elsewhere.
  attributes: string | null;
}

export interface IFimScan {
  startedAt: string | null;
  endedAt: string | null;
}
