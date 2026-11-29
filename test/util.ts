import { readFileSync } from 'fs'
import * as playwright from 'playwright'
import type { Browser, Locator } from 'playwright'

// The card is tested without Home Assistant: an empty page loads the built card and gives it a mock
// `hass`. Home Assistant's own elements (ha-card, ha-dialog, ...) stay undefined, which is fine.
const CARD = readFileSync(import.meta.dirname + '/../dist/opensprinkler-card.js', 'utf-8')
const PAGE = `<script type="module">${CARD}</script>`

// Entities with the ids and attributes the hass-opensprinkler integration gives them
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '_')
function entity(entity_id: string, state: string, attributes: Record<string, unknown> = {}) {
    return { entity_id, state, attributes: { friendly_name: entity_id, ...attributes } }
}
export type MockEntity = ReturnType<typeof entity>
function os(opensprinkler_type: string, index: number, name: string, extra = {}) {
    return { opensprinkler_type, index, name, ...extra }
}
export const station = (index: number, name: string, state = 'idle', extra = {}) => [
    entity(`sensor.${slug(name)}_station_status`, state, os('station', index, name, extra)),
    entity(`switch.${slug(name)}_station_enabled`, 'on', os('station', index, name)),
]
export const stationRunning = (index: number, name: string, state = 'on') =>
    entity(`binary_sensor.${slug(name)}_station_running`, state, os('station', index, name, { device_class: 'running' }))
export const program = (index: number, name: string, state = 'off') => [
    entity(`binary_sensor.${slug(name)}_program_running`, state, os('program', index, name)),
    entity(`switch.${slug(name)}_program_enabled`, 'on', os('program', index, name)),
]
export const controller = (rainDelayStop?: Date) => [
    entity('switch.opensprinkler_enabled', 'on', os('controller', 0, 'Controller')),
    entity('binary_sensor.rain_delay_active', rainDelayStop ? 'on' : 'off'),
    entity('sensor.rain_delay_stop_time', rainDelayStop?.toISOString() ?? 'unknown'),
]

/** Attributes of a station that starts now and runs for `seconds` (99 = manual, 254 = run once) */
export const running = (running_program_id: number, seconds: number) => ({
    running_program_id,
    start_time: new Date().toISOString(),
    end_time: new Date(Date.now() + seconds * 1000).toISOString(),
})

/** Launches the browser named by the BROWSER environment variable (default firefox) */
export const launchBrowser = (): Promise<Browser> =>
    (playwright as any)[process.env.BROWSER || 'firefox'].launch()

/** Runs in the page: mocks what Home Assistant's frontend gives the card, then adds the card */
function mockHomeAssistant({ states, config }: { states: object; config: object }) {
    const w = window as any
    w.calls = []
    // The timer bars attach their click handlers through Home Assistant's action-handler element
    document.body.append(Object.assign(document.createElement('action-handler'), { bind() {} }))
    // The popup shows the controller's entities as Home Assistant entity rows
    const row = (c: any) => Object.assign(document.createElement('div'), { textContent: c.name ?? c.entity })
    w.loadCardHelpers = async () => ({ createRowElement: row })
    // The card finds the device's entities in the entity registry
    const list = async () =>
        Object.keys(states).map((entity_id) => ({ entity_id, device_id: 'os' }))
    const connection = { sendMessagePromise: list, addEventListener() {}, removeEventListener() {} }
    const base = {
        connection: { ...connection, subscribeEvents: async () => () => {} },
        locale: { language: 'en', number_format: 'language', time_format: 'language' },
        localize: (key: string) => key,
        translationMetadata: { translations: {} },
        callService: (...call: any[]) => w.calls.push(call),
        // Home Assistant 2026.4+ composes names from parts; every entity here is on the device "Yard OS"
        config: { version: '2026.4.0' },
        formatEntityName: (s: any, name: any) =>
            [name ?? { type: 'entity' }].flat().map((p: any) =>
                p.type === 'device' ? 'Yard OS' : p.type === 'text' ? p.text : s.attributes.friendly_name).join(' '),
    }
    // Home Assistant passes a new hass object on every change, keeping the state objects that didn't change
    w.setStates = (states: Record<string, object>) => {
        const old = w.card.hass?.states ?? {}
        const same = (id: string) => JSON.stringify(old[id]) === JSON.stringify(states[id])
        w.card.hass = { ...base, states: Object.fromEntries(Object.keys(states).map((id) => [id, same(id) ? old[id] : states[id]])) }
    }
    document.body.append((w.card = document.createElement('opensprinkler-card')))
    w.card.setConfig({ type: 'custom:opensprinkler-card', device: 'os', ...config })
    w.setStates(states)
}

/** Opens a page with the card for the mock device, with `config` added to the card's config */
export async function openCard(browser: Browser, entities: MockEntity[], config = {}) {
    const page = await browser.newPage()
    // Serve the card from a fake origin (it uses storage, which a blank page doesn't allow)
    await page.route('**', (r) => r.fulfill({ body: PAGE, contentType: 'text/html' }))
    await page.goto('http://card.test/')
    const states = Object.fromEntries(entities.map((e) => [e.entity_id, e]))
    await page.evaluate(mockHomeAssistant, { states, config })
    const card = page.locator('opensprinkler-card')
    await card.locator('opensprinkler-generic-entity-row').first().waitFor()
    return {
        page,
        card,
        /** Sets an entity's state, merging `attributes` into its current ones */
        setState(id: string, state: string, attributes = {}) {
            const old = states[id]
            states[id] = { ...old, state, attributes: { ...old.attributes, ...attributes } }
            return page.evaluate((s) => (window as any).setStates(s), states)
        },
        /** The services the card called, as [domain, service, data] */
        serviceCalls: () => page.evaluate(() => (window as any).calls),
    }
}

/** Runs in the page: text through shadow roots (which show the host's children in their slots) */
function textOf(n: any): string {
    if (n.nodeType === Node.TEXT_NODE) return n.textContent
    const children = n.shadowRoot ? [n.shadowRoot] : (n.assignedNodes?.() ?? n.childNodes)
    return [...children].map(textOf).join(' ')
}
export const deepText = async (loc: Locator) =>
    (await loc.evaluate(textOf)).replace(/\s+/g, ' ').trim()

/** Waits until the deep text of `loc` satisfies `pred` (the card renders asynchronously) */
export async function waitForText(loc: Locator, pred: (text: string) => boolean) {
    for (let i = 0; i < 100 && !pred(await deepText(loc)); i++)
        await new Promise((r) => setTimeout(r, 50))
    return deepText(loc)
}

/** A controller with three idle stations and a program; `overrides` replace entities with the same id */
export const entities = (overrides: MockEntity[][] = []): MockEntity[] => {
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
export const barTexts = async (card: Locator) =>
    Promise.all((await card.locator('opensprinkler-timer-bar-entity-row').all()).map(deepText))
