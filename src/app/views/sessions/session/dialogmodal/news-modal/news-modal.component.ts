import { Component, OnInit, inject, signal } from "@angular/core";
import { NgbActiveModal } from "@ng-bootstrap/ng-bootstrap";
import log from "loglevel";
import { TokenService } from "../../../../../core/authentication/token.service";
import { NewsItem } from "../../../../../shared/components/news/NewsItem";
import { PreferencesService } from "../../../../../shared/services/preferences.service";
import { NewsListComponent } from "../../../../../shared/components/news/news-list.component";

@Component({
  templateUrl: "./news-modal.component.html",
  imports: [NewsListComponent],
})
export class NewsModalComponent implements OnInit {
  private activeModal = inject(NgbActiveModal);
  private preferencesService = inject(PreferencesService);
  private tokenService = inject(TokenService);

  // set through the modal ref by the code that opens the modal
  readonly news = signal<NewsItem[]>(undefined);
  ngOnInit(): void {
    // FIXME scroll ot the top (to the latest) if there are so many news that modal needs to scroll
    // the read time is in the user's preferences
    if (this.tokenService.isLoggedIn() && this.news() != null && this.news().length > 0) {
      const latestNewsTime: Date = this.news()[0].modified != null ? this.news()[0].modified : this.news()[0].created;

      log.info("news read until", latestNewsTime);
      this.preferencesService.updateNewsReadTime(latestNewsTime);
    }
  }

  close(): void {
    this.activeModal.dismiss();
  }
}
