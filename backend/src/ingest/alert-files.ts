import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';

// How the Wazuh manager lays out its alerts (tests/fixtures/wazuh-alerts/README.md):
//   alerts.json                          a hard link to the current dated file
//   2026/Dec/ossec-alerts-05.json        the day's file
//   2026/Dec/ossec-alerts-05-001.json    a second file the same day (size or interval rotation)
//   2026/Dec/ossec-alerts-04.json.gz     a finished day, compressed (the plain file is removed)
// Files are named by forward-slash paths relative to the alerts folder, the form the checkpoint
// keeps.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DATED = /^ossec-alerts-(\d{2})(?:-(\d{3}))?\.json(\.gz)?$/;

export interface IDatedFile {
  // The plain file's path, e.g. 2026/Dec/ossec-alerts-05.json, even when only its .gz exists.
  file: string;
  // Only the .gz is left: the file is finished and compressed.
  gzipped: boolean;
  // Sorts files in the order Wazuh wrote them.
  order: string;
}

const orderOf = (year: string, month: number, day: string, seq: string | undefined) =>
  `${year}-${String(month + 1).padStart(2, '0')}-${day}-${seq ?? '000'}`;

const entries = async (dir: string): Promise<string[]> => {
  try {
    return await readdir(dir);
  } catch {
    return [];
  }
};

// Every dated alerts file, oldest first.
export const listDatedFiles = async (alertsDir: string): Promise<IDatedFile[]> => {
  const files = new Map<string, IDatedFile>();
  for (const year of (await entries(alertsDir)).filter((y) => /^\d{4}$/.test(y))) {
    for (const monthName of await entries(path.join(alertsDir, year))) {
      const month = MONTHS.indexOf(monthName);
      if (month < 0) continue;
      for (const name of await entries(path.join(alertsDir, year, monthName))) {
        const m = DATED.exec(name);
        if (!m?.[1]) continue;
        const file = `${year}/${monthName}/${name.replace(/\.gz$/, '')}`;
        const gzipped = m[3] !== undefined;
        const existing = files.get(file);
        // A plain file wins over its .gz: it is the one still being written, or not yet removed.
        if (existing && !existing.gzipped) continue;
        files.set(file, { file, gzipped, order: orderOf(year, month, m[1], m[2]) });
      }
    }
  }
  return [...files.values()].sort((a, b) => a.order.localeCompare(b.order));
};

export const absolutePath = (alertsDir: string, file: string): string =>
  path.join(alertsDir, ...file.split('/'));

// The dated file alerts.json currently points to (same inode), or null when there is none yet
// (the manager hasn't started) or it can't be matched.
export const currentDatedFile = async (alertsDir: string): Promise<string | null> => {
  let ino: number;
  try {
    ino = (await stat(path.join(alertsDir, 'alerts.json'))).ino;
  } catch {
    return null;
  }
  const plain = (await listDatedFiles(alertsDir)).filter((f) => !f.gzipped).reverse();
  for (const candidate of plain) {
    try {
      if ((await stat(absolutePath(alertsDir, candidate.file))).ino === ino) return candidate.file;
    } catch {
      // Removed while we looked: not the current one.
    }
  }
  return null;
};

// The file Wazuh wrote after `file`, or null when `file` is the newest.
export const nextDatedFile = async (
  alertsDir: string,
  file: string,
): Promise<IDatedFile | null> => {
  const all = await listDatedFiles(alertsDir);
  const current = all.find((f) => f.file === file);
  const order = current?.order ?? orderFromPath(file);
  if (order === null) return null;
  return all.find((f) => f.order > order) ?? null;
};

// The sort key of a path that may no longer exist (a checkpoint's file, since removed).
const orderFromPath = (file: string): string | null => {
  const [year, monthName, name] = file.split('/');
  const month = MONTHS.indexOf(monthName ?? '');
  const m = DATED.exec(name ?? '');
  if (!year || !/^\d{4}$/.test(year) || month < 0 || !m?.[1]) return null;
  return orderOf(year, month, m[1], m[2]);
};

export const isDatedFilePath = (file: string): boolean => orderFromPath(file) !== null;
