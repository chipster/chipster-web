import { HttpHeaders } from "@angular/common/http";
import { Injectable, signal } from "@angular/core";
import { InvalidTokenError, jwtDecode } from "jwt-decode";
import { BehaviorSubject, Observable, Subject } from "rxjs";
import ParsedToken from "./parsed-token";

// the roles claim is a string of roles separated by this, see AuthTokens.ROLES_DELIMITER in the auth service
const ROLES_DELIMITER = " ";

@Injectable({ providedIn: "root" })
export class TokenService {
  tokenHeader: {};

  readonly KEY_TOKEN = "ch-auth-token";

  private username$: BehaviorSubject<string> = new BehaviorSubject(null);

  // emit when token changes, true if valid token, false if no or invalid token
  private tokenChanged: Subject<boolean> = new Subject();

  /*
   * Changes when this service sets or clears the token, and when the token expires. Every getter
   * reads it, so that the views that show the login state are notified, like the navigation right
   * after the login and when the login expires while the page is idle. The token itself is read
   * from localStorage every time as before.
   */
  private readonly tokenVersion = signal(0);

  // bumps tokenVersion when the token expires, see scheduleExpiry()
  private expiryTimerId: number = null;

  private username: string;
  private name: string;
  private validUntil: Date;
  private roles: string[] = [];

  static getUsernameFromUserId(userId: string) {
    const regExp = new RegExp(".*?/(.*)"); // find first / and remember everything after it
    const result = regExp.exec(userId);
    // [1] contains the remembered part
    if (result && result[1].length > 0) {
      return result[1];
    }
    return userId;
  }

  clear(): void {
    localStorage.clear();
    this.cancelExpiry();
    this.tokenVersion.update((v) => v + 1);
  }

  getHttpBasicHeader(username: string, password: string) {
    return new HttpHeaders().set("Authorization", "Basic " + btoa(username + ":" + password));
  }

  getTokenHeader(): HttpHeaders {
    return this.getTokenHeaderWithToken(this.getToken());
  }

  getTokenHeaderWithToken(token: string): HttpHeaders {
    return this.getHttpBasicHeader("token", token);
  }

  /**
   * Get token header for http requests using a custom token
   *
   * For example, to make a request with session specific token.
   *
   * @param token
   * @returns
   */
  getTokenParamsWithToken(token: string) {
    return {
      headers: this.getTokenHeaderWithToken(token),
    };
  }

  /**
   * Get token header for http requests, using user's general authentication token
   *
   * This token gives access to all sessions of the user.
   *
   * @param withCredentials
   * @returns
   */
  getTokenParams(withCredentials: boolean) {
    // TODO why withCredentials is set for some requests, but not all?
    if (withCredentials) {
      return {
        headers: this.getTokenHeader(),
        withCredentials: true,
      };
    }
    return {
      headers: this.getTokenHeader(),
    };
  }

  getToken(): string {
    this.tokenVersion();
    return localStorage.getItem(this.KEY_TOKEN);
  }

  /**
   * Emit when token changes, true if valid token, false if no or invalid token
   *
   */
  getTokenChanged(): Observable<boolean> {
    return this.tokenChanged.asObservable();
  }

  hasRole(role: string) {
    this.tokenVersion();
    return this.roles.includes(role);
  }

  getUsername(): string {
    this.tokenVersion();
    return this.username$.value;
  }

  /**
   * Temporary fix until username / userid terminology gets sorted
   *
   */
  getAccountName(): string {
    // return this.name;
    return TokenService.getUsernameFromUserId(this.getUsername());
  }

  getName(): string {
    this.tokenVersion();
    return this.name;
  }

  getUsername$() {
    return this.username$;
  }

  getValidUntil(): Date {
    this.tokenVersion();
    return this.validUntil;
  }

  /**
   * Decode the payload of a JWS token. Throws an InvalidTokenError if the token can't be decoded or
   * its payload lacks the claims that the getters rely on: without them hasRole() would throw and
   * isTokenValid() would never be true while getToken() still returns the token.
   */
  private static parseToken(token: string): { parsedToken: ParsedToken; exp: Date; roles: string[] } {
    const parsedToken: ParsedToken = jwtDecode(token);
    // jwtDecode() returns whatever JSON the payload holds, e.g. null
    if (parsedToken == null || typeof parsedToken !== "object") {
      throw new InvalidTokenError("Invalid token specified: payload is not an object");
    }
    if (typeof parsedToken.sub !== "string" || parsedToken.sub.length === 0) {
      throw new InvalidTokenError("Invalid token specified: sub is missing or not a string");
    }
    if (!Number.isFinite(parsedToken.exp)) {
      throw new InvalidTokenError("Invalid token specified: exp is missing or not a number");
    }
    if (typeof parsedToken.roles !== "string") {
      throw new InvalidTokenError("Invalid token specified: roles is missing or not a string");
    }
    return {
      parsedToken,
      exp: new Date(parsedToken.exp * 1000),
      roles: parsedToken.roles.split(ROLES_DELIMITER).filter((role) => role.length > 0),
    };
  }

  setAuthToken(token: string): void {
    // decode before changing anything, so that a malformed token keeps the current one and its timer
    const parsed = token != null ? TokenService.parseToken(token) : null;

    this.cancelExpiry();

    if (parsed != null) {
      const { parsedToken, exp, roles } = parsed;

      localStorage.setItem(this.KEY_TOKEN, token);
      this.username = parsedToken.sub;
      this.name = parsedToken.name;
      this.validUntil = exp;
      this.roles = roles;

      this.scheduleExpiry();
    } else {
      // item has to be removed explicitly, because setItem(..., null) would be converted to a 'null' string
      localStorage.removeItem(this.KEY_TOKEN);
      this.username = null;
      this.name = null;
      this.validUntil = null;
      this.roles = [];
    }
    this.tokenVersion.update((v) => v + 1);
    this.username$.next(this.username);
    this.tokenChanged.next(this.isTokenValid());
  }

  /*
   * Bumps tokenVersion when the token expires, so that isTokenValid() is evaluated again: the hourly
   * refresh normally replaces the token before that, but not when the page has been asleep or the
   * token has reached its maximum lifetime. setTimeout treats a delay over 2^31 - 1 ms (about 24.8
   * days) as 0, so the delay is capped and the timer is scheduled again if it fires while the token
   * is still valid.
   */
  private scheduleExpiry(): void {
    const remaining = this.validUntil.getTime() - Date.now();
    this.expiryTimerId = window.setTimeout(
      () => {
        this.expiryTimerId = null;
        if (this.isTokenValid()) {
          this.scheduleExpiry();
        } else {
          this.tokenVersion.update((v) => v + 1);
        }
      },
      Math.min(remaining, 2 ** 31 - 1),
    );
  }

  private cancelExpiry(): void {
    window.clearTimeout(this.expiryTimerId);
    this.expiryTimerId = null;
  }

  isLoggedIn() {
    return this.isTokenValid();
  }

  isTokenValid() {
    // Dates are stored and compared in UTC, but Date.toString() converts to local time
    return this.getToken() && this.getValidUntil() > new Date();
  }

  tokenHasExpired() {
    return this.getToken() && !this.isTokenValid();
  }
}
