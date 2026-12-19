const assert = require('node:assert/strict');
const fs = require('node:fs');
const EffectHelp = require('../effect-help.js');
const { converter } = require('./audio-input-conversion.test.js');
const { clock } = require('./visual-buffers.test.js');
const sample = fs.readFileSync('tests/fixtures/list1000.glsl', 'utf8');
const text = 'A short effect description.\n\nSetup: choose Image Src.\nControls: Size scales the scene.';
const block = '/* ZGEHelp:\n' + text + '\n*/';

async function run() {
    const extracted = EffectHelp.extract(block + '\n' + sample);
    assert.equal(extracted.help, text);
    assert.equal(extracted.source.split('\n').length, (block + '\n' + sample).split('\n').length);
    assert.equal(EffectHelp.extract('// /* ZGEHelp: ignored */\n' + sample).help, null);
    assert.equal(EffectHelp.extract('/* ordinary comment: ZGEHelp: ignored */').help, null);
    for (const source of ['/* ZGEHelp:\n */', '/* ZGEHelp: unclosed', block + '\n' + block]) {
        assert.throws(() => EffectHelp.extract(source));
    }
    assert.equal(EffectHelp.extract('/* ZGEHelp:\r\n    First\r\n    Second\r\n*/').help, 'First\nSecond');
    const custom = '<ZApplication Comment="old"><Comment>old child</Comment><Content><Shader Comment="Keep"/></Content></ZApplication>';
    const injected = EffectHelp.inject(custom, 'A & B < C, "quoted", $& and ]]> safely.');
    assert.ok(injected.includes('A & B < C, "quoted", $& and ]]]]><![CDATA[> safely.'));
    assert.ok(!injected.includes('old')); assert.ok(injected.includes('Shader Comment="Keep"'));
    assert.equal(EffectHelp.inject(custom, null), custom);

    for (const template of ['basic', 'basic_120', 'basic_130']) {
        const e = converter();
        e.get('templateSelect').value = `templates/${template}.zgeproj`;
        async function convert(source) {
            e.get('inputCode').value = source; e.get('inputCode').listeners.input();
            await e.get('convertButton').listeners.click();
            return e.get('outputCode').value;
        }
        const xml = await convert(sample.replace('// Author: NFX', '// Author: NFX\n// Comment: Preserve this shader comment\n' + block));
        assert.ok(xml.includes('<Comment><![CDATA[' + text + ']]></Comment>'));
        assert.ok(xml.includes('<Shader Name="MainShader" Comment="Preserve this shader comment">'));
        assert.ok(!xml.includes('/* ZGEHelp:'));
        assert.match(xml, /<Array Name="Parameters" SizeDim1="5"/);
        // Help prose must not configure the shader, even when it quotes directives/code.
        const hostile = '/* ZGEHelp:\n// Title: Wrong title\n// Author: Wrong author\n// ZGEdelta\n// ZGETextOverlay\n// iChannel2: InvalidSource\nfloat ZGEFake=0.5;\nAudioBuffer99()\n]]> & < > $&\n*/';
        const safe = await convert(sample.replace('// Author: NFX', () => '// Author: NFX\n' + hostile));
        assert.ok(safe.length);
        assert.match(safe, /<Array Name="Parameters" SizeDim1="5"/);
        assert.match(safe, /Name="AuthorInfo" Type="2" StringValue="NFX"/);
        assert.ok(!safe.includes('VariableName="ZGEFake"'));
        assert.ok(safe.includes(']]]]><![CDATA[> & < > $&'));
        const plain = await convert(sample);
        assert.ok(!plain.includes('<Comment><![CDATA['));
        const container = await convert(clock.replace('// Author: NFX', '// Author: NFX\n' + block));
        assert.ok(container.includes('<Comment><![CDATA[' + text + ']]></Comment>'));
        assert.equal((container.match(/<Comment><!\[CDATA\[/g) || []).length, 1);
        assert.equal(await convert(sample + '\n' + block + '\n' + block), '');
        assert.equal(await convert(sample + '\n/* ZGEHelp: unclosed'), '');
    }
    console.log('Effect help tests passed (all templates, containers, invalid blocks and metadata isolation)');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
