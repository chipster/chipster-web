import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { TestBed } from "@angular/core/testing";
import { of } from "rxjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AuthHttpClientService } from "../../shared/services/auth-http-client.service";
import { ConfigService } from "../../shared/services/config.service";
import { RestErrorService } from "../errorhandler/rest-error.service";
import { AuthenticationService } from "./authentication-service";
import { TokenService } from "./token.service";
import { GARBLED_TOKEN, expIn, token, tokenWithPayload } from "./token.testdata";

describe("AuthenticationService", () => {
  let tokenService: TokenService;
  let httpTesting: HttpTestingController;
  let service: AuthenticationService;

  beforeEach(() => {
    service = null;
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ConfigService, useValue: { getAuthUrl: () => of("http://auth") } },
        { provide: AuthHttpClientService, useValue: {} },
        { provide: RestErrorService, useValue: {} },
      ],
    });
    tokenService = TestBed.inject(TokenService);
    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    // stops the token refresh and the TokenService's expiry timer
    service?.logout();
    httpTesting.verify();
  });

  it.each([
    ["an old UUID token", "8f1e0a1e-5a9c-4b7e-9f0e-2d3c4b5a6978"],
    ["a garbled JWS", GARBLED_TOKEN],
    ["a JWS without the roles claim", tokenWithPayload({ sub: "jaas/user", exp: expIn(60) })],
  ])("starts logged out and clears the local storage when the stored token is %s", (_, storedToken) => {
    localStorage.setItem(tokenService.KEY_TOKEN, storedToken);
    localStorage.setItem("other-key", "value");

    service = TestBed.inject(AuthenticationService);

    expect(localStorage.getItem(tokenService.KEY_TOKEN)).toBeNull();
    expect(localStorage.getItem("other-key")).toBeNull();
    expect(tokenService.isLoggedIn()).toBeFalsy();
    expect(tokenService.tokenHasExpired()).toBeFalsy();
  });

  it("keeps the current token when the refresh answers with an unusable token", () => {
    const validToken = token(60);
    localStorage.setItem(tokenService.KEY_TOKEN, validToken);
    service = TestBed.inject(AuthenticationService);

    service.refreshToken();
    httpTesting.expectOne("http://auth/tokens/refresh").flush(GARBLED_TOKEN);

    expect(tokenService.getToken()).toBe(validToken);
    expect(tokenService.isLoggedIn()).toBeTruthy();
  });

  it("keeps a valid stored token", () => {
    const validToken = token(60);
    localStorage.setItem(tokenService.KEY_TOKEN, validToken);

    service = TestBed.inject(AuthenticationService);

    expect(localStorage.getItem(tokenService.KEY_TOKEN)).toBe(validToken);
    expect(tokenService.isLoggedIn()).toBeTruthy();
  });
});
