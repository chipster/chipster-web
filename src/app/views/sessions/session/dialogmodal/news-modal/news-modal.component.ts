import { Component, inject, output } from "@angular/core";
import { NgbActiveModal } from "@ng-bootstrap/ng-bootstrap";
import log from "loglevel";
import { TokenService } from "../../../../../core/authentication/token.service";
import { NewsItem } from "../../../../../shared/components/news/NewsItem";
import { NewsListComponent } from "../../../../../shared/components/news/news-list.component";
import { NewsService } from "../../../../../shared/services/news.service";
import { PreferencesService } from "../../../../../shared/services/preferences.service";

@Component({
  templateUrl: "./news-modal.component.html",
  imports: [NewsListComponent],
})
// FIXME scroll to the top (to the latest) if there are so many news that modal needs to scroll
export class NewsModalComponent {
  private activeModal = inject(NgbActiveModal);
  private preferencesService = inject(PreferencesService);
  private tokenService = inject(TokenService);

  // emitted when the modal has stored the read time, and not on close: closing with the backdrop
  // or Esc dismisses the modal without a result
  readonly markedRead = output<void>();

  /**
   * Mark the news read up to the latest one the list shows
   *
   * The read time is in the user's preferences, so only when logged in. The
   * list fetches the news itself, so what is marked read is what the user sees.
   */
  onLoaded(news: NewsItem[]): void {
    if (this.tokenService.isLoggedIn() && news.length > 0) {
      const latestNewsTime = NewsService.getCreateOrModified(news[0]);

      log.info("news read until", latestNewsTime);
      this.preferencesService.updateNewsReadTime(latestNewsTime);
      this.markedRead.emit();
    }
  }

  close(): void {
    this.activeModal.dismiss();
  }
}
