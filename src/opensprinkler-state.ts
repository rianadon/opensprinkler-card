import { html } from "lit";
import { EntityConfig, HomeAssistant } from "custom-card-helpers";
import { osName } from "./helpers";

export class OpensprinklerState extends HTMLElement {
  private element?: any;

  private _config?: EntityConfig;
  private _hass?: HomeAssistant;

  // Runs again whenever the card is moved in the DOM, possibly while an earlier call is still awaiting. Create
  // the row only once and keep it (it is detached along with this element, so there's nothing to remove).
  async connectedCallback() {
    if (this.element) return;
    const helpers = await (window as any).loadCardHelpers();
    if (this.element) return;
    this.element = helpers.createRowElement(this._config);

    this.element.hass = this._hass;
    this.appendChild(this.element);
  }

  set hass(hass: HomeAssistant) {
    this._hass = hass;
    if (this.element) this.element.hass = hass;
  }

  set config(config: EntityConfig) {
    this._config = config;
    // the row may not be upgraded yet (it is lazy-loaded); it was created with this config anyway
    if (this.element?.setConfig) this.element.setConfig(config);
  }
}

window.customElements.define('opensprinkler-state', OpensprinklerState);

export function renderState(entity: string|EntityConfig, hass: HomeAssistant, moreInfo?: any) {
  let config: EntityConfig;

  if (!entity) return html`<hui-warning>Entity not found</hui-warning>`;

  if (typeof entity === 'string') {
    const state = hass.states[entity];
    if (!state) return html`<hui-warning>Entity ${entity} not found</hui-warning>`;
    // Other entities get Home Assistant's default name rather than their `name` attribute
    config = { entity, name: state.attributes.opensprinkler_type ? osName(state) : undefined };
  } else {
    config = entity;
  }

  return html`<opensprinkler-state .config=${config} .hass=${hass} @hass-more-info=${moreInfo}></opensprinkler-state>`;
}
