// Portable MIDI helpers -> opt-in ZGE callbacks, live state and beat history.
(function (root) {
    'use strict';
    const mask = source => source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g,
        comment => comment.replace(/[^\r\n]/g, ' '));

    function convert(source) {
        const clean = mask(source);
        const withoutBlocks = source.replace(/\/\*[\s\S]*?\*\//g,
            comment => comment.replace(/[^\r\n]/g, ' '));
        const directives = [...withoutBlocks.matchAll(/^\s*\/\/\s*ZGEMidi\b([^\r\n]*)/gm)];
        if (!directives.length) {
            if (/\bMidiNote(?:Velocity|History)\s*\(/.test(clean)) throw new Error('MIDI helpers require // ZGEMidi: version=1 channel=1 (channel 1..16).');
            return null;
        }
        if (directives.length !== 1) throw new Error('Use exactly one ZGEMidi directive per shader.');
        const options = /^:\s*version=1\s+(channel|channels)=([\d,]+)(?:\s+history=(\d+))?\s*$/.exec(directives[0][1].trim());
        if (!options) {
            throw new Error('Expected // ZGEMidi: version=1 channel=1 or channels=1,2, optionally followed by history=N.');
        }
        const channels = options[2].split(',').map(Number);
        const multi = options[1] === 'channels';
        if ((!multi && channels.length !== 1) || channels.some(ch=>!Number.isInteger(ch) || ch<1 || ch>16) || new Set(channels).size!==channels.length) throw new Error('MIDI channels must be unique integers from 1 through 16.');
        const history = options[3] === undefined ? 0 : Number(options[3]);
        if (options[3] !== undefined && (!Number.isInteger(history) || history < 1 || history > 64)) throw new Error('MIDI history must be 1..64 events per note.');
        if (!history && /\bMidiNoteHistory\s*\(/.test(clean)) throw new Error('MidiNoteHistory requires history=1..64 on the ZGEMidi directive.');
        if (/\bmidiHost\w*\b/.test(clean)) throw new Error('The midiHost prefix is reserved for MIDI conversion.');
        if (multi) {
            if (channels.length * history > 64) throw new Error('Multi-channel MIDI requires channel count times history depth to be at most 64 (8192 history records).');
            return {channel:0, channels, history, source:convertMulti(source,channels,history)};
        }
        const helpers = [...clean.matchAll(/\bfloat\s+MidiNoteVelocity\s*\(\s*float\s+(\w+)\s*\)\s*\{/g)];
        if (helpers.length !== 1) throw new Error('ZGEMidi requires exactly one float MidiNoteVelocity(float note) fallback definition.');
        const helper = helpers[0];
        let end = helper.index + helper[0].length;
        let depth = 1;
        for (; end < clean.length && depth; end++) {
            if (clean[end] === '{') depth++;
            else if (clean[end] === '}') depth--;
        }
        if (depth) throw new Error('Unclosed MidiNoteVelocity fallback body.');
        const note = helper[1];
        const replacement = `uniform sampler2D midiHostNotes;\nfloat MidiNoteVelocity(float ${note})\n{\n    float midiNote = floor(${note} + 0.5);\n    if (midiNote < 0.0 || midiNote > 127.0) return 0.0;\n    return texture2D(midiHostNotes, vec2((midiNote + 0.5) / 128.0, 0.0)).r;\n}`;
        let result = source.slice(0, helper.index) + replacement + source.slice(end);
        if (history) result = convertHistory(result, history);
        return { channel: channels[0], history, source: result };
    }

    function replaceMultiHelper(source, name, count, render) {
        const clean = mask(source);
        const args = Array.from({length:count},()=> '\\s*float\\s+(\\w+)').join('\\s*,');
        const headers = [...clean.matchAll(new RegExp(`\\bfloat\\s+${name}\\s*\\(${args}\\s*\\)\\s*\\{`, 'g'))];
        if (headers.length!==1 || [...clean.matchAll(new RegExp(`\\bfloat\\s+${name}\\s*\\(`,'g'))].length!==1) throw new Error(`Multi-channel MIDI requires exactly one ${name} fallback with ${count} float arguments (channel first).`);
        const header=headers[0];let end=header.index+header[0].length, depth=1;
        for(;end<clean.length && depth;end++){if(clean[end]==='{')depth++;else if(clean[end]==='}')depth--;}
        if(depth)throw new Error(`Unclosed ${name} fallback.`);
        return source.slice(0,header.index)+render(header.slice(1))+source.slice(end);
    }

    function convertMulti(source,channels,depth) {
        // Pack only the requested channels. GLSL calls still use physical
        // channel numbers, so list order never changes a channel's meaning.
        const notes=channels.length*128, records=notes*depth;
        const slot=`float midiHostSlot(float channel) { float ch=floor(channel+0.5);\n${channels.map((ch,i)=>`    if(ch==${ch}.0)return ${i}.0;`).join('\n')}\n    return -1.0;\n}\n`;
        source=replaceMultiHelper(source,'MidiNoteVelocity',2,([channel,note])=>`uniform sampler2D midiHostNotes;\n${slot}float MidiNoteVelocity(float ${channel}, float ${note}) {
    float midiHostPlane=midiHostSlot(${channel}); float midiHostPitch=floor(${note}+0.5);
    if(midiHostPlane<0.0 || midiHostPitch<0.0 || midiHostPitch>127.0)return 0.0;
    return texture2D(midiHostNotes,vec2((midiHostPlane*128.0+midiHostPitch+0.5)/${notes}.0,0.0)).r;
}`);
        if(depth)source=replaceMultiHelper(source,'MidiNoteHistory',3,([channel,note,age])=>`uniform sampler2D midiHostHistoryStart, midiHostHistoryEnd, midiHostHistoryVelocity;\nuniform float midiHostBeat;
float MidiNoteHistory(float ${channel}, float ${note}, float ${age}) {
    float midiHostPlane=midiHostSlot(${channel}); float midiHostPitch=floor(${note}+0.5);
    if(midiHostPlane<0.0 || midiHostPitch<0.0 || midiHostPitch>127.0 || ${age}<0.0)return 0.0;
    float midiHostTarget=midiHostBeat-${age}; float midiHostValue=0.0;
    for(int h=0;h<${depth};h++) {
        vec2 midiHostAddress=vec2(((midiHostPlane*128.0+midiHostPitch)*${depth}.0+float(h)+0.5)/${records}.0,0.0);
        float v=texture2D(midiHostHistoryVelocity,midiHostAddress).r;
        if(v>0.0 && midiHostTarget>=texture2D(midiHostHistoryStart,midiHostAddress).r) {
            float finish=texture2D(midiHostHistoryEnd,midiHostAddress).r;
            if(finish<0.0 || midiHostTarget<finish)midiHostValue=max(midiHostValue,v);
        }
    }
    return midiHostValue;
}`);
        return source;
    }

    function multiRuntime(channels,depth) {
        const notes=channels.length*128, records=notes*depth;
        return `void midiHostMultiClear() {
    for(int i=0;i<${notes};i++){midiHostNotes[i]=0;midiHostDown[i]=0;${depth?'midiHostHistoryHead[i]=0;midiHostHistoryLost[i]=0;':''}}
    for(int i=0;i<${channels.length};i++)midiHostSustain[i]=0;
    ${depth?`for(int i=0;i<${records};i++){midiHostHistoryStart[i]=0;midiHostHistoryEnd[i]=0;midiHostHistoryVelocity[i]=0;midiHostHistoryHeld[i]=0;}`:''}
}
${depth?`void midiHostHistorySync() {
    if(midiHostHistoryReady!=0 && SongPositionInBeats<midiHostHistoryClock-0.0001)midiHostMultiClear();
    midiHostHistoryClock=SongPositionInBeats;midiHostHistoryReady=1;
}
void midiHostHistoryRelease(int entry) {
    float finish=SongPositionInBeats;float minimum=midiHostHistoryStart[entry]+0.0001;
    if(finish<minimum)finish=minimum;
    midiHostHistoryEnd[entry]=finish;midiHostHistoryHeld[entry]=0;
}`:''}
void OnHostMessage(int id,int index,int value) {
    if(id==12 && value==0){midiHostMultiClear();${depth?'midiHostHistoryReady=0;':''}}
}
void OnMidiMessage(int status,int data1,int data2) {
    ${depth?'midiHostHistorySync();':''}
    int command=status>>4;int channel=status-command*16+1;int slot=-1;
    ${channels.map((ch,i)=>`if(channel==${ch})slot=${i};`).join('\n    ')}
    if(slot<0 || command<8 || command>14 || data1<0 || data1>127 || data2<0 || data2>127)return;
    int note=slot*128+data1;int sustain=midiHostSustain[slot];
    if(command==9 && data2>0) {
        midiHostDown[note]++;midiHostNotes[note]=data2/127.0;
        ${depth?`int entry=note*${depth}+midiHostHistoryHead[note];
        if(midiHostHistoryHeld[entry]==1)midiHostHistoryLost[note]++;
        midiHostHistoryStart[entry]=SongPositionInBeats;midiHostHistoryEnd[entry]=-1;
        midiHostHistoryVelocity[entry]=data2/127.0;midiHostHistoryHeld[entry]=1;
        midiHostHistoryHead[note]=(midiHostHistoryHead[note]+1)%${depth};`:''}
    }
    if(command==8 || (command==9 && data2==0)) {
        if(midiHostDown[note]>0)midiHostDown[note]--;
        if(midiHostDown[note]==0 && sustain==0)midiHostNotes[note]=0;
        ${depth?`if(midiHostHistoryLost[note]>0)midiHostHistoryLost[note]--;
        else {
            int entry=-1;
            for(int h=0;h<${depth};h++){
                int candidate=note*${depth}+(midiHostHistoryHead[note]+h)%${depth};
                if(entry<0 && midiHostHistoryHeld[candidate]==1)entry=candidate;
            }
            if(entry>=0){if(sustain!=0)midiHostHistoryHeld[entry]=2;else midiHostHistoryRelease(entry);}
        }`:''}
    }
    if(command==11) {
        if(data1==64 || data1==121) {
            midiHostSustain[slot]=(data1==64 && data2>=64)?1:0;
            if(midiHostSustain[slot]==0){
                for(int i=slot*128;i<(slot+1)*128;i++)if(midiHostDown[i]==0)midiHostNotes[i]=0;
                ${depth?`for(int i=slot*${128*depth};i<(slot+1)*${128*depth};i++)if(midiHostHistoryHeld[i]==2)midiHostHistoryRelease(i);`:''}
            }
        }
        if(data1==120 || data1==123) {
            for(int i=slot*128;i<(slot+1)*128;i++){
                midiHostDown[i]=0;if(data1==120 || sustain==0)midiHostNotes[i]=0;
                ${depth?'midiHostHistoryLost[i]=0;':''}
            }
            ${depth?`for(int i=slot*${128*depth};i<(slot+1)*${128*depth};i++)if(midiHostHistoryHeld[i]!=0){
                if(data1==123 && sustain!=0)midiHostHistoryHeld[i]=2;else midiHostHistoryRelease(i);
            }`:''}
        }
    }
}`;
    }

    function injectMulti(xml,channels,depth) {
        if (!xml.includes('<OnUpdate>') || !xml.includes('</Content>')) throw new Error('Multi-channel MIDI requires OnUpdate and Content sections.');
        const notes=channels.length*128;
        let content=`<Array Name="midiHostNotes" SizeDim1="${notes}"/><Array Name="midiHostDown" Type="1" SizeDim1="${notes}"/><Array Name="midiHostSustain" Type="1" SizeDim1="${channels.length}"/>`;
        if(depth){
            content+=['Start','End','Velocity','Held'].map(name=>`<Array Name="midiHostHistory${name}"${name==='Held'?' Type="1"':''} SizeDim1="${notes*depth}"/>`).join('')
                +['Head','Lost'].map(name=>`<Array Name="midiHostHistory${name}" Type="1" SizeDim1="${notes}"/>`).join('')
                +'<Variable Name="midiHostHistoryClock"/><Variable Name="midiHostHistoryReady" Type="1"/>';
            if(!/<Variable\b[^>]*\bName="SongPositionInBeats"/.test(xml))content+='<Variable Name="SongPositionInBeats"/>';
            xml=xml.replace('<OnUpdate>','<OnUpdate><ZExpression Comment="Update MIDI history"><Expression><![CDATA[midiHostHistorySync();]]></Expression></ZExpression>');
        }
        xml=xml.replace('</Content>',content+'</Content>');
        const library=`<ZLibrary Name="FL_Library"><Source><![CDATA[${multiRuntime(channels,depth)}]]></Source></ZLibrary>`;
        if(xml.includes('<OnLoaded>'))return xml.replace('<OnLoaded>','<OnLoaded>'+library);
        return xml.replace('<OnUpdate>','<OnLoaded>'+library+'</OnLoaded><OnUpdate>');
    }

    function convertHistory(source, depth) {
        const clean = mask(source);
        const helpers = [...clean.matchAll(/\bfloat\s+MidiNoteHistory\s*\(\s*float\s+(\w+)\s*,\s*float\s+(\w+)\s*\)\s*\{/g)];
        if (helpers.length !== 1) throw new Error('MIDI history requires exactly one float MidiNoteHistory(float note, float beatsAgo) fallback.');
        const helper = helpers[0];
        let end = helper.index + helper[0].length, level = 1;
        for (; end < clean.length && level; end++) {
            if (clean[end] === '{') level++;
            else if (clean[end] === '}') level--;
        }
        if (level) throw new Error('Unclosed MidiNoteHistory fallback body.');
        const [note, age] = helper.slice(1);
        const uniforms = 'uniform sampler2D midiHostHistoryStart, midiHostHistoryEnd, midiHostHistoryVelocity;\nuniform float midiHostBeat;\n';
        const body = `float MidiNoteHistory(float ${note}, float ${age}) {
    float midiNote = floor(${note} + 0.5);
    if (midiNote < 0.0 || midiNote > 127.0 || ${age} < 0.0) return 0.0;
    float targetBeat = midiHostBeat - ${age};
    float velocity = 0.0;
    for (int h = 0; h < ${depth}; h++) {
        vec2 address = vec2((midiNote * ${depth}.0 + float(h) + 0.5) / ${128 * depth}.0, 0.0);
        float v = texture2D(midiHostHistoryVelocity, address).r;
        if (v > 0.0) {
            float begin = texture2D(midiHostHistoryStart, address).r;
            if (targetBeat >= begin) {
                float finish = texture2D(midiHostHistoryEnd, address).r;
                if (finish < 0.0 || targetBeat < finish) velocity = max(velocity, v);
            }
        }
    }
    return velocity;
}`;
        return source.slice(0, helper.index) + uniforms + body + source.slice(end);
    }

    function historyRuntime(channel, parameterIndex, depth) {
        const size = 128 * depth;
        const functions = `void midiHostHistoryClear() {
    for (int i=0;i<128;i++) { midiHostNotes[i]=0; midiHostDown[i]=0; midiHostHistoryHead[i]=0; midiHostHistoryLost[i]=0; }
    for (int i=0;i<${size};i++) { midiHostHistoryVelocity[i]=0; midiHostHistoryHeld[i]=0; midiHostHistoryStart[i]=0; midiHostHistoryEnd[i]=0; }
    midiHostSustain=0;
}
void midiHostHistorySync() {
    int selection=round(Parameters[${parameterIndex}]*16);
    if(selection<0)selection=0; if(selection>15)selection=15;
    if(selection!=midiHostChannel || (midiHostHistoryReady!=0 && SongPositionInBeats<midiHostHistoryClock-0.0001)) midiHostHistoryClear();
    midiHostChannel=selection; midiHostHistoryClock=SongPositionInBeats; midiHostHistoryReady=1;
}
void midiHostHistoryRelease(int entry) {
    float finish=SongPositionInBeats;
    float minimum=midiHostHistoryStart[entry]+0.0001;
    if(finish<minimum)finish=minimum;
    midiHostHistoryEnd[entry]=finish;
    midiHostHistoryHeld[entry]=0;
}
void OnHostMessage(int id,int index,int value) {
    if(id==12 && value==0) { midiHostHistoryClear(); midiHostHistoryReady=0; }
}
`;
        const events = `
    if(command==9 && data2>0) {
        int entry=data1*${depth}+midiHostHistoryHead[data1];
        if(midiHostHistoryHeld[entry]==1)midiHostHistoryLost[data1]++;
        midiHostHistoryStart[entry]=SongPositionInBeats; midiHostHistoryEnd[entry]=-1;
        midiHostHistoryVelocity[entry]=data2/127.0; midiHostHistoryHeld[entry]=1;
        midiHostHistoryHead[data1]=(midiHostHistoryHead[data1]+1)%${depth};
    }
    if(command==8 || (command==9 && data2==0)) {
        if(midiHostHistoryLost[data1]>0)midiHostHistoryLost[data1]--;
        else {
            int entry=-1;
            for(int h=0;h<${depth};h++) {
                int candidate=data1*${depth}+(midiHostHistoryHead[data1]+h)%${depth};
                if(entry<0 && midiHostHistoryHeld[candidate]==1)entry=candidate;
            }
            if(entry>=0) { if(midiHostSustain!=0)midiHostHistoryHeld[entry]=2; else midiHostHistoryRelease(entry); }
        }
    }
    if(command==11) {
        if((data1==64 && data2<64) || data1==121) {
            for(int i=0;i<${size};i++)if(midiHostHistoryHeld[i]==2)midiHostHistoryRelease(i);
        }
        if(data1==120 || data1==123) {
            for(int i=0;i<128;i++)midiHostHistoryLost[i]=0;
            for(int i=0;i<${size};i++)if(midiHostHistoryHeld[i]!=0) {
                if(data1==123 && midiHostSustain!=0)midiHostHistoryHeld[i]=2;
                else midiHostHistoryRelease(i);
            }
        }
    }
`;
        const base = runtime(channel)
            .replace('int command =', 'midiHostHistorySync();\n    int command =')
            .replace(`channel != ${channel - 1}`, 'channel != midiHostChannel')
            .replace('    if (command == 9 && data2 > 0)', events + '    if (command == 9 && data2 > 0)');
        return functions + base;
    }

    function channelUpdate(parameterIndex) {
        return `int midiSelectedChannel = round(Parameters[${parameterIndex}] * 16);
    if (midiSelectedChannel < 0) midiSelectedChannel = 0;
    if (midiSelectedChannel > 15) midiSelectedChannel = 15;
    if (midiSelectedChannel != midiHostChannel) {
        for (int i=0; i<128; i++) { midiHostDown[i] = 0; midiHostNotes[i] = 0; }
        midiHostSustain = 0;
        midiHostChannel = midiSelectedChannel;
    }`;
    }

    function runtime(channel, parameterIndex = null) {
        return `void OnMidiMessage(int status, int data1, int data2) {
    ${parameterIndex === null ? '' : channelUpdate(parameterIndex)}
    int command = status >> 4;
    int channel = status - command * 16;
    if (channel != ${parameterIndex === null ? channel - 1 : 'midiHostChannel'} || command < 8 || command > 14) return;
    if (data1 < 0 || data1 > 127 || data2 < 0 || data2 > 127) return;
    if (command == 9 && data2 > 0) {
        midiHostDown[data1]++;
        midiHostNotes[data1] = data2 / 127.0;
    }
    if (command == 8 || (command == 9 && data2 == 0)) {
        if (midiHostDown[data1] > 0) midiHostDown[data1]--;
        if (midiHostDown[data1] == 0 && midiHostSustain == 0) midiHostNotes[data1] = 0;
    }
    if (command == 11) {
        if (data1 == 64) {
            midiHostSustain = data2 >= 64 ? 1 : 0;
            if (midiHostSustain == 0) {
                for (int i=0; i<128; i++) if (midiHostDown[i] == 0) midiHostNotes[i] = 0;
            }
        }
        if (data1 == 120) {
            for (int i=0; i<128; i++) { midiHostDown[i] = 0; midiHostNotes[i] = 0; }
        }
        if (data1 == 123) {
            for (int i=0; i<128; i++) {
                midiHostDown[i] = 0;
                if (midiHostSustain == 0) midiHostNotes[i] = 0;
            }
        }
        if (data1 == 121) {
            midiHostSustain = 0;
            for (int i=0; i<128; i++) if (midiHostDown[i] == 0) midiHostNotes[i] = 0;
        }
    }
}`;
    }

    function appendChannelParameter(xml, channel, codec) {
        if (!codec) throw new Error('MIDI parameter defaults require the pako compression module.');
        let parameterIndex = null;
        xml = xml.replace(/<Array\b[^>]*\bName="Parameters"[^>]*>[\s\S]*?<\/Array>/, array => {
            const size = /\bSizeDim1="(\d+)"/.exec(array);
            const values = /(<Values>\s*<!\[CDATA\[)([\s\S]*?)(\]\]>\s*<\/Values>)/;
            if (!size || !values.test(array)) throw new Error('MIDI channel dropdown requires a Parameters array with encoded defaults.');
            parameterIndex = Number(size[1]);
            array = array.replace(/\bSizeDim1="\d+"/, `SizeDim1="${parameterIndex + 1}"`);
            return array.replace(values, (whole, start, hex, end) => {
                const data = parameterIndex === 0 ? new Uint8Array(0)
                    : codec.inflate(Uint8Array.from(hex.trim().match(/../g) || [], byte => parseInt(byte, 16)));
                if (data.length !== parameterIndex * 4) throw new Error('Parameters defaults do not match the array size.');
                const extended = new Uint8Array(data.length + 4);
                extended.set(data);
                new DataView(extended.buffer).setFloat32(data.length, (channel - 1) / 16, true);
                const encoded = Array.from(codec.deflate(extended), byte => byte.toString(16).padStart(2, '0')).join('');
                return start + encoded + end;
            });
        });
        if (parameterIndex === null) throw new Error('MIDI channel dropdown requires a Parameters array.');
        const label = 'MIDI Channel @list: ' + Array.from({ length: 16 }, (_, i) => `"${String(i + 1).padStart(2, '0')}"`).join(', ');
        let foundLabels = false;
        xml = xml.replace(/(<Constant\b[^>]*\bName="ParamHelpConst"[^>]*>[\s\S]*?<!\[CDATA\[)([\s\S]*?)(\]\]>)/,
            (whole, start, labels, end) => {
                foundLabels = true;
                return start + labels + (labels && !labels.endsWith('\n') ? '\n' : '') + label + '\n' + end;
            });
        if (!foundLabels) throw new Error('MIDI channel dropdown requires ParamHelpConst labels.');
        return { xml, parameterIndex };
    }

    function inject(xml, codec = root.pako) {
        let channel = null;
        let history = 0;
        let channels = null;
        xml = xml.replace(/<Shader\b[^>]*>[\s\S]*?<\/Shader>/g, shader => {
            let result = null;
            shader = shader.replace(/(<FragmentShaderSource>\s*<!\[CDATA\[)([\s\S]*?)(\]\]>\s*<\/FragmentShaderSource>)/,
                (whole, start, source, end) => {
                    result = convert(source);
                    return result ? start + result.source + end : whole;
                });
            if (!result) return shader;
            if (channel !== null && channel !== result.channel) throw new Error('All MIDI shaders in an effect must use the same channel.');
            if (channel !== null && history !== result.history) throw new Error('All MIDI shaders must use the same history depth.');
            if (channel !== null && JSON.stringify(channels)!==JSON.stringify(result.channels||null)) throw new Error('All MIDI shaders must use the same channel configuration.');
            channel = result.channel;
            history = result.history;
            channels = result.channels || null;
            if (!shader.includes('</UniformVariables>')) throw new Error('MIDI shader has no uniform bindings.');
            const historyBindings = history ? ['Start','End','Velocity'].map(name => `<ShaderVariable VariableName="midiHostHistory${name}" ValueArrayRef="midiHostHistory${name}"/>`).join('') + '<ShaderVariable VariableName="midiHostBeat" VariableRef="SongPositionInBeats"/>' : '';
            return shader.replace('</UniformVariables>', '<ShaderVariable VariableName="midiHostNotes" ValueArrayRef="midiHostNotes"/>' + historyBindings + '</UniformVariables>');
        });
        if(channels)return injectMulti(xml,channels,history);
        if (channel !== null) {
            // Append after all existing controls so their indices and automation stay stable.
            const parameter = appendChannelParameter(xml, channel, codec);
            xml = parameter.xml;
            if (!xml.includes('<OnUpdate>')) throw new Error('MIDI channel switching requires an OnUpdate section.');
            if (history) {
                if (!/<Variable\b[^>]*\bName="SongPositionInBeats"/.test(xml)) xml = xml.replace('</Content>', '<Variable Name="SongPositionInBeats"/></Content>');
                const arrays = ['Start','End','Velocity','Held'].map(name => `<Array Name="midiHostHistory${name}"${name==='Held'?' Type="1"':''} SizeDim1="${128 * history}"/>`).join('')
                    + ['Head','Lost'].map(name => `<Array Name="midiHostHistory${name}" Type="1" SizeDim1="128"/>`).join('')
                    + '<Variable Name="midiHostHistoryClock"/><Variable Name="midiHostHistoryReady" Type="1"/>';
                xml = xml.replace('</Content>', arrays + '</Content>');
                const library = `<ZLibrary Name="FL_Library"><Source><![CDATA[${historyRuntime(channel, parameter.parameterIndex, history)}]]></Source></ZLibrary>`;
                // Declare callback helpers before OnUpdate expressions compile.
                if (xml.includes('<OnLoaded>')) xml = xml.replace('<OnLoaded>', '<OnLoaded>' + library);
                else xml = xml.replace('<OnUpdate>', '<OnLoaded>' + library + '</OnLoaded><OnUpdate>');
            }
            xml = xml.replace('<OnUpdate>', `<OnUpdate><ZExpression Comment="Update MIDI state"><Expression><![CDATA[${history ? 'midiHostHistorySync();' : channelUpdate(parameter.parameterIndex)}]]></Expression></ZExpression>`);
            // Runtime arrays are deliberately nonpersistent: projects load with no held notes.
            xml = xml.replace('</Content>', `<Array Name="midiHostNotes" SizeDim1="128"/>
<Array Name="midiHostDown" Type="1" SizeDim1="128"/>
<Variable Name="midiHostSustain" Type="1"/>
<Variable Name="midiHostChannel" Type="1"/>
${history ? '' : `<ZLibrary Name="FL_Library"><Source><![CDATA[${runtime(channel, parameter.parameterIndex)}]]></Source></ZLibrary>`}
</Content>`);
        }
        return xml;
    }

    const api = { convert, inject, runtime, channelUpdate, historyRuntime, multiRuntime };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.MidiInput = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
