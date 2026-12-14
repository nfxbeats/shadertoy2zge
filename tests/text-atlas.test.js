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
    .replace(/\b(?:void|string)\s+(\w+)\(([^)]*)\)\s*\{/g, (_, name, args) => `function ${name}(${args.replace(/\bstring\s+/g, '')}) {`)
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
];
for (const [input, entries] of cases) {
    context.textAtlasParse(input);
    assert.equal(context.TextAtlasInfo.X, entries.length, input);
    assert.equal(context.TextAtlasInfo.Y, 0);
    for (let e = 0; e < 16; e++) {
        assert.equal(context.TextAtlasCounts[e], entries[e]?.length || 0);
        assert.equal(context[`TextAtlasCounts${Math.floor(e / 4)}`][['X', 'Y', 'Z', 'W'][e % 4]], entries[e]?.length || 0);
        for (let f = 0; f < 4; f++) assert.equal(context.TextAtlasCells[e * 4 + f], entries[e]?.[f] || '');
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

for (const options of ['entries="~" fields="~"', 'entries=""', 'fields="two"', 'value=timer', 'output=overlay', 'overlay=true', 'layout=typo']) {
    const result = resolveIChannelMappings(`// ZGETextOverlay: layout=atlas ${options}`, TextOverlay);
    assert.ok(result.errors.length > 0, options);
}

// Render the emitted draw code against a NanoVG recorder. This checks cell
// placement, bounds fitting and transform isolation for long/empty fields.
context.textAtlasParse('A= ~ VERY LONG=42=+1%');
let scissor, translation, scaling, draws = [];
Object.assign(context, {
    Parameters: TextOverlay.parameterDefaults(config), TextOverlayContext: {}, TextOverlayFontId: 0,
    TextOverlayColor: { R: 1, G: 1, B: 1 }, NVG_ALIGN_CENTER: 2, NVG_ALIGN_TOP: 8,
    nvg_SetContext() {}, nvg_SetViewport() {}, nvg_BeginFrame() {}, nvg_EndFrame() {},
    nvg_FontFaceId() {}, nvg_TextAlign() {}, nvg_FillColor() {}, nvg_FontSize() {},
    nvg_Save() { scaling = 1; }, nvg_Restore() {},
    nvg_Scissor(...rect) { scissor = rect; },
    nvg_TextBounds(x, y, text, end, bounds) { Object.assign(bounds, { X: -text.length * 50, Y: 5, Z: text.length * 50, W: 105 }); },
    nvg_Translate(x, y) { translation = [x, y]; }, nvg_Scale(x) { scaling = x; },
    nvg_Text(x, y, text) {
        const w = text.length * 100 * scaling;
        assert.ok(w <= 508 && 100 * scaling <= 60, 'glyph bounds fit cell');
        draws.push({ text, translation, scissor });
    },
});
const draw = blocks.targetRenderChild.match(/<!\[CDATA\[([\s\S]*?)\]\]>/)[1]
    .replace(/@SetRenderTarget[^;]*;/g, '')
    .replace(/\b(?:int|float|string|vec4)\s+(?=[A-Za-z_]\w*\s*[;=])/g, 'var ')
    .replace('(entry/4)', 'Math.floor(entry/4)')
    .replace(',bounds.X)', ',bounds)');
vm.runInContext(draw, context);
assert.deepEqual(draws.map(d => [d.text, ...d.translation]), [['A', 256, 32], ['VERY LONG', 768, 32], ['42', 768, 96], ['+1%', 768, 160]]);

async function convert(template = 'basic_120', code = source) {
    const e = converter();
    e.get('templateSelect').value = `templates/${template}.zgeproj`;
    e.get('inputCode').value = code;
    e.get('inputCode').listeners.input();
    await e.get('convertButton').listeners.click();
    return { xml: e.get('outputCode').value, messages: e.get('notification').children.map(c => c.textContent).join('\n') };
}
async function run() {
    for (const template of ['basic', 'basic_120', 'basic_130']) {
        const { xml, messages } = await convert(template);
        assert.ok(xml.length, messages);
        assert.match(xml, /CustomWidth="2048" CustomHeight="1024"/);
        assert.match(xml, /VariableName="textAtlasInfo" VariableRef="TextAtlasInfo"/);
        assert.match(xml, /VariableName="textAtlasCounts3" VariableRef="TextAtlasCounts3"/);
        assert.match(xml, /texture2D\(iChannel3,/);
        assert.doesNotMatch(xml, /TextOverlayPacking|Parameters\[undefined\]/);
        assert.ok(xml.indexOf('Render text overlay target') < xml.indexOf('<UseMaterial Material="mCanvas"'));
    }
    const moved = await convert('basic_120', source.replaceAll('iChannel3', 'iChannel1'));
    assert.match(moved.xml, /texture2D\(iChannel1,/);
    const missing = await convert('basic_120', source.replace('float TextEntryCount()', 'float MissingCount()'));
    assert.match(missing.messages, /TextEntryCount/);
    const invalid = await convert('basic_120', source.replace('fields="="', 'fields="~"'));
    assert.equal(invalid.xml, '');
    assert.match(invalid.messages, /different single printable ASCII delimiters/);
    console.log('text atlas tests passed');
}
module.exports = { convert };
if (require.main === module) run().catch(error => { console.error(error); process.exitCode = 1; });
