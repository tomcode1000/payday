// Dayo on the landing page. The hero plays both ways Payday invests, on a loop: a link payment lands
// already invested, then a plain payment is invested from the notification. Dayo jumps at "You got paid"
// and turns proud at "invested". Tap him for a jump. Respects reduced motion.
;(() => {
  const btn = document.querySelector('[data-dayo="hero"]')
  const hero = document.querySelector('.hero')
  const card = hero && hero.querySelector('.ncard')
  if (!btn || !card) return
  const img = btn.querySelector('img')
  const poses = ['calm', 'paid', 'invested']
  for (const p of poses) new Image().src = `assets/dayo/${p}.webp`
  const pose = (p) => (img.src = `assets/dayo/${p}.webp`)
  const play = (cls) => {
    btn.classList.remove('jump', 'proud')
    void btn.offsetWidth // restart the animation
    btn.classList.add(cls)
  }
  btn.addEventListener('click', () => {
    pose('paid')
    play('jump')
    setTimeout(() => pose(card.classList.contains('out') ? 'calm' : 'invested'), 1100)
  })

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    pose('invested')
    return
  }
  hero.classList.add('anim')
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  let visible = true
  new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(hero)

  // The two ways Payday invests, shown in turn on the lock screen.
  const body = card.querySelector('.nb')
  const acts = card.querySelector('.nacts')
  const show = (text, buttons) => {
    body.textContent = text
    acts.classList.toggle('two', buttons.length > 1)
    acts.replaceChildren(...buttons.map((b) => Object.assign(document.createElement('span'), { textContent: b })))
  }
  const LINK = ['$50 went into the S&P 500 on the way in, at a fair price.', ['Nothing to do']]
  const TAP = ['Invest 10% ($50) in the S&P 500? Payday checks the price first.', ['Invest 10%', 'Invest 20%']]

  const land = async (alert) => {
    card.classList.add('out')
    pose('calm')
    await wait(1400)
    while (!visible) await wait(500)
    show(...alert)
    card.classList.remove('out') // the payment lands
    await wait(250)
    pose('paid')
    play('jump')
  }
  ;(async () => {
    for (;;) {
      // 1. Paid through the link: already invested, nothing to do.
      await land(LINK)
      await wait(1500)
      pose('invested')
      play('proud')
      await wait(3800)
      // 2. Paid any other way: invest from the notification.
      await land(TAP)
      await wait(1700)
      acts.firstElementChild?.classList.add('tapped')
      await wait(650)
      show('Invested $50 in the S&P 500 at a fair price.', ['Done'])
      pose('invested')
      play('proud')
      await wait(3800)
    }
  })()
})()

// The other Dayos react when they scroll into view: the guard pops up over the "8x blocked" card,
// and the one by the final download button jumps to greet you.
;(() => {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const react = (el, cls) => {
    el.classList.remove(cls)
    void el.offsetWidth
    el.classList.add(cls)
  }
  const watch = (sel, cls) => {
    const el = document.querySelector(sel)
    if (!el) return
    el.classList.add('waiting')
    new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return
        el.classList.remove('waiting')
        react(el, cls)
      },
      { threshold: 0.6 },
    ).observe(el)
  }
  watch('.dayo-guard', 'pop')
  watch('.dayo-cta', 'jump')
})()
