const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const TextOverlay = require('../text-overlay.js');
const { resolveIChannelMappings } = require('../ichannel-mapping.js');
const { converter } = require('./audio-input-conversion.test.js');

const source = fs.readFileSync('samples/structured-ticker.txt', 'utf8');
const config = TextOverlay.parseTextOverlay(source).options;
assert.equal(config.layout, 'atlas');
assert.equal(config.position, 'shader');
assert.equal(TextOverlay.parameterLabels(config).length, 6);
assert.doesNotMatch(TextOverlay.parameterLabels(config).join('\n'), /Text [XY]|Row width|Show guides|Horizontal align|Text value/);
const blocks = TextOverlay.buildTextOverlayXML(config, 0);
assert.doesNotMatch(JSON.stringify(blocks), /undefined/);

// Execute the emitted ZGE parser, translating syntax only. Do not maintain a
// second JS parser whose behavior could diverge from the shipped runtime.
const runtime = blocks.onLoaded.match(/string\[64\] TextAtlasCells;[\s\S]*?(?=\]\]><\/Source><\/ZLibrary>)/)[0]
    .replace(/string\[64\] TextAtlasCells;/, 'var TextAtlasCells=Array(64).fill("");')
    .replace(/int\[16\] TextAtlasCounts;/, 'var TextAtlasCounts=Array(16).fill(0);')
    .replace(/int\[64\] TextAtlasPaletteIds;/, 'var TextAtlasPaletteIds=Array(64).fill(0);')
    .replace(/\b(?:void|string|int)\s+(\w+)\(([^)]*)\)\s*\{/g, (_, name, args) => `function ${name}(${args.replace(/\b(?:string|int)\s+/g, '')}) {`)
    .replace(/\b(?:int|string)\s+(?=[A-Za-z_]\w*\s*[;=])/g, 'var ');
const context = vm.createContext({
    vector2: (X, Y) => ({ X, Y }), vector4: (X, Y, Z, W) => ({ X, Y, Z, W }),
    length: s => s.length, ord: s => s.charCodeAt(0),
    subStr(s, start, count) {
        assert.ok(start >= 0 && count > 0 && start + count <= s.length, 'all native substring reads stay in bounds');
        return s.slice(start, start + count);
    },
});
vm.runInContext(runtime, context);
const cases = [
    ['', []], [' \t\r\n ', []], ['A', [['A']]],
    [' A = $1,000 = +2% ~ B = 125 beats/min ', [['A', '$1,000', '+2%'], ['B', '125 beats/min']]],
    [' A == ~ = B ~ ', [['A', '', ''], ['', 'B'], ['']]],
    ['A=42=+3%=FOURTH', [['A', '42', '+3%', 'FOURTH']]],
    ['~', [[''], ['']]], ['A~', [['A'], ['']]],
    [Array.from({ length: 16 }, (_, i) => `${i}=value`).join('~'), Array.from({ length: 16 }, (_, i) => [String(i), 'value'])],
    ['日本語=€10/日', [['日本語', '€10/日']]],
    ['{1}Produced by={2}NFX Beats={4}Warbeats Music', [['Produced by', 'NFX Beats', 'Warbeats Music']], [[1, 2, 4]]],
    [' {3} Green = {1} = = {4}  ~ plain={2}Red', [['Green', '', '', ''], ['plain', 'Red']], [[3, 1, 0, 4], [0, 2]]],
    ['{0}zero={5}five={12}twelve={01}literal', [['{0}zero', '{5}five', '{12}twelve', '{01}literal']]],
    ['{1 }space={x}bad=x{1}later={2}{3}once', [['{1 }space', '{x}bad', 'x{1}later', '{3}once']], [[0, 0, 0, 2]]],
    ['{={1={ 1}=}', [['{', '{1', '{ 1}', '}']]],
    [Array.from({ length: 16 }, (_, e) => Array.from({ length: 4 }, (_, f) => {
        const p = (e * 4 + f) % 5;
        return (p ? `{${p}}` : '') + `E${e}F${f}`;
    }).join('=')).join('~'), Array.from({ length: 16 }, (_, e) => Array.from({ length: 4 }, (_, f) => `E${e}F${f}`)),
    Array.from({ length: 16 }, (_, e) => Array.from({ length: 4 }, (_, f) => (e * 4 + f) % 5))],
];
for (const [input, entries, palettes = []] of cases) {
    context.textAtlasParse(input);
    assert.equal(context.TextAtlasInfo.X, entries.length, input);
    assert.equal(context.TextAtlasInfo.Y, 0);
    for (let e = 0; e < 16; e++) {
        assert.equal(context.TextAtlasCounts[e], entries[e]?.length || 0);
        assert.equal(context[`TextAtlasCounts${Math.floor(e / 4)}`][['X', 'Y', 'Z', 'W'][e % 4]], entries[e]?.length || 0);
        let packed = 0;
        for (let f = 0; f < 4; f++) {
            assert.equal(context.TextAtlasCells[e * 4 + f], entries[e]?.[f] || '');
            const palette = palettes[e]?.[f] || 0;
            assert.equal(context.TextAtlasPaletteIds[e * 4 + f], palette);
            packed += palette * 8 ** f;
        }
        assert.equal(context[`TextAtlasPalette${Math.floor(e / 4)}`][['X', 'Y', 'Z', 'W'][e % 4]], packed);
    }
    const info = context.TextAtlasInfo;
    context.textAtlasParse(input);
    assert.equal(context.TextAtlasInfo, info, 'unchanged text uses cached parse');
}
for (const invalid of ['A=B=C=D=E', Array(17).fill('A').join('~')]) {
    context.textAtlasParse(invalid);
    assert.equal(context.TextAtlasInfo.X, 0);
    assert.equal(context.TextAtlasInfo.Y, 1, 'oversized input reports an error instead of silently truncating');
}
context.textAtlasParse('RECOVERED=123');
assert.equal(context.TextAtlasInfo.X, 1);
assert.equal(context.TextAtlasInfo.Y, 0);
assert.ok(context.TextAtlasPaletteIds.every(value => value === 0), 'palette state resets on untagged replacement');

for (const options of ['entries="~" fields="~"', 'entries=""', 'fields="two"', 'value=timer', 'output=overlay', 'overlay=true', 'layout=typo']) {
    const result = resolveIChannelMappings(`// ZGETextOverlay: layout=atlas ${options}`, TextOverlay);
    assert.ok(result.errors.length > 0, options);
}

// Model glyph bearings and font-size quantization, not an assumed advance.
// Measurement and drawing must use exactly the same font/alignment/transform.
let scissor, fontSize, measured, draws = [], saved = false, alignment;
let metrics = { width: 0.6, left: -0.15, top: 0.12, height: 1.1 };
Object.assign(context, {
    Parameters: TextOverlay.parameterDefaults(config), TextOverlayContext: {}, TextOverlayFontId: 0,
    App: { ViewportRatio: 2 },
    TextOverlayColor: { R: 1, G: 1, B: 1 }, NVG_ALIGN_LEFT: 1, NVG_ALIGN_TOP: 8,
    nvg_SetContext() {}, nvg_SetViewport() {}, nvg_BeginFrame() {}, nvg_EndFrame() {},
    nvg_FontFaceId() { assert.ok(saved); }, nvg_TextAlign(value) { alignment = value; }, nvg_FillColor() {},
    nvg_FontSize(value) { fontSize = value; },
    nvg_Save() { assert.equal(saved, false); saved = true; }, nvg_Restore() { saved = false; },
    nvg_ResetTransform() { assert.ok(saved); }, nvg_ResetScissor() { scissor = null; },
    nvg_Scissor(...rect) { scissor = rect; },
    nvg_TextBounds(x, y, text, end, bounds) {
        assert.equal(alignment, 9);
        const size = Math.floor(fontSize * 20) / 20;
        measured = { X: size * metrics.left, Y: size * metrics.top,
            Z: size * (metrics.left + text.length * metrics.width), W: size * (metrics.top + metrics.height) };
        Object.assign(bounds, measured);
    },
    nvg_Translate() { assert.fail('atlas fitting must not change the transform after measurement'); },
    nvg_Scale() { assert.fail('atlas fitting must use the final font metrics, not scale old ones'); },
    nvg_Text(x, y, text) {
        assert.ok(saved && scissor);
        const center = [scissor[0] + 254, scissor[1] + 30];
        assert.ok(x + measured.X >= scissor[0] && x + measured.Z <= scissor[0] + scissor[2], 'full glyph width fits before clipping');
        assert.ok(y + measured.Y >= scissor[1] && y + measured.W <= scissor[1] + scissor[3], 'full glyph height fits before clipping');
        assert.ok(Math.abs(x + (measured.X + measured.Z) / 2 - center[0]) < 1e-8);
        assert.ok(Math.abs(y + (measured.Y + measured.W) / 2 - center[1]) < 1e-8);
        draws.push({ text, center, fontSize });
    },
});
const draw = blocks.targetRenderChild.match(/<!\[CDATA\[([\s\S]*?)\]\]>/)[1]
    .replace(/@SetRenderTarget[^;]*;/g, '')
    .replace(/\b(?:int|float|string|vec4)\s+(?=[A-Za-z_]\w*\s*[;=])/g, 'var ')
    .replace('(entry/4)', 'Math.floor(entry/4)')
    .replaceAll(',bounds.X)', ',bounds)');
context.textAtlasParse('{1}Produced by={2}NFX Beats={4}Warbeats Music={3}');
vm.runInContext(draw, context);
assert.deepEqual(draws.map(d => d.text), ['Produced by', 'NFX Beats', 'Warbeats Music'], 'tags never reach measurement/drawing; tagged blanks stay blank');
draws = [];
context.textAtlasParse('A= ~ VERY LONG=42=+1%');
vm.runInContext(draw, context);
assert.equal(context.App.ViewportRatio, 2, 'host aspect setting is restored after atlas rendering');
assert.deepEqual(draws.map(d => [d.text, ...d.center]), [['A', 256, 32], ['VERY LONG', 768, 32], ['42', 768, 96], ['+1%', 768, 160]]);
for (const count of [1, 3, 4, 5, 16]) {
    for (const size of [0, .1, .22, .5, 1]) {
        for (const font of [{ width: .6, left: -.15, top: .12, height: 1.1 }, { width: 1.2, left: -.35, top: -.3, height: 1.5 }]) {
            metrics = font;
            context.Parameters[2] = size;
            context.textAtlasParse(Array.from({ length: count }, (_, e) => `Produced by=NFX Beats ${e + 1}=Warbeats Music=`).join('~'));
            draws = [];
            vm.runInContext(draw, context);
            assert.equal(draws.length, size === 0 ? 0 : count * 3, 'trailing empty fields never draw or reuse old glyphs');
        }
    }
}
context.Parameters[2] = .22;
context.textAtlasParse('Warbeats Music'.repeat(20) + '=ƒÁgj / 日本語!=');
draws = [];
vm.runInContext(draw, context);
assert.equal(draws.length, 2);
assert.ok(draws[0].fontSize < .22 * .22 * 1024, 'long fields fit by reducing the font');
context.textAtlasParse('short==');
draws = [];
vm.runInContext(draw, context);
assert.equal(draws.length, 1);

async function convert(template = 'basic_120', code = source) {
    const e = converter();
    e.get('templateSelect').value = `templates/${template}.zgeproj`;
    e.get('inputCode').value = code;
    e.get('inputCode').listeners.input();
    await e.get('convertButton').listeners.click();
    return { xml: e.get('outputCode').value, messages: e.get('notification').children.map(c => c.textContent).join('\n') };
}
async function run() {
    const paletteFallback = 'float TextFieldPalette(float entry, float field) { return 0.0; }';
    const paletteSource = source.replace('void mainImage', paletteFallback + '\nvoid mainImage');
    for (const template of ['basic', 'basic_120', 'basic_130']) {
        const { xml, messages } = await convert(template);
        assert.ok(xml.length, messages);
        assert.match(xml, /CustomWidth="2048" CustomHeight="1024"/);
        assert.match(xml, /VariableName="textAtlasInfo" VariableRef="TextAtlasInfo"/);
        assert.match(xml, /VariableName="textAtlasCounts3" VariableRef="TextAtlasCounts3"/);
        assert.match(xml, /texture2D\(iChannel3,/);
        assert.doesNotMatch(xml, /TextOverlayPacking|Parameters\[undefined\]/);
        assert.ok(xml.indexOf('Render text overlay target') < xml.indexOf('<UseMaterial Material="mCanvas"'));
        assert.doesNotMatch(xml, /VariableName="textAtlasPalette/);
        const tagged = await convert(template, paletteSource);
        assert.ok(tagged.xml, tagged.messages);
        assert.match(tagged.xml, /VariableName="textAtlasPalette3" VariableRef="TextAtlasPalette3"/);
        assert.match(tagged.xml, /paletteCode\/divisor/);
    }
    const moved = await convert('basic_120', source.replaceAll('iChannel3', 'iChannel1'));
    assert.match(moved.xml, /texture2D\(iChannel1,/);
    const missing = await convert('basic_120', source.replace('float TextEntryCount()', 'float MissingCount()'));
    assert.match(missing.messages, /TextEntryCount/);
    const invalid = await convert('basic_120', source.replace('fields="="', 'fields="~"'));
    assert.equal(invalid.xml, '');
    assert.match(invalid.messages, /different single printable ASCII delimiters/);
    const malformedPalette = await convert('basic_120', paletteSource.replace('float entry, float field) { return 0.0;', 'float item, float field) { return 0.0;'));
    assert.equal(malformedPalette.xml, '');
    assert.match(malformedPalette.messages, /TextFieldPalette/);
    console.log('text atlas tests passed');
}
module.exports = { convert };
if (require.main === module) run().catch(error => { console.error(error); process.exitCode = 1; });
