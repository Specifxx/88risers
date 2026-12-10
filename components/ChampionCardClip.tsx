/** A short silent loop of a real cased 88 Risers champion card, for wherever the card is mentioned. */
export function ChampionCardClip({ caption = "The real thing: a cased 88 Risers Champion Card." }: { caption?: string }) {
  return (
    <figure className="card-clip">
      <video
        src="/video/champion-card.mp4"
        poster="/video/champion-card.jpg"
        autoPlay
        muted
        loop
        playsInline
        preload="metadata"
        aria-label="Hand holding a real cased 88 Risers Champion Card"
      />
      <figcaption>{caption}</figcaption>
    </figure>
  );
}
