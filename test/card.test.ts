import test from 'ava'
import type { Browser, Locator } from 'playwright'
import {
    controller,
    deepText,
    launchBrowser,
    openCard,
    program,
    running,
    station,
    waitForText,
    type MockEntity,
} from './util.ts'

let browser: Browser

test.before(async () => {
    browser = await launchBrowser()
})
test.after.always(async () => await browser?.close())

/** A controller with three idle stations and a program; `overrides` replace entities with the same id */
const entities = (overrides: MockEntity[][] = []): MockEntity[] => {
    const all = [
        ...controller(),
        ...station(0, 'Front Lawn'),
        ...station(1, 'Arbor Drip'),
        ...station(2, 'Back Yard'),
        ...program(0, 'Morning'),
        ...overrides.flat(),
    ]
    return [...new Map(all.map((e) => [e.entity_id, e])).values()]
}

/** Text of each timer bar (running or waiting station) in the card */
const barTexts = async (card: Locator) =>
    Promise.all((await card.locator('opensprinkler-timer-bar-entity-row').all()).map(deepText))

test('Idle controller shows only the header', async (t) => {
    const { card } = await openCard(browser, entities())
    t.is(await deepText(card), 'Sprinkler')
    t.deepEqual(await barTexts(card), [])
})

test('Custom name', async (t) => {
    const { card } = await openCard(browser, entities(), { name: 'Backyard Sprinklers' })
    t.is(await deepText(card), 'Backyard Sprinklers')
})

test('Name composed from parts uses the device name', async (t) => {
    const name = [{ type: 'device' }, { type: 'text', text: 'zones' }]
    const { card } = await openCard(browser, entities(), { name })
    t.is(await deepText(card), 'Yard OS zones')
})

test('Manually running station shows a timer bar', async (t) => {
    const { card, setState } = await openCard(browser, entities())
    await setState('sensor.arbor_drip_station_status', 'manual', running(99, 600))

    t.regex(await waitForText(card, (s) => s.includes('Arbor Drip')), /Running Stations Manually/)
    const bars = await barTexts(card)
    t.is(bars.length, 1)
    t.regex(bars[0], /^Arbor Drip (10:00|9:5\d)$/)
})

test('Run-once program lists running stations before waiting ones', async (t) => {
    const { card } = await openCard(
        browser,
        entities([
            station(0, 'Front Lawn', 'waiting', running(254, 300)),
            station(2, 'Back Yard', 'once_program', running(254, 300)),
        ]),
    )
    t.regex(await deepText(card), /Running Once Program/)
    const bars = await barTexts(card)
    t.is(bars.length, 2)
    t.regex(bars[0], /^Back Yard/)
    t.regex(bars[1], /^Front Lawn/)
})

test('Running program is named in the header', async (t) => {
    const { card } = await openCard(
        browser,
        entities([
            program(0, 'Morning', 'on'),
            station(1, 'Arbor Drip', 'program', running(0, 120)),
        ]),
    )
    t.regex(await deepText(card), /Running Morning/)
})

test('Rain delay is shown in the header', async (t) => {
    const stop = new Date(Date.now() + 5 * 3600 * 1000 + 60000)
    const { card } = await openCard(browser, entities([controller(stop)]))
    t.regex(await deepText(card), /Rain delay ends in 5 hours/)
})

test('Popup lists stations and programs', async (t) => {
    const { page, card } = await openCard(browser, entities())
    // The dots are an mwc-icon-button, which is undefined (and has no size) outside Home Assistant
    await card.locator('opensprinkler-generic-entity-row .more-info').first().dispatchEvent('click')
    const popup = page.locator('opensprinkler-more-info-dialog')
    const text = await waitForText(popup, (s) => s.includes('Programs'))
    for (const s of ['Stations', 'Front Lawn', 'Arbor Drip', 'Back Yard', 'Programs', 'Morning']) {
        t.true(text.includes(s), `popup contains ${s}`)
    }
})

test('Popup leaves out entities of deleted programs and stations', async (t) => {
    // Home Assistant keeps registry entries the integration no longer provides as unavailable, restored states
    const orphan = (entity_id: string) => ({
        entity_id,
        state: 'unavailable',
        attributes: { friendly_name: entity_id, restored: true },
    })
    const { page, card } = await openCard(browser, [
        ...entities(),
        orphan('text.old_program_name'),
        orphan('time.old_program_start_time_0'),
        orphan('sensor.old_zone_station_status'),
    ])
    await card.locator('opensprinkler-generic-entity-row .more-info').first().dispatchEvent('click')
    const popup = page.locator('opensprinkler-more-info-dialog')
    const text = await waitForText(popup, (s) => s.includes('Programs'))
    t.true(text.includes('Morning'))
    for (const id of ['old_program_name', 'old_program_start_time_0', 'old_zone_station_status']) {
        t.false(text.includes(id), `popup leaves out ${id}`)
    }
})

test('Extra entities render a station control that runs the station', async (t) => {
    const { card, serviceCalls } = await openCard(browser, entities(), {
        extra_entities: ['Controls', 'sensor.front_lawn_station_status'],
    })
    const extras = card.locator('.extras')
    t.regex(await deepText(extras), /^Controls Front Lawn/)

    await extras.locator('opensprinkler-control .button').dispatchEvent('click')
    t.deepEqual(await serviceCalls(), [
        [
            'opensprinkler',
            'run',
            { entity_id: 'sensor.front_lawn_station_status', run_seconds: undefined },
        ],
    ])
})

test('Extra entities take a name and icon', async (t) => {
    const { card } = await openCard(browser, entities(), {
        extra_entities: [
            { entity: 'sensor.front_lawn_station_status', name: 'Lawn', icon: 'mdi:grass' },
            { entity: 'sensor.back_yard_station_status', name: [{ type: 'device' }, { type: 'text', text: 'back' }] },
            { entity: 'sensor.rain_delay_stop_time', name: 'Delay' },
        ],
    })
    const extras = card.locator('.extras')
    t.regex(await waitForText(extras, (s) => s.includes('Delay')), /^Lawn .* Yard OS back .* Delay$/)
    t.is(await extras.locator('state-badge').first().evaluate((b: any) => b.overrideIcon), 'mdi:grass')
})

test('Moving the card in the DOM keeps one row per entity without errors', async (t) => {
    const { page, card } = await openCard(browser, entities(), {
        extra_entities: ['sensor.rain_delay_stop_time'],
    })
    const errors: Error[] = []
    page.on('pageerror', (e) => errors.push(e))
    const state = card.locator('.extras opensprinkler-state')
    await waitForText(state, (s) => s.includes('rain_delay_stop_time'))
    // Re-attach twice in a row (as dashboards and mod-card do), the second time before the first has settled
    await page.evaluate(() => {
        const card = (window as any).card
        document.body.append(card)
        document.body.append(card)
    })
    await new Promise((r) => setTimeout(r, 200))
    t.is(await state.evaluate((s) => s.childElementCount), 1)
    t.deepEqual(errors, [])
})

test('Master station shows its state but no run button', async (t) => {
    const { card } = await openCard(
        browser,
        entities([station(7, 'Pump', 'master_engaged', { is_master: true })]),
        { extra_entities: ['sensor.pump_station_status', 'sensor.front_lawn_station_status'] },
    )
    const [pump, lawn] = await card.locator('.extras opensprinkler-control').all()
    t.regex(await deepText(pump), /^Pump Master Engaged$/)
    t.is(await pump.locator('.button, mwc-circular-progress').count(), 0)
    t.is(await lawn.locator('.button').count(), 1)
})

test('Disabled program says Disabled and can still be run; disabled station cannot', async (t) => {
    const disabled = (entities: MockEntity[]) =>
        entities.map((e) => (e.entity_id.endsWith('_enabled') ? { ...e, state: 'off' } : e))
    const { card, serviceCalls } = await openCard(
        browser,
        entities([disabled(program(1, 'Kurz')), program(2, 'Lang'), disabled(station(3, 'Hedge'))]),
        {
            extra_entities: [
                'binary_sensor.kurz_program_running',
                'binary_sensor.lang_program_running',
                'sensor.hedge_station_status',
            ],
        },
    )
    const [kurz, lang, hedge] = await card.locator('.extras opensprinkler-control').all()
    t.regex(await deepText(kurz), /^Kurz Disabled$/)
    t.regex(await deepText(lang), /^Lang Off$/)
    t.regex(await deepText(hedge), /^Hedge Disabled$/)

    const isDisabled = (row: Locator) => row.locator('.button').evaluate((b: any) => !!b.disabled)
    t.false(await isDisabled(kurz))
    t.true(await isDisabled(hedge))

    await kurz.locator('.button').dispatchEvent('click')
    t.deepEqual(await serviceCalls(), [
        ['opensprinkler', 'run', { entity_id: 'binary_sensor.kurz_program_running' }],
    ])
})

test('state_color colours the icons of running stations and programs only', async (t) => {
    const { card } = await openCard(
        browser,
        entities([
            station(0, 'Front Lawn', 'manual', running(99, 600)),
            station(2, 'Back Yard', 'waiting', running(99, 600)),
            program(0, 'Morning', 'on'),
        ]),
        {
            extra_entities: ['sensor.front_lawn_station_status', 'sensor.arbor_drip_station_status',
                'sensor.back_yard_station_status', 'binary_sensor.morning_program_running'],
            state_color: true,
        },
    )
    const badges = card.locator('.extras opensprinkler-control state-badge')
    t.deepEqual(await badges.evaluateAll((bs) => bs.map((b) => b.classList.contains('active'))), [true, false, false, true])
})
