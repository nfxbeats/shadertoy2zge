// Browser entry point: dependencies and templates resolve beside this module,
// including when it is imported from another origin on GitHub Pages.
import './pako.min.js';
import './audio-analysis.js';
import './text-overlay.js';
import './ichannel-mapping.js';
import './visual-buffers.js';
import './tempo.js';
import './midi-input.js';
import './effect-help.js';
import * as engine from './api.js';

const api = engine.default || globalThis.Shadertoy2ZGE;
export const apiVersion = api.apiVersion;
export const templates = api.templates;
export const channelSources = api.channelSources;

export function convert(options) {
    if (!options || typeof options !== 'object' || Array.isArray(options)) {
        return api.convert(options);
    }
    return api.convert({ ...options,
        baseURL: options.baseURL === undefined ? new URL('./', import.meta.url).href : options.baseURL,
    });
}
