import { HttpClient } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";
import { User } from "chipster-js-common";
import { InvalidTokenError } from "jwt-decode";
import log from "loglevel";
import { Observable, of as observableOf } from "rxjs";
import { catchError, map, mergeMap, tap } from "rxjs/operators";
import { AuthHttpClientService } from "../../shared/services/auth-http-client.service";
import { ConfigService } from "../../shared/services/config.service";
import { RestErrorService } from "../errorhandler/rest-error.service";
import { TokenService } from "./token.service";

const TOKEN_REFRESH_INTERVAL = 1000 * 60 * 60; // ms

@Injectable({ providedIn: "root" })
export class AuthenticationService {
  private configService = inject(ConfigService);
  private tokenService = inject(TokenService);
  private httpClient = inject(HttpClient);
  private authHttpClient = inject(AuthHttpClientService);
  private restErrorService = inject(RestErrorService);

  private tokenRefreshSchedulerId: number;

  constructor() {
    this.init();
  }

  init() {
    let token = this.tokenService.getToken();
    if (token != null && !token.includes(".")) {
      // probably old UUID token, clear everything from local storage
      log.info("found a token from the local storage, but it's not a JWS token. Clearing local storage...");
      localStorage.clear();
      token = null;
    }
    try {
      this.saveToken(token);
    } catch (e) {
      if (!(e instanceof InvalidTokenError)) {
        throw e;
      }
      // a garbled JWS would otherwise show a blank page on every reload
      log.warn("can't decode the token from the local storage. Clearing local storage...", e);
      localStorage.clear();
      this.saveToken(null);
    }
  }

  // Do the authentication here based on userid and password
  login(username: string, password: string): Observable<any> {
    // clear any old tokens
    this.tokenService.setAuthToken(null);
    return this.requestToken(username, password).pipe(
      map((token: string) => {
        this.saveToken(token);
      }),
    );
  }

  logout(): void {
    this.stopTokenRefresh();
    this.tokenService.clear();
  }

  requestToken(username: string, password: string): Observable<string> {
    log.info("request token");
    return this.configService.getAuthUrl().pipe(
      tap((url) => log.info("url", url)),
      mergeMap((authUrl) => {
        const url = `${authUrl}/tokens`;

        return this.httpClient.post(
          url,
          {},
          {
            headers: this.tokenService.getHttpBasicHeader(username, password),
            responseType: "text",
          },
        );
      }),
    );
  }

  refreshToken() {
    if (!this.tokenService.getToken()) {
      log.info("no token to refresh");
      return;
    }

    this.configService
      .getAuthUrl()
      .pipe(
        mergeMap((authUrl) => {
          const url = `${authUrl}/tokens/refresh`;

          return this.httpClient.post(
            url,
            {},
            {
              headers: this.tokenService.getTokenHeader(),
              responseType: "text",
            },
          );
        }),
      )
      .subscribe({
        next: (response: string) => {
          this.tokenService.setAuthToken(response);
        },
        error: (error: any) => {
          if (error.status === 403) {
            log.info("got forbidden when trying to refresh token, stopping periodic token refresh");
            this.stopTokenRefresh();
          } else {
            log.info("refresh token failed", error.status, error.statusText);
          }
        },
      });
  }

  checkToken(): Observable<boolean> {
    if (!this.tokenService.getToken()) {
      log.warn("no token to check");
      return observableOf(false);
    }

    return this.configService.getAuthUrl().pipe(
      mergeMap((authUrl) => {
        const url = `${authUrl}/tokens/check`;

        return this.httpClient.get<any>(url, this.tokenService.getTokenParams(false)).pipe(
          map((_response: any) => {
            log.info("token is valid");
            return true;
          }),
          catchError((error) => {
            if (error.status === 403) {
              // token is invalid
              log.info("check token got 403 -> token invalid");
              return observableOf(false);
            }
            // for now, throw others
            throw error;
          }),
        );
      }),
    );
  }

  scheduleTokenRefresh() {
    this.tokenRefreshSchedulerId = window.setInterval(this.refreshToken.bind(this), TOKEN_REFRESH_INTERVAL);
  }

  stopTokenRefresh() {
    if (this.tokenRefreshSchedulerId != null) {
      window.clearInterval(this.tokenRefreshSchedulerId);
    }
  }

  getUser(): Observable<User> {
    return this.configService.getAuthUrl().pipe(
      mergeMap((authUrl) => {
        const userId = encodeURIComponent(this.tokenService.getUsername());
        const url = `${authUrl}/users?userId=${userId}`;

        return <Observable<User>>this.authHttpClient.getAuth(url);
      }),
    );
  }

  getUsers(): Observable<User[]> {
    return this.configService.getAuthUrl().pipe(
      mergeMap((authUrl) => {
        const url = `${authUrl}/users`;

        return <Observable<User[]>>this.authHttpClient.getAuth(url);
      }),
      catchError((err) => {
        this.restErrorService.showError("failed to get users", err);
        throw err;
      }),
    );
  }

  updateUser(user: User): Observable<any> {
    log.info("update user", user);
    return this.configService.getAuthUrl().pipe(
      mergeMap((authUrl) => {
        const userId = encodeURIComponent(this.tokenService.getUsername());
        const url = `${authUrl}/users?userId=${userId}`;
        return <Observable<User>>this.authHttpClient.putAuth(url, user);
      }),
    );
  }

  saveToken(token: string) {
    this.tokenService.setAuthToken(token);
    this.stopTokenRefresh();

    if (token != null) {
      this.scheduleTokenRefresh();
    }
  }

  getUsername(userId: string): string {
    const parts: string[] = userId.split("/");
    if (parts.length !== 2) {
      throw new Error("invalid userId");
    }

    return parts[1];
  }
}
