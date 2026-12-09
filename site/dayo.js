// Dayo on the landing page. The hero plays the product's moment on a loop: the notification lands,
// Dayo jumps ("You got paid"), then turns proud ("invested"). Tap him for a jump. Respects reduced motion.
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
  ;(async () => {
    for (;;) {
      card.classList.add('out')
      pose('calm')
      await wait(1600)
      while (!visible) await wait(500)
      card.classList.remove('out') // the payment lands
      await wait(250)
      pose('paid')
      play('jump')
      await wait(1500)
      pose('invested') // $50 went into the S&P 500
      play('proud')
      await wait(4200)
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
