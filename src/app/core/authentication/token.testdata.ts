// test tokens for token.service.spec.ts, authentication-service.spec.ts and oidc.service.spec.ts

/** A JWS that jwtDecode() can't decode */
export const GARBLED_TOKEN = "abc.def";

/** The exp claim of a token that expires in validSeconds: seconds since the epoch */
export function expIn(validSeconds: number): number {
  return Math.floor(Date.now() / 1000) + validSeconds;
}

/** A token of jaas/user with the claims of a real one */
export function token(validSeconds: number): string {
  return tokenWithPayload({
    sub: "jaas/user",
    name: "User",
    roles: "client",
    exp: expIn(validSeconds),
  });
}

/** An unsigned JWS with this payload: jwtDecode() only decodes the payload */
export function tokenWithPayload(payload: object): string {
  const base64url = (o: object) => btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return base64url({ alg: "none" }) + "." + base64url(payload) + ".";
}
