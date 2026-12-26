// How a one-liner reaches the enrollment service over TLS. Empty for now; step 8 (the service's
// own self-signed certificate) fills it with certificate pinning (for example curl's
// --pinnedpubkey, and a PowerShell certificate check) without changing the page or this builder.
export interface IOneLinerTls {
  curlArgs: string[];
  powershellPrelude: string[];
}
