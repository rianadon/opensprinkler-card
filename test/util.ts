import * as playwright from 'playwright'
import type { Browser, Locator, WebSocketRoute } from 'playwright'
import { FRONTEND, INDEX } from './frontend.ts'

const VERSION = '2026.12.0'

// Entities with the ids and attributes the hass-opensprinkler integration gives them
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '_')
const entity = (entity_id: string, state: string, attributes = {}) => ({ entity_id, state, attributes: { friendly_name: entity_id, ...attributes } as Record<string, unknown> })
export type MockEntity = ReturnType<typeof entity>
const os = (opensprinkler_type: string, index: number, name: string, extra = {}) => ({ opensprinkler_type, index, name, ...extra })
/** A station's or program's main entity, plus the switch that enables it */
const enabled = (type: string, index: number, name: string, main: MockEntity) =>
    [main, entity(`switch.${slug(name)}_${type}_enabled`, 'on', os(type, index, name))]
export const station = (index: number, name: string, state = 'idle', extra = {}) =>
    enabled('station', index, name, entity(`sensor.${slug(name)}_station_status`, state, os('station', index, name, extra)))
export const stationRunning = (index: number, name: string, state = 'on') =>
    entity(`binary_sensor.${slug(name)}_station_running`, state, os('station', index, name, { device_class: 'running' }))
export const program = (index: number, name: string, state = 'off') =>
    enabled('program', index, name, entity(`binary_sensor.${slug(name)}_program_running`, state, os('program', index, name)))
export const controller = (rainDelayStop?: Date) => [
    entity('switch.opensprinkler_enabled', 'on', os('controller', 0, 'Controller')),
    entity('binary_sensor.rain_delay_active', rainDelayStop ? 'on' : 'off'),
    entity('sensor.rain_delay_stop_time', rainDelayStop?.toISOString() ?? 'unknown'),
]
/** A controller with three idle stations and a program; `overrides` replace entities with the same id */
export const entities = (overrides: MockEntity[][] = []): MockEntity[] => {
    const all = [...controller(), ...station(0, 'Front Lawn'), ...station(1, 'Arbor Drip'), ...station(2, 'Back Yard'), ...program(0, 'Morning')]
    return [...new Map([...all, ...overrides.flat()].map((e) => [e.entity_id, e])).values()]
}
/** Attributes of a station that starts now and runs for `seconds` (99 = manual, 254 = run once) */
export const running = (running_program_id: number, seconds: number) => ({ running_program_id,
    start_time: new Date().toISOString(), end_time: new Date(Date.now() + seconds * 1000).toISOString() })

/** Launches the browser named by the BROWSER environment variable (default firefox) */
export const launchBrowser = (): Promise<Browser> => (playwright as any)[process.env.BROWSER || 'firefox'].launch()

/** Opens the frontend on a dashboard with the card for the mock device, with `config` added to the card's config */
export async function openCard(browser: Browser, entities: MockEntity[], config = {}) {
    const page = await browser.newPage({ serviceWorkers: 'block' })
    const ids = entities.map((e) => e.entity_id), calls: unknown[][] = []
    let ws: WebSocketRoute, sub = 0 // Subscriptions get a first event (saved settings, all states) after their result
    const send = (m: object) => ws.send(JSON.stringify(m))
    const event = (id: number, event: object) => void setTimeout(() => send({ id, type: 'event', event }))
    // The answers of Home Assistant 2026.12 to the frontend's websocket messages
    const results: Record<string, (m: any) => unknown> = {
        'auth/current_user': () => ({ id: 'user', name: 'Test', credentials: [], mfa_modules: [] }),
        get_config: () => ({ version: VERSION, components: ['lovelace'], language: 'en', time_zone: 'UTC', state: 'RUNNING' }),
        get_services: () => ({}),
        get_panels: () => ({ lovelace: { component_name: 'lovelace', url_path: 'lovelace', config: { mode: 'storage' } } }),
        'lovelace/info': () => ({ resource_mode: 'storage' }),
        'lovelace/config': () => ({ views: [{ cards: [{ type: 'custom:opensprinkler-card', device: 'os', ...config }] }] }),
        'config/device_registry/list': () => [{ id: 'os', name: 'Yard OS' }],
        'config/entity_registry/list': () => ids.map((entity_id) => ({ entity_id, device_id: 'os' })),
        'config/entity_registry/list_for_display': () => ({ entity_categories: {}, entities: ids.map((ei) => ({ ei, di: 'os' })) }),
        'recorder/info': () => ({ migration_in_progress: false }),
        'frontend/get_translations': () => ({ resources: {} }),
        call_service: (m) => (calls.push([m.domain, m.service, m.service_data]), { context: { id: 'call' } }),
        'frontend/subscribe_user_data': (m) => event(m.id, { value: null }),
        'frontend/subscribe_system_data': (m) => event(m.id, { value: { default_panel: 'lovelace' } }),
        subscribe_entities: (m) => event((sub = m.id), { a: Object.fromEntries(entities.map((e) =>
            [e.entity_id, { s: e.state, a: e.attributes, lc: Date.now() / 1000 }])) }),
    }
    await page.routeWebSocket('ws://hass.test/api/websocket', (route) => {
        ;(ws = route).onMessage((raw) => {
            const m = JSON.parse(raw as string)
            if (m.type === 'auth') return send({ type: 'auth_ok', ha_version: VERSION })
            send({ id: m.id, type: 'result', success: true, result: results[m.type]?.(m) ?? (/\/(list|resources)$/.test(m.type) ? [] : null) })
        })
        send({ type: 'auth_required', ha_version: VERSION })
    })
    // Files of the frontend and card, and the page for every other path
    await page.route('http://hass.test/**', (r) => {
        const path = new URL(r.request().url()).pathname
        const file = path === '/local/opensprinkler-card.js' ? import.meta.dirname + '/../dist/opensprinkler-card.js' : FRONTEND + path
        r.fulfill({ path: file }).catch(() => r.fulfill(path.includes('.') ? { status: 404 } : { body: INDEX, contentType: 'text/html' }))
    })
    // The tokens the frontend saves after logging in
    await page.addInitScript(() => localStorage.hassTokens = JSON.stringify({ hassUrl: location.origin, clientId: location.origin + '/',
        access_token: 'mock', refresh_token: 'mock', expires: Date.now() + 1e9 }))
    await page.goto('http://hass.test/lovelace/0')
    const card = page.locator('opensprinkler-card')
    await card.locator('opensprinkler-generic-entity-row').first().waitFor()
    return {
        page, card,
        /** Sets an entity's state, merging `attributes` into its current ones, the way Home Assistant sends a change */
        setState: async (id: string, s: string, a = {}) => event(sub, { c: { [id]: { '+': { s, a, lu: Date.now() / 1000 } } } }),
        /** The services the card called, as [domain, service, data] (waiting a little for the first one) */
        serviceCalls: async () => (await until(() => calls.length > 0), calls),
    }
}

/** Runs in the page: text through shadow roots (which show the host's children in their slots) */
function textOf(n: any): string {
    if (n.nodeType === Node.TEXT_NODE) return n.textContent
    const children = n.shadowRoot ? [n.shadowRoot] : (n.assignedNodes?.() ?? n.childNodes)
    return [...children].map(textOf).join(' ')
}
export const deepText = async (loc: Locator) => (await loc.evaluate(textOf)).replace(/\s+/g, ' ').trim()

/** Waits up to 5 seconds for `done` (the card and frontend update asynchronously) */
async function until(done: () => boolean | Promise<boolean>) {
    for (let i = 0; i < 100 && !(await done()); i++) await new Promise((r) => setTimeout(r, 50))
}
/** Waits until the deep text of `loc` satisfies `pred` */
export const waitForText = async (loc: Locator, pred: (text: string) => boolean) =>
    (await until(async () => pred(await deepText(loc))), deepText(loc))

/** Text of each timer bar (running or waiting station) in the card */
export const barTexts = async (card: Locator) =>
    Promise.all((await card.locator('opensprinkler-timer-bar-entity-row').all()).map(deepText))
