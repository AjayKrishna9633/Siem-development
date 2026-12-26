export const AGENT_IDENTIFIER_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

// Safe unquoted in msiexec arguments and inside single quotes in PowerShell and bash.
export const ENROLLMENT_PASSWORD_PATTERN = /^[A-Za-z0-9\-_.:@+=!#,]{20,128}$/;
