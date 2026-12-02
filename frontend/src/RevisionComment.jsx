export default function RevisionComment({ event }) {
  return (
    <section className="panel info-panel revision-comment" aria-labelledby="revision-comment-title">
      <h2 id="revision-comment-title">Комментарий к доработке</h2>
      <p className="revision-comment-text">{event.comment}</p>
      <p className="subtle">{event.actor_name}</p>
    </section>
  );
}
