const assert = require('node:assert/strict');
const fs = require('node:fs');
const zlib = require('node:zlib');
const { converter } = require('./audio-input-conversion.test.js');

const sample = fs.readFileSync('tests/fixtures/list1000.glsl', 'utf8');
async function convert(source, template) {
    const e = converter();
    e.get('templateSelect').value = `templates/${template}.zgeproj`;
    e.get('inputCode').value = source;
    e.get('inputCode').listeners.input();
    await e.get('convertButton').listeners.click();
    const xml = e.get('outputCode').value;
    assert.ok(xml, e.get('notification').children.map(child => child.textContent).join('\n'));
    return xml;
}
function defaults(xml) {
    const values = /<Array Name="Parameters"[^>]*>[\s\S]*?<Values>\s*<!\[CDATA\[([\da-f]+)\]\]>/i.exec(xml);
    const bytes = zlib.inflateSync(Buffer.from(values[1], 'hex'));
    return Array.from({ length: bytes.length / 4 }, (_, i) => bytes.readFloatLE(i * 4));
}
async function run() {
    for (const template of ['basic', 'basic_120', 'basic_130']) {
        const xml = await convert(sample, template);
        assert.ok(xml.includes('Shape @list1000: "Circle", "Square", "Last item" @separator\n'));
        assert.ok(xml.includes('Legacy @list: "First", "Second", "Third"\n'));
        assert.match(xml, /VariableName="ZGEShape" ValuePropRef="Parameters\[3\]"/);
        const values = defaults(xml);
        assert.equal(values.length, 5);
        assert.ok(Math.abs(values[3] - 0.001) < 1e-9);
        assert.ok(Math.abs(values[4] - 2 / 3) < 1e-7);
        assert.match(xml, /clamp\(value, 0.0, 1.0\) \* 1000.0 \+ 0.5/);
        assert.match(xml, /legacyCtrl \* 3.0 \+ 0.5/);
        const extended = sample.replace('"Last item" @separator', '"Last item", "Fourth" @separator')
            .replace('listIndex1000(shapeCtrl, 3)', 'listIndex1000(shapeCtrl, 4)');
        assert.deepEqual(defaults(await convert(extended, template)), values);
        // Labels with whitespace and @ must stay within quotes, not become tags.
        const labelled = await convert(sample.replace('@list1000:', '@LIST1000:')
            .replace('"Last item"', '"A @special item"'), template);
        assert.ok(labelled.includes('Shape @list1000: "Circle", "Square", "A @special item" @separator\n'));
        // An earlier separator must not prevent recognition or reverse output order.
        const reordered = await convert(sample.replace('@list1000: "Circle", "Square", "Last item" @separator',
            '@separator @list1000: "Circle", "Square", "Last item"'), template);
        assert.ok(reordered.includes('Shape @list1000: "Circle", "Square", "Last item" @separator\n'));
    }
    console.log('List parameter tests passed (both encodings, defaults, labels and append stability; all templates)');
}
module.exports = { sample, convert };
if (require.main === module) run().catch(error => { console.error(error); process.exitCode = 1; });
