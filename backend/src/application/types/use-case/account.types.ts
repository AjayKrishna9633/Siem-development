export interface ICodeSentResponse {
  sentTo: string;
  expiresInMinutes: number;
}

export interface IPendingEmailChange {
  newEmail: string;
}
