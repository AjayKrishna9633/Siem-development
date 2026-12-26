export interface ISecurityEmailInput {
  eyebrow: string;
  heading: string;
  paragraphs: string[];
  code?: string;
  action?: { label: string; url: string };
  footnote: string;
}
