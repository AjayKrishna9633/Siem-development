export const MAX_RECIPIENTS = 10;

// One address per line, or separated by commas or spaces.
export const parseRecipients = (text: string): string[] => [
  ...new Set(
    text
      .split(/[\s,;]+/)
      .map((r) => r.trim().toLowerCase())
      .filter(Boolean),
  ),
];

export const recipientProblem = (recipients: string[]): string | null => {
  if (recipients.length > MAX_RECIPIENTS) return `At most ${MAX_RECIPIENTS} recipients.`;
  const bad = recipients.find((r) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r));
  return bad ? `"${bad}" is not an email address.` : null;
};
