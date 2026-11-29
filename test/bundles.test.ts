import test from 'ava'
import type { Browser } from 'playwright'
import { barTexts, deepText, entities, launchBrowser, openCard, running, station, stationRunning, waitForText } from './util.ts'

let browser: Browser

test.before(async () => {
    browser = await launchBrowser()
})
test.after.always(async () => await browser?.close())

test('Station running only through a bundle shows as Bundled in the card and popup', async (t) => {
    const { card, page, setState } = await openCard(browser, entities([
        station(0, 'Front Lawn', 'manual', running(99, 600)),
        [stationRunning(1, 'Arbor Drip')],
    ]))
    t.regex(await deepText(card), /Front Lawn \d+:\d\d Arbor Drip Bundled$/)
    await card.locator('opensprinkler-generic-entity-row .more-info').first().dispatchEvent('click')
    const drip = page.locator('opensprinkler-more-info-dialog opensprinkler-control').filter({ hasText: 'Arbor Drip' })
    t.is(await deepText(drip), 'Arbor Drip Bundled')

    await setState('binary_sensor.arbor_drip_station_running', 'off')
    t.regex(await waitForText(card, (s) => !s.includes('Bundled')), /Front Lawn \d+:\d\d$/)
    t.false((await deepText(drip)).includes('Bundled'))
})

test('Station running on its own shows a normal timer bar even with its output on', async (t) => {
    const { card } = await openCard(browser, entities([
        station(0, 'Front Lawn', 'manual', running(99, 600)),
        station(1, 'Arbor Drip', 'manual', running(99, 120)),
        [stationRunning(1, 'Arbor Drip')],
    ]))
    t.false((await deepText(card)).includes('Bundled'))
    t.regex((await barTexts(card))[1], /^Arbor Drip (2:00|1:5\d)$/)
})

test('Rows below keep their own names when a bundled station appears', async (t) => {
    const { card, setState } = await openCard(browser, entities([
        station(0, 'Front Lawn', 'manual', running(99, 600)),
        station(2, 'Back Yard', 'waiting', running(99, 600)),
        station(3, 'Side Lawn', 'waiting', running(99, 600)),
        [stationRunning(1, 'Arbor Drip', 'off')],
    ]))
    await setState('binary_sensor.arbor_drip_station_running', 'on')
    t.regex(await waitForText(card, (s) => s.includes('Bundled')), /Front Lawn .* Arbor Drip Bundled Back Yard .* Side Lawn /)
})

test('Bundled stations are listed in station order among the running ones', async (t) => {
    const { card } = await openCard(browser, entities([
        station(0, 'Front Lawn', 'waiting', running(99, 600)),
        station(2, 'Back Yard', 'manual', running(99, 600)),
        [stationRunning(1, 'Arbor Drip')],
    ]))
    t.regex(await deepText(card), /Arbor Drip Bundled Back Yard \d+:\d\d Front Lawn Waiting/)
})
