"""Compile and exercise generated MIDI callbacks and piano rendering in ZGE.

Run: python tests/midi-native.test.py --zge-dir D:/Apps/ZGameEditor
This injects MIDI events directly; live FL Studio port routing is a separate check.
"""
import argparse
import array
import contextlib
import json
import re
from pathlib import Path
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET

parser = argparse.ArgumentParser()
parser.add_argument('--zge-dir', type=Path, required=True)
parser.add_argument('--preview', type=Path)
parser.add_argument('--work-dir', type=Path, help='Keep diagnostic projects and runtime captures here')
args = parser.parse_args()
root = Path(__file__).resolve().parent.parent
projects = json.loads(subprocess.check_output(['node', '-e', r"""
const fs=require('fs');const {converter}=require('./tests/audio-input-conversion.test.js');
(async()=>{const outputs=[];for(const t of ['basic','basic_120','basic_130']){
 const e=converter();e.get('templateSelect').value=`templates/${t}.zgeproj`;
 e.get('inputCode').value=fs.readFileSync('tests/fixtures/midi-piano.glsl','utf8');
 e.get('inputCode').listeners.input();await e.get('convertButton').listeners.click();
 if(!e.get('outputCode').value)throw Error('Conversion failed');outputs.push(e.get('outputCode').value);
}process.stdout.write(JSON.stringify(outputs));})().catch(e=>{console.error(e);process.exitCode=1;});
"""], cwd=root, text=True))

events = [
    'OnMidiMessage(145,60,127);',  # another channel must be ignored
    'OnMidiMessage(144,60,127);OnMidiMessage(144,64,80);OnMidiMessage(144,67,40);OnMidiMessage(144,61,110);',
    'OnMidiMessage(176,64,127);OnMidiMessage(128,60,0);OnMidiMessage(144,64,0);',
    'OnMidiMessage(176,64,0);',
    'OnMidiMessage(144,67,100);OnMidiMessage(128,67,0);',  # one of two Gs remains
    'OnMidiMessage(176,123,0);',
    'OnMidiMessage(144,0,127);OnMidiMessage(144,127,127);OnMidiMessage(176,64,127);OnMidiMessage(176,123,0);',
    'OnMidiMessage(176,121,0);',
    'OnMidiMessage(144,60,127);OnMidiMessage(176,120,0);',
    'OnMidiMessage(144,60,127);OnMidiMessage(176,64,127);OnMidiMessage(128,60,0);',
    'Parameters[MIDI_PARAMETER]=15.0/16.0;',  # no incoming message; OnUpdate clears state
    'OnMidiMessage(144,60,127);OnMidiMessage(159,61,80);',
    'Parameters[MIDI_PARAMETER]=0;OnMidiMessage(144,64,100);',  # event before OnUpdate
]
expected = [
    {}, {60:127, 64:80, 67:40, 61:110}, {60:127, 64:80, 67:40, 61:110},
    {67:40, 61:110}, {67:100, 61:110}, {}, {0:127, 127:127}, {}, {},
    {60:127}, {}, {61:80}, {64:100},
]

with (contextlib.nullcontext(str(args.work_dir.resolve())) if args.work_dir else
      tempfile.TemporaryDirectory(prefix='zge-midi-native-', ignore_cleanup_errors=True)) as temp:
    work = Path(temp)
    work.mkdir(parents=True, exist_ok=True)
    for name in ['ZGameEditor.exe', 'Player.bin', 'Library.xml', 'MidiInstruments.xml']:
        shutil.copy2(args.zge_dir / name, work / name)
    for name in ['Editors', 'Styles', 'Templates', 'Lib']:
        shutil.copytree(args.zge_dir / name, work / name, dirs_exist_ok=True)
    startup = subprocess.STARTUPINFO()
    startup.dwFlags |= subprocess.STARTF_USESHOWWINDOW
    startup.wShowWindow = 0
    for template, project in enumerate(projects):
        parsed = ET.fromstring(project)
        midi_parameter = int(parsed.find(".//Array[@Name='Parameters']").attrib['SizeDim1']) - 1
        # Native test expressions call the host callback directly. Make its
        # declaration available before OnUpdate compiles; production FL invokes
        # the Content library externally, as in the supplied MidiTest effect.
        library = re.search(r'<ZLibrary Name="FL_Library">[\s\S]*?</ZLibrary>', project)[0]
        project = project.replace(library, '')
        project = project.replace('<ZApplication Name="App"', '<ZApplication FullScreen="0" CustomScreenWidth="1000" CustomScreenHeight="400" Name="App"')
        setup = '<OnLoaded>' + library + '''
<ZExternalLibrary ModuleName="msvcrt.dll" CallingConvention="1"><Source><![CDATA[
xptr fopen(string file,string mode) {} int fwrite(xptr data,int size,int count,xptr stream) {} int fclose(xptr stream) {}
]]></Source></ZExternalLibrary>
<ZExternalLibrary ModuleName="opengl32.dll" CallingConvention="1"><Source><![CDATA[
void glReadPixels(int x,int y,int width,int height,int format,int type,xptr pixels) {}
]]></Source></ZExternalLibrary></OnLoaded>'''
        project = project.replace('<OnUpdate>', setup + '<OnUpdate>', 1)
        sequence = '\n'.join(f'if(midiTestCase=={i}){{{code}}}' for i, code in enumerate(events)).replace('MIDI_PARAMETER', str(midi_parameter))
        project = project.replace('<OnUpdate>', '<OnUpdate><ZExpression><Expression><![CDATA[' + sequence + ']]></Expression></ZExpression>', 1)
        capture = f'''
float[128] notes;
for(int i=0;i<128;i++) notes[i]=midiHostNotes[i];
string stem="{work.as_posix()}/{template}-"+intToStr(midiTestCase);
xptr dataFile=fopen(stem+".bin","wb");fwrite(notes,4,128,dataFile);fclose(dataFile);
if(midiTestCase==0 || midiTestCase==1){{
byte[1600000] pixels;glReadPixels(0,0,1000,400,6408,5121,pixels);
xptr imageFile=fopen(stem+".rgba","wb");fwrite(pixels,1,1600000,imageFile);fclose(imageFile);
}}
midiTestCase++;if(midiTestCase>={len(events)})quit();'''
        project = project.replace('</OnRender>', '<ZExpression><Expression><![CDATA[' + capture + ']]></Expression></ZExpression></OnRender>', 1)
        project = project.replace('</Content>', '<Variable Name="midiTestCase" Type="1"/></Content>')
        path = work / 'piano.zgeproj'
        path.write_text(project, encoding='utf-8')
        executable = work / f'piano{template}.exe'
        subprocess.run([str(work / 'ZGameEditor.exe'), '/b', str(path), str(executable)],
                       cwd=work, startupinfo=startup, check=True, timeout=30)
        assert executable.exists(), 'ZGE native compilation failed'
        subprocess.run([str(executable)], cwd=work, startupinfo=startup, check=True, timeout=30)
        for case, values in enumerate(expected):
            actual = array.array('f', (work / f'{template}-{case}.bin').read_bytes())
            assert len(actual) == 128
            for note in range(128):
                assert abs(actual[note] - values.get(note, 0) / 127) < 1e-6, (template, case, note, actual[note])
        idle = (work / f'{template}-0.rgba').read_bytes()
        played = (work / f'{template}-1.rgba').read_bytes()
        def pixel(data, x, y):
            return tuple(data[(y * 1000 + x) * 4:(y * 1000 + x) * 4 + 3])
        # White C4 center, below blacks; black C#4 center, at top.
        c4 = pixel(played, 443, 144)
        cs4 = pixel(played, 453, 232)
        assert c4[2] > c4[0] + 80 and c4[1] > c4[0] + 80, ('C4 not cyan', template, c4)
        assert cs4[0] > cs4[2] + 80, ('C#4 not orange', template, cs4)
        assert pixel(idle, 443, 144) != c4
        assert pixel(played, 424, 144) == pixel(idle, 424, 144), 'An unplayed white key changed'
        if template == 0 and args.preview:
            from PIL import Image
            args.preview.parent.mkdir(parents=True, exist_ok=True)
            Image.frombytes('RGBA', (1000, 400), played).transpose(Image.Transpose.FLIP_TOP_BOTTOM).save(args.preview)
print('MIDI native tests passed (all templates, callbacks, sustain, live channel switching and rendered piano pixels)')
