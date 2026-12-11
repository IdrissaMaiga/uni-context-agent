import { formatTime } from '../lib/admin/format.ts';
import type { RatingSummary } from '../lib/admin/ratings.ts';
import type { Messages } from '../lib/i18n/messages.ts';
import { Badge } from './badge.tsx';
import { StarIcon } from './icons.tsx';

// The ratings of the admin area (architecture.md, Sections 3.1 and 4.2): one card per rating with
// its stars, date, outcome and comment, the question and the stored answer it rates, and the titles
// of the sources the answer cited (of an answer that found no evidence, the closest sources it
// named). Nothing that names the student is shown, and the question of a
// personal answer is left out.

type AdminT = Messages['admin'];

export function RatingStars({ rating, label }: { rating: number; label: string }) {
  return (
    <span className="admin-stars" role="img" aria-label={label} title={label}>
      {[1, 2, 3, 4, 5].map(star => (
        <StarIcon key={star} size={15} className={star <= rating ? undefined : 'admin-star-off'} fill={star <= rating ? 'currentColor' : 'none'} />
      ))}
    </span>
  );
}

export function AdminRatingList({ ratings, ta }: { ratings: readonly RatingSummary[]; ta: AdminT }) {
  const tr = ta.ratings;
  return (
    <ul className="rating-list">
      {ratings.map(rating => (
        <li key={rating.id} className="card admin-card rating-item">
          <div className="rating-head">
            <RatingStars rating={rating.rating} label={tr.stars(rating.rating)} />
            <span>{tr.ratedAt(formatTime(rating.ratedAt).slice(0, 16))}</span>
            {rating.outcome && <Badge tone={rating.outcome === 'answer' ? 'success' : 'warning'}>{tr.outcomeLabels[rating.outcome] ?? rating.outcome}</Badge>}
          </div>
          {rating.comment && (
            <p className="rating-comment">
              <span className="admin-visually-hidden">{tr.comment}: </span>
              {rating.comment}
            </p>
          )}
          <dl className="rating-facts">
            <div>
              <dt>{tr.question}</dt>
              <dd>{rating.personal ? <span className="note">{tr.personalQuestion}</span> : (rating.question ?? <span className="note">{tr.noQuestion}</span>)}</dd>
            </div>
            <div>
              <dt>{tr.answer}</dt>
              <dd className="rating-answer" tabIndex={0} role="region" aria-label={tr.answerRegion}>
                {rating.personal ? <span className="note">{tr.personalAnswer}</span> : rating.answer}
              </dd>
            </div>
            <div>
              <dt>{rating.outcome === 'not_found' ? tr.closestSources : tr.citedSources}</dt>
              <dd>
                {rating.sources.length > 0 ? (
                  <ul className="rating-sources">
                    {rating.sources.map(title => (
                      <li key={title}>{title}</li>
                    ))}
                  </ul>
                ) : (
                  <span className="note">{tr.noSources}</span>
                )}
              </dd>
            </div>
          </dl>
        </li>
      ))}
    </ul>
  );
}
