import { HassEntity, LineHeight } from "./types";

export type EntitiesFunc = (predicate: (entity: HassEntity) => boolean) => HassEntity[];

const MANUAL_ID = 99;
const RUN_ONCE_ID = 254;

const WAITING_STATES = ['waiting'];
const ACTIVE_STATES = ['program', 'once_program', 'manual', 'on'];
const STOPPABLE_STATES = [...ACTIVE_STATES, ...WAITING_STATES]

export const isStation    = (entity: HassEntity) =>
    entity.attributes.opensprinkler_type === 'station' &&
    entity.entity_id.startsWith('sensor.');
export const isProgram    = (entity: HassEntity) =>
    entity.attributes.opensprinkler_type === 'program' &&
    entity.entity_id.startsWith('binary_sensor.')
export const isController = (entity: HassEntity) =>
    entity.attributes.opensprinkler_type === 'controller' &&
    entity.entity_id.startsWith('switch.');

export const isRunOnce = (entity: HassEntity) => entity.entity_id === 'run_once';
export const isState = (entity: HassEntity) => !entity.attributes?.opensprinkler_type;
export const isStationProgEnable = (entity: HassEntity) =>
    entity.entity_id.startsWith('switch.');
export const isPlayPausable = (entity: HassEntity) =>
    isStation(entity) || isProgram(entity) || isRunOnce(entity)
export const isRainDelayActiveSensor = (entity: HassEntity) =>
    entity.entity_id.startsWith('binary_sensor.') &&
    entity.entity_id.endsWith('rain_delay_active')
export const isRainDelayStopTime = (entity: HassEntity) =>
    entity.entity_id.startsWith('sensor.') &&
    entity.entity_id.endsWith('rain_delay_stop_time')

export function hasRunOnce(entities: EntitiesFunc) {
    return entities(isStation).some(e => e.attributes.running_program_id === RUN_ONCE_ID);
}
export function hasManual(entities: EntitiesFunc) {
    return entities(isStation).some(e => e.attributes.running_program_id === MANUAL_ID);
}
export function hasRainDelayActive(entities: EntitiesFunc) {
    return entities(isRainDelayActiveSensor).some(e => e.state === 'on');
}

export const stateWaiting   = (entity: HassEntity) => WAITING_STATES.includes(entity.state);
export const stateStoppable = (entity: HassEntity) => STOPPABLE_STATES.includes(entity.state);
export const stateActivated = (entity: HassEntity) => ACTIVE_STATES.includes(entity.state)

export function osName(entity: HassEntity){
    return entity.attributes.name || entity.attributes.friendly_name
        .replace(/ Station Status$/, '').replace(/ Program Running$/, '').replace(/^OpenSprinkler /, '');
}

/** Idle stations whose output is open are running only because another station's bundle holds them on */
export const isBundleOnlyActive = (entity: HassEntity, entities: EntitiesFunc) =>
    isStation(entity) && entity.state === 'idle' && !entity.attributes.is_master && entity.attributes.index != null &&
    entities(s => s.attributes.opensprinkler_type === 'station' && s.entity_id.startsWith('binary_sensor.'))
        .some(s => s.attributes.index == entity.attributes.index && s.state === 'on');

export function isEnabled(entity: HassEntity, func: EntitiesFunc, defaultEnabled = false) {
    return (func(isStationProgEnable).find(e => (
      e.attributes.index == entity.attributes.index &&
      e.attributes.opensprinkler_type == entity.attributes.opensprinkler_type
    ))?.state ?? (defaultEnabled && 'on')) === 'on';
}

export function lineHeight(size: LineHeight | undefined) {
    if (size === 'small') return '32px';
    if (size === 'medium') return '36px';
    return undefined
}
