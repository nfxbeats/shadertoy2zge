"""Render converted @list1000 and legacy @list controls with the actual ZGE player.

python tests/list-parameters-native.test.py --zge-dir D:/Apps/ZGameEditor
"""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET

parser = argparse.ArgumentParser()
parser.add_argument('--zge-dir', required=True, type=Path)
args = parser.parse_args()
root = Path(__file__).resolve().parent.parent
projects = json.loads(subprocess.check_output(['node', '-e', r'''
const {sample,convert}=require('./tests/list-parameters.test.js');
(async()=>{const out=[];for(const template of ['basic','basic_120','basic_130']){
 for(const extended of [false,true]) {
  const source=extended?sample.replace('"Last item" @separator','"Last item", "Fourth" @separator').replace('listIndex1000(shapeCtrl, 3)','listIndex1000(shapeCtrl, 4)'):sample;
  out.push({extended,xml:await convert(source,template)});
 }
}process.stdout.write(JSON.stringify(out));})().catch(e=>{console.error(e);process.exitCode=1;});
'''], cwd=root, text=True))

with tempfile.TemporaryDirectory(prefix='zge-list-native-', ignore_cleanup_errors=True) as temp:
    work = Path(temp)
    for name in ['ZGameEditor.exe', 'Player.bin', 'Library.xml', 'MidiInstruments.xml']:
        shutil.copy2(args.zge_dir / name, work / name)
    for name in ['Editors', 'Styles', 'Templates', 'Lib']:
        shutil.copytree(args.zge_dir / name, work / name)
    startup = subprocess.STARTUPINFO()
    startup.dwFlags |= subprocess.STARTF_USESHOWWINDOW
    startup.wShowWindow = 0
    for number, result in enumerate(projects):
        xml = result['xml']
        ET.fromstring(xml)
        xml = xml.replace('<ZApplication Name="App"', '<ZApplication FullScreen="0" Name="App"')
        setup = '''<OnLoaded><ZExternalLibrary ModuleName="msvcrt.dll" CallingConvention="1"><Source><![CDATA[
xptr fopen(string file,string mode) {} int fwrite(xptr data,int size,int count,xptr stream) {} int fclose(xptr stream) {}
]]></Source></ZExternalLibrary><ZExternalLibrary ModuleName="opengl32.dll" CallingConvention="1"><Source><![CDATA[
void glReadPixels(int x,int y,int width,int height,int format,int type,xptr pixels) {}
]]></Source></ZExternalLibrary></OnLoaded>'''
        update = '''if(listTestCase==1){Parameters[3]=0.002;Parameters[4]=1.0/3.0;}
if(listTestCase==2)Parameters[3]=0.000999999;
if(listTestCase==3)Parameters[3]=1;
if(listTestCase==4){Parameters[3]=0;Parameters[4]=0;}
if(listTestCase==5)Parameters[3]=0.003;'''
        xml = xml.replace('<OnUpdate>', setup + '<OnUpdate><ZExpression><Expression><![CDATA[' + update + ']]></Expression></ZExpression>', 1)
        capture = f'''byte[4] pixel;
glReadPixels(App.ViewportWidth/2,App.ViewportHeight/2,1,1,6408,5121,pixel);
xptr output=fopen("{work.as_posix()}/{number}-"+intToStr(listTestCase)+".rgba","wb");
fwrite(pixel,1,4,output);fclose(output);
listTestCase++;if(listTestCase>=6)quit();'''
        xml = xml.replace('</OnRender>', '<ZExpression><Expression><![CDATA[' + capture + ']]></Expression></ZExpression></OnRender>', 1)
        xml = xml.replace('</Content>', '<Variable Name="listTestCase" Type="1"/></Content>')
        project = work / 'lists.zgeproj'
        project.write_text(xml, encoding='utf-8')
        executable = work / f'lists{number}.exe'
        subprocess.run([str(work / 'ZGameEditor.exe'), '/b', str(project), str(executable)],
                       cwd=work, startupinfo=startup, check=True, timeout=30)
        assert executable.exists(), 'ZGE compilation failed'
        subprocess.run([str(executable)], cwd=work, startupinfo=startup, check=True, timeout=30)
        last = 3 if result['extended'] else 2
        for case, expected in enumerate([(1,2),(2,1),(1,1),(last,1),(0,0),(last,0)]):
            pixel = (work / f'{number}-{case}.rgba').read_bytes()
            assert len(pixel) == 4
            for component, index in enumerate(expected):
                assert abs(pixel[component] - index * 255 / 4) < 2, (number, case, pixel, expected)
print('List native tests passed (all templates; both encodings, rounding, clamping and appended choices)')
