import { provideHttpClient } from "@angular/common/http";
import { TestBed } from "@angular/core/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AuthHttpClientService } from "../../shared/services/auth-http-client.service";
import { ConfigService } from "../../shared/services/config.service";
import { RestErrorService } from "../errorhandler/rest-error.service";
import { AuthenticationService } from "./authentication-service";
import { TokenService } from "./token.service";

// an unsigned JWS: jwtDecode() only decodes the payload
function token(validSeconds: number): string {
  return tokenWithPayload({
    sub: "jaas/user",
    name: "User",
    roles: "client",
    exp: Math.floor(Date.now() / 1000) + validSeconds,
  });
}

function tokenWithPayload(payload: object): string {
  const base64url = (o: object) => btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return base64url({ alg: "none" }) + "." + base64url(payload) + ".";
}

describe("AuthenticationService", () => {
  const KEY_TOKEN = "ch-auth-token";
  let service: AuthenticationService;

  beforeEach(() => {
    service = null;
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        { provide: ConfigService, useValue: {} },
        { provide: AuthHttpClientService, useValue: {} },
        { provide: RestErrorService, useValue: {} },
      ],
    });
  });

  afterEach(() => {
    // stops the token refresh and the TokenService's expiry timer
    service?.logout();
  });

  function expectStartLoggedOutWithClearedStorage(storedToken: string) {
    localStorage.setItem(KEY_TOKEN, storedToken);
    localStorage.setItem("other-key", "value");

    service = TestBed.inject(AuthenticationService);

    expect(service).toBeTruthy();
    expect(localStorage.getItem(KEY_TOKEN)).toBeNull();
    expect(localStorage.getItem("other-key")).toBeNull();
    expect(TestBed.inject(TokenService).isLoggedIn()).toBeFalsy();
    expect(TestBed.inject(TokenService).tokenHasExpired()).toBeFalsy();
  }

  it("starts logged out and clears the local storage when the stored token is a garbled JWS", () => {
    expectStartLoggedOutWithClearedStorage("abc.def");
  });

  it("starts logged out and clears the local storage when the stored token's payload is null", () => {
    expectStartLoggedOutWithClearedStorage(tokenWithPayload(null));
  });

  it("starts logged out and clears the local storage when the stored token has no roles claim", () => {
    const exp = Math.floor(Date.now() / 1000) + 60;
    expectStartLoggedOutWithClearedStorage(tokenWithPayload({ sub: "jaas/user", exp }));
  });

  it("starts logged out and clears the local storage when the stored token has no exp claim", () => {
    expectStartLoggedOutWithClearedStorage(tokenWithPayload({ sub: "jaas/user", roles: "client" }));
  });

  it("keeps a valid stored token", () => {
    const validToken = token(60);
    localStorage.setItem(KEY_TOKEN, validToken);

    service = TestBed.inject(AuthenticationService);

    expect(localStorage.getItem(KEY_TOKEN)).toBe(validToken);
    expect(TestBed.inject(TokenService).isLoggedIn()).toBeTruthy();
  });
});
