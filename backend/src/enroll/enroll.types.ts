export interface IRateBudget {
  limit: number;
  windowMs: number;
}

// Separate budgets per client IP. Agents reach this service directly (no proxy), so the IP is the
// real one. A page polling /status every 5 seconds uses 12 a minute.
export interface IEnrollLimits {
  status: IRateBudget;
  page: IRateBudget;
  script: IRateBudget;
}

// The enrollment page: plain HTML that works without JavaScript (every download is a link), with
// /e/assets/enroll.js adding OS detection, the switch, copy buttons and the live status. No inline
// script or style, nothing from another origin, no login, no dashboard links, no organisation data.

export type PageState = 'fresh' | 'used' | 'connected';
