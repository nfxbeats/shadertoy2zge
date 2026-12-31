const assert = require('node:assert/strict');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const api = require('../api.js');
const { converter } = require('./audio-input-conversion.test.js');
const { clock, twoBuffers, threeBuffers } = require('./visual-buffers.test.js');

const source = fs.readFileSync('tests/fixtures/list1000.glsl', 'utf8');
const templateXML = fs.readFileSync('templates/basic.zgeproj', 'utf8');

async function run() {
    assert.equal(api.apiVersion, '1.0.0');
    const fixtures = fs.readdirSync('tests/fixtures').filter(name => name.endsWith('.glsl'))
        .map(name => fs.readFileSync(`tests/fixtures/${name}`, 'utf8'));
    fixtures.push(clock, twoBuffers, threeBuffers,
        source.replace('// Author: NFX', '// Author: NFX\n// ZGETextOverlay: output=iChannel3'),
        source.replace('// Author: NFX', '// Author: NFX\n/* ZGEHelp: API help preservation. */'));
    let comparisons = 0;
    for (const template of api.templates) {
        for (const shader of fixtures) {
            const e = converter();
            e.get('inputCode').value = shader;
            e.get('templateSelect').value = `templates/${template}.zgeproj`;
            e.get('inputCode').listeners.input();
            await e.get('convertButton').listeners.click();
            const result = await api.convert({ source: shader, template,
                templateXML: fs.readFileSync(`templates/${template}.zgeproj`, 'utf8') });
            assert.ok(result.project.length);
            assert.equal(result.project, e.get('outputCode').value);
            assert.equal(result.filename, e.get('downloadButton').download);
            comparisons++;
        }
    }

    // Explicit selections use the same channel wiring as the existing dropdowns.
    const textured = source.replace('// Author: NFX', '// Author: NFX\n// iChannel0: ImageSrc')
        .replace('void mainImage', '// iChannel1 iChannel2 iChannel3\nvoid mainImage');
    const options = { source: textured, templateXML, channels: {
        iChannel0: 'feedback', iChannel1: { source: 'internal', size: 512 },
        iChannel2: 'audio_spectrum', iChannel3: 'audio_waveform',
    } };
    const before = JSON.stringify(options);
    const selected = await api.convert(options);
    assert.equal(JSON.stringify(options), before, 'caller options must not be mutated');
    assert.match(selected.project, /MaterialTexture Name="iChannel0" Texture="Bitmap1"/);
    assert.match(selected.project, /Bitmap Name="iChannel1" Width="512" Height="512"/);
    assert.match(selected.project, /VariableName="iChannel2" ValueArrayRef="SpecBandArray"/);
    assert.match(selected.project, /VariableName="iChannel3" ValueArrayRef="AudioArray"/);
    for (const template of api.templates) {
        const pcmSource = source.replace('// Author: NFX', '// Author: NFX\n// iChannel0: PCM');
        const pcm = await api.convert({ source: pcmSource, template, templateXML: fs.readFileSync(`templates/${template}.zgeproj`, 'utf8'), channels: { iChannel0: 'bitmap1' } });
        assert.match(pcm.project, /VariableName="iChannel0" ValueArrayRef="AudioArray"/);
        assert.doesNotMatch(pcm.project, /MaterialTexture Name="iChannel0" Texture="Bitmap1"/);
    }

    // Concurrent conversions must not share metadata, settings or diagnostics.
    const [first, second] = await Promise.all([
        api.convert({ source, templateXML }),
        api.convert({ source: source.replace('// Author: NFX', '// Author: Different author'), templateXML }),
    ]);
    assert.equal(first.author, 'NFX');
    assert.equal(second.author, 'Different author');
    assert.notEqual(first.messages, second.messages);
    const warned = await api.convert({ source: source.replace('float ZGESize = 0.5;', 'float ZGESize = 2.0;'), templateXML });
    assert.ok(warned.warnings.some(message => message.includes('clamped')));

    for (const bad of [undefined, null, [], {}, { source: '' }, { source: 42 },
        { source, template: 'missing' }, { source, channels: null },
        { source, channels: { iChannel4: 'none' } },
        { source, channels: { iChannel0: 'PCM' } },
        { source, channels: { iChannel0: { source: 'internal', size: 123 } } },
        { source, templateXML: '' }, { source, templateXML: '<ZApplication/>' }]) {
        await assert.rejects(api.convert({ templateXML, ...bad }));
    }
    await assert.rejects(api.convert({ source: source + '\n// iChannel0: InvalidSource', templateXML }), /source/i);
    await assert.rejects(api.convert({ source: source + '\n/* ZGEHelp: unclosed', templateXML }), /help/i);
    await assert.rejects(api.convert({ source: source.replace('float sizeCtrl =',
        'AudioBuffer99(0.5);\n    float sizeCtrl ='), templateXML }), /AudioBuffer99/);
    await assert.rejects(api.convert({ source: textured, templateXML,
        channels: { iChannel1: 'feedback', iChannel2: 'feedback' } }), /Only one iChannel/);

    const originalFetch = globalThis.fetch;
    try {
        const requested = [];
        globalThis.fetch = async url => {
            requested.push(String(url));
            return { ok: true, text: async () => templateXML };
        };
        await api.convert({ source, baseURL: 'https://example.test/converter', template: 'basic_120' });
        assert.equal(requested.pop(), 'https://example.test/converter/templates/basic_120.zgeproj');
        const esm = await import(pathToFileURL(require.resolve('../api.mjs')).href);
        assert.equal(esm.apiVersion, api.apiVersion);
        assert.equal((await esm.convert({ source, templateXML })).project, first.project);
        await assert.rejects(esm.convert(null), /options object/);
        await assert.rejects(esm.convert([]), /options object/);
        await esm.convert({ source, baseURL: undefined });
        assert.equal(requested.pop(), new URL('../templates/basic.zgeproj', pathToFileURL(__filename)).href);
        globalThis.fetch = async () => ({ ok: false, status: 404, statusText: 'Not Found' });
        await assert.rejects(api.convert({ source }), /404 Not Found/);
        globalThis.fetch = async () => { throw new Error('Network unavailable'); };
        await assert.rejects(api.convert({ source }), /Network unavailable/);
    } finally {
        globalThis.fetch = originalFetch;
    }
    console.log(`API tests passed (${comparisons} UI comparisons, channels, diagnostics, concurrency, imports and fetch failures)`);
}

run().catch(error => { console.error(error); process.exitCode = 1; });
