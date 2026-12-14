(function (root) {
    const DEFAULTS = Object.freeze({
        value: 'none',
        format: '{line}',
        size: 0.1,
        rowwidth: 1,
        font: 0,
        hue: 0,
        saturation: 0,
        lightness: 1,
        x: 0.5,
        y: 0.1,
        output: 'ichannel3',
        overlay: false,
        position: 'scene',
        layout: 'text',
        entries: '~',
        fields: '=',
    });

    const BASE_PARAMS = [
        ['Text line @separator', 'textLine', 0],
        ['Text value', 'textValue', 0],
        ['Font @list1000:', 'font', 0],
        ['Font size', 'size', 0.1],
        ['Row width', 'rowwidth', 1],
        ['Show guides @checkbox', 'showGuides', 0],
        ['Horizontal align @list: "Left", "Center", "Right"', 'halign', 1 / 3],
        ['Font hue', 'hue', 0],
        ['Font saturation', 'saturation', 0],
        ['Font lightness', 'lightness', 1],
        ['Text X', 'x', 0.5],
        ['Text Y', 'y', 0.1],
    ];

    function paramsForConfig(config) {
        let params = config && config.value === 'none'
            ? BASE_PARAMS.filter(([, key]) => key !== 'textValue')
            : BASE_PARAMS;
        if (config && ['scene', 'shader'].includes(config.position)) params = params.filter(([, key]) => key !== 'x' && key !== 'y');
        if (config && config.layout === 'atlas') params = params.filter(([, key]) => !['textValue', 'rowwidth', 'showGuides', 'halign', 'x', 'y'].includes(key));
        return params;
    }

    function clamp01(value, fallback) {
        const number = Number(value);
        return Number.isFinite(number) ? Math.max(0, Math.min(1, number)) : fallback;
    }

    function parseTextOverlay(source) {
        const line = source.split(/\r?\n/).find(item => /^\s*\/\/\s*ZGETextOverlay\b/i.test(item));
        if (!line) return null;
        const colon = line.indexOf(':');
        const raw = colon < 0 ? '' : line.substring(colon + 1);
        const options = { ...DEFAULTS };
        const warnings = [];
        const known = new Set(Object.keys(DEFAULTS));
        const pattern = /(\w+)\s*=\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s]+)/g;
        let match;
        while ((match = pattern.exec(raw)) !== null) {
            const key = match[1].toLowerCase();
            let value = match[2];
            if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
                value = value.slice(1, -1).replace(/\\([\\"'])/g, '$1');
            }
            if (!known.has(key)) {
                warnings.push(`Unknown ZGETextOverlay option "${match[1]}".`);
                continue;
            }
            options[key] = value;
        }
        if (!['manual', 'timer', 'random', 'none'].includes(String(options.value).toLowerCase())) {
            warnings.push(`Invalid ZGETextOverlay value mode "${options.value}"; using manual.`);
            options.value = 'manual';
        }
        options.value = String(options.value).toLowerCase();
        options.position = String(options.position).toLowerCase();
        if (!['text', 'scene', 'shader'].includes(options.position)) {
            warnings.push(`Invalid ZGETextOverlay position mode "${options.position}"; using text.`);
            options.position = 'text';
        }
        options.output = String(options.output).toLowerCase();
        if (options.output !== 'overlay' && !/^ichannel[0-3]$/.test(options.output)) {
            warnings.push(`Invalid ZGETextOverlay output "${options.output}"; using overlay.`);
            options.output = 'overlay';
        }
        if (typeof options.overlay === 'string') {
            if (!/^(true|false)$/i.test(options.overlay)) warnings.push(`Invalid ZGETextOverlay overlay value "${options.overlay}"; using false.`);
            options.overlay = /^true$/i.test(options.overlay);
        } else options.overlay = Boolean(options.overlay);
        for (const key of ['size', 'rowwidth', 'halign', 'showGuides', 'hue', 'saturation', 'lightness', 'x', 'y']) {
            options[key] = clamp01(options[key], DEFAULTS[key]);
        }
        options.font = clamp01(options.font, 0);
        options.format = String(options.format);
        options.layout = String(options.layout).toLowerCase();
        if (!['text', 'atlas'].includes(options.layout)) throw new Error('ZGETextOverlay layout must be text or atlas.');
        if (options.layout === 'atlas') {
            if (!/^ichannel[0-3]$/.test(options.output) || options.overlay) throw new Error('Text atlas requires a channel output and overlay=false.');
            if (options.value !== 'none' || options.format !== '{line}') throw new Error('Text atlas requires value=none and format="{line}".');
            if (![options.entries, options.fields].every(value => typeof value === 'string' && /^[!-~]$/.test(value)) || options.entries === options.fields) {
                throw new Error('Text atlas requires two different single printable ASCII delimiters.');
            }
            // The shader owns placement; atlas cells are independent source images.
            options.position = 'shader';
        }
        return { options, warnings };
    }

    function parameterDefaults(config) {
        return paramsForConfig(config).map(([, key, fallback]) => clamp01(config[key], fallback));
    }

    function parameterLabels(config) {
        return paramsForConfig(config).map(([label]) => label);
    }

    function zgeString(value) {
        return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]/g, ' ');
    }

    function formatExpression(format, includeValue = true) {
        const tokens = String(format).split(/(\{line\}|\{value(?::0(?:\.0+)?)?\})/g).filter(Boolean);
        if (!tokens.length) return '""';
        return tokens.map(token => {
            if (token === '{line}') return 'TextOverlayLine';
            if (token.startsWith('{value')) {
                if (!includeValue) return '""';
                const decimalMatch = token.match(/\.([0]+)\}/);
                return `textOverlayFormatValue(TextOverlayValue,${decimalMatch ? decimalMatch[1].length : 0})`;
            }
            return `"${zgeString(token)}"`;
        }).join(' + ');
    }

    // Fixed version-1 atlas: 16 entries, four fields, 4 columns by 16 rows.
    // Counts are ordinary uniforms, never user parameters or extra textures.
    function atlasRuntime(config) {
        return `string[64] TextAtlasCells; int[16] TextAtlasCounts; int[64] TextAtlasPaletteIds;
string TextAtlasPrevious=""; int TextAtlasParsed=0;
string textAtlasTrim(string s) {
    int a=0; int b=length(s);
    while(a<b) { int c=ord(subStr(s,a,1)); if(c!=32 && c!=9 && c!=10 && c!=13)break; a++; }
    while(b>a) { int c=ord(subStr(s,b-1,1)); if(c!=32 && c!=9 && c!=10 && c!=13)break; b--; }
    if(b==a)return ""; return subStr(s,a,b-a);
}
void textAtlasStoreField(int entry,int field,string token) {
    string text=textAtlasTrim(token); int palette=0;
    if(length(text)>=3){
        if(subStr(text,0,1)=="{" && subStr(text,2,1)=="}"){
            int code=ord(subStr(text,1,1))-48;
            if(code>=1 && code<=4){
                palette=code;
                if(length(text)==3)text="";
                else text=textAtlasTrim(subStr(text,3,length(text)-3));
            }
        }
    }
    TextAtlasCells[entry*4+field]=text;
    TextAtlasPaletteIds[entry*4+field]=palette;
}
// Four base-8 digits per entry, exact in a GLSL float (maximum 2340).
int textAtlasPackPalette(int entry) {
    int i=entry*4;
    return TextAtlasPaletteIds[i]+TextAtlasPaletteIds[i+1]*8+TextAtlasPaletteIds[i+2]*64+TextAtlasPaletteIds[i+3]*512;
}
void textAtlasParse(string source) {
    if(TextAtlasParsed==1 && source==TextAtlasPrevious)return;
    TextAtlasParsed=1; TextAtlasPrevious=source;
    for(int j=0;j<64;j++){TextAtlasCells[j]="";TextAtlasPaletteIds[j]=0;}
    for(int j=0;j<16;j++)TextAtlasCounts[j]=0;
    int entry=0; int field=0; int count=0; int overflow=0; string token="";
    if(length(textAtlasTrim(source))>0) {
        int total=length(source);
        for(int i=0;i<=total;i++) {
            string c=""; if(i<total)c=subStr(source,i,1);
            if(i==total || c=="${zgeString(config.entries)}" || c=="${zgeString(config.fields)}") {
                if(entry<16 && field<4)textAtlasStoreField(entry,field,token);
                else overflow=1;
                token=""; field++;
                if(i==total || c=="${zgeString(config.entries)}") {
                    if(entry<16)TextAtlasCounts[entry]=field;
                    entry++; count=entry; field=0;
                }
            } else token=token+c;
        }
    }
    if(overflow==1)count=0;
    TextAtlasInfo=vector2(count,overflow);
${[0, 1, 2, 3].map(group => `    TextAtlasCounts${group}=vector4(${[0, 1, 2, 3].map(i => `TextAtlasCounts[${group * 4 + i}]`).join(',')});`).join('\n')}
${[0, 1, 2, 3].map(group => `    TextAtlasPalette${group}=vector4(${[0, 1, 2, 3].map(i => `textAtlasPackPalette(${group * 4 + i})`).join(',')});`).join('\n')}
}`;
    }

    function atlasDraw(sizeParameter) {
        // NanoVG quantizes glyph metrics at the effective font size. Measuring
        // before nvg_Scale and drawing after it can change the fitted width.
        // Fit the font itself, then measure and draw with one pixel transform.
        return `if(TextOverlayContext!=null && TextOverlayFontId>=0){
nvg_SetContext(TextOverlayContext); nvg_SetViewport(TextOverlayContext); nvg_BeginFrame();
nvg_FillColor(TextOverlayColor.R,TextOverlayColor.G,TextOverlayColor.B,1);
for(int entry=0;entry<TextAtlasInfo.X;entry++)for(int field=0;field<TextAtlasCounts[entry];field++){
    string cell=TextAtlasCells[entry*4+field];
    if(length(cell)>0){
        float cellX=(entry%4)*512; float cellY=((entry/4)*4+field)*64;
        nvg_Save(); nvg_ResetTransform(); nvg_ResetScissor();
        nvg_FontFaceId(TextOverlayFontId); nvg_TextAlign(NVG_ALIGN_LEFT|NVG_ALIGN_TOP);
        nvg_Scissor(cellX+2,cellY+2,508,60);
        float fontSize=Parameters[${sizeParameter}]*Parameters[${sizeParameter}]*1024;
        if(fontSize>0){
            nvg_FontSize(fontSize);
            vec4 bounds=vector4(0,0,0,0); nvg_TextBounds(0,0,cell,null,bounds.X);
            if(bounds.Z-bounds.X>507 || bounds.W-bounds.Y>59){
                float low=0; float high=fontSize;
                for(int fit=0;fit<16;fit++){
                    float candidate=(low+high)*0.5;
                    nvg_FontSize(candidate); nvg_TextBounds(0,0,cell,null,bounds.X);
                    if(bounds.Z-bounds.X<=507 && bounds.W-bounds.Y<=59)low=candidate;
                    else high=candidate;
                }
                fontSize=low;
                nvg_FontSize(fontSize); nvg_TextBounds(0,0,cell,null,bounds.X);
            }
            if(fontSize>0 && bounds.Z>bounds.X && bounds.W>bounds.Y){
                float drawX=cellX+256-(bounds.X+bounds.Z)*0.5;
                float drawY=cellY+32-(bounds.Y+bounds.W)*0.5;
                nvg_Text(drawX,drawY,cell,null);
            }
        }
        nvg_Restore();
    }
}
nvg_EndFrame();}`;
    }

    function injectAtlas(xml, config) {
        const definitions = [
            ['float', 'TextEntryCount', '', 'return 0.0;', 'return textAtlasInfo.x;'],
            ['float', 'TextDataOverflow', '', 'return 0.0;', 'return textAtlasInfo.y;'],
            ['float', 'TextFieldCount', 'float entry', 'return 0.0;', `
    float e=floor(entry);
    if(e<0.0 || e>=textAtlasInfo.x)return 0.0;
    vec4 counts=textAtlasCounts0;
    if(e>=12.0)counts=textAtlasCounts3;
    else if(e>=8.0)counts=textAtlasCounts2;
    else if(e>=4.0)counts=textAtlasCounts1;
    float c=mod(e,4.0);
    if(c<1.0)return counts.x;
    if(c<2.0)return counts.y;
    if(c<3.0)return counts.z;
    return counts.w;`],
            ['float', 'TextFieldPalette', 'float entry, float field', 'return 0.0;', `
    float e=floor(entry); float f=floor(field);
    if(e<0.0 || e>=TextEntryCount() || f<0.0 || f>=TextFieldCount(e))return 0.0;
    vec4 codes=textAtlasPalette0;
    if(e>=12.0)codes=textAtlasPalette3;
    else if(e>=8.0)codes=textAtlasPalette2;
    else if(e>=4.0)codes=textAtlasPalette1;
    float c=mod(e,4.0); float paletteCode=codes.w;
    if(c<1.0)paletteCode=codes.x;
    else if(c<2.0)paletteCode=codes.y;
    else if(c<3.0)paletteCode=codes.z;
    float divisor=1.0;
    if(f>=3.0)divisor=512.0;
    else if(f>=2.0)divisor=64.0;
    else if(f>=1.0)divisor=8.0;
    return mod(floor(paletteCode/divisor),8.0);`, true],
            ['vec4', 'TextField', 'vec2 uv, float entry, float field', 'return vec4(0.0);', `
    float e=floor(entry); float f=floor(field);
    if(e<0.0 || e>=TextEntryCount() || f<0.0 || f>=TextFieldCount(e))return vec4(0.0);
    if(uv.x<0.0 || uv.x>1.0 || uv.y<0.0 || uv.y>1.0)return vec4(0.0);
    vec2 pixel=vec2(mod(e,4.0)*512.0, (floor(e/4.0)*4.0+f)*64.0);
    pixel+=vec2(2.5)+uv*vec2(507.0,59.0);
    return texture2D(iChannel${outputChannel(config)},vec2(pixel.x/2048.0,1.0-pixel.y/1024.0));`],
        ];
        let converted = false;
        let paletteEnabled = false;
        xml = xml.replace(/<Shader Name="MainShader"[^>]*>[\s\S]*?<\/Shader>/, shader => {
            shader = shader.replace(/(<FragmentShaderSource>\s*<!\[CDATA\[)([\s\S]*?)(\]\]>\s*<\/FragmentShaderSource>)/, (whole, start, code, end) => {
                const mask = source => source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, c => c.replace(/[^\r\n]/g, ' '));
                if (/\btextAtlas(?:Info|Counts[0-3]|Palette[0-3])\b/.test(mask(code))) throw new Error('textAtlasInfo, textAtlasCounts0..3 and textAtlasPalette0..3 are reserved for the converter.');
                paletteEnabled = /\bTextFieldPalette\b/.test(mask(code));
                for (const [type, name, args, fallback, body, optional] of definitions) {
                    if (optional && !paletteEnabled) continue;
                    const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*');
                    const pattern = new RegExp(`\\b${type}\\s+${name}\\s*\\(\\s*${escape(args)}\\s*\\)\\s*\\{\\s*${escape(fallback)}\\s*\\}`, 'g');
                    const matches = [...mask(code).matchAll(pattern)];
                    if (matches.length !== 1) throw new Error(`Text atlas requires exactly one documented ${name}() fallback; see TEXT-OVERLAY.md.`);
                    const match = matches[0];
                    const uniforms = name === 'TextEntryCount' ? 'uniform vec2 textAtlasInfo;\nuniform vec4 textAtlasCounts0, textAtlasCounts1, textAtlasCounts2, textAtlasCounts3;\n' + (paletteEnabled ? 'uniform vec4 textAtlasPalette0, textAtlasPalette1, textAtlasPalette2, textAtlasPalette3;\n' : '') : '';
                    code = code.slice(0, match.index) + `${uniforms}${type} ${name}(${args}) {${body}\n}` + code.slice(match.index + match[0].length);
                }
                converted = true;
                return start + code + end;
            });
            const variables = [['Info', 6], ...[0, 1, 2, 3].map(i => [`Counts${i}`, 8]), ...(paletteEnabled ? [0, 1, 2, 3].map(i => [`Palette${i}`, 8]) : [])];
            return shader.replace('</UniformVariables>', variables.map(([suffix]) => `<ShaderVariable VariableName="textAtlas${suffix}" VariableRef="TextAtlas${suffix}"/>`).join('') + '</UniformVariables>');
        });
        if (!converted) throw new Error('Text atlas requires a MainShader fragment source.');
        return xml.replace('</Content>', '<Variable Name="TextAtlasInfo" Type="6"/>' + [0, 1, 2, 3].map(i => `<Variable Name="TextAtlasCounts${i}" Type="8"/><Variable Name="TextAtlasPalette${i}" Type="8"/>`).join('') + '</Content>');
    }

    function buildTextOverlayXML(config, parameterStart) {
        const params = paramsForConfig(config);
        const p = Object.fromEntries(params.map(([, key], index) => [key, parameterStart + index]));
        const mode = { none: 0, manual: 1, timer: 2, random: 3 }[config.value];
        const formatted = formatExpression(config.format, config.value !== 'none');
        const channelOutput = /^ichannel[0-3]$/.test(config.output);
        const xParam = config.position === 'scene' ? config.positionXParameter : p.x;
        const yParam = config.position === 'scene' ? config.positionYParameter : p.y;
        // Shader positioning keeps rasterization fixed so scene transforms cannot crop the source.
        const textX = config.position === 'shader' ? '0.5' : `Parameters[${xParam}]`;
        const textY = config.position === 'shader' ? '0.5' : `Parameters[${yParam}]`;
        const atlas = config.layout === 'atlas';
        const packing = config.position === 'shader' && !atlas;
        const fitText = packing ? `vec4 textBounds=vector4(0,0,0,0);if(textRowWidth>=0)nvg_TextBoxBounds(textBoxX,0,textRowWidth,TextOverlayText,null,textBounds.X);else nvg_TextBounds(0,0,TextOverlayText,null,textBounds.X);float textCenterX=(textBounds.X+textBounds.Z)*0.5;float textCenterY=(textBounds.Y+textBounds.W)*0.5;float textWidth=textBounds.Z-textBounds.X;float textHeight=textBounds.W-textBounds.Y;float textPadding=App.ViewportHeight*0.1+2;float textPackX=App.ViewportWidth/(textWidth+2*textPadding);float textPackY=App.ViewportHeight/(textHeight+2*textPadding);float textPack=textPackX<textPackY?textPackX:textPackY;if(textPack>1)textPack=1;TextOverlayPacking=vector2(textPack,textCenterX/App.ViewportWidth);textX-=textCenterX*textPack;textY-=textCenterY*textPack;` : '';
        const scaleText = packing ? 'nvg_Scale(TextOverlayPacking.X,TextOverlayPacking.X);' : '';
        const guideTop = packing ? '-textY/TextOverlayPacking.X' : '-textY';
        const guideBottom = packing ? '(App.ViewportHeight-textY)/TextOverlayPacking.X' : 'App.ViewportHeight-textY';
        const drawText = atlas ? atlasDraw(p.size) : `if(TextOverlayContext!=null && TextOverlayFontId>=0){nvg_SetContext(TextOverlayContext);nvg_SetViewport(TextOverlayContext);nvg_BeginFrame();nvg_FontFaceId(TextOverlayFontId);nvg_FontSize(Parameters[${p.size}]*Parameters[${p.size}]*App.ViewportHeight);int textHAlign=textOverlayMinInt(2,textOverlayMaxInt(0,round(Parameters[${p.halign}]*3)));int textAlign=textHAlign==0?NVG_ALIGN_RIGHT:(textHAlign==1?NVG_ALIGN_CENTER:NVG_ALIGN_LEFT);nvg_TextAlign(textAlign|NVG_ALIGN_TOP);nvg_FillColor(TextOverlayColor.R,TextOverlayColor.G,TextOverlayColor.B,1);float textX=${textX}*App.ViewportWidth;float textY=${textY}*App.ViewportHeight;float textRowWidth=Parameters[${p.rowwidth}]==1?-1:Parameters[${p.rowwidth}]*App.ViewportWidth;float textBoxX=textHAlign==0?-textRowWidth:(textHAlign==1?-textRowWidth*0.5:0);${fitText}nvg_Translate(textX,textY);${scaleText}if(textRowWidth>=0)nvg_TextBox(textBoxX,0,textRowWidth,TextOverlayText,null);else nvg_Text(0,0,TextOverlayText,null);if(Parameters[${p.showGuides}]>0.5 && textRowWidth>=0){nvg_BeginPath();nvg_MoveTo(textBoxX,${guideTop});nvg_LineTo(textBoxX,${guideBottom});nvg_MoveTo(textBoxX+textRowWidth,${guideTop});nvg_LineTo(textBoxX+textRowWidth,${guideBottom});nvg_StrokeColor(0.2,0.5,1,0.85);nvg_StrokeWidth(2);nvg_Stroke();}nvg_EndFrame();}`;
        const onLoaded = `  <OnLoaded>
    <ZExternalLibrary Comment="Text overlay vector graphics" ModuleName="ZgeNano" CallingConvention="1"><Source><![CDATA[
const int NVG_STENCIL_STROKES=2, NVG_ALIGN_LEFT=1, NVG_ALIGN_CENTER=2, NVG_ALIGN_RIGHT=4, NVG_ALIGN_TOP=8;
xptr nvg_Init(int flags) {} void nvg_SetContext(xptr context) {} void nvg_Finish(xptr context) {}
int nvg_SetViewport(xptr context) {} void nvg_BeginFrame() {} void nvg_EndFrame() {}
int nvg_CreateFontMem(string name,xptr data,int ndata,int freeData) {} int nvg_FindFont(string name) {}
void nvg_FontSize(float size) {} void nvg_TextAlign(int align) {} void nvg_FontFaceId(int font) {}
void nvg_Translate(float x,float y) {}
${atlas ? 'void nvg_ResetTransform() {} void nvg_ResetScissor() {}' : ''}
${packing || atlas ? `void nvg_Save() {} void nvg_Restore() {} void nvg_Scissor(float x,float y,float w,float h) {}
void nvg_Scale(float x,float y) {}
float nvg_TextBounds(float x,float y,string str,string end,ref float bounds) {}
void nvg_TextBoxBounds(float x,float y,float breakRowWidth,string str,string end,ref float bounds) {}` : ''}
void nvg_BeginPath() {} void nvg_MoveTo(float x,float y) {} void nvg_LineTo(float x,float y) {}
void nvg_StrokeColor(float r,float g,float b,float a) {} void nvg_StrokeWidth(float size) {} void nvg_Stroke() {}
void nvg_FillColor(float r,float g,float b,float a) {} void nvg_Text(float x,float y,string str,string end) {}
void nvg_TextBox(float x,float y,float breakRowWidth,string str,string end) {}
]]></Source></ZExternalLibrary>
    <ZExternalLibrary ModuleName="ZGameEditor Visualizer"><Source><![CDATA[
void ParamsUpdateComboItems(xptr Handle,int Layer,int Param,string[] NewItems) {}
void ZgeVizGetFileNames(string path,string pattern,string[] list) {}
void ZgeVizFontGetContent(string FileName,ref xptr ContentMem,ref int ContentSize) {}
]]></Source></ZExternalLibrary>
    <ZLibrary Comment="Text overlay runtime"><Source><![CDATA[
xptr FLPluginHandle; int LayerNr; string FLPluginPath;
xptr TextOverlayContext; string TextOverlayFontDir, TextOverlayText, TextOverlayLine;
string[0] UserTextArray; string[0] TextOverlayFontFiles; int TextOverlayFontId=-1, TextOverlayCurrentFont=-1;
float TextOverlayValue, TextOverlayRandomClock; vec4 TextOverlayColor;
void textOverlayInitNanoVG() { ${packing ? 'TextOverlayPacking=vector2(1,0);' : ''}TextOverlayContext=nvg_Init(NVG_STENCIL_STROKES);TextOverlayFontId=-1;TextOverlayCurrentFont=-1; }
void OnGLContextChange() { textOverlayInitNanoVG(); }
int textOverlayMinInt(int a,int b) { return a<b?a:b; }
int textOverlayMaxInt(int a,int b) { return a>b?a:b; }
float textOverlayHue(float p,float q,float t) { if(t<0)t+=1; if(t>1)t-=1; if(t<0.166667)return p+(q-p)*6*t; if(t<0.5)return q; if(t<0.666667)return p+(q-p)*(0.666667-t)*6; return p; }
void textOverlayHsl(float h,float s,float l,ref vec4 c) { float q=l<0.5?l*(1+s):l+s-l*s; float p=2*l-q; if(s==0){c.R=l;c.G=l;c.B=l;}else{c.R=textOverlayHue(p,q,h+0.333333);c.G=textOverlayHue(p,q,h);c.B=textOverlayHue(p,q,h-0.333333);} c.A=1; }
string textOverlayFormatValue(float value,int decimals) { int scale=1;for(int i=0;i<decimals;i++)scale*=10;int scaled=round(value*scale);int whole=scaled/scale;if(decimals==0)return intToStr(whole);int fraction=abs(scaled%scale);string tail=intToStr(fraction);while(length(tail)<decimals)tail="0"+tail;return intToStr(whole)+"."+tail; }
${atlas ? atlasRuntime(config) : ''}
]]></Source></ZLibrary>
    <ZExpression Comment="Initialize text overlay"><Expression><![CDATA[
textOverlayInitNanoVG();
TextOverlayFontDir=MACOS ? FLPluginPath+"Effects/HUD/fonts/" : FLPluginPath+"Effects\\\\HUD\\\\fonts\\\\";
ZgeVizGetFileNames(TextOverlayFontDir,"*.ttf;*.zfo",TextOverlayFontFiles);
string[0] textOverlayNames; textOverlayNames.SizeDim1=TextOverlayFontFiles.SizeDim1;
for(int i=0;i<textOverlayNames.SizeDim1;i++) textOverlayNames[i]=subStr(TextOverlayFontFiles[i],0,length(TextOverlayFontFiles[i])-4);
ParamsUpdateComboItems(FLPluginHandle,LayerNr,${p.font},textOverlayNames);
]]></Expression></ZExpression>
  </OnLoaded>\n`;
        const updateChild = `    <ZExpression Comment="Update text overlay"><Expression><![CDATA[
int textOverlayLineCount=UserTextArray.SizeDim1;
TextOverlayLine=textOverlayLineCount>0 ? UserTextArray[textOverlayMinInt(textOverlayLineCount-1,round(Parameters[${p.textLine}]*(textOverlayLineCount-1)))] : "";
${mode === 1 ? `TextOverlayValue=Parameters[${p.textValue}]*1000;` : ''}
if(${mode}==2) TextOverlayValue+=App.DeltaTime;
if(${mode}==3) { TextOverlayRandomClock+=App.DeltaTime; if(TextOverlayRandomClock>=1){TextOverlayRandomClock=0;TextOverlayValue=random(0,1000);} }
TextOverlayText=${formatted};
${atlas ? 'textAtlasParse(TextOverlayLine);' : ''}
int textOverlayFontCount=TextOverlayFontFiles.SizeDim1;
if(TextOverlayContext!=null && textOverlayFontCount>0) { nvg_SetContext(TextOverlayContext);int nextFont=textOverlayMinInt(textOverlayFontCount-1,textOverlayMaxInt(0,round(Parameters[${p.font}]*1000))); if(nextFont!=TextOverlayCurrentFont){TextOverlayCurrentFont=nextFont;string fn=TextOverlayFontFiles[nextFont];TextOverlayFontId=nvg_FindFont(fn);if(TextOverlayFontId<0){xptr mem;int bytes;ZgeVizFontGetContent(TextOverlayFontDir+fn,mem,bytes);TextOverlayFontId=nvg_CreateFontMem(fn,mem,bytes,0);}} }
textOverlayHsl(Parameters[${p.hue}],Parameters[${p.saturation}],Parameters[${p.lightness}],TextOverlayColor);
]]></Expression></ZExpression>\n`;
        const targetRenderChild = channelOutput ? `    <ZExpression Comment="Render text overlay target"><Expression><![CDATA[
${atlas ? 'int textAtlasViewportRatio=App.ViewportRatio;App.ViewportRatio=0;' : ''}
@SetRenderTarget(RenderTarget : TextOverlayRenderTarget);
${drawText}
${atlas ? 'App.ViewportRatio=textAtlasViewportRatio;' : ''}
@SetRenderTarget(RenderTarget : null);
]]></Expression></ZExpression>\n` : '';
        const overlayRenderChild = (!channelOutput || config.overlay) ? `    <ZExpression Comment="Render text overlay"><Expression><![CDATA[
${drawText}
]]></Expression></ZExpression>\n` : '';
        const onClose = `  <OnClose><ZExpression Comment="Finish text overlay"><Expression><![CDATA[if(TextOverlayContext!=null){nvg_SetContext(TextOverlayContext);nvg_Finish(TextOverlayContext);TextOverlayContext=null;}TextOverlayFontId=-1;TextOverlayCurrentFont=-1;]]></Expression></ZExpression></OnClose>\n`;
        return { onLoaded, updateChild, targetRenderChild, overlayRenderChild, renderChild: overlayRenderChild, onClose };
    }

    function injectTextOverlayXML(xml, config, parameterStart) {
        if (config.layout === 'atlas') xml = injectAtlas(xml, config);
        else if (config.position === 'shader') {
            if (outputChannel(config) === null) throw new Error('ZGETextOverlay position=shader requires a channel output.');
            // The portable fallback is identity; ZGE supplies the source packing at render time.
            const fallback = /\bvec2\s+TextOverlayUV\s*\(\s*vec2\s+(\w+)\s*\)\s*\{\s*return\s+\1\s*;\s*\}/;
            const shader = /<Shader Name="MainShader"[^>]*>[\s\S]*?<\/Shader>/;
            const mainShader = xml.match(shader);
            if (!mainShader || !fallback.test(mainShader[0])) throw new Error('ZGETextOverlay position=shader requires vec2 TextOverlayUV(vec2 uv) { return uv; } and its use for text sampling.');
            xml = xml.replace(shader, main => main.replace(fallback,
                'uniform vec2 textOverlayPacking;\nvec2 TextOverlayUV(vec2 uv) { return vec2((uv.x - 0.5 - textOverlayPacking.y) * textOverlayPacking.x + 0.5, (uv.y - 0.5) * textOverlayPacking.x + 0.5); }')
                .replace('</UniformVariables>', '<ShaderVariable VariableName="textOverlayPacking" VariableRef="TextOverlayPacking"/></UniformVariables>'));
            xml = xml.replace('</Content>', '<Variable Name="TextOverlayPacking" Type="6"/></Content>');
        }
        const blocks = buildTextOverlayXML(config, parameterStart);
        xml = xml.replace(/(<ZApplication\b[^>]*>\s*)/, `$1${blocks.onLoaded}`);
        xml = xml.replace('</OnUpdate>', `${blocks.updateChild}  </OnUpdate>`);
        if (blocks.targetRenderChild) xml = xml.replace(/(<OnRender>\s*)/, `$1${blocks.targetRenderChild}`);
        if (blocks.overlayRenderChild) xml = xml.replace('</OnRender>', `${blocks.overlayRenderChild}  </OnRender>`);
        xml = xml.replace('<Content>', `${blocks.onClose}  <Content>`);
        if (outputChannel(config) !== null) {
            xml = xml.replace('</Content>', `    <RenderTarget Name="TextOverlayRenderTarget" Width="0" Height="0"${config.layout === 'atlas' ? ' CustomWidth="2048" CustomHeight="1024" AutoPowerOfTwo="0" UseMultiSample="0"' : ''} ClearBeforeUse="255" ClearColor="0 0 0 0"/>\n  </Content>`);
        }
        return xml;
    }

    function outputChannel(config) {
        const match = String(config.output).match(/^ichannel([0-3])$/);
        return match ? Number(match[1]) : null;
    }

    const api = { parseTextOverlay, parameterDefaults, parameterLabels, buildTextOverlayXML, injectTextOverlayXML, outputChannel };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.TextOverlay = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
