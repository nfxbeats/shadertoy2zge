# JavaScript conversion API

The existing converter pages and this API use the same engine in `api.js`.
The API converts ShaderToy source to a `.zgeproj` XML string without creating
page controls or triggering downloads. Conversion runs in the caller's browser.
GitHub Pages can serve all required files; no API server, key, build step or npm
install is required.

## Quick start: another web app

Import `api.mjs` from the converter's deployed GitHub Pages site. It loads the
helper modules automatically and resolves templates relative to its own URL,
so the calling app can be hosted somewhere else.

```html
<button id="exportZGE">Export ZGE</button>
<script type="module">
  import { convert } from 'https://nfxbeats.github.io/shadertoy2zge/api.mjs';

  // Replace this accessor with your app's shader editor or project state.
  document.querySelector('#exportZGE').addEventListener('click', async () => {
    try {
      const result = await convert({
        source: getCurrentShaderSource(),
        template: 'basic_120',
        channels: { iChannel0: 'bitmap1', iChannel2: 'audio_spectrum' },
      });

      console.log(result.warnings);
      const url = URL.createObjectURL(new Blob([result.project], {
        type: 'application/xml;charset=utf-8',
      }));
      const link = document.createElement('a');
      link.href = url;
      link.download = result.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      console.error('ZGE export failed:', error.message);
      // Show error.message in your app. No successful project was returned.
    }
  });
</script>
```

The URL above becomes available after these files are published to the site's
GitHub Pages deployment. For local development, serve the repository through an
HTTP server and import its `api.mjs` URL. Opening files through `file://` does not
provide a working browser module/template loading setup. The server must serve
`.mjs` as JavaScript, such as `text/javascript`; some Windows MIME configurations
serve it as `text/plain`, which browsers reject. To start a local server with the
correct MIME type, run this command from the repository:

```sh
python -c "import http.server; http.server.SimpleHTTPRequestHandler.extensions_map['.mjs']='text/javascript'; http.server.test(HandlerClass=http.server.SimpleHTTPRequestHandler, port=8000)"
```

Then open `http://localhost:8000/`. A separate local app can import
`http://localhost:8000/api.mjs` only if that server permits cross-origin module
requests; Python's default server does not add those CORS headers. Serving both
under the same origin avoids that issue.

Cross-origin imports require the hosting server to allow CORS for the entry
module, its dependency scripts, and templates. GitHub Pages normally supplies
the necessary headers. Your app's Content Security Policy must also allow the
converter origin for scripts and template fetches. This is a JavaScript module
API; there is no HTTP conversion endpoint to call with `POST`.

## `convert(options)`

Returns a Promise. Each call has independent conversion state, so concurrent
calls are supported. It does not read or modify your app's DOM, local storage,
shader source or options object. The browser loader registers the existing
helper libraries and `Shadertoy2ZGE` on `globalThis`; the conversion itself does
not need a page or WebGL context.

| Option | Required | Meaning |
| --- | --- | --- |
| `source` | Yes | Non-empty string containing the complete ShaderToy GLSL source and converter metadata. |
| `template` | No | `basic` (default), `basic_120`, or `basic_130`. These correspond to the existing UI's Basic, Basic GLSL 120 and Basic GLSL 130 choices. |
| `channels` | No | Object keyed by `iChannel0` through `iChannel3`. Each value is a source string or `{ source, size }`. Unspecified channels default to `none`. |
| `baseURL` | No | Converter directory URL used to fetch `templates/<template>.zgeproj`. `api.mjs` defaults this to its own directory. With classic `api.js`, it defaults to `./`, relative to the calling page. A trailing slash is optional. |
| `templateXML` | No | Template XML string. Skips template fetching; useful for cached/offline templates and Node.js. Must contain the converter's ShaderToy start/end markers. Use a shipped template, retaining its structure. |

Do not include `templates/` or `.zgeproj` in the `template` value. When supplying
`templateXML`, select the matching `template` name for clarity; the supplied XML
determines the actual output template. CRLF template line endings are normalized
to LF. Templates are fetched per conversion; cache their text in the caller and
pass `templateXML` when repeated requests should avoid network access.

### Channel sources

| Source value | Existing UI choice | Behavior |
| --- | --- | --- |
| `none` | None | No binding. |
| `bitmap1` | Image Src | Host layer image source. |
| `feedback` | Feedback | Host feedback input; at most one channel. |
| `audio_spectrum` | Audio Spectrum (FFT) | Host `SpecBandArray`. |
| `audio_waveform` | AudioArray (Waveform / PCM) | Host signed, interleaved stereo `AudioArray`. |
| `internal` | Internal | Generated square bitmap; `size` is 256 (default), 512 or 1024. |
| `text_overlay` | Text Render | Reserved for a matching `ZGETextOverlay` directive; use that directive to configure text generation. |

For example, a channel option can be
`iChannel1: { source: 'internal', size: 1024 }`. Source strings must use the exact
values above. A supplied `size` must be a supported numeric size.

Channel comments recognized by the existing converter, such as
`// iChannel0: ImageSrc` and `// iChannel2: FFT`, override the corresponding
`channels` setting. A text overlay reserves its output channel in the same way
as the UI. Invalid or conflicting directives reject conversion. Channels absent
from the source and without a recognized assignment are ignored, just as their
configuration rows are hidden in the existing UI. Visual-buffer containers use
their pass-local input configuration instead of these channel options.

FFT and waveform sources remain separate. Selecting PCM does not adapt a
ShaderToy two-row audio texture, decode waveform values, mix/resample stereo,
or redirect the recognized FFT helpers. Make the target-specific helper and
channel adaptations described in [AUDIO.md](AUDIO.md) before exporting mixed
audio shaders. `// iChannelN: PCM` (preferred) and `// iChannelN: Waveform` now
select and lock `audio_waveform`, overriding a conflicting channels option just
like FFT mappings. The API option itself remains `audio_waveform`; it does not
accept comment aliases as option values.

### Result

```js
{
  project: '...complete ZGameEditor project XML...',
  filename: 'Shader title.zgeproj',
  title: 'Shader title',
  author: 'NFX',
  comment: 'Optional shader comment',
  warnings: [],
  messages: [{ type: 'info', message: '...' }]
}
```

`title`, `author`, and `comment` come from the same header extraction as the UI.
When absent, their existing defaults are `ZGEshader`, `Shader author`, and an
empty string. `filename` is the title plus `.zgeproj`, matching the existing
download naming behavior. If saving outside a browser download, handle any
filesystem-specific filename restrictions in the caller.

`messages` contains informational and warning diagnostics. `warnings` is the
subset of warning message strings. Strings retain existing display prefixes
such as `Warning:` or `Info:`; use `type` to classify them. No success toast is
included in the API result. The existing pages add their own completion notice.

This API preserves the converter's current parameter extraction, boolean
handling, `@list` and `@list1000` encoding, header metadata, audio buffers,
tempo, MIDI, text, effect help, and supported visual-container conversion.
It does not add shader controls, alter your prompt, or apply new audio analysis.

### Errors and validation limits

The Promise rejects with an `Error` (or `TypeError` for invalid argument shapes)
on invalid options, unsupported templates, invalid channel configuration,
converter-detected metadata errors, template fetch failures, and conversion
failures. Catch the rejection and display `error.message`. No partial result
or diagnostics object is returned on failure; never treat a rejected call as a
successful export.

Conversion performs the existing converter's checks. It does **not** compile
GLSL, render a preview, validate every rule in your AI system prompt, or verify
execution inside ZGameEditor/FL Studio. A returned project still needs the same
target testing as an export from the existing page. Your AI app should run its
own prompt validation and WebGL compilation before requesting export.

## Other entry points

### Existing classic scripts

Both converter pages already load the dependencies and `api.js` before
`script.js`. On those pages the same API is available as:

```js
const result = await Shadertoy2ZGE.convert({ source: shaderSource });
```

For another page using classic scripts, load these in order from the converter
directory: `pako.min.js`, `audio-analysis.js`, `text-overlay.js`,
`ichannel-mapping.js`, `visual-buffers.js`, `tempo.js`, `midi-input.js`,
`effect-help.js`, and `api.js`. Then call `Shadertoy2ZGE.convert` with an explicit
`baseURL` pointing to that directory. Do not load `script.js` in the new app:
that file initializes the existing converter interface. `api.mjs` is the simpler
entry point for new browser apps.

### Node.js

The engine also supports CommonJS without a DOM. Supply a local template to
avoid browser-relative fetches:

```js
const fs = require('node:fs');
const { convert } = require('./api.js');

async function exportProject() {
  const result = await convert({
    source: fs.readFileSync('shader.glsl', 'utf8'),
    template: 'basic_120',
    templateXML: fs.readFileSync('templates/basic_120.zgeproj', 'utf8'),
  });
  fs.writeFileSync(result.filename, result.project);
}
exportProject().catch(console.error);
```

Node can also import `api.mjs`. Its default template URL is then a `file:` URL,
which Node's `fetch` does not load; supply `templateXML` or an HTTP(S) `baseURL`.

## API version and deployment

The exports `apiVersion`, `templates`, and `channelSources` describe this API.
`apiVersion` is currently `1.0.0`, separate from the converter's release version.
Compatible converter fixes can be deployed without changing the API contract.
An app importing the live GitHub Pages URL receives deployed code updates on
subsequent loads, subject to browser caching. For reproducible releases, host a
complete versioned copy of the module, its dependencies, and templates together;
pinning only `api.mjs` does not pin its relative dependencies. Retain the
repository's [license](LICENSE) when redistributing.

Deploy `api.mjs`, `api.js`, all dependency scripts listed above, and `templates/`
together. The current and classic converter pages continue using that same
engine. No publishing, server configuration or deployment is performed by
calling `convert()`.

## Checks

Run `node tests/api.test.js` from the repository root for API/UI parity,
all templates, channel options, diagnostics, concurrent requests, module
loading and failure handling. The existing JavaScript conversion tests continue
to exercise the current page's button handler through the shared engine.
