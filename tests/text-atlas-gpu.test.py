"""Compile real converter output and verify atlas lookup and ticker scrolling."""
import array
import json
from pathlib import Path
import subprocess
import xml.etree.ElementTree as ET
import zlib

import moderngl

ROOT = Path(__file__).resolve().parent.parent
outputs = json.loads(subprocess.check_output(['node', '-e', r"""
const {convert}=require('./tests/text-atlas.test.js');
const fs=require('fs');
const source=fs.readFileSync('samples/structured-ticker.txt','utf8').replace('void mainImage','float TextFieldPalette(float entry, float field) { return 0.0; }\nvoid mainImage');
(async()=>{const out=[];for(const t of ['basic','basic_120','basic_130'])out.push((await convert(t,source)).xml);
process.stdout.write(JSON.stringify(out));})().catch(e=>{console.error(e);process.exitCode=1;});
"""], cwd=ROOT, text=True))
ctx = moderngl.create_standalone_context(require=210)
ctx.disable(moderngl.BLEND | moderngl.DEPTH_TEST)
print('GPU:', ctx.info['GL_RENDERER'])
vertices = ctx.buffer(array.array('f', [-1, -1, 1, -1, -1, 1, 1, 1]))
vertex = 'attribute vec2 position;void main(){gl_Position=vec4(position,0,1);}'
# Unique colors for every entry and field. Native NanoVG writes top-down cells;
# OpenGL texture memory is bottom-up, exactly as addressed by TextField().
pixels = bytearray()
for y in range(1024):
    row = (1023 - y) // 64
    for col in range(4):
        entry = (row // 4) * 4 + col
        pixels.extend(bytes([(entry + 1) * 15, (row % 4 + 1) * 50, 10, 255]) * 512)
atlas = ctx.texture((2048, 1024), 4, pixels)
atlas.filter = (moderngl.LINEAR, moderngl.LINEAR)
atlas.repeat_x = atlas.repeat_y = False
atlas.use(0)
target = ctx.texture((128, 64), 4, dtype='f4')
framebuffer = ctx.framebuffer([target])
framebuffer.use()
ctx.viewport = (0, 0, 128, 64)

for xml in outputs:
    root = ET.fromstring(xml)
    shader = root.find(".//Shader[@Name='MainShader']")
    fragment = shader.findtext('FragmentShaderSource')
    # Compile the exact compatibility vertex and fragment output too.
    ctx.program(vertex_shader=shader.findtext('VertexShaderSource'), fragment_shader=fragment).release()
    prefix = fragment[:fragment.index('void mainImage')]
    probe = ctx.program(vertex_shader=vertex, fragment_shader=prefix + '''
uniform vec2 probeUV; uniform float probeEntry; uniform float probeField;
void main(){gl_FragColor=TextField(probeUV,probeEntry,probeField);}
''')
    vao = ctx.vertex_array(probe, [(vertices, '2f', 'position')])
    probe['tex1'].value = 0
    probe['textAtlasInfo'].value = (16, 0)
    for group in range(4):
        probe[f'textAtlasCounts{group}'].value = (4, 4, 4, 4)

    def lookup(entry, field, uv=(0.5, 0.5)):
        probe['probeEntry'].value = entry
        probe['probeField'].value = field
        probe['probeUV'].value = uv
        vao.render(moderngl.TRIANGLE_STRIP)
        return array.array('f', target.read())[:4]

    for entry in range(16):
        for field in range(4):
            for uv in [(0, 0), (1, 1), (0.5, 0.5)]:
                actual = lookup(entry, field, uv)
                expected = [(entry + 1) * 15 / 255, (field + 1) * 50 / 255, 10 / 255, 1]
                assert max(abs(a - b) for a, b in zip(actual, expected)) < 1e-5, (entry, field, uv, actual)
    for entry, field, uv in [(-1, 0, (.5, .5)), (16, 0, (.5, .5)), (0, -1, (.5, .5)), (0, 4, (.5, .5)),
                              (0, 0, (-.001, .5)), (0, 0, (1.001, .5)), (0, 0, (.5, -.001)), (0, 0, (.5, 1.001))]:
        assert list(lookup(entry, field, uv)) == [0, 0, 0, 0]
    probe['textAtlasCounts0'].value = (1, 2, 3, 4)
    for entry in range(4):
        for field in range(4):
            assert (lookup(entry, field)[3] > 0) == (field < entry + 1), 'per-entry field counts gate samples'
    probe['textAtlasInfo'].value = (0, 1)
    assert list(lookup(0, 0)) == [0, 0, 0, 0]
    vao.release()
    probe.release()

    palette = ctx.program(vertex_shader=vertex, fragment_shader=prefix + '''
uniform float probeEntry; uniform float probeField;
void main(){gl_FragColor=vec4(TextFieldPalette(probeEntry,probeField),0,0,1);}
''')
    palette_vao = ctx.vertex_array(palette, [(vertices, '2f', 'position')])
    palette['textAtlasInfo'].value = (16, 0)
    for group in range(4):
        palette[f'textAtlasCounts{group}'].value = (4, 4, 4, 4)
        palette[f'textAtlasPalette{group}'].value = tuple(
            sum(((entry * 4 + field) % 5) * 8 ** field for field in range(4))
            for entry in range(group * 4, group * 4 + 4))

    def palette_lookup(entry, field):
        palette['probeEntry'].value = entry
        palette['probeField'].value = field
        palette_vao.render(moderngl.TRIANGLE_STRIP)
        return array.array('f', target.read())[0]

    for entry in range(16):
        for field in range(4):
            expected = (entry * 4 + field) % 5
            assert palette_lookup(entry, field) == expected
            assert palette_lookup(entry + .9, field + .9) == expected, 'indices floor consistently'
    for entry, field in [(-1, 0), (16, 0), (0, -1), (0, 4)]:
        assert palette_lookup(entry, field) == 0
    palette['textAtlasCounts0'].value = (1, 4, 4, 4)
    assert palette_lookup(0, 1) == 0, 'missing field defaults to Font Hue'
    palette['textAtlasInfo'].value = (0, 1)
    assert palette_lookup(1, 1) == 0, 'invalid data set returns no palette'
    palette_vao.release()
    palette.release()

    program = ctx.program(vertex_shader=vertex, fragment_shader=fragment)
    vao = ctx.vertex_array(program, [(vertices, '2f', 'position')])
    params = array.array('f', zlib.decompress(bytes.fromhex(root.find(".//Array[@Name='Parameters']/Values").text.strip())))
    for binding in shader.findall('./UniformVariables/ShaderVariable'):
        name = binding.attrib['VariableName']
        if name.startswith('ZGE') and name in program:
            index = int(binding.attrib['ValuePropRef'].split('[')[1].split(']')[0])
            program[name].value = params[index]
    program['iResolution'].value = (128, 64)
    program['iViewport'].value = (0, 0)
    program['tex1'].value = 0
    program['textAtlasInfo'].value = (2, 0)
    for group in range(4):
        if f'textAtlasCounts{group}' in program:
            program[f'textAtlasCounts{group}'].value = (3, 3, 0, 0) if group == 0 else (0, 0, 0, 0)

    def frame(time):
        program['iTime'].value = time
        vao.render(moderngl.TRIANGLE_STRIP)
        return array.array('f', target.read())

    assert frame(0) != frame(1), 'ticker scrolls'
    program['textAtlasInfo'].value = (0, 1)
    red = frame(0)
    center = (32 * 128 + 64) * 4
    assert abs(red[center] - .55) < 1e-5 and abs(red[center + 1] - .025) < 1e-5
    program['textAtlasInfo'].value = (0, 0)
    blank = frame(0)
    assert abs(blank[center] - .035) < 1e-5, 'empty input retains the band background'
    vao.release()
    program.release()

print('text atlas GPU tests passed (all three templates)')
