import { EntityConfig } from 'custom-card-helpers';
import { EntityName, TimerBarConfig } from 'lovelace-timer-bar-card/src/types';

export declare type HassEntity = {
  entity_id: string;
  state: string;
  last_changed: string;
  last_updated: string;
  context: {
    id: string;
    user_id: string | null;
  };
  attributes: {
    [key: string]: any;
  };
};

/** An `extra_entities` item given as an object, with its own name and icon */
export type ExtraEntityConfig = { entity: string; name?: EntityName; icon?: string };

export type LineHeight = 'small' | 'medium' | 'normal';

export type IconSet = {
  active?: string;
  active_disabled?: string;
  idle?: string;
  idle_disabled?: string;
}

// TODO Add your configuration elements here for type-checking
export interface OpensprinklerCardConfig {
  type: string;
  name?: EntityName;
  icon?: string;
  device?: string;
  bars?: TimerBarConfig;
  extra_entities?: (string | ExtraEntityConfig)[];
  input_number?: EntityConfig;
  hide_dots?: boolean;
  hide_disabled?: boolean;
  state_color?: boolean;
  card_line_height?: LineHeight;
  timer_line_height?: LineHeight;
  popup_line_height?: LineHeight;
  icons: {
    run_once?: string;
    station: IconSet;
    program: IconSet;
  }
}
