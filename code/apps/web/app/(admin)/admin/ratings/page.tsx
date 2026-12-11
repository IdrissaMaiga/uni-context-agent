import { AdminRatingList } from '../../../../components/admin-ratings.tsx';
import { AdminEmpty, AdminHead, AdminPager } from '../../../../components/admin-ui.tsx';
import { COMMENT_FILTERS, prismaRatingStore, RatingsQuery, type RatingsPage } from '../../../../lib/admin/ratings.ts';
import { db } from '../../../../lib/db.ts';
import { serverI18n } from '../../../../lib/i18n/server.ts';
import { queryOf, type Search } from '../data.ts';

// The ratings of the answers (architecture.md, Sections 3.1 and 4.2): newest first, 25 to a page,
// filtered by the rating and by whether a comment was given; nothing names the student

export const dynamic = 'force-dynamic';

export default async function AdminRatingsPage({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const { locale, t } = await serverI18n();
  const ta = t.admin;
  const tr = ta.ratings;
  const parsed = RatingsQuery.safeParse(queryOf(params, ['rating', 'comment', 'page']));
  const query = parsed.success ? parsed.data : { rating: undefined, comment: undefined, page: 1, pageSize: 25 };
  let ratings: RatingsPage | null = null;
  try {
    ratings = await prismaRatingStore(db()).listRatings({ rating: query.rating, comment: query.comment }, { page: query.page, pageSize: query.pageSize });
  } catch {
    ratings = null;
  }
  const filtered = query.rating !== undefined || query.comment !== undefined;
  const average = ratings?.average === null || ratings?.average === undefined ? null : ratings.average.toLocaleString(locale === 'hu' ? 'hu-HU' : 'en-GB', { maximumFractionDigits: 2 });
  return (
    <>
      <AdminHead title={tr.title} lead={tr.lead} />
      <form method="get" action="/admin/ratings" className="admin-filter">
        <label className="field">
          <span className="field-label">{tr.rating}</span>
          <select name="rating" defaultValue={query.rating === undefined ? '' : String(query.rating)}>
            <option value="">{ta.common.any}</option>
            {[5, 4, 3, 2, 1].map(value => (
              <option key={value} value={value}>
                {tr.stars(value)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">{tr.comment}</span>
          <select name="comment" defaultValue={query.comment ?? ''}>
            <option value="">{ta.common.any}</option>
            {COMMENT_FILTERS.map(value => (
              <option key={value} value={value}>
                {value === 'with' ? tr.commentWith : tr.commentWithout}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="button">
          {ta.common.filter}
        </button>
        {filtered && (
          <a className="button button-quiet" href="/admin/ratings">
            {ta.common.clear}
          </a>
        )}
      </form>
      {!ratings ? (
        <p className="alert alert-error">{ta.common.dbError}</p>
      ) : ratings.items.length === 0 ? (
        <AdminEmpty title={filtered ? tr.noMatch : tr.noRating}>{filtered ? <a href="/admin/ratings">{tr.showAll}</a> : tr.noRatingHint}</AdminEmpty>
      ) : (
        <>
          <p className="note">
            {tr.count(ratings.total)}
            {average && `, ${tr.average(average)}`}
          </p>
          <AdminRatingList ratings={ratings.items} ta={ta} />
          <AdminPager
            path="/admin/ratings"
            query={{ rating: query.rating === undefined ? undefined : String(query.rating), comment: query.comment }}
            page={ratings.page}
            pageSize={ratings.pageSize}
            total={ratings.total}
            tc={ta.components}
          />
        </>
      )}
    </>
  );
}
