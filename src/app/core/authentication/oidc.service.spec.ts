import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { TestBed } from "@angular/core/testing";
import { of } from "rxjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfigService } from "../../shared/services/config.service";
import { NewsService } from "../../shared/services/news.service";
import { RouteService } from "../../shared/services/route.service";
import { ErrorService } from "../errorhandler/error.service";
import { RestErrorService } from "../errorhandler/rest-error.service";
import { OidcService } from "./oidc.service";
import { TokenService } from "./token.service";
import { GARBLED_TOKEN, token } from "./token.testdata";

describe("OidcService", () => {
  let service: OidcService;
  let tokenService: TokenService;
  let httpTesting: HttpTestingController;
  const routeService = { navigateAbsolute: vi.fn() };
  const newsService = { updateNews: vi.fn() };
  const restErrorService = { showError: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ConfigService, useValue: { getAuthUrl: () => of("http://auth") } },
        { provide: RouteService, useValue: routeService },
        { provide: NewsService, useValue: newsService },
        { provide: RestErrorService, useValue: restErrorService },
        { provide: ErrorService, useValue: { showError: vi.fn() } },
      ],
    });
    service = TestBed.inject(OidcService);
    tokenService = TestBed.inject(TokenService);
    httpTesting = TestBed.inject(HttpTestingController);
    localStorage.setItem(service.keyReturnUrl, "/sessions");
    localStorage.setItem(service.keyLoginSessionId, "login-session-id");
  });

  afterEach(() => {
    tokenService.setAuthToken(null);
    httpTesting.verify();
  });

  it("saves the token and navigates to the return url when the login completes", () => {
    service.completeAuthentication();
    httpTesting.expectOne("http://auth/oidc/loginSessionComplete").flush(token(60));

    expect(tokenService.isLoggedIn()).toBeTruthy();
    expect(newsService.updateNews).toHaveBeenCalled();
    expect(routeService.navigateAbsolute).toHaveBeenCalledWith("/sessions");
    expect(restErrorService.showError).not.toHaveBeenCalled();
  });

  it("shows the error's message, not its body, when the auth service can't be reached", () => {
    service.completeAuthentication();
    httpTesting.expectOne("http://auth/oidc/loginSessionComplete").error(new ProgressEvent("error"));

    expect(routeService.navigateAbsolute).not.toHaveBeenCalled();
    const message: string = restErrorService.showError.mock.calls[0][0];
    expect(message).toMatch(/^failed to complete OIDC login \(/);
    expect(message).not.toContain("[object");
  });

  it("shows an error instead of navigating when the login completes with an unusable token", () => {
    service.completeAuthentication();
    httpTesting.expectOne("http://auth/oidc/loginSessionComplete").flush(GARBLED_TOKEN);

    expect(tokenService.isLoggedIn()).toBeFalsy();
    expect(routeService.navigateAbsolute).not.toHaveBeenCalled();
    expect(restErrorService.showError).toHaveBeenCalledWith(
      expect.stringContaining("failed to complete OIDC login (Invalid token specified"),
      expect.any(Error),
    );
  });
});
