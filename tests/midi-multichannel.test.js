const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const MidiInput = require('../midi-input.js');
const { converter } = require('./audio-input-conversion.test.js');
const sample = fs.readFileSync('tests/fixtures/fallingnotes-multichannel.glsl', 'utf8');

function state(channels=[1,2], depth=2) {
    const s={SongPositionInBeats:0,midiHostHistoryClock:0,midiHostHistoryReady:0};
    for(const name of ['Notes','Down','HistoryHead','HistoryLost'])s['midiHost'+name]=Array(channels.length*128).fill(0);
    s.midiHostSustain=Array(channels.length).fill(0);
    for(const name of ['Start','End','Velocity','Held'])s['midiHostHistory'+name]=Array(channels.length*128*depth).fill(0);
    const code=MidiInput.multiRuntime(channels,depth).replace(/\bvoid\b/g,'function')
        .replace(/\b(?:int|float)\s+(?=\w+\s*[,)=])/g,'').replace(/\b(?:int|float)\s+/g,'let ');
    vm.createContext(s);vm.runInContext(code,s);
    s.send=(beat,status,a,b)=>{s.SongPositionInBeats=beat;s.OnMidiMessage(status,a,b);};
    s.query=(channel,note,ago=0)=>{
        const slot=channels.indexOf(channel);if(slot<0)return 0;
        const target=s.SongPositionInBeats-ago;let value=0;
        for(let i=(slot*128+note)*depth;i<(slot*128+note+1)*depth;i++)
            if(s.midiHostHistoryVelocity[i]>0 && target>=s.midiHostHistoryStart[i] &&
               (s.midiHostHistoryEnd[i]<0 || target<s.midiHostHistoryEnd[i]))value=Math.max(value,s.midiHostHistoryVelocity[i]);
        return value;
    };
    return s;
}

async function run() {
    const s=state();
    s.send(0,144,60,127);s.send(0,145,60,64);s.send(.1,176,64,127);
    s.send(.25,128,60,0);s.send(.5,129,60,0);
    assert.equal(s.midiHostNotes[60],1);assert.equal(s.midiHostNotes[188],0);
    assert.equal(s.query(1,60),1);assert.equal(s.query(2,60),0);
    s.send(1,177,121,0);assert.equal(s.query(1,60),1);
    s.send(1,176,64,0);assert.equal(s.query(1,60),0);
    s.SongPositionInBeats=2;assert.equal(s.query(1,60,1.875),1);assert.equal(s.query(2,60,1.875),64/127);
    s.send(2,146,60,127);assert.equal(s.query(3,60),0);
    s.send(3,144,60,90);s.send(3,145,60,80);s.send(3.5,176,120,0);
    assert.equal(s.query(1,60),0);assert.equal(s.query(2,60),80/127);
    s.send(4,176,123,0);assert.equal(s.query(2,60),80/127);
    s.OnHostMessage(12,0,0);assert.ok(s.midiHostHistoryVelocity.every(v=>v===0));
    s.send(0,144,60,127);s.send(0,145,60,127);s.send(1,144,60,80);s.send(2,144,60,90);
    s.send(3,128,60,0);assert.equal(s.midiHostHistoryEnd[120],-1);assert.equal(s.midiHostHistoryEnd[121],-1);
    s.send(4,128,60,0);assert.equal(s.midiHostHistoryEnd[121],4);assert.equal(s.query(2,60),1);
    s.send(5,128,60,0);assert.equal(s.midiHostHistoryEnd[120],5);
    s.SongPositionInBeats=1;s.midiHostHistorySync();assert.ok(s.midiHostNotes.every(v=>v===0));
    const live=state([1,16],0);live.send(0,159,127,100);live.send(0,144,127,127);live.send(0,191,123,0);
    assert.equal(live.midiHostNotes[255],0);assert.equal(live.midiHostNotes[127],1);
    live.OnHostMessage(12,0,0);assert.ok(live.midiHostNotes.every(v=>v===0));
    const all=state(Array.from({length:16},(_,i)=>i+1),0);
    for(let channel=1;channel<=16;channel++)all.send(0,143+channel,60,channel);
    for(let slot=0;slot<16;slot++)assert.equal(all.midiHostNotes[slot*128+60],(slot+1)/127);
    // Sustain-aware All Notes Off and Reset Controllers must stay channel-local.
    const cc=state();
    cc.send(0,144,60,127);cc.send(0,145,60,64);cc.send(.1,177,64,127);cc.send(.2,177,123,0);
    assert.equal(cc.query(2,60),64/127);assert.equal(cc.query(1,60),1);
    cc.send(.3,177,121,0);assert.equal(cc.query(2,60),0);assert.equal(cc.query(1,60),1);
    for(const replacement of ['channels=0,2','channels=1,17','channels=1,1','channel=1,2','channels=1,2,3,4,5'])
        assert.throws(()=>MidiInput.convert(sample.replace('channels=1,2',replacement)));
    for(const bad of [sample.replace('float channel, float note)','float note)'),
        sample.replace('float channel, float note, float beatsAgo','float note, float beatsAgo'),
        sample+'\nfloat MidiNoteVelocity(float note){return 0.0;}'])assert.throws(()=>MidiInput.convert(bad));
    assert.ok(MidiInput.convert(sample.replace('history=16','history=32')));
    // Several shader nodes must agree on mode, channel order and history depth.
    const shader=source=>`<Shader><FragmentShaderSource><![CDATA[${source}]]></FragmentShaderSource><UniformVariables></UniformVariables></Shader>`;
    for(const other of [sample.replace('channels=1,2','channels=2,1'),sample.replace('history=16','history=8'),
        fs.readFileSync('tests/fixtures/fallingnotes.glsl','utf8')])
        assert.throws(()=>MidiInput.inject(shader(sample)+shader(other)),/All MIDI shaders/);
    const liveSource='// ZGEMidi: version=1 channels=1,16\nfloat MidiNoteVelocity(float channel,float note){return 0.0;}\nvoid mainImage(out vec4 c,in vec2 p){c=vec4(MidiNoteVelocity(16.0,127.0));}';
    for(const template of ['basic','basic_120','basic_130'])for(const source of [sample,liveSource]) {
        const e=converter();e.get('templateSelect').value=`templates/${template}.zgeproj`;
        e.get('inputCode').value=source;e.get('inputCode').listeners.input();await e.get('convertButton').listeners.click();
        const xml=e.get('outputCode').value;
        assert.ok(xml.length,e.get('notification').children.map(c=>c.textContent).join('\n'));
        assert.match(xml,/<Array Name="midiHostNotes" SizeDim1="256"/);
        assert.match(xml,/<Array Name="midiHostSustain" Type="1" SizeDim1="2"/);
        assert.doesNotMatch(xml,/MIDI Channel @list|FeedbackMaterialTexture/);
        assert.equal((xml.match(/void OnMidiMessage\(/g)||[]).length,1);
        if(source===sample){
            assert.match(xml,/<Array Name="midiHostHistoryStart" SizeDim1="4096"/);
            assert.match(xml,/<Array Name="Parameters" SizeDim1="4"/);
            assert.equal((xml.match(/<Variable Name="SongPositionInBeats"/g)||[]).length,1);
        }else assert.doesNotMatch(xml,/Name="midiHostHistoryStart"/);
    }
    console.log('Multi-channel MIDI tests passed (isolated notes, controllers, history, limits and all templates)');
}
module.exports={sample,state};
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1;});
