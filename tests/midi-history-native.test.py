"""Exercise beat-timestamped MIDI history and the falling-notes sample in ZGE.

python tests/midi-history-native.test.py --zge-dir D:/Apps/ZGameEditor --preview samples/fallingnotes-preview.png
MIDI events and transport positions are injected; live FL routing is separate.
"""
import argparse
import contextlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET

parser=argparse.ArgumentParser()
parser.add_argument('--zge-dir',type=Path,required=True)
parser.add_argument('--preview',type=Path)
parser.add_argument('--work-dir',type=Path)
args=parser.parse_args()
root=Path(__file__).resolve().parent.parent
projects=json.loads(subprocess.check_output(['node','-e',r'''
const fs=require('fs');const {converter}=require('./tests/audio-input-conversion.test.js');
(async()=>{const out=[];const original=fs.readFileSync('tests/fixtures/fallingnotes.glsl','utf8');
for(const t of ['basic','basic_120','basic_130'])for(const probe of [true,false]) {
 const source=probe?original.slice(0,original.indexOf('void mainImage('))+
 'void mainImage(out vec4 c,in vec2 p){c=vec4(MidiNoteHistory(60.0,1.875),MidiNoteHistory(60.0,0.0),MidiNoteVelocity(60.0),1.0);}':original;
 const e=converter();e.get('templateSelect').value='templates/'+t+'.zgeproj';e.get('inputCode').value=source;
 e.get('inputCode').listeners.input();await e.get('convertButton').listeners.click();
 const xml=e.get('outputCode').value;if(!xml)throw Error('Conversion failed');out.push({template:t,probe,xml});
}process.stdout.write(JSON.stringify(out));})().catch(e=>{console.error(e);process.exitCode=1;});
'''],cwd=root,text=True))
events=[
 'SongPositionInBeats=0;OnMidiMessage(144,60,127);',
 'SongPositionInBeats=0.25;OnMidiMessage(128,60,0);',
 'SongPositionInBeats=2;',
 'SongPositionInBeats=2;',
 'SongPositionInBeats=4;',
 'SongPositionInBeats=4.5;',
 'SongPositionInBeats=0;',
 'OnMidiMessage(144,60,64);',
 'SongPositionInBeats=0.25;OnMidiMessage(176,64,127);OnMidiMessage(128,60,0);',
 'SongPositionInBeats=1;OnMidiMessage(176,64,0);',
 'SongPositionInBeats=2;',
 'Parameters[MIDI_PARAMETER]=15.0/16.0;',
 'OnMidiMessage(144,60,127);',
 'OnHostMessage(12,0,0);',
]
expected=[(0,1,1),(0,0,0),(1,0,0),(1,0,0),(0,0,0),(0,0,0),(0,0,0),
          (0,64/127,64/127),(0,64/127,64/127),(0,0,0),(64/127,0,0),(0,0,0),(0,0,0),(0,0,0)]
with (contextlib.nullcontext(str(args.work_dir.resolve())) if args.work_dir else tempfile.TemporaryDirectory(prefix='zge-midi-history-',ignore_cleanup_errors=True)) as temp:
 work=Path(temp)
 work.mkdir(parents=True,exist_ok=True)
 for name in ['ZGameEditor.exe','Player.bin','Library.xml','MidiInstruments.xml']:shutil.copy2(args.zge_dir/name,work/name)
 for name in ['Editors','Styles','Templates','Lib']:shutil.copytree(args.zge_dir/name,work/name,dirs_exist_ok=True)
 startup=subprocess.STARTUPINFO();startup.dwFlags|=subprocess.STARTF_USESHOWWINDOW;startup.wShowWindow=0
 for number,result in enumerate(projects):
  xml=result['xml'];parsed=ET.fromstring(xml)
  midi_parameter=int(parsed.find(".//Array[@Name='Parameters']").get('SizeDim1'))-1
  xml=xml.replace('<ZApplication Name="App"','<ZApplication FullScreen="0" CustomScreenWidth="1000" CustomScreenHeight="600" Name="App"')
  external='''<ZExternalLibrary ModuleName="msvcrt.dll" CallingConvention="1"><Source><![CDATA[
xptr fopen(string file,string mode) {} int fwrite(xptr data,int size,int count,xptr stream) {} int fclose(xptr stream) {}
]]></Source></ZExternalLibrary><ZExternalLibrary ModuleName="opengl32.dll" CallingConvention="1"><Source><![CDATA[
void glReadPixels(int x,int y,int width,int height,int format,int type,xptr pixels) {}
]]></Source></ZExternalLibrary>'''
  xml=xml.replace('<OnLoaded>','<OnLoaded>'+external,1)
  sequence='\n'.join(f'if(historyTestCase=={i}){{{code}}}' for i,code in enumerate(events)).replace('MIDI_PARAMETER',str(midi_parameter))
  xml=xml.replace('<OnUpdate>','<OnUpdate><ZExpression><Expression><![CDATA['+sequence+']]></Expression></ZExpression>',1)
  capture=f'''byte[4] pixel;glReadPixels(452,381,1,1,6408,5121,pixel);
string stem="{work.as_posix()}/{number}-"+intToStr(historyTestCase);
xptr dataFile=fopen(stem+".rgba","wb");fwrite(pixel,1,4,dataFile);fclose(dataFile);'''
  if not result['probe']:
   capture+=f'''if(historyTestCase==2 || historyTestCase==3 || historyTestCase==4 || historyTestCase==5){{
byte[2400000] pixels;glReadPixels(0,0,1000,600,6408,5121,pixels);
xptr imageFile=fopen(stem+"-full.rgba","wb");fwrite(pixels,1,2400000,imageFile);fclose(imageFile);
}}'''
  capture+=f'historyTestCase++;if(historyTestCase>={len(events)})quit();'
  xml=xml.replace('</OnRender>','<ZExpression><Expression><![CDATA['+capture+']]></Expression></ZExpression></OnRender>',1)
  xml=xml.replace('</Content>','<Variable Name="historyTestCase" Type="1"/></Content>')
  project=work/'history.zgeproj';project.write_text(xml,encoding='utf-8');exe=work/f'history{number}.exe'
  subprocess.run([str(work/'ZGameEditor.exe'),'/b',str(project),str(exe)],cwd=work,startupinfo=startup,check=True,timeout=30)
  assert exe.exists(),'Native ZGE compilation failed'
  subprocess.run([str(exe)],cwd=work,startupinfo=startup,check=True,timeout=45)
  if result['probe']:
   for case,values in enumerate(expected):
    pixel=(work/f'{number}-{case}.rgba').read_bytes()
    for component,value in enumerate(values):assert abs(pixel[component]/255-value)<0.012,(result['template'],case,pixel,values)
  else:
   played=(work/f'{number}-2-full.rgba').read_bytes();paused=(work/f'{number}-3-full.rgba').read_bytes()
   assert played==paused,'Falling notes move while transport beat position is paused'
   pixel=(work/f'{number}-2.rgba').read_bytes()
   assert max(pixel[:3])>150,('Released note vanished before reaching keyboard',result['template'],pixel)
   after=(work/f'{number}-5.rgba').read_bytes();assert max(after[:3])<100
   def key(data):return data[(70*1000+452)*4:(70*1000+452)*4+3]
   contact=key((work/f'{number}-4-full.rgba').read_bytes())
   idle=key((work/f'{number}-5-full.rgba').read_bytes())
   assert contact!=idle and max(contact)-min(contact)>30,('Key did not light on delayed contact',contact,idle)
   if result['template']=='basic' and args.preview:
    from PIL import Image
    Image.frombytes('RGBA',(1000,600),played).transpose(Image.Transpose.FLIP_TOP_BOTTOM).save(args.preview)
print('MIDI history native tests passed (all templates: released notes, pause, beat timing, sustain, seek/channel/stop resets and keyboard contact)')
