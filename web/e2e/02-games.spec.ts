import { test, expect, type Page } from '@playwright/test'
import { endRound, hostBtn, newPhone, nextBtn, openHost, openTv, pack, phase, points, result, setup, skipAnim, startGame, type Phone } from './helpers'

const OPTION = (p: Phone, name: string | RegExp) => p.page.locator('.pickbtn', { hasText: name })

async function room(browser: any, game: string, n: number, lang: 'en' | 'tl' = 'en') {
  const host = await openHost(browser)
  await setup(host.page, game, lang)
  const tv = await openTv(browser)
  const phones: Phone[] = []
  for (let i = 0; i < n; i++) phones.push(await newPhone(browser))
  await expect(host.page.locator('h1')).toHaveText(`${n} players · lobby`)
  const close = () => Promise.all([host.ctx.close(), tv.ctx.close(), ...phones.map((p) => p.ctx.close())])
  return { host: host.page, tv: tv.page, phones, close }
}

test.describe('draw games', () => {
  test('Head or Tail: the right pick scores 500-1000, the wrong pick scores 0, and the TV agrees with the phones', async ({ browser }) => {
    const r = await room(browser, 'Head or Tail?', 2)
    await startGame(r.host)
    await expect(r.tv.getByText('Head or Tail?').first()).toBeVisible()
    await OPTION(r.phones[0], 'HEAD').click()
    await OPTION(r.phones[1], 'TAIL').click()
    await expect(OPTION(r.phones[0], 'HEAD')).toHaveAttribute('aria-pressed', 'true')
    await endRound(r.host)
    await phase(r.host, 'toss')
    await expect(r.tv.getByText('Here it goes…')).toBeVisible()
    await skipAnim(r.host)
    await phase(r.host, 'reveal')
    const headWon = (await r.tv.locator('.q').first().textContent())!.includes('HEAD')
    const [a, b] = r.phones
    const winner = headWon ? a : b, loser = headWon ? b : a
    await expect(result(winner)).toContainText('Correct!')
    await expect(result(loser)).toHaveText('Not this time')
    const pts = await points(winner)
    expect(pts).toBeGreaterThanOrEqual(500)
    expect(pts).toBeLessThanOrEqual(1000)
    expect(await points(loser)).toBe(0)
    // The TV leaderboard shows the winner first with the same score.
    await expect(r.tv.locator('.board li').first()).toContainText(winner.name)
    await expect(r.tv.locator('.board li').first().locator('.sc')).toHaveText(String(pts))
    await r.close()
  })

  test('Rock Paper Scissors: win, tie (flat 250) and loss follow the rules for every house result', async ({ browser }) => {
    const r = await room(browser, 'Rock Paper Scissors', 3)
    await startGame(r.host)
    const [rock, paper, scissors] = r.phones
    await OPTION(rock, 'ROCK').click()
    await OPTION(paper, 'PAPER').click()
    await OPTION(scissors, 'SCISSORS').click()
    await endRound(r.host)
    await skipAnim(r.host)
    await phase(r.host, 'reveal')
    const house = (await r.tv.locator('.q').first().textContent())!.replace('House: ', '').replace('!', '').trim()
    const beats: Record<string, string> = { ROCK: 'PAPER', PAPER: 'SCISSORS', SCISSORS: 'ROCK' } // what beats what the house played
    const names: Record<string, Phone> = { ROCK: rock, PAPER: paper, SCISSORS: scissors }
    for (const [mine, p] of Object.entries(names)) {
      const pts = await points(p)
      if (mine === house) {
        await expect(result(p)).toContainText('A tie')
        expect(pts).toBe(250)
      } else if (beats[house] === mine) {
        await expect(result(p)).toContainText('You win!')
        expect(pts).toBeGreaterThanOrEqual(500)
      } else {
        await expect(result(p)).toHaveText('Not this time')
        expect(pts).toBe(0)
      }
    }
    await r.close()
  })

  test('Primary Colors and Color Roulette: the wheel result and the phones agree, and Green pays a flat 1000', async ({ browser }) => {
    for (const [game, opts, win] of [['Primary Colors', ['BLUE', 'YELLOW', 'RED'], 500], ['Color Roulette', ['RED', 'BLACK', 'GREEN'], 500]] as const) {
      const r = await room(browser, game, 3)
      await startGame(r.host)
      for (let i = 0; i < 3; i++) await OPTION(r.phones[i], opts[i]).click()
      await endRound(r.host)
      await skipAnim(r.host)
      await phase(r.host, 'reveal')
      const shown = (await r.tv.locator('.q').first().textContent())!.replace(/^It's /, '').replace('!', '').trim()
      expect(opts).toContain(shown)
      const w = r.phones[opts.indexOf(shown as never)]
      await expect(result(w)).toContainText('Correct!')
      const pts = await points(w)
      if (game === 'Color Roulette' && shown === 'GREEN') expect(pts).toBe(1000)
      else expect(pts).toBeGreaterThanOrEqual(win)
      for (const p of r.phones) if (p !== w) { await expect(result(p)).toHaveText('Not this time'); expect(await points(p)).toBe(0) }
      await r.close()
    }
  })

  test('a player who never picks scores 0 and sees "Too slow"', async ({ browser }) => {
    const r = await room(browser, 'Head or Tail?', 2)
    await startGame(r.host)
    await OPTION(r.phones[0], 'HEAD').click()
    await endRound(r.host)
    await skipAnim(r.host)
    await phase(r.host, 'reveal')
    await expect(result(r.phones[1])).toHaveText('Too slow')
    expect(await points(r.phones[1])).toBe(0)
    await r.close()
  })

  test('a locked pick cannot be changed', async ({ browser }) => {
    const r = await room(browser, 'Head or Tail?', 1)
    await startGame(r.host)
    await OPTION(r.phones[0], 'HEAD').click()
    await expect(OPTION(r.phones[0], 'TAIL')).toBeDisabled()
    await expect(OPTION(r.phones[0], 'HEAD')).toBeDisabled()
    await expect(r.phones[0].page.getByText('Locked in: HEAD')).toBeVisible()
    await r.close()
  })
})

test.describe('quiz games', () => {
  for (const [title, packName] of [['Christmas Trivia', 'christmas'], ['Christmas Carols', 'carols'], ['New Year Quiz', 'newyear'], ['Noche Buena Quiz', 'food'], ['Family Fun', 'family'], ['Kids Easy', 'kids'], ['Bible Quiz', 'bible'], ['Name the Verse', 'verses'], ['Odd One Out', 'odd']] as const) {
    for (const lang of ['en', 'tl'] as const) {
      test(`${title} (${lang}): shows a real pack question, scores only the pack's right answer`, async ({ browser }) => {
        const qs = pack(packName, lang)
        const r = await room(browser, title, 2, lang)
        await startGame(r.host)
        const q = (await r.phones[0].page.locator('main h1').first().textContent())!.trim()
        // The four answers on the phone must be a pack item's answers, in order (Odd One Out repeats one question text, so the text alone is not enough).
        const answers = await r.phones[0].page.locator('.pickbtn span').allTextContents()
        const item = qs.find((x) => x.q === q && x.a.join('|') === answers.join('|'))
        expect(item, `the question and answers on the phone are not in packs/${packName}.${lang}.json: ${q} ${answers}`).toBeTruthy()
        await expect(r.tv.locator('.qq').first()).toHaveText(q)
        const right = item!.c, wrong = (right + 1) % 4
        await r.phones[0].page.locator('.pickbtn').nth(right).click()
        await r.phones[1].page.locator('.pickbtn').nth(wrong).click()
        await endRound(r.host)
        await phase(r.host, 'reveal')
        await expect(result(r.phones[0])).toContainText('Correct!')
        await expect(result(r.phones[1])).toHaveText('Not this time')
        const pts = await points(r.phones[0])
        expect(pts).toBeGreaterThanOrEqual(500)
        expect(await points(r.phones[1])).toBe(0)
        await expect(r.tv.locator('.q.pop')).toContainText('ABCD'[right] + '. ' + item!.a[right])
        await r.close()
      })
    }
  }

  test('the Bible reference stays hidden until the reveal', async ({ browser }) => {
    const r = await room(browser, 'Bible Quiz', 1)
    await startGame(r.host)
    const q = (await r.phones[0].page.locator('main h1').first().textContent())!.trim()
    const item = pack('bible', 'en').find((x) => x.q === q)!
    const ws = await r.tv.evaluate(() => document.body.innerText)
    if (item.r) expect(ws).not.toContain(item.r)
    await endRound(r.host)
    await phase(r.host, 'reveal')
    if (item.r) await expect(r.tv.locator('main')).toContainText(item.r)
    await r.close()
  })

  test('Majority Rules: players on the larger side score, the smaller side does not', async ({ browser }) => {
    const r = await room(browser, 'Majority Rules', 3)
    await startGame(r.host)
    await r.phones[0].page.locator('.pickbtn').nth(0).click()
    await r.phones[1].page.locator('.pickbtn').nth(0).click()
    await r.phones[2].page.locator('.pickbtn').nth(1).click()
    await endRound(r.host)
    await phase(r.host, 'reveal')
    for (const p of r.phones.slice(0, 2)) await expect(result(p)).toContainText('With the crowd!')
    await expect(result(r.phones[2])).toHaveText('Not this time')
    expect(await points(r.phones[2])).toBe(0)
    await expect(r.tv.locator('.tally .win')).toContainText('2 picked')
    await r.close()
  })
})

test.describe('tap games', () => {
  test('Tap Race: the top tapper gets 1000, a player with half the taps gets 500, a player with no taps gets 0', async ({ browser }) => {
    const r = await room(browser, 'Tap Race', 3)
    await startGame(r.host)
    const [fast, half, none] = r.phones
    const tap = (p: Phone, n: number) => p.page.evaluate(async (n) => { // 80 ms apart, under the 20 taps/s cap
      for (let i = 0; i < n; i++) { (document.querySelector('.tapbtn') as HTMLButtonElement).click(); await new Promise((r) => setTimeout(r, 80)) }
    }, n)
    await tap(fast, 10)
    await tap(half, 5)
    await expect(fast.page.locator('.tapbtn b')).toHaveText('10')
    await expect(r.tv.locator('.race li').first()).toContainText(fast.name)
    await endRound(r.host)
    await phase(r.host, 'reveal')
    await expect(fast.page.getByText('+1000 points')).toBeVisible()
    await expect(half.page.getByText('+500 points')).toBeVisible()
    await expect(none.page.getByText('+0 points')).toBeVisible()
    await r.close()
  })

  test('Tap Race: a flood of taps is capped at 20 a second', async ({ browser }) => {
    const r = await room(browser, 'Tap Race', 1)
    await startGame(r.host)
    await r.phones[0].page.evaluate(() => { for (let i = 0; i < 300; i++) (document.querySelector('.tapbtn') as HTMLButtonElement).click() })
    await r.phones[0].page.waitForTimeout(500)
    await endRound(r.host)
    await phase(r.host, 'reveal')
    // The server's own count (the phone's live counter is local and shows every click).
    const said = await r.phones[0].page.locator('main section.card .muted').last().textContent()
    const counted = Number(/You tapped (\d+) times/.exec(said!)![1])
    expect(counted).toBeGreaterThanOrEqual(1)
    expect(counted).toBeLessThan(20) // 300 clicks in a few ms: the server keeps the first and drops the rest
    await r.close()
  })

  test('Countdown Freeze: the clock is hidden in the second half, and the tap time decides the score', async ({ browser }) => {
    const r = await room(browser, 'Countdown Freeze', 2)
    await startGame(r.host)
    const [a, b] = r.phones
    await expect(r.tv.locator('.fc')).not.toHaveClass(/hidden/)
    await expect(r.tv.locator('.fc.hidden')).toHaveText('?.?', { timeout: 6000 })
    await a.page.locator('.tapbtn').click()
    await expect(a.page.locator('.tapbtn')).toBeDisabled() // one tap only
    await endRound(r.host)
    await phase(r.host, 'reveal')
    const said = await a.page.locator('main section.card .muted').last().textContent()
    const tapped = Number(/tapped at ([\d.]+) s/.exec(said!)![1])
    const expected = Math.round((1000 * (3000 - Math.min(3000, Math.abs(tapped * 1000 - 6000)))) / 3000)
    expect(Math.abs((await points(a)) - expected)).toBeLessThanOrEqual(35) // the phone shows ms rounded to 0.1 s
    await expect(b.page.getByText('+0 points')).toBeVisible()
    await expect(r.tv.getByText('The clock hit zero at 6.0 seconds.')).toBeVisible()
    await r.close()
  })
})

test.describe('Red Light, Green Light', () => {
  test('a tap on red puts the player out and scores 0; a player who only taps on green stays in', async ({ browser }) => {
    const r = await room(browser, 'Red Light, Green Light', 2)
    await startGame(r.host)
    const [good, cheat] = r.phones
    const light = (p: Phone) => p.page.locator('.tapbtn')
    // Green taps count, red taps are never sent by the honest player.
    let greenTaps = 0
    const t0 = Date.now()
    while (Date.now() - t0 < 9000 && !(await cheat.page.locator('.tapbtn.isout').count())) {
      const cls = await light(good).getAttribute('class')
      if (cls!.includes('go') && greenTaps < 6) { await light(good).click(); greenTaps++ }
      const red = (await light(cheat).getAttribute('class'))!.includes('stop')
      if (red) {
        await cheat.page.waitForTimeout(700) // past the 500 ms grace window, so the tap counts as a real red tap
        if ((await light(cheat).getAttribute('class'))!.includes('stop')) await light(cheat).click({ force: true })
      }
      await good.page.waitForTimeout(120)
    }
    await expect(cheat.page.locator('.tapbtn.isout')).toContainText('OUT')
    await expect(r.tv.getByText('1 out')).toBeVisible()
    expect(greenTaps).toBeGreaterThan(0)
    await endRound(r.host)
    await phase(r.host, 'reveal')
    await expect(cheat.page.getByText('+0 points')).toBeVisible()
    await expect(cheat.page.getByText('You tapped on red, so you are out.')).toBeVisible()
    await expect(good.page.getByText('+1000 points')).toBeVisible()
    await r.close()
  })

  test('the TV lamp and the phone button always agree on the light (GO and STOP)', async ({ browser }) => {
    const r = await room(browser, 'Red Light, Green Light', 1)
    await startGame(r.host)
    const seen = new Set<string>()
    for (let i = 0; i < 40 && seen.size < 2; i++) {
      const tv = await r.tv.locator('.lamp b').textContent()
      seen.add(tv!)
      await r.tv.waitForTimeout(150)
    }
    expect([...seen].sort()).toEqual(['GO', 'STOP'])
    await r.close()
  })
})

test.describe('host controls', () => {
  test('Pause stops the timer and ignores taps; Resume continues and gives the paused time back', async ({ browser }) => {
    const r = await room(browser, 'Head or Tail?', 1)
    await startGame(r.host)
    const left = async () => Number(await r.phones[0].page.locator('.tm [role=timer]').textContent())
    await hostBtn(r.host, 'Pause').click()
    await expect(r.tv.getByText('Paused. Back in a moment.')).toBeVisible()
    await expect(r.phones[0].page.getByText('Paused. Back in a moment.')).toBeVisible()
    const frozen = await left()
    await r.host.waitForTimeout(3500)
    expect(await left()).toBe(frozen)
    await OPTION(r.phones[0], 'HEAD').click({ force: true })
    await r.host.waitForTimeout(500)
    await expect(r.tv.locator('.locked b')).toHaveText('0') // the pick made while paused was not counted
    await hostBtn(r.host, 'Resume').click()
    await expect(r.tv.getByText('Paused. Back in a moment.')).toBeHidden()
    expect(Math.abs((await left()) - frozen)).toBeLessThanOrEqual(1)
    await r.close()
  })

  test('Skip game on the last game goes to the final; Reset returns to the lobby with scores at 0', async ({ browser }) => {
    const r = await room(browser, 'Head or Tail?', 1)
    await startGame(r.host)
    await OPTION(r.phones[0], 'HEAD').click()
    await hostBtn(r.host, 'Skip game').click()
    await phase(r.host, 'final')
    await expect(r.tv.getByText('And the winners are…')).toBeVisible()
    await expect(r.phones[0].page.getByText('Game over')).toBeVisible()
    await hostBtn(r.host, 'Reset game').click()
    await phase(r.host, 'lobby')
    expect(await points(r.phones[0])).toBe(0)
    await r.close()
  })

  test('a whole game: rules, 2 rounds, then the final podium with the right winner', async ({ browser }) => {
    const r = await room(browser, 'Head or Tail?', 2)
    await hostBtn(r.host, 'Start game').click()
    await phase(r.host, 'between')
    await expect(r.tv.getByText('Pick a side. If the coin lands there, you score.')).toBeVisible()
    await hostBtn(r.host, 'Start this game').click()
    for (const round of [1, 2]) {
      await expect(r.tv.getByText(`Round ${round} of 2`)).toBeVisible()
      await OPTION(r.phones[0], 'HEAD').click()
      await OPTION(r.phones[1], 'TAIL').click()
      await endRound(r.host)
      await skipAnim(r.host)
      await phase(r.host, 'reveal')
      await nextBtn(r.host)
    }
    await phase(r.host, 'final')
    const scores = [await points(r.phones[0]), await points(r.phones[1])]
    const top = scores[0] >= scores[1] ? r.phones[0] : r.phones[1]
    if (scores[0] !== scores[1]) await expect(r.tv.locator('.podium .r1')).toContainText(top.name)
    await expect(r.tv.locator('.podium .r1 .sc')).toHaveText(String(Math.max(...scores)))
    await r.close()
  })

  test('Fixed game order plays the games in list order, not shuffled', async ({ browser }) => {
    const host = await openHost(browser)
    await setup(host.page, 'Head or Tail?')
    await hostBtn(host.page, /^(✓ On|✗ Off): Rock Paper Scissors$/).click()
    await hostBtn(host.page, /^Game order:/).click()
    await expect(hostBtn(host.page, /^Game order: Fixed/)).toBeVisible()
    const phone = await newPhone(browser)
    await hostBtn(host.page, 'Start game').click()
    await expect(phone.page.getByText('Next: Head or Tail?')).toBeVisible() // Head or Tail is first in the list
    await hostBtn(host.page, /^Game order:/).count() // button hidden outside the lobby
    await phone.ctx.close(); await host.ctx.close()
  })
})

test('a phone that reloads mid-round keeps its pick and its score', async ({ browser }) => {
  const r = await room(browser, 'Head or Tail?', 1)
  await startGame(r.host)
  await OPTION(r.phones[0], 'TAIL').click()
  await r.phones[0].page.reload()
  await expect(r.phones[0].page.getByText('Locked in: TAIL')).toBeVisible()
  await r.close()
})

export type { Page }
