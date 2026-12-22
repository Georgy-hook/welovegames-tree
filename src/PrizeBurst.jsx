// Reuse the game's snow and tree topper. Each phrase runs on the same
// CSS clock as the prize, so skipping never leaves a delayed particle.
function Phrase({ name, count, stars = false }) {
  return (
    <span className={'prize-burst ' + name}>
      {Array.from({ length: count }, (_, i) => (
        <i
          key={i}
          style={{
            '--i': i,
            backgroundImage: stars ? 'url(/tree/star.webp)' : 'url(/hud/flakes/' + (i % 6) + '.webp)',
          }}
        />
      ))}
    </span>
  )
}

export function PrizeBurst({ tier }) {
  switch (tier) {
    case 'rare':
      return <Phrase name="ice-chime" count={10} />
    case 'epic':
      return (
        <>
          <Phrase name="snow-swirl" count={14} />
          <Phrase name="star-echo" count={6} stars />
        </>
      )
    case 'legendary':
      return (
        <>
          <Phrase name="gold-salute" count={12} stars />
          <Phrase name="snow-dust" count={9} />
          <Phrase name="star-crown" count={7} stars />
        </>
      )
    default:
      return <Phrase name="snow-puff" count={6} />
  }
}
