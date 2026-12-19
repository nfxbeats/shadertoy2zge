const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const zlib = require('node:zlib');
const MidiInput = require('../midi-input.js');
const { converter } = require('./audio-input-conversion.test.js');

async function run() {
    const sample = fs.readFileSync('tests/fixtures/midi-piano.glsl', 'utf8');
    assert.equal(MidiInput.convert('// MidiNoteVelocity(60)\nvoid main(){}'), null);
    assert.equal(MidiInput.convert('/*\n// ZGEMidi: version=1 channel=1\n*/'), null);
    for (const bad of [sample.replace('channel=1', 'channel=0'), sample.replace('channel=1', 'channel=17'),
        sample.replace('version=1', 'version=2'), sample.replace('// ZGEMidi: version=1 channel=1', ''),
        sample + '\n// ZGEMidi: version=1 channel=2', sample.replace('float note)', 'int note)')]) {
        assert.throws(() => MidiInput.convert(bad));
    }
    // Execute the actual emitted callback, translating only scalar declarations
    // to JS. Native runtime integration is covered separately.
    const toJS = source => source.replace(/\bvoid\b/g, 'function').replace(/\b(?:int|float)\s+(?=\w+\s*[,)=])/g, '')
        .replace(/\b(?:int|float)\s+/g, 'let ');
    const callback = toJS(MidiInput.runtime(1));
    const state = { midiHostNotes: Array(128).fill(0), midiHostDown: Array(128).fill(0), midiHostSustain: 0 };
    vm.createContext(state); vm.runInContext(callback, state);
    const send = (s, a, b) => state.OnMidiMessage(s, a, b);
    send(145, 60, 127); assert.equal(state.midiHostNotes[60], 0); // wrong channel
    send(144, 60, 127); send(144, 64, 64); assert.equal(state.midiHostNotes[60], 1);
    assert.equal(state.midiHostNotes[64], 64 / 127);
    send(144, 60, 80); send(128, 60, 0); assert.equal(state.midiHostNotes[60], 80 / 127);
    send(144, 60, 0); assert.equal(state.midiHostNotes[60], 0);
    send(176, 64, 127); send(128, 64, 0); assert.equal(state.midiHostNotes[64], 64 / 127);
    send(176, 64, 0); assert.equal(state.midiHostNotes[64], 0);
    send(144, 0, 127); send(144, 127, 127); send(176, 123, 0);
    assert.ok(state.midiHostNotes.every(v => v === 0));
    send(144, 60, 127); send(176, 64, 127); send(176, 123, 0);
    assert.equal(state.midiHostNotes[60], 1); send(176, 121, 0); assert.equal(state.midiHostNotes[60], 0);
    send(144, 60, 127); send(176, 120, 0); assert.ok(state.midiHostNotes.every(v => v === 0));
    send(144, 128, 127); send(144, -1, 127); send(144, 60, 128);
    assert.equal(state.midiHostNotes.length, 128); assert.ok(state.midiHostNotes.every(v => v === 0));
    const ch16 = { midiHostNotes: Array(128).fill(0), midiHostDown: Array(128).fill(0), midiHostSustain: 0 };
    vm.createContext(ch16); vm.runInContext(callback.replace('channel != 0', 'channel != 15'), ch16);
    ch16.OnMidiMessage(159, 127, 127); assert.equal(ch16.midiHostNotes[127], 1);

    const dynamic = { Parameters: [0], midiHostNotes: Array(128).fill(0), midiHostDown: Array(128).fill(0),
        midiHostSustain: 0, midiHostChannel: 0, round: Math.round };
    vm.createContext(dynamic); vm.runInContext(toJS(MidiInput.runtime(1, 0)), dynamic);
    dynamic.OnMidiMessage(144, 60, 127); dynamic.OnMidiMessage(176, 64, 127);
    dynamic.Parameters[0] = 15 / 16;
    // The frame update must clear held/sustained notes even without new events.
    vm.runInContext('{' + toJS(MidiInput.channelUpdate(0)) + '}', dynamic);
    assert.ok(dynamic.midiHostNotes.every(v => v === 0));
    assert.ok(dynamic.midiHostDown.every(v => v === 0)); assert.equal(dynamic.midiHostSustain, 0);
    dynamic.OnMidiMessage(144, 60, 127); assert.equal(dynamic.midiHostNotes[60], 0);
    dynamic.OnMidiMessage(159, 60, 64); assert.equal(dynamic.midiHostNotes[60], 64 / 127);
    // Events can arrive before OnUpdate: the callback also synchronizes selection.
    dynamic.Parameters[0] = 0;
    dynamic.OnMidiMessage(144, 61, 127);
    assert.equal(dynamic.midiHostNotes[60], 0); assert.equal(dynamic.midiHostNotes[61], 1);
    dynamic.Parameters[0] = 1;
    dynamic.OnMidiMessage(159, 127, 127); assert.equal(dynamic.midiHostNotes[127], 1);

    const defaults = xml => {
        const match = /<Array Name="Parameters"[^>]*>[\s\S]*?<Values>\s*<!\[CDATA\[([\da-f]+)\]\]>/i.exec(xml);
        const bytes = zlib.inflateSync(Buffer.from(match[1], 'hex'));
        return Array.from({ length: bytes.length / 4 }, (_, i) => bytes.readFloatLE(i * 4));
    };

    for (const template of ['basic', 'basic_120', 'basic_130']) {
        const e = converter();
        e.get('templateSelect').value = `templates/${template}.zgeproj`;
        e.get('inputCode').value = sample; e.get('inputCode').listeners.input();
        await e.get('convertButton').listeners.click();
        const xml = e.get('outputCode').value;
        assert.ok(xml.length, e.get('notification').children.map(c => c.textContent).join('\n'));
        assert.match(xml, /VariableName="midiHostNotes" ValueArrayRef="midiHostNotes"/);
        assert.equal((xml.match(/void OnMidiMessage\(/g) || []).length, 1);
        assert.match(xml, /\(midiNote \+ 0.5\) \/ 128.0/);
        assert.match(xml, /<Array Name="Parameters" SizeDim1="4"/);
        assert.match(xml, /MIDI Channel @list: "01", "02"[\s\S]*"16"/);
        assert.match(xml, /round\(Parameters\[3\] \* 16\)/);
        assert.deepEqual(defaults(xml), [0.5, 0.5, 0.5, 0]);
        assert.doesNotMatch(xml, /<Array Name="(?:AudioBuffer|SpecBandArray)/);
        // The directive supplies the initial dropdown choice, not a fixed filter.
        e.get('inputCode').value = sample.replace('channel=1', 'channel=16');
        e.get('inputCode').listeners.input(); await e.get('convertButton').listeners.click();
        assert.deepEqual(defaults(e.get('outputCode').value), [0.5, 0.5, 0.5, 15 / 16]);
        // Added speed/text controls retain their indices; MIDI is always last.
        e.get('inputCode').value = sample.replace('// ZGEMidi:', '// ZGEdelta\n// ZGETextOverlay: output=iChannel3 value=none format="{line}"\n// ZGEMidi:');
        e.get('inputCode').listeners.input(); await e.get('convertButton').listeners.click();
        const combined = e.get('outputCode').value;
        assert.ok(combined.length);
        const parameterCount = defaults(combined).length;
        assert.ok(parameterCount > 4);
        assert.ok(combined.includes(`round(Parameters[${parameterCount - 1}] * 16)`));
        assert.equal(defaults(combined).at(-1), 0);
        assert.ok(combined.includes(`VariableName="ZGESize" ValuePropRef="Parameters[${parameterCount - 4}]"`));
        // A non-MIDI shader must not receive a callback or MIDI arrays.
        e.get('inputCode').value = 'float ZGESize=0.5;\nvoid mainImage(out vec4 c,in vec2 p){c=vec4(ZGESize);}';
        e.get('inputCode').listeners.input(); await e.get('convertButton').listeners.click();
        assert.doesNotMatch(e.get('outputCode').value, /OnMidiMessage|midiHostNotes/);
    }
    console.log('MIDI input tests passed (callback semantics and all three templates)');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
