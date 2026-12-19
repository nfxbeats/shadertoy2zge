"""Compile and render multi-channel MIDI in the real ZGE runtime (injected events).

python tests/midi-multichannel-native.test.py --zge-dir D:/Apps/ZGameEditor --preview samples/fallingnotes-preview.png
"""
import argparse
from pathlib import Path
import json
import shutil
import subprocess
import tempfile

parser=argparse.ArgumentParser()
parser.add_argument('--zge-dir', type=Path, required=True)
parser.add_argument('--preview', type=Path)
args=parser.parse_args()
root=Path(__file__).resolve().parent.parent
projects=json.loads(subprocess.check_output(['node','-e',r'''
const fs=require('fs');const {converter}=require('./tests/audio-input-conversion.test.js');
(async()=>{const out=[];const original=fs.readFileSync('tests/fixtures/fallingnotes-multichannel.glsl','utf8');
for(const template of ['basic','basic_120','basic_130'])for(const kind of ['probe','scene','live']){
 let source=original;
 if(kind==='probe')source=original.slice(0,original.indexOf('void mainImage('))+
 'void mainImage(out vec4 c,in vec2 p){c=vec4(MidiNoteHistory(1.0,60.0,1.875),MidiNoteHistory(2.0,60.0,1.875),MidiNoteVelocity(2.0,60.0),1.0);}';
 if(kind==='live')source='// Title: MIDI probe\n// Author: NFX\n// ZGEMidi: version=1 channels=1,16\nfloat MidiNoteVelocity(float channel,float note){return 0.0;}\nvoid mainImage(out vec4 c,in vec2 p){c=vec4(MidiNoteVelocity(1.0,60.0),MidiNoteVelocity(16.0,60.0),MidiNoteVelocity(2.0,60.0),1.0);}';
 const e=converter();e.get('templateSelect').value='templates/'+template+'.zgeproj';e.get('inputCode').value=source;
 e.get('inputCode').listeners.input();await e.get('convertButton').listeners.click();
 const xml=e.get('outputCode').value;if(!xml)throw Error('Conversion failed');out.push({template,kind,xml});
}process.stdout.write(JSON.stringify(out));})().catch(e=>{console.error(e);process.exitCode=1;});
'''],cwd=root,text=True))
history_events=[
 'SongPositionInBeats=0;OnMidiMessage(144,60,127);OnMidiMessage(144,62,127);OnMidiMessage(145,60,64);OnMidiMessage(145,64,127);',
 'SongPositionInBeats=0.25;OnMidiMessage(128,60,0);OnMidiMessage(128,62,0);OnMidiMessage(129,60,0);OnMidiMessage(129,64,0);',
 'SongPositionInBeats=2;', 'SongPositionInBeats=2;',
 'SongPositionInBeats=4;', 'SongPositionInBeats=4.5;',
 'SongPositionInBeats=0;',
 'OnMidiMessage(144,60,127);OnMidiMessage(145,60,127);OnMidiMessage(176,64,127);',
 'SongPositionInBeats=0.25;OnMidiMessage(128,60,0);OnMidiMessage(129,60,0);',
 'SongPositionInBeats=1;OnMidiMessage(177,120,0);',
 'SongPositionInBeats=2;',
 'OnMidiMessage(176,64,0);',
 'SongPositionInBeats=2.5;',
 'OnHostMessage(12,0,0);',
]
history_expected=[(0,0,64/127),(0,0,0),(1,64/127,0),(1,64/127,0),(0,0,0),(0,0,0),(0,0,0),
                  (0,0,1),(0,0,0),(0,0,0),(1,1,0),(1,1,0),(1,0,0),(0,0,0)]
live_events=['OnMidiMessage(144,60,127);OnMidiMessage(159,60,64);OnMidiMessage(145,60,127);',
             'OnMidiMessage(128,60,0);','OnMidiMessage(191,64,127);OnMidiMessage(143,60,0);',
             'OnMidiMessage(176,121,0);','OnMidiMessage(191,64,0);','OnHostMessage(12,0,0);']
live_expected=[(1,64/127,0),(0,64/127,0),(0,64/127,0),(0,64/127,0),(0,0,0),(0,0,0)]
with tempfile.TemporaryDirectory(prefix='zge-midi-multi-',ignore_cleanup_errors=True) as temp:
 work=Path(temp)
 for name in ['ZGameEditor.exe','Player.bin','Library.xml','MidiInstruments.xml']:shutil.copy2(args.zge_dir/name,work/name)
 for name in ['Editors','Styles','Templates','Lib']:shutil.copytree(args.zge_dir/name,work/name)
 startup=subprocess.STARTUPINFO();startup.dwFlags|=subprocess.STARTF_USESHOWWINDOW;startup.wShowWindow=0
 for number,result in enumerate(projects):
  events=live_events if result['kind']=='live' else history_events
  expected=live_expected if result['kind']=='live' else history_expected
  xml=result['xml'].replace('<ZApplication Name="App"','<ZApplication FullScreen="0" CustomScreenWidth="1000" CustomScreenHeight="600" Name="App"')
  external='''<ZExternalLibrary ModuleName="msvcrt.dll" CallingConvention="1"><Source><![CDATA[
xptr fopen(string file,string mode) {} int fwrite(xptr data,int size,int count,xptr stream) {} int fclose(xptr stream) {}
]]></Source></ZExternalLibrary><ZExternalLibrary ModuleName="opengl32.dll" CallingConvention="1"><Source><![CDATA[
void glReadPixels(int x,int y,int width,int height,int format,int type,xptr pixels) {}
]]></Source></ZExternalLibrary>'''
  xml=xml.replace('<OnLoaded>','<OnLoaded>'+external,1)
  sequence='\n'.join(f'if(multiTestCase=={i}){{{code}}}' for i,code in enumerate(events))
  xml=xml.replace('<OnUpdate>','<OnUpdate><ZExpression><Expression><![CDATA['+sequence+']]></Expression></ZExpression>',1)
  capture=f'''byte[4] pixel;glReadPixels(452,381,1,1,6408,5121,pixel);
string stem="{work.as_posix()}/{number}-"+intToStr(multiTestCase);
xptr file=fopen(stem+".rgba","wb");fwrite(pixel,1,4,file);fclose(file);'''
  if result['kind']=='scene':
   capture+='''if(multiTestCase>=2 && multiTestCase<=5){
byte[2400000] pixels;glReadPixels(0,0,1000,600,6408,5121,pixels);
xptr full=fopen(stem+"-full.rgba","wb");fwrite(pixels,1,2400000,full);fclose(full);
}'''
  capture+=f'multiTestCase++;if(multiTestCase>={len(events)})quit();'
  xml=xml.replace('</OnRender>','<ZExpression><Expression><![CDATA['+capture+']]></Expression></ZExpression></OnRender>',1)
  xml=xml.replace('</Content>','<Variable Name="multiTestCase" Type="1"/></Content>')
  project=work/'multi.zgeproj';project.write_text(xml,encoding='utf-8');exe=work/f'multi{number}.exe'
  subprocess.run([str(work/'ZGameEditor.exe'),'/b',str(project),str(exe)],cwd=work,startupinfo=startup,check=True,timeout=30)
  assert exe.exists(),'Native ZGE compilation failed'
  subprocess.run([str(exe)],cwd=work,startupinfo=startup,check=True,timeout=45)
  if result['kind']!='scene':
   for case,values in enumerate(expected):
    pixel=(work/f'{number}-{case}.rgba').read_bytes()
    for component,value in enumerate(values):assert abs(pixel[component]/255-value)<.012,(result['template'],result['kind'],case,pixel,values)
  else:
   played=(work/f'{number}-2-full.rgba').read_bytes();paused=(work/f'{number}-3-full.rgba').read_bytes()
   assert played==paused,'Geometry moved with paused beat position'
   def pixel(data,x,y):return data[(y*1000+x)*4:(y*1000+x)*4+3]
   # C4 overlaps; D4 belongs to channel 1; E4 belongs to channel 2.
   overlap=pixel(played,452,381);blue=pixel(played,471,381);orange=pixel(played,490,381)
   assert min(overlap[0],overlap[2])>100,('Same-pitch overlap lost a channel',overlap)
   assert blue[2]>blue[0]+100,('Channel 1 is not blue',blue)
   assert orange[0]>orange[2]+100,('Channel 2 is not orange',orange)
   contact=(work/f'{number}-4-full.rgba').read_bytes();after=(work/f'{number}-5-full.rgba').read_bytes()
   assert pixel(contact,490,70)[0]>pixel(contact,490,70)[2]+50,'Orange key contact missing'
   assert pixel(contact,490,70)!=pixel(after,490,70),'Key remained lit after note passed'
   if result['template']=='basic_120' and args.preview:
    from PIL import Image
    Image.frombytes('RGBA',(1000,600),played).transpose(Image.Transpose.FLIP_TOP_BOTTOM).save(args.preview)
print('Multi-channel MIDI native tests passed (all templates: live channels 1/16, history, sustain isolation, overlap colors, contact and resets)')
