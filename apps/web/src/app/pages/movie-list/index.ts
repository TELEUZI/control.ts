import { Button } from '@components/button/button';
import { Loader } from '@components/loader/loader';
import { ModalWindow } from '@components/modal/modal-window';
import type { Signal } from '@control.ts/signals';
import { $, $$, BaseComponent, div, div$, effect, input, syncKeyedList, untracked } from '@control.ts/signals';
import type { MovieWithFavorite } from '@interfaces/movie.interface';
import type { PaginationOptions } from '@interfaces/pagination.interface';
import type { MovieService } from '@services/movie.service';

import { MovieCard } from './movie-card';
import { MovieInfo } from './movie-info';
import styles from './styles.module.scss';

export interface MovieListPageOptions {
  initialFavoriteOnly?: boolean;
  title?: string;
}

export class MovieListPageComponent extends BaseComponent {
  private readonly isLoading = $(false);
  private readonly paginationOptions: PaginationOptions = {
    page: 1,
    limit: 12,
  };
  private readonly hasMore: Signal<boolean> = $(false);

  private readonly favoriteOnly: Signal<boolean>;
  private readonly movies: Signal<MovieWithFavorite[]> = $([]);
  private requestId = 0;
  private destroyed = false;

  constructor(
    private readonly movieService: MovieService,
    options?: MovieListPageOptions,
  ) {
    super({ className: styles.movieListPage });
    this.favoriteOnly = $(options?.initialFavoriteOnly ?? false);

    this.subscribe(() => {
      this.destroyed = true;
      this.requestId++;
    });

    this.subscribe(
      effect(() => {
        const favoriteOnly = this.favoriteOnly.value;
        untracked(() => {
          this.paginationOptions.page = 1;
          this.movies.value = [];
          this.hasMore.value = false;
          void this.loadMovies(favoriteOnly, false);
        });
      }),
    );

    const favoriteCheckbox = input({
      type: 'checkbox',
      checked: this.favoriteOnly.value,
      onchange: () => {
        this.favoriteOnly.value = favoriteCheckbox.checked;
      },
    });

    const movieList = div$({
      className: $$(() => (this.movies.value.length > 0 ? styles.movieList : `${styles.movieList} hidden`)),
    });

    syncKeyedList(movieList, {
      items: this.movies,
      key: (movie) => movie.kinopoiskId,
      render: (movie) =>
        MovieCard({
          movie,
          onClick: () => {
            this.showMovieModal(movie);
          },
        }),
    });

    this.appendChildren([
      div(
        { className: styles.titleContainer },
        div({ className: styles.title, txt: options?.title ?? 'Movies' }),
        div({ className: styles.favoriteSwitcher }, div({ txt: 'Favorite only' }), favoriteCheckbox),
      ),
      movieList,
      Loader(this.isLoading),
      $$(() =>
        this.hasMore.value
          ? Button({
              txt: 'Load more',
              onClick: () => {
                if (this.isLoading.value || !this.hasMore.value) return;
                this.paginationOptions.page++;
                void this.loadMovies(this.favoriteOnly.value, true);
              },
            })
          : null,
      ),
    ]);
  }

  public async loadMovies(favoriteOnly: boolean, append = false): Promise<void> {
    const currentRequestId = ++this.requestId;
    this.isLoading.value = true;
    try {
      const { data: movies, hasMore } = await this.movieService.getMovies({ ...this.paginationOptions }, favoriteOnly);
      if (currentRequestId !== this.requestId || this.destroyed) return;
      this.movies.value = append ? [...this.movies.value, ...movies] : movies;
      this.hasMore.value = hasMore;
    } finally {
      if (currentRequestId === this.requestId && !this.destroyed) {
        this.isLoading.value = false;
      }
    }
  }

  public showMovieModal(movie: MovieWithFavorite) {
    const isFavorite = $(movie.isFavorite ?? false);
    const movieDescription = MovieInfo({
      movie,
      onMakeFavorite: () => {
        this.movieService.updateFavoriteMovies(movie.kinopoiskId.toString());
        isFavorite.value = !isFavorite.value;
      },
      isFavorite,
    });
    const modal = ModalWindow({
      title: movie.nameRu,
      description: movieDescription,
    });
    modal.open(this.node);
  }
}

export const MovieListPage = (movieService: MovieService, options?: MovieListPageOptions) =>
  new MovieListPageComponent(movieService, options);
