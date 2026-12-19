const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const MidiInput = require('../midi-input.js');
const { converter } = require('./audio-input-conversion.test.js');

const sample = fs.readFileSync('tests/fixtures/fallingnotes.glsl', 'utf8');
function state(depth = 2) {
    const s = { SongPositionInBeats: 0, Parameters: [0], midiHostChannel: 0, midiHostSustain: 0,
        midiHostHistoryClock: 0, midiHostHistoryReady: 0, round: Math.round, max: Math.max };
    for (const name of ['Notes','Down','HistoryHead','HistoryLost']) s['midiHost' + name] = Array(128).fill(0);
    for (const name of ['Start','End','Velocity','Held']) s['midiHostHistory' + name] = Array(128 * depth).fill(0);
    const code = MidiInput.historyRuntime(1, 0, depth).replace(/\bvoid\b/g, 'function')
        .replace(/\b(?:int|float)\s+(?=\w+\s*[,)=])/g, '').replace(/\b(?:int|float)\s+/g, 'let ');
    vm.createContext(s); vm.runInContext(code, s);
    s.send = (beat, status, note, velocity) => { s.SongPositionInBeats = beat; s.OnMidiMessage(status,note,velocity); };
    s.query = (note, ago) => {
        const target = s.SongPositionInBeats - ago;
        let v = 0;
        for (let i = note * depth; i < (note + 1) * depth; i++) {
            if (s.midiHostHistoryVelocity[i] > 0 && target >= s.midiHostHistoryStart[i]
                && (s.midiHostHistoryEnd[i] < 0 || target < s.midiHostHistoryEnd[i])) v = Math.max(v, s.midiHostHistoryVelocity[i]);
        }
        return v;
    };
    return s;
}

async function run() {
    const s = state();
    s.send(0,144,60,127); s.send(0.25,144,61,64); s.send(0.5,128,60,0);
    assert.equal(s.midiHostNotes[60],0);
    s.SongPositionInBeats = 2;
    assert.equal(s.query(60,1.75),1); assert.equal(s.query(60,0),0);
    assert.equal(s.query(61,0),64/127);
    s.OnHostMessage(12,0,0); assert.equal(s.query(60,1.75),0);
    s.send(3,144,60,100); s.send(3.1,176,64,127); s.send(3.2,128,60,0);
    assert.equal(s.midiHostHistoryEnd[120],-1);
    s.send(4,176,64,0); assert.equal(s.midiHostHistoryEnd[120],4);
    assert.equal(s.query(60,0.5),100/127); assert.equal(s.query(60,0),0);
    s.OnHostMessage(12,0,0);
    s.send(0,144,60,127); s.send(1,144,60,80); s.send(2,144,60,90);
    assert.equal(s.midiHostHistoryLost[60],1);
    s.send(3,128,60,0); assert.equal(s.midiHostHistoryEnd[120],-1); assert.equal(s.midiHostHistoryEnd[121],-1);
    s.send(4,128,60,0); assert.equal(s.midiHostHistoryEnd[121],4);
    s.send(5,128,60,0); assert.equal(s.midiHostHistoryEnd[120],5);
    s.SongPositionInBeats = 1; s.midiHostHistorySync(); assert.ok(s.midiHostHistoryVelocity.every(v=>v===0));
    s.send(2,144,60,127); s.Parameters[0]=15/16; s.midiHostHistorySync(); assert.ok(s.midiHostHistoryVelocity.every(v=>v===0));
    s.send(3,144,60,127); assert.ok(s.midiHostHistoryVelocity.every(v=>v===0));
    s.send(3,159,60,127); assert.equal(s.query(60,0),1);
    for (const bad of [sample.replace('history=16','history=0'),sample.replace('history=16','history=65'),
        sample.replace(' history=16',''),sample.replace('float note, float beatsAgo','int note, float beatsAgo')]) assert.throws(()=>MidiInput.convert(bad));
    for (const template of ['basic','basic_120','basic_130']) {
        const e=converter();e.get('templateSelect').value=`templates/${template}.zgeproj`;
        e.get('inputCode').value=sample;e.get('inputCode').listeners.input();await e.get('convertButton').listeners.click();
        const xml=e.get('outputCode').value;
        assert.ok(xml.length, e.get('notification').children.map(c=>c.textContent).join('\n'));
        assert.match(xml, /<Array Name="midiHostHistoryStart" SizeDim1="2048"/);
        assert.match(xml, /VariableName="midiHostBeat" VariableRef="SongPositionInBeats"/);
        assert.equal((xml.match(/<Variable Name="SongPositionInBeats"/g)||[]).length,1);
        assert.equal((xml.match(/void OnMidiMessage\(/g)||[]).length,1);
        assert.equal((xml.match(/void OnHostMessage\(/g)||[]).length,1);
        assert.doesNotMatch(xml, /FeedbackMaterialTexture|uniform sampler2D iChannel0|ValueArrayRef="SpecBandArray"/);
        assert.match(xml, /<Array Name="Parameters" SizeDim1="5"/);
    }
    console.log('MIDI history tests passed (releases, sustain, FIFO eviction, channel/transport resets and all templates)');
}
module.exports={sample,state};
if(require.main===module)run().catch(error=>{console.error(error);process.exitCode=1;});
