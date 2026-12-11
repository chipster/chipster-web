import { Component, OnDestroy, OnInit, inject, signal } from "@angular/core";
import { NgbModal } from "@ng-bootstrap/ng-bootstrap";
import { Session } from "chipster-js-common";
import log from "loglevel";
import { Subscription } from "rxjs";
import { AuthenticationService } from "../../core/authentication/authentication-service";
import { TokenService } from "../../core/authentication/token.service";
import { ErrorService } from "../../core/errorhandler/error.service";
import { AccountComponent } from "../../shared/components/account/account.component";
import { NewsItem } from "../../shared/components/news/NewsItem";
import { SessionResource } from "../../shared/resources/session.resource";
import { SettingsComponent } from "../../shared/components/settings/settings.component";
import { ConfigService } from "../../shared/services/config.service";
import { HotkeyService } from "../../shared/services/hotkey.service";
import { NewsService } from "../../shared/services/news.service";
import { PreferencesService } from "../../shared/services/preferences.service";
import { RouteService } from "../../shared/services/route.service";
import { DialogModalService } from "../sessions/session/dialogmodal/dialogmodal.service";
import { SessionDataService } from "../sessions/session/session-data.service";
import { RouterLinkActive, RouterLink } from "@angular/router";
import { NGB_DROPDOWN_IMPORTS } from "../../shared/directives/dropdown-close.directive";

@Component({
  selector: "ch-navigation",
  templateUrl: "./navigation.component.html",
  styleUrls: ["./navigation.component.less"],
  imports: [RouterLinkActive, RouterLink, NGB_DROPDOWN_IMPORTS],
})
export class NavigationComponent implements OnInit, OnDestroy {
  private tokenService = inject(TokenService);
  private authenticationService = inject(AuthenticationService);
  private configService = inject(ConfigService);
  private errorService = inject(ErrorService);
  private dialogModalService = inject(DialogModalService);
  private modalService = inject(NgbModal);
  private newsService = inject(NewsService);
  private preferencesService = inject(PreferencesService);
  private readonly hotkeyService = inject(HotkeyService);
  private sessionResource = inject(SessionResource);
  private sessionDataService = inject(SessionDataService);

  routerLinkAdmin = RouteService.PATH_ADMIN;
  routerLinkLogin = RouteService.PATH_LOGIN;
  routerLinkManual = RouteService.PATH_MANUAL;
  routerLinkAccess = RouteService.PATH_ACCESS;
  routerLinkContact = RouteService.PATH_CONTACT;
  routerLinkHome = RouteService.PATH_HOME;
  routerLinkSessions = RouteService.PATH_SESSIONS;
  routerLinkAnalyze = RouteService.PATH_ANALYZE;
  readonly appName = signal("");
  readonly appNameReady = signal(false);

  // TEMPORARY for comparing the design variants: ?nav=a, d, e, f, g, h, i, j, k, m or n in the address
  readonly navStyle = (() => {
    const style = new URLSearchParams(window.location.search).get("nav");
    const navStyle = ["a", "d", "e", "f", "g", "h", "i", "j", "k", "m", "n"].includes(style) ? "nav-" + style : "";
    // for the variants that change colors outside the navigation bar too, see styles.scss
    if (navStyle) {
      document.documentElement.classList.add(navStyle);
    }
    return navStyle;
  })();

  /*
   * TEMPORARY for comparing the icon variants: ?icon=outline, dark-outline, circle or tile in the address.
   * nav-k, nav-m and nav-n have the outline when none is given, ?icon=none shows it without.
   */
  readonly iconStyle = (() => {
    const style = new URLSearchParams(window.location.search).get("icon");
    if (["outline", "dark-outline", "circle", "tile"].includes(style)) {
      return "icon-" + style;
    }
    return style !== "none" && ["nav-k", "nav-m", "nav-n"].includes(this.navStyle) ? "icon-outline" : "";
  })();

  // TEMPORARY: in nav-k and nav-m, the blue dot of the outlined icon is a lighter blue of the navigation bar
  readonly brandIconSrc =
    this.iconStyle !== "icon-outline"
      ? "assets/favicon.svg"
      : ["nav-k", "nav-m"].includes(this.navStyle)
        ? `assets/icon-outline-${this.navStyle.slice(4)}.svg`
        : "assets/icon-outline.svg";

  news: NewsItem[];
  readonly unreadNewsCount = signal<number>(0);

  /*
   * The user's own sessions in the dropdown next to the Sessions link. Loaded each time the
   * dropdown opens: the WebSocket of the user topic tells only about rule changes, not about
   * renames or the access times that the list is ordered by, and the app has only one
   * WebSocket, which the session list and the open session use.
   */
  readonly sessionsMenuSessions = signal<Session[]>([]);
  readonly sessionsMenuLoading = signal(false);
  readonly sessionsMenuError = signal(false);
  private sessionsMenuSubscription: Subscription;

  ngOnInit() {
    // apply configurable styles
    this.configService.get(ConfigService.KEY_CUSTOM_CSS).subscribe({
      next: (path) => {
        if (path) {
          log.info("load custom css from", path);
          const link = document.createElement("link");
          link.href = path;
          link.type = "text/css";
          link.rel = "stylesheet";
          link.media = "screen,print";

          document.getElementsByTagName("head")[0].appendChild(link);
        }
      },
      error: (err) => {
        // why error service doesn't show these reliably?
        log.error("failed to get the custom css path", err);
        this.errorService.showError("failed to get the custom css path", err);
      },
    });

    this.configService.get(ConfigService.KEY_APP_NAME).subscribe({
      next: (name) => {
        if (name) {
          this.appName.set(name);
          document.title = name;
          this.appNameReady.set(true);
        }
      },
      error: (err) => {
        // why error service doesn't show these reliably?
        log.error("failed to get the app name", err);
        this.errorService.showError("failed to get the app name", err);
      },
    });

    // news
    if (this.isLoggedIn()) {
      this.getNews();
    }

    this.newsService.getNewsEvents().subscribe({
      next: () => {
        this.getNews();
      },
    });
  }

  ngOnDestroy() {
    this.sessionsMenuSubscription?.unsubscribe();
  }

  onSessionsMenuOpenChange(open: boolean) {
    // a response to an earlier opening would be out of date
    this.sessionsMenuSubscription?.unsubscribe();
    if (!open) {
      return;
    }
    this.sessionsMenuLoading.set(true);
    this.sessionsMenuError.set(false);
    this.sessionsMenuSubscription = this.sessionResource.getSessions().subscribe({
      next: (sessions: Session[]) => {
        this.sessionsMenuSessions.set(this.ownSessionsByAccessed(sessions));
        this.sessionsMenuLoading.set(false);
      },
      error: (err) => {
        // shown in the dropdown, a toast would be too much for a menu
        log.error("failed to get the sessions for the sessions menu", err);
        this.sessionsMenuError.set(true);
        this.sessionsMenuLoading.set(false);
      },
    });
  }

  /**
   * The sessions that the user owns (not shared to them), most recently accessed first
   */
  ownSessionsByAccessed(sessions: Session[]): Session[] {
    // sessions without an access time last
    const time = (s: Session) => new Date(s.accessed).getTime() || 0;
    return sessions
      .filter((s) => this.sessionDataService.isMySession(s))
      .sort((s1, s2) => time(s2) - time(s1) || s1.name.localeCompare(s2.name));
  }

  getNews() {
    this.newsService.getAllNews().subscribe({
      next: (newsItems: NewsItem[]) => {
        this.news = newsItems;
        if (this.news != null && this.news.length > 0) {
          this.preferencesService.getNewsReadTime().subscribe({
            next: (lastReadTime: Date) => {
              this.unreadNewsCount.set(
                this.news.filter(
                  (item) => lastReadTime == null || lastReadTime < this.newsService.getCreateOrModified(item),
                ).length,
              );
            },
          });
        }
      },
    });
  }

  logout(): void {
    this.authenticationService.logout();
  }

  isLoggedIn(): boolean {
    return this.tokenService.isLoggedIn();
  }

  isAdmin(): boolean {
    return this.isLoggedIn() && this.tokenService.hasRole("admin");
  }

  openAccount(): void {
    this.modalService.open(AccountComponent);
  }

  openSettings(): void {
    this.modalService.open(SettingsComponent);
  }

  openKeyboardShortcuts(): void {
    this.hotkeyService.openShortcuts();
  }

  getAccountName(): string {
    return this.tokenService.getAccountName();
  }

  getUserId(): string {
    return this.tokenService.getUsername();
  }

  public openNews() {
    if (this.isLoggedIn()) {
      this.dialogModalService.openNewsModal(this.news).subscribe({
        complete: () => {
          this.unreadNewsCount.set(0); // Reset the count when news modal is closed
        },
      });
    } else {
      this.dialogModalService
        .openNotificationModal("Not logged in", "For now, you need to log in to see the news.")
        .subscribe();
    }
  }
}
