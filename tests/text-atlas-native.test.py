"""Execute the emitted atlas renderer in the installed 64-bit ZGE runtime.

Windows integration test; pass --zge-dir and --nano-dll. Copies the editor and
its support files to a temporary directory, leaving installed settings intact.
No FL Studio project is opened or changed. Requires Node and the native fonts.
"""
import argparse
import json
import re
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
from xml.sax.saxutils import quoteattr

ROOT = Path(__file__).resolve().parent.parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--zge-dir', type=Path, required=True)
parser.add_argument('--nano-dll', type=Path, required=True)
parser.add_argument('--font-dir', type=Path)
parser.add_argument('--output-dir', type=Path, help='Keep raw native atlas dumps for inspection')
parser.add_argument('--aspect', type=int, choices=[0, 1, 2, 3], default=3,
                    help='Host aspect: 0=full window, 1=custom portrait, 2=4:3, 3=16:9')
args = parser.parse_args()
font_dir = args.font_dir or args.nano_dll.parent / 'Effects/HUD/fonts'
fonts = [font_dir / '_default.ttf', font_dir / 'ARIALI.TTF']
assert all(f.is_file() for f in fonts), 'Default and italic test fonts must exist'

blocks = json.loads(subprocess.check_output(['node', '-e', r"""
const T=require('./text-overlay.js');
const cfg=T.parseTextOverlay('// ZGETextOverlay: layout=atlas size=0.22').options;
process.stdout.write(JSON.stringify(T.buildTextOverlayXML(cfg,0)));
"""], cwd=ROOT, text=True))

cases = []
for font in fonts:
    for size in [0, .1, .22, 1]:
        for count in [1, 3, 4, 5, 16]:
            data = ' ~ '.join(f'Produced by=NFX Beats {e + 1}=Warbeats Music=' for e in range(count))
            cases.append((font, size, data))
    cases.extend([
        (font, .22, ' ~ '.join(f'{{{e % 4 + 1}}}Produced by={{{(e + 1) % 4 + 1}}}NFX Beats {e + 1}={{{(e + 2) % 4 + 1}}}Warbeats Music={{{(e + 3) % 4 + 1}}}' for e in range(16))),
        (font, 1, ' ~ '.join(f'{{{e % 4 + 1}}}Produced by={{{(e + 1) % 4 + 1}}}NFX Beats {e + 1}={{{(e + 2) % 4 + 1}}}Warbeats Music={{{(e + 3) % 4 + 1}}}' for e in range(16))),
        (font, .22, '{1}Produced by={2}NFX Beats 1={4}Warbeats Music={3}'),
        (font, 1, '{1}Produced by={2}NFX Beats 1={4}Warbeats Music={3}'),
        (font, 1, '{1}={2}={3}={4}'),
        (font, .22, '{0}literal={5}literal={12}literal=x{1}literal'),
        (font, .22, 'Warbeats Music' * 20 + '=ƒÁgj / !?=ascenders=descenders'),
        (font, 1, 'Warbeats Music' * 20 + '=ƒÁgj / !?=ascenders=descenders'),
        (font, .22, 'short==='),
        (font, .22, ''),
    ])


def literal(value):
    # FL supplies UTF-8 bytes. The standalone editor's script source literals
    # use the Windows ANSI code page, so construct UTF-8 explicitly in this
    # harness rather than accidentally testing a different string.
    parts = []
    ascii_run = ''
    for byte in str(value).encode('utf-8'):
        if byte >= 128:
            if ascii_run:
                parts.append('"' + ascii_run + '"')
                ascii_run = ''
            parts.append(f'chr({byte})')
        else:
            char = chr(byte).replace('\\', '\\\\').replace('"', '\\"')
            ascii_run += char
    if ascii_run:
        parts.append('"' + ascii_run + '"')
    return '+'.join(parts) if parts else '""'


with tempfile.TemporaryDirectory(prefix='zge-atlas-native-', ignore_cleanup_errors=True) as temp:
    work = Path(temp)
    assert work.resolve().parent == Path(tempfile.gettempdir()).resolve()
    for name in ['ZGameEditor.exe', 'Player.bin', 'Library.xml', 'MidiInstruments.xml']:
        shutil.copy2(args.zge_dir / name, work / name)
    for name in ['Editors', 'Styles', 'Templates', 'Lib']:
        shutil.copytree(args.zge_dir / name, work / name)
    # Use the exact host DLL, not the editor's potentially different build.
    shutil.copy2(args.nano_dll, work / 'ZgeNano_x64.dll')
    loaded = re.sub(r'<ZExternalLibrary ModuleName="ZGameEditor Visualizer">[\s\S]*?</ZExternalLibrary>', '', blocks['onLoaded'])
    loaded = re.sub(r'<ZExpression Comment="Initialize text overlay">[\s\S]*?</ZExpression>', '', loaded)
    loaded = loaded.replace('ModuleName="ZgeNano"', 'ModuleName=' + quoteattr((work / 'ZgeNano_x64.dll').as_posix()))
    loaded = loaded.replace('void nvg_FontSize(float size)', 'int nvg_CreateFont(string name,string file) {} void nvg_FontSize(float size)')
    variables = '''<ZLibrary><Source><![CDATA[
float[6] Parameters; vec2 TextAtlasInfo; vec4 TextAtlasCounts0,TextAtlasCounts1,TextAtlasCounts2,TextAtlasCounts3;
vec4 TextAtlasPalette0,TextAtlasPalette1,TextAtlasPalette2,TextAtlasPalette3;
int TestCase=0;
]]></Source></ZLibrary>'''
    loaded = loaded.replace('<ZLibrary Comment="Text overlay runtime">', variables + '<ZLibrary Comment="Text overlay runtime">')
    loaded = loaded.replace('</OnLoaded>', '''
<ZExternalLibrary ModuleName="msvcrt.dll" CallingConvention="1"><Source><![CDATA[
xptr fopen(string file,string mode) {} int fwrite(xptr data,int size,int count,xptr stream) {} int fclose(xptr stream) {}
]]></Source></ZExternalLibrary>
<ZExternalLibrary ModuleName="opengl32.dll" CallingConvention="1"><Source><![CDATA[
void glReadPixels(int x,int y,int width,int height,int format,int type,xptr pixels) {}
void glGetIntegerv(int pname,ref int values) {}
]]></Source></ZExternalLibrary></OnLoaded>''')
    draw = re.search(r'<!\[CDATA\[([\s\S]*?)\]\]>', blocks['targetRenderChild'])[1]
    # Exercise the real viewport save/restore around target activation. Read
    # pixels before returning to the main framebuffer.
    draw = re.sub(r'@SetRenderTarget\(RenderTarget\s*:\s*null\);', '', draw)
    selection = '\n'.join(f'if(TestCase=={i}){{fontFile={literal(font.as_posix())}; Parameters[2]={size}; source={literal(data)};}}'
                          for i, (font, size, data) in enumerate(cases))
    render = f'''
if(TextOverlayContext==null)textOverlayInitNanoVG();
string fontFile="";string source="";
{selection}
nvg_SetContext(TextOverlayContext);
TextOverlayFontId=nvg_FindFont(fontFile);
if(TextOverlayFontId<0)TextOverlayFontId=nvg_CreateFont(fontFile,fontFile);
TextOverlayColor=vector4(1,1,1,1);textAtlasParse(source);
byte[8388608] pixels;
int[4] originalViewport;int[4] atlasViewport;glGetIntegerv(2978,originalViewport[0]);
'''
    # A correctly fitted field is identical with or without the safety scissor.
    # This catches genuine hidden clipping that a synthetic atlas cannot expose.
    for clipped in [True, False]:
        code = draw if clipped else re.sub(r'nvg_Scissor\([^;]*;', '', draw)
        suffix = '-clip.rgba' if clipped else '-full.rgba'
        variable = 'clipFile' if clipped else 'fullFile'
        render += f'''
{{
{code}
glGetIntegerv(2978,atlasViewport[0]);
glReadPixels(0,0,2048,1024,6408,5121,pixels);
xptr {variable}=fopen({literal(work.as_posix() + '/')}+intToStr(TestCase)+{literal(suffix)},"wb");
fwrite(pixels,1,8388608,{variable});fclose({variable});
@SetRenderTarget(RenderTarget:null);
}}
'''
    render += f'''
int[4] restoredViewport;glGetIntegerv(2978,restoredViewport[0]);
int[29] state;state[0]=App.ViewportRatio;
for(int i=0;i<4;i++){{state[i+1]=originalViewport[i];state[i+5]=restoredViewport[i];state[i+9]=atlasViewport[i];}}
{''.join(f'state[{13 + i}]=round(TextAtlasPalette{i // 4}.{"XYZW"[i % 4]});' for i in range(16))}
xptr stateFile=fopen({literal(work.as_posix() + '/')}+intToStr(TestCase)+"-state.bin","wb");
fwrite(state,4,29,stateFile);fclose(stateFile);
TestCase++;if(TestCase>={len(cases)})quit();'''
    # FL's default 16:9 setting also affects offscreen targets. The atlas is
    # 2:1, so it must explicitly suspend this letterboxing while drawing.
    xml = f'''<ZApplication Name="App" FileVersion="2" FullScreen="0" ViewportRatio="{args.aspect}" CustomViewportRatio="0.5625">{loaded}
<OnRender><ZExpression><Expression><![CDATA[{render}]]></Expression></ZExpression></OnRender>
<Content><RenderTarget Name="TextOverlayRenderTarget" Width="0" Height="0" CustomWidth="2048" CustomHeight="1024" AutoPowerOfTwo="0" UseMultiSample="0" ClearBeforeUse="255" ClearColor="0 0 0 0"/></Content>
</ZApplication>'''
    project = work / 'atlas.zgeproj'
    project.write_text(xml, encoding='utf-8')
    startup = subprocess.STARTUPINFO()
    startup.dwFlags |= subprocess.STARTF_USESHOWWINDOW
    startup.wShowWindow = 0
    subprocess.run([str(work / 'ZGameEditor.exe'), '/b', str(project), str(work / 'atlas.exe')],
                   cwd=work, startupinfo=startup, check=True, timeout=30)
    assert (work / 'atlas.exe').exists(), 'Native compilation failed'
    subprocess.run([str(work / 'atlas.exe')], cwd=work, startupinfo=startup, check=True, timeout=60)
    previous_renderings = {}
    for i, (font, size, data) in enumerate(cases):
        entries = [[field.strip() for field in entry.split('=')] for entry in data.split('~')] if data else []
        visible = [[re.sub(r'^\{[1-4]\}', '', field).strip() for field in fields] for fields in entries]
        expected_palettes = [sum((int(field[1]) if re.match(r'^\{[1-4]\}', field) else 0) * 8 ** f
                                 for f, field in enumerate(fields)) for fields in entries]
        state = struct.unpack('<29i', (work / f'{i}-state.bin').read_bytes())
        assert state[0] == args.aspect, 'Host aspect setting was not restored'
        assert state[1:5] == state[5:9], 'Host viewport was not restored'
        assert state[9:13] == (0, 0, 2048, 1024), f'Atlas viewport is letterboxed/offset: {state[9:13]}'
        assert state[13:] == tuple(expected_palettes + [0] * (16 - len(entries))), 'Native palette metadata differs'
        clipped = (work / f'{i}-clip.rgba').read_bytes()
        full = (work / f'{i}-full.rgba').read_bytes()
        assert len(full) == 2048 * 1024 * 4
        assert clipped == full, f'Native glyphs clipped: case {i}, {font.name}, size={size}'
        alpha = full[3::4]
        assert any(alpha) == bool(size and any(any(fields) for fields in visible)), f'Unexpected empty/stale atlas in case {i}'
        canonical = (font, size, tuple(tuple(fields) for fields in visible))
        if canonical in previous_renderings:
            reference = (work / f'{previous_renderings[canonical]}-clip.rgba').read_bytes()
            assert clipped == reference, 'Tags changed measured/rendered glyphs or their positions'
        previous_renderings[canonical] = i
        for e in range(16):
            fields = visible[e] if e < len(visible) else []
            for f in range(4):
                x = (e % 4) * 512
                y = (e // 4 * 4 + f) * 64
                rows = [alpha[(1023 - yy) * 2048 + x:(1023 - yy) * 2048 + x + 512] for yy in range(y, y + 64)]
                ink = any(any(row) for row in rows)
                expected = bool(size and f < len(fields) and fields[f].strip())
                # Glyph availability for non-ASCII characters depends on the
                # font/host encoding. Still verify isolation and safe fitting.
                unicode_field = f < len(fields) and not fields[f].isascii()
                if not unicode_field:
                    assert ink == expected, f'Wrong cell or stale glyphs: case {i}, entry {e}, field {f}'
                assert not any(rows[0] + rows[1] + rows[-2] + rows[-1]), f'Vertical padding violated: case {i}'
                assert all(not any(row[:2] + row[-2:]) for row in rows), f'Horizontal padding violated: case {i}'
        if args.output_dir:
            args.output_dir.mkdir(parents=True, exist_ok=True)
            shutil.copy2(work / f'{i}-clip.rgba', args.output_dir / f'{i}-clip.rgba')
    print(f'text atlas native ZGE tests passed ({len(cases)} cases; aspect={args.aspect}; default/italic fonts, live size changes, viewport restoration)')
