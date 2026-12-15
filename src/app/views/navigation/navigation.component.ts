import { Component, OnInit, inject, signal } from "@angular/core";
import { NgbModal } from "@ng-bootstrap/ng-bootstrap";
import log from "loglevel";
import { AuthenticationService } from "../../core/authentication/authentication-service";
import { TokenService } from "../../core/authentication/token.service";
import { ErrorService } from "../../core/errorhandler/error.service";
import { AccountComponent } from "../../shared/components/account/account.component";
import { NewsItem } from "../../shared/components/news/NewsItem";
import { SettingsComponent } from "../../shared/components/settings/settings.component";
import { ConfigService } from "../../shared/services/config.service";
import { HotkeyService } from "../../shared/services/hotkey.service";
import { NewsService } from "../../shared/services/news.service";
import { PreferencesService } from "../../shared/services/preferences.service";
import { RouteService } from "../../shared/services/route.service";
import { DialogModalService } from "../sessions/session/dialogmodal/dialogmodal.service";
import { RouterLinkActive, RouterLink } from "@angular/router";
import { NGB_DROPDOWN_IMPORTS } from "../../shared/directives/dropdown-close.directive";

@Component({
  selector: "ch-navigation",
  templateUrl: "./navigation.component.html",
  styleUrls: ["./navigation.component.less"],
  imports: [RouterLinkActive, RouterLink, NGB_DROPDOWN_IMPORTS],
})
export class NavigationComponent implements OnInit {
  private tokenService = inject(TokenService);
  private authenticationService = inject(AuthenticationService);
  private configService = inject(ConfigService);
  private errorService = inject(ErrorService);
  private dialogModalService = inject(DialogModalService);
  private modalService = inject(NgbModal);
  private newsService = inject(NewsService);
  private preferencesService = inject(PreferencesService);
  private readonly hotkeyService = inject(HotkeyService);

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

  readonly unreadNewsCount = signal<number>(0);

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

    // news, for the unread badge
    if (this.isLoggedIn()) {
      this.getNews();
    }

    this.newsService.getNewsEvents().subscribe({
      next: () => {
        this.getNews();
      },
    });
  }

  getNews() {
    this.newsService.getAllNews().subscribe({
      next: (news: NewsItem[]) => {
        // the read time is in the user's preferences
        if (this.isLoggedIn() && news.length > 0) {
          this.preferencesService.getNewsReadTime().subscribe({
            next: (lastReadTime: Date) => {
              this.unreadNewsCount.set(
                news.filter(
                  (item) =>
                    lastReadTime == null ||
                    NewsService.toTime(lastReadTime) < NewsService.getCreateOrModifiedTime(item),
                ).length,
              );
            },
            error: (err) => {
              log.warn("getting the news read time failed", err);
            },
          });
        } else {
          this.unreadNewsCount.set(0);
        }
      },
      error: (err) => {
        // the news aren't important enough for an error dialog
        log.warn("getting the news failed", err);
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
    // the modal marks the news it shows read, so the badge goes when it has done that
    this.dialogModalService
      .openNewsModal(() => {
        this.unreadNewsCount.set(0);
      })
      .subscribe();
  }
}
