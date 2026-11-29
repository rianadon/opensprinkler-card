import { execFileSync } from 'child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs'

// Home Assistant's built frontend, from its PyPI release, cached in node_modules
const VERSION = '20261125.1', CACHE = import.meta.dirname + '/../node_modules/.cache'
export const FRONTEND = `${CACHE}/hass-frontend-${VERSION}`
if (!existsSync(FRONTEND)) {
    const { urls } = await (await fetch(`https://pypi.org/pypi/home-assistant-frontend/${VERSION}/json`)).json()
    const tmp = mkdtempSync((mkdirSync(CACHE, { recursive: true }), FRONTEND + '-'))
    const wheel = await fetch(urls.find((u: any) => u.filename.endsWith('.whl')).url)
    writeFileSync(tmp + '/fe.whl', Buffer.from(await wheel.arrayBuffer()))
    const parts = ['index.html', 'frontend_latest/*', 'static/*'].map((p) => 'hass_frontend/' + p)
    execFileSync('unzip', ['-q', tmp + '/fe.whl', ...parts, '-x', '*.gz', '*.br', '*.map', '-d', tmp])
    try { renameSync(tmp + '/hass_frontend', FRONTEND) } catch {} // the other test file was first
    rmSync(tmp, { recursive: true })
}
// Home Assistant fills in this template; the card loads the way an extra_module_url would
export const INDEX = readFileSync(FRONTEND + '/index.html', 'utf-8').replace('{{ theme_color }}', '#03a9f4')
    .replace(/{%- for extra_module[^]*?endfor -%}/, 'import("/local/opensprinkler-card.js");')
    .replace(/{%- for[^]*?endfor -%}/g, '')
