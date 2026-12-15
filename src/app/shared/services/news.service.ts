import { HttpClient } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";
import { Role } from "chipster-js-common";
import { Observable, Subject } from "rxjs";
import { map, mergeMap } from "rxjs/operators";
import { TokenService } from "../../core/authentication/token.service";
import { DialogModalService } from "../../views/sessions/session/dialogmodal/dialogmodal.service";
import { NewsContents } from "../components/news/NewsContents";
import { NewsItem } from "../components/news/NewsItem";
import { ConfigService } from "./config.service";

@Injectable({ providedIn: "root" })
export class NewsService {
  private dialogModalService = inject(DialogModalService);
  private configService = inject(ConfigService);
  private httpClient = inject(HttpClient);
  private tokenService = inject(TokenService);

  private newsSubject: Subject<any> = new Subject();

  public updateNews() {
    this.newsSubject.next(null);
  }

  public getNewsEvents(): Observable<any> {
    return this.newsSubject;
  }

  public openModalAndUploadNews(news?: NewsItem): Observable<any> {
    const action$ = this.dialogModalService.openEditNewsModal(news).pipe(
      mergeMap((editedNews: NewsItem) => {
        // edited or new
        if (news == null) {
          return this.addNewsItem(editedNews.contents);
        }
        return this.updateNewsItem(editedNews);
      }),
    );
    return action$;
  }

  public getAllNews(): Observable<NewsItem[]> {
    return this.configService.getSessionDbUrl().pipe(
      mergeMap((url: string) => {
        // the news can be read without logging in, but session-db rejects a missing or expired token if it's sent
        const options = this.tokenService.isLoggedIn() ? this.tokenService.getTokenParams(true) : {};
        return this.httpClient.get<NewsItem[]>(`${url}/news`, options);
      }),
      map((news: NewsItem[]) => this.sortNews(news)),
    );
  }

  public addNewsItem(newsContents: NewsContents) {
    return this.configService.getAdminUri(Role.SESSION_DB).pipe(
      mergeMap((url: string) =>
        this.httpClient.post(
          `${url}/admin/news`,
          {
            contents: newsContents,
          },
          this.tokenService.getTokenParams(true),
        ),
      ),
      map((response: NewsItem) => response.newsId),
    );
  }

  public updateNewsItem(news: NewsItem) {
    return this.configService
      .getAdminUri(Role.SESSION_DB)
      .pipe(
        mergeMap((url: string) =>
          this.httpClient.put(`${url}/admin/news/${news.newsId}/`, news, this.tokenService.getTokenParams(true)),
        ),
      );
  }

  public deleteNewsItem(news: NewsItem) {
    return this.configService
      .getAdminUri(Role.SESSION_DB)
      .pipe(
        mergeMap((url: string) =>
          this.httpClient.delete(`${url}/admin/news/${news.newsId}/`, this.tokenService.getTokenParams(true)),
        ),
      );
  }

  public sortNews(news: NewsItem[]): NewsItem[] {
    return news.sort(
      (a: NewsItem, b: NewsItem) => NewsService.getCreateOrModifiedTime(b) - NewsService.getCreateOrModifiedTime(a),
    );
  }

  public static getCreateOrModified(news: NewsItem): Date {
    return news.modified != null ? news.modified : news.created;
  }

  public static getCreateOrModifiedTime(news: NewsItem): number {
    return NewsService.toTime(NewsService.getCreateOrModified(news));
  }

  // the dates come from json as strings, so compare them as times
  public static toTime(date: Date): number {
    return new Date(date).getTime();
  }
}
