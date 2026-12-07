// Browsers drop Set-Cookie from any Response a page creates. The offline
// engine needs the session cookie the server sets, so the bundled server code
// uses this Response, which keeps a copy (see scripts/build-app.mjs, define).
const BrowserResponse = globalThis.Response; // not rewritten by the build's define
export class LocalResponse extends BrowserResponse {
  constructor(body, init = {}) {
    super(body, init);
    const h = init.headers || {};
    this.localSetCookie = h instanceof Headers ? null : (h['set-cookie'] ?? h['Set-Cookie'] ?? null);
  }
}
