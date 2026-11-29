import { mdiPlay, mdiStop } from "@mdi/js";
import { LitElement, css, html, TemplateResult, PropertyValues } from 'lit';
import { customElement, state, property } from "lit/decorators.js";
import { HomeAssistant } from 'custom-card-helpers';

import { localize } from 'lovelace-timer-bar-card/src/timer-bar-entity-row';

import {
  EntitiesFunc, isBundleOnlyActive, isController, isEnabled, isProgram, isRunOnce, isStation,
  osName, stateActivated, stateStoppable } from './helpers';
import { HassEntity, IconSet, OpensprinklerCardConfig } from './types';

@customElement('opensprinkler-control')
export class OpensprinklerControl extends LitElement {

  @property({ attribute: false }) public hass!: HomeAssistant;
  @property({ attribute: false }) public entities!: EntitiesFunc;
  @property() public controller!: string;
  @property() public entity!: HassEntity;
  @property() public config!: OpensprinklerCardConfig;
  /** Name and icon from the entity's `extra_entities` item, if it gives them */
  @property() public name?: string;
  @property() public icon?: string;

  @state() private _loading = false;
  @state() private _stopping = false;

  protected updated(changedProps: PropertyValues) {
    super.updated(changedProps);
    if (changedProps.has("hass")) {
      this._loading = false;
      // Only mark a stop operation as complete when all stations have turned off
      if (this.entities(isStation).every(s => s.state === 'idle'))
        this._stopping = false;
    }
  }

  protected render(): TemplateResult | void {
    if (!this.entity) return html`<hui-warning>Entity not found</hui-warning>`;

    const loading = this._loading || this._stopping;
    const enabled = this._enabled();
    if (typeof enabled === 'undefined') return html`<hui-warning>Enable switch for entity not found</hui-warning>`;

    const config = {
      entity: this.entity.entity_id, name: this.name ?? osName(this.entity),
      icon: this.icon ?? this._icon(enabled),
      hide_dots: this.config.hide_dots,
      active: this.config.state_color && this._on(),
    };

    return html`<opensprinkler-generic-entity-row .config=${config} .hass=${this.hass} .stateObj=${this.entity}>
      ${this._state(enabled)}
      ${this.entity.attributes.is_master ? '' : loading ? html`<mwc-circular-progress indeterminate density="-4"></mwc-circular-progress>`
      : html`<mwc-icon-button label="Run station" class="button" @click=${() => this._toggleEntity(this.entity)} .disabled=${!enabled && !isProgram(this.entity)}>
        <ha-svg-icon .path=${this._toggleIcon()}></ha-svg-icon>
      </mwc-icon-button>`}
    </opensprinkler-generic-entity-row>`;
  }

  private _state(enabled: boolean) {
    if (isRunOnce(this.entity)) return 'Running';
    if (isStation(this.entity)) {
      if (isBundleOnlyActive(this.entity, this.entities)) return 'Bundled';
      if (this.entity.state === 'idle' && !enabled) return 'Disabled';
      if (this.entity.state === 'once_program') return 'Once Program';
      if (this.entity.state === 'master_engaged') return 'Master Engaged';
      return localize(this.hass, this.entity.state, this.entity);
    }
    if (isProgram(this.entity)) {
      const status = this.entity.state;
      if (status === 'off' && !enabled) return 'Disabled';
      return status === 'on' ? 'Running' : 'Off';
    }
    return;
  }

  private _icon(enabled: boolean) {
    if (isRunOnce(this.entity)) return this.config.icons.run_once;
    if (isStation(this.entity)) return this._iconFromSet(this._on(), enabled, this.config.icons.station);
    if (isProgram(this.entity)) return this._iconFromSet(this._on(), enabled, this.config.icons.program);
    return;
  }

  /** Whether the station or program is running (waiting stations are not) */
  private _on() {
    if (isRunOnce(this.entity)) return true;
    if (isStation(this.entity)) return stateActivated(this.entity) || isBundleOnlyActive(this.entity, this.entities);
    return isProgram(this.entity) && this.entity.state === 'on';
  }

  private _iconFromSet(on: boolean, enabled: boolean, icons: IconSet) {
    if (on && enabled) return icons.active;
    if (!on && enabled) return icons.idle;
    if (on && !enabled) return icons.active_disabled;
    if (!on && !enabled) return icons.idle_disabled;
    return;
  }

  private _toggleIcon() {
    return stateStoppable(this.entity) ? mdiStop : mdiPlay;
  }

  private _enabled(): boolean | undefined {
    if (isRunOnce(this.entity)) return true;
    return isEnabled(this.entity, this.entities);
  }

  private _toggleEntity(entity: HassEntity) {
    const service = stateStoppable(entity) ? 'stop' : 'run';
    let entity_id = entity.entity_id;

    const isStoppingProgram = service === 'stop' && isProgram(entity);

    if (entity_id === 'run_once' || isStoppingProgram) {
      this._stopping = true;
      entity_id = this.entities(isController)[0].entity_id;
    } else {
      this._loading = true;
    }

    if (service === 'run' && isStation(entity))
      this.hass.callService('opensprinkler', service, { entity_id, run_seconds: this._runtime() });
    else
      this.hass.callService('opensprinkler', service, { entity_id });
  }

  private _runtime() {
    if (!this.config.input_number?.entity) return undefined;
    const entity = this.hass.states[this.config.input_number.entity];
    if (!entity) return;

    return Number(entity.state) * 60;
  }

  static get styles() {
    return css`
      opensprinkler-generic-entity-row { height: var(--opensprinkler-line-height); }

      .button {
        color: var(--secondary-text-color);
        --mdc-icon-button-size: 40px;
        margin-inline-end: -8px;
        margin-inline-start: 4px;
      }

      mwc-circular-progress {
        margin-inline-start: 8px;
        margin-inline-end: -4px;
      }
    `;
  }
}
